import { assert, describe, layer } from "@effect/vitest"
import { Effect } from "effect"
import { BranchId, OrganisationId } from "@proply/contracts/appraisal"
import { Database } from "@proply/db"
import { Transaction } from "../platform"
import { hasDatabase, ServicesTest } from "../appraisal/services/test-fixtures"
import { verificationRecordManual } from "../appraisal/services/verifications"
import { scenario } from "./fixtures"
import { createSalesOfferFromViewing as convert } from "./intake"

describe.skipIf(!hasDatabase)("viewing handoff", () => {
  layer(ServicesTest, { excludeTestServices: true })("sales intake", (it) => {
    it.effect("serializes simultaneous conversion and rejects changed input", () =>
      scenario(({ actor, input }) =>
        Effect.gen(function* () {
          const db = yield* Database
          const [a, b] = yield* Effect.all([convert(actor, input), convert(actor, input)], {
            concurrency: 2,
          })
          assert.deepEqual(a, b)
          const e = yield* Effect.flip(
            convert(actor, { ...input, amountPence: input.amountPence + 1 }),
          )
          assert.isTrue(e["_tag"] === "SalesError" && e.code === "IDEMPOTENCY_CONFLICT")
          const rows = yield* db.query.salesOffers.findMany({
            where: { listingId: input.listingId },
          })
          assert.strictEqual(rows.length, 1)
          assert.strictEqual(rows[0]?.id, a.offerId)
          assert.strictEqual(
            (yield* db.query.outboxEvents.findMany({ where: { entityId: a.offerId } })).length,
            1,
          )
        }),
      ),
    )
    it.effect(
      "rejects wrong organisation, role, branch, property, party, listing kind and malformed money",
      () =>
        scenario(({ actor, input }) =>
          Effect.gen(function* () {
            for (const denied of [
              { ...actor, organisationId: OrganisationId.make("another") },
              { ...actor, branchIds: [] },
              { ...actor, role: "valuer" as const },
            ]) {
              assert.strictEqual((yield* Effect.flip(convert(denied, input)))["_tag"], "Forbidden")
            }
            const more = { ...actor, branchIds: [...actor.branchIds, BranchId.make("another")] }
            for (const change of [
              { branchId: "another" },
              { propertyId: "another" },
              { applicantPartyId: "another" },
              { amountPence: 0 },
              { currencyCode: "ZZZ" },
              { proposedCompletionDate: "2026-02-30" },
            ])
              yield* Effect.flip(convert(more, { ...input, ...change }))
            const db = yield* Database
            yield* db.$client`update listings set kind='letting' where id=${input.listingId}`
            assert.strictEqual((yield* Effect.flip(convert(actor, input)))["_tag"], "NotFound")
            assert.strictEqual(
              (yield* db.query.salesOffers.findMany({ where: { listingId: input.listingId } }))
                .length,
              0,
            )
          }),
        ),
    )
    it.effect("a failed buyer check does not revoke the vendor instruction", () =>
      scenario(({ actor, input, instructionId }) =>
        Effect.gen(function* () {
          const db = yield* Database
          yield* convert(actor, input)
          const check = yield* db.query.verifications.findFirst({
            where: { instructionId, use: "buyer_aml" },
          })
          assert.isDefined(check)
          yield* verificationRecordManual(actor, {
            verificationId: check.id,
            identity: "failed",
            sanctions: "confirmed_match",
            pepFlag: false,
            evidenceNote: "Test match",
          })
          const instruction = yield* db.query.instructions.findFirst({
            where: { id: instructionId },
          })
          assert.strictEqual(instruction?.status, "active")
        }),
      ),
    )
    it.effect(
      "outer transaction rollback removes the offer, verification, replay key and events",
      () =>
        scenario(({ actor, input }) =>
          Effect.gen(function* () {
            const tx = yield* Transaction
            const db = yield* Database
            yield* Effect.flip(
              tx.run(
                convert(actor, input).pipe(Effect.andThen(Effect.fail("viewing write failed"))),
              ),
            )
            const where = { organisationId: input.organisationId }
            assert.lengthOf(yield* db.query.salesOffers.findMany({ where }), 0)
            assert.lengthOf(yield* db.query.salesRequests.findMany({ where }), 0)
            assert.lengthOf(yield* db.query.verifications.findMany({ where }), 0)
            assert.lengthOf(yield* db.query.outboxEvents.findMany({ where }), 0)
            yield* convert(actor, input)
          }),
        ),
    )
  })
})
