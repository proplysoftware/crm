import { assert, describe, layer } from "@effect/vitest"
import { Effect, Layer } from "effect"
import { PDFDocument } from "pdf-lib"
import { Database } from "@proply/db"
import { Storage } from "@proply/storage"
import type { EnvelopeDraft } from "@proply/contracts/accounting"
import { OutboundMessaging } from "../integrations"
import { ScenarioServices } from "../appraisal/services/test-scenarios"
import { hasDatabase } from "../appraisal/services/test-fixtures"
import { withBooks } from "./fixtures"
import { reportPdf } from "./pdf"
import { decideSigning, envelopeCommand, envelopeFile, openSigning, publicCopy } from "./signing"
import { dispatchQueuedMessages } from "../appraisal/services/messages"
import { processEnvelope } from "./signing-jobs"
const files = new Map<string, Uint8Array>()
const vault = Layer.succeed(
  Storage,
  Storage.of({
    enabled: true,
    put: (k, data) =>
      Effect.sync(() => {
        files.set(k, data)
        return true
      }),
    read: (k) => Effect.succeed(files.get(k) ?? null),
  }),
)
const evidence = { ip: "127.0.0.1", agent: "Integration test" }
const invited = Effect.fn(function* (organisationId: string, template = "signing_invite") {
  const db = yield* Database
  const messages = yield* db.query.outboundMessages
    .findMany({ where: { organisationId, template } })
    .pipe(Effect.orDie)
  return messages.map((m) => ({ to: m.toAddress, token: m.body.split("/").at(-1) ?? "" }))
})
const draft = Effect.fn(function* () {
  const pdf = yield* reportPdf("Terms", ["Agreement to sign"])
  return {
    title: "Agreement",
    category: "general",
    linkedEntityId: "file",
    pdf: Buffer.from(pdf).toString("base64"),
    routingMode: "sequential",
    signers: [
      { name: "Sam", email: "sam@example.test", signOrder: 1, role: "tenant" },
      { name: "Lee", email: "lee@example.test", signOrder: 2, role: "landlord" },
    ],
  } satisfies EnvelopeDraft
})
describe.skipIf(!hasDatabase)("signing", () =>
  layer(
    Layer.mergeAll(
      ScenarioServices(),
      vault,
      Layer.succeed(OutboundMessaging, { ...OutboundMessaging.logging, mode: "smtp" }),
    ),
    { excludeTestServices: true },
  )("envelopes", (test) => {
    test.effect(
      "gates each group, checks the frozen hash and issues a single signed copy per recipient",
      () =>
        withBooks(({ actor, branchId, organisationId }) =>
          Effect.gen(function* () {
            const { id } = yield* envelopeCommand(actor, {
              action: "create",
              draft: yield* draft(),
              branchId,
              idempotencyKey: "make",
            })
            yield* envelopeCommand(actor, {
              branchId,
              action: "send",
              envelopeId: id,
              idempotencyKey: "send",
            })
            assert.equal((yield* invited(organisationId)).length, 1)
            for (const recipient of ["sam", "lee"]) {
              const token =
                (yield* invited(organisationId)).find((r) => r.to.startsWith(recipient))?.token ??
                ""
              const page = yield* openSigning(token, evidence)
              const sign = {
                action: "sign",
                signature: page.name,
                documentHash: page.sha256,
                consent: true,
              } as const
              assert.equal(
                (yield* Effect.flip(
                  decideSigning(token, "decision", { ...sign, documentHash: "invalid" }, evidence),
                )).status,
                422,
              )
              const result = yield* decideSigning(token, "decision", sign, evidence)
              assert.deepEqual(yield* decideSigning(token, "decision", sign, evidence), result)
              assert.equal((yield* Effect.flip(openSigning(token, evidence))).status, 410)
            }
            const job = { id, organisationId, branchId }
            assert.equal(yield* processEnvelope(job), 1)
            assert.equal(yield* processEnvelope(job), 0)
            const copies = yield* invited(organisationId, "signed_copy")
            assert.equal(copies.length, 2)
            const signed = yield* publicCopy(copies[0]?.token ?? "")
            yield* dispatchQueuedMessages()
            assert.isFalse(
              (yield* invited(organisationId, "signed_copy")).some((m) => m.token.includes("tok_")),
            )
            const pdf = yield* Effect.promise(() => PDFDocument.load(signed.pdf))
            assert.equal(pdf.getPageCount(), 3)
            assert.equal((yield* envelopeFile(actor, branchId, id, "signed")).sha256, signed.sha256)
            assert.notEqual(
              (yield* envelopeFile(actor, branchId, id, "certificate")).sha256,
              signed.sha256,
            )
          }),
        ),
    )
    test.effect("revokes every parallel invitation on decline", () =>
      withBooks(({ actor, branchId, organisationId }) =>
        Effect.gen(function* () {
          const { id } = yield* envelopeCommand(actor, {
            action: "create",
            draft: { ...(yield* draft()), routingMode: "parallel" },
            branchId,
            idempotencyKey: "make",
          })
          yield* envelopeCommand(actor, {
            branchId,
            action: "send",
            envelopeId: id,
            idempotencyKey: "send",
          })
          const people = yield* invited(organisationId)
          assert.equal(people.length, 2)
          const token = people[0]?.token ?? ""
          yield* openSigning(token, evidence)
          yield* decideSigning(
            token,
            "decline",
            { action: "decline", reason: "Wrong address" },
            evidence,
          )
          assert.equal(
            (yield* Effect.flip(openSigning(people[1]?.token ?? "", evidence))).status,
            410,
          )
        }),
      ),
    )
  }),
)
