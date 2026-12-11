import { assert, describe, layer } from "@effect/vitest"
import { Effect } from "effect"
import { Database, eq, lettingsOffers, listings } from "@proply/db"
import { hasDatabase } from "../appraisal/services/test-fixtures"
import { ScenarioServices, setEpc, epcValidFor } from "../appraisal/services/test-scenarios"
import { Transaction } from "../platform"
import { withViewings } from "../viewing/fixtures"
import { createLettingsOfferFromViewing, type ViewedLetting } from "./offers"
import { today } from "./shared"

describe.skipIf(!hasDatabase)("Letting offers", () => {
  layer(ScenarioServices(), { excludeTestServices: true })("conversion", (test) => {
    test.effect(
      "serialises concurrent viewing offers and checks scope, advertised price and replay",
      () =>
        withViewings((f) =>
          Effect.gen(function* () {
            const db = yield* Database
            const tx = yield* Transaction
            const { organisationId, branchId, propertyId, actor, applicantPartyId } = f
            yield* setEpc(propertyId, { band: "C", currentRating: 74, expiresOn: epcValidFor(3) })
            yield* db
              .update(listings)
              .set({ status: "available", onMarket: true, pricePence: 120000 })
              .where(eq(listings.id, f.letting.id))
            const input: ViewedLetting = {
              organisationId,
              branchId,
              propertyId,
              applicantPartyId,
              listingId: f.letting.id,
              listingKind: "letting",
              viewingId: "vw_" + organisationId,
              desiredMoveInDate: yield* today,
              rentAmountPence: 100001n,
              termMonths: null,
              roomId: null,
              pets: false,
              smokers: false,
              conditions: null,
            }
            const send = (patch: Partial<ViewedLetting>) =>
              tx.run(createLettingsOfferFromViewing(actor, { ...input, ...patch }))
            yield* Effect.gen(function* () {
              yield* Effect.flip(send({ propertyId: "other" }))
              yield* Effect.flip(send({ rentAmountPence: 120001n }))
              yield* Effect.flip(createLettingsOfferFromViewing({ ...actor, branchIds: [] }, input))
              yield* Effect.flip(
                createLettingsOfferFromViewing({ ...actor, role: "property_manager" }, input),
              )
              yield* Effect.flip(
                createLettingsOfferFromViewing(
                  { ...actor, role: "negotiator", permissions: ["read:viewings"] },
                  input,
                ),
              )
              const [first, second] = yield* Effect.all([send({}), send({})], { concurrency: 2 })
              assert.deepEqual(first, second)
              yield* Effect.flip(send({ pets: true }))
              const rows = yield* db.query.lettingsOffers.findMany({ where: { organisationId } })
              assert.lengthOf(rows, 1)
              assert.equal(rows[0]?.id, first.offerId)
            }).pipe(
              Effect.ensuring(
                db
                  .delete(lettingsOffers)
                  .where(eq(lettingsOffers.organisationId, organisationId))
                  .pipe(Effect.orDie),
              ),
            )
          }),
        ),
    )
  })
})
