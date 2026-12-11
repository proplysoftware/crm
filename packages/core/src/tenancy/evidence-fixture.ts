import { Effect, Layer } from "effect"
import { Storage } from "@proply/storage"
import { Database, eq, parties } from "@proply/db"
import type { StaffActor } from "@proply/contracts/appraisal"
import { decideSigning, envelopeCommand, openSigning } from "../accounting"
import { reportPdf } from "../accounting/pdf"
import { processEnvelope } from "../accounting/signing-jobs"
import { OutboundMessaging } from "../integrations"

export const signing = Layer.merge(
  Layer.sync(Storage, () => {
    const files = new Map<string, Uint8Array>()
    return Storage.of({
      enabled: true,
      put: (id, bytes) =>
        Effect.sync(() => {
          files.set(id, bytes)
          return true
        }),
      read: (id) => Effect.succeed(files.get(id) ?? null),
    })
  }),
  Layer.succeed(OutboundMessaging, { ...OutboundMessaging.logging, mode: "smtp" }),
)

export const signed = Effect.fn("WF05.sign")(function* (
  actor: StaffActor,
  branchId: string,
  linkedEntityId: string,
  category: "tenancy_renewal_addendum" | "mutual_surrender" | "tenancy_assignment_deed",
  tenancyId = linkedEntityId,
  otherTenants: readonly string[] = [],
) {
  const db = yield* Database
  const t = yield* db.query.tenancies.findFirst({ where: { id: tenancyId } })
  if (!t) return yield* Effect.die("Missing tenancy")
  yield* db
    .update(parties)
    .set({ email: "tenant@example.test" })
    .where(eq(parties.id, t.leadTenantId))
  yield* db
    .update(parties)
    .set({ email: "owner@example.test" })
    .where(eq(parties.id, t.landlordPartyId))
  const evidence = { ip: "127.0.0.1", agent: "Lifecycle test" }
  const pdf = yield* reportPdf("Agreement", [linkedEntityId, category])
  const { id } = yield* envelopeCommand(actor, {
    action: "create",
    branchId,
    idempotencyKey: "create-" + category,
    draft: {
      title: "Agreement",
      pdf: Buffer.from(pdf).toString("base64"),
      linkedEntityId,
      category,
      routingMode: "parallel",
      signers: [
        { name: "Tenant", role: "tenant", signOrder: 1, email: "tenant@example.test" },
        { name: "Owner", role: "landlord", signOrder: 1, email: "owner@example.test" },
        ...otherTenants.map((email) => ({
          name: "Tenant",
          role: "tenant" as const,
          signOrder: 1,
          email,
        })),
      ],
    },
  })
  yield* envelopeCommand(actor, {
    action: "send",
    branchId,
    idempotencyKey: "send-" + category,
    envelopeId: id,
  })
  const messages = yield* db.query.outboundMessages.findMany({
    where: { organisationId: actor.organisationId, template: "signing_invite" },
  })
  for (const m of messages) {
    const token = m.body.split("/").at(-1) ?? ""
    const page = yield* openSigning(token, evidence)
    yield* decideSigning(
      token,
      "agree-" + m.id,
      { action: "sign", documentHash: page.sha256, signature: page.name, consent: true },
      evidence,
    )
  }
  yield* processEnvelope({ id, branchId, organisationId: actor.organisationId })
  return id
})
