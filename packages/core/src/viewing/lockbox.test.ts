import { randomBytes } from "node:crypto"
import { assert, describe, layer } from "@effect/vitest"
import { Effect, Redacted, Schema } from "effect"
import { OrganisationId } from "@proply/contracts/appraisal"
import { SetLockbox } from "@proply/contracts/viewing"
import { auditEvents, Database, eq, outboundMessages, viewingLockboxes } from "@proply/db"
import { hasDatabase } from "../appraisal/services/test-fixtures"
import { ScenarioServices } from "../appraisal/services/test-scenarios"
import { envLayer } from "../integrations/testing"
import { HOUR_MS } from "../units"
import { confirmParty } from "./access"
import { book } from "./booking"
import { withViewings } from "./fixtures"
import { issueLink } from "./links"
import { revealLockbox, setLockbox } from "./lockbox"
import { publicViewingGet } from "./public"
import { desk, getViewing } from "./queries"
import { VIEWING_CONFIG } from "./viewing.config"

const secret = () => randomBytes(VIEWING_CONFIG.lockbox.keyBytes).toString("base64")
const configure = (key: string) => Effect.provide(envLayer({ VIEWING_LOCKBOX_KEY: key }))
const code = "0846K-Lockbox"
const input = (listingId: string) => Schema.decodeUnknownSync(SetLockbox)({ listingId, code })

describe.skipIf(!hasDatabase)("lockbox custody", () => {
  layer(ScenarioServices(), { excludeTestServices: true })("access code", (test) => {
    test.effect(
      "encrypts, scopes and audits the code without exposing it in ordinary responses or delivery",
      () =>
        withViewings((f) =>
          Effect.gen(function* () {
            const db = yield* Database
            const { actor, organisationId } = f
            const listingId = f.sale.id,
              payload = input(listingId)
            const other = { ...actor, organisationId: OrganisationId.make("org_other") }
            const reader = {
              ...actor,
              role: "negotiator" as const,
              permissions: ["read:viewings"] as const,
            }
            const wrongBranch = { ...actor, branchIds: [] }
            assert.notInclude(JSON.stringify(payload), code)
            yield* Effect.flip(setLockbox(actor, payload).pipe(configure("")))
            yield* Effect.flip(setLockbox(actor, payload).pipe(configure("broken")))
            for (const denied of [other, reader, wrongBranch])
              yield* Effect.flip(setLockbox(denied, payload))
            yield* setLockbox(actor, payload)
            const row = db.query.viewingLockboxes.findFirst({ where: { listingId } })
            const first = yield* row
            assert.isOk(first)
            assert.notInclude(first.sealedCode, code)
            yield* setLockbox(actor, payload)
            assert.notEqual((yield* row)?.sealedCode, first.sealedCode)
            const v = yield* book(actor, {
              listingId,
              applicantPartyId: f.applicantPartyId,
              startAt: new Date(Date.now() + HOUR_MS).toISOString(),
              endAt: new Date(Date.now() + 2 * HOUR_MS).toISOString(),
              access: {
                occupantType: "vacant",
                accessMethod: "lockbox",
                viewingArrangements: "accompanied",
                keySetId: null,
                occupantNoticeRequiredHours: 24,
              },
            })
            const target = { viewingId: v.id }
            yield* Effect.flip(revealLockbox(actor, target))
            yield* confirmParty(actor, { ...target, action: "agent" })
            yield* confirmParty(actor, { ...target, action: "applicant" })
            for (const denied of [other, reader, wrongBranch])
              yield* Effect.flip(revealLockbox(denied, target))
            const reveal = revealLockbox(actor, target)
            assert.equal(Redacted.value(yield* reveal), code)
            yield* Effect.flip(reveal.pipe(configure(secret())))
            const url = yield* issueLink(actor, { ...target, role: "applicant" })
            const pub = yield* publicViewingGet(url.url?.split("/").at(-1) ?? "")
            const audit = yield* db
              .select()
              .from(auditEvents)
              .where(eq(auditEvents.organisationId, organisationId))
            const messages = yield* db
              .select()
              .from(outboundMessages)
              .where(eq(outboundMessages.organisationId, organisationId))
            assert.isTrue(messages.some((m) => m.relatedId === v.id && m.channel === "email"))
            const reads = audit.filter((a) => a.action === "viewing.lockbox_revealed")
            assert.lengthOf(reads, 1)
            assert.isTrue(reads[0]?.restricted)
            const responses = [
              pub,
              audit,
              messages,
              yield* desk(actor, {}),
              yield* getViewing(actor, target),
            ]
            assert.notInclude(JSON.stringify(responses), code)
            assert.notInclude(JSON.stringify(responses), "sealedCode")
            yield* setLockbox(actor, input(f.letting.id))
            const second = yield* db.query.viewingLockboxes.findFirst({
              where: { listingId: f.letting.id },
            })
            assert.isOk(second)
            yield* db
              .update(viewingLockboxes)
              .set({ sealedCode: second.sealedCode })
              .where(eq(viewingLockboxes.listingId, listingId))
            yield* Effect.flip(reveal)
            yield* setLockbox(actor, payload)
            yield* f.occupy
            yield* Effect.flip(reveal)
            yield* setLockbox(actor, { listingId, code: null }).pipe(configure(""))
            assert.isUndefined(yield* row)
          }).pipe(configure(secret())),
        ),
    )
  })
})
