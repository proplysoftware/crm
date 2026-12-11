import { assert, describe, layer } from "@effect/vitest"
import { Effect, Result } from "effect"
import { Pence, OrganisationId } from "@proply/contracts/appraisal"
import { Database, eq, listings } from "@proply/db"
import { hasDatabase } from "../appraisal/services/test-fixtures"
import { ScenarioServices, materialInfoFor } from "../appraisal/services/test-scenarios"
import { listingUpdateMaterialInfo } from "../appraisal/services/listings"
import { HOUR_MS } from "../units"
import { book, convertEnquiry, recordEnquiry } from "./booking"
import { listDemand, listingSummary } from "./queries"
import { withViewings } from "./fixtures"

const time = (hours: number) => new Date(Date.now() + hours * HOUR_MS).toISOString()
const applicant = { displayName: "New applicant", email: "new@example.test" }
const slot = { startAt: time(8), endAt: time(9), provisional: true }
describe.skipIf(!hasDatabase)("listing demand", () => {
  layer(ScenarioServices(), { excludeTestServices: true })(
    "enquiries and price changes",
    (test) => {
      test.effect(
        "links portal demand once under concurrent conversion and rejects substituted identities",
        () =>
          withViewings((f) =>
            Effect.gen(function* () {
              const { actor } = f,
                listingId = f.sale.id
              const input = {
                applicant,
                source: "portal",
                reference: "external",
                listingId,
                qualification: { kind: "buying", maxPricePence: 45000000 },
              } as const
              const { enquiryId } = yield* recordEnquiry(actor, input)
              const target = { ...slot, enquiryId }
              yield* Effect.flip(recordEnquiry(actor, input))
              const lead = (yield* listDemand(actor, { listingId }))[0]
              assert.equal(lead?.id, enquiryId)
              assert.equal((yield* listingSummary(actor, { listingId })).portalEnquiries, 1)
              yield* Effect.flip(book(actor, { ...target, listingId: f.letting.id }))
              yield* Effect.flip(book(actor, { ...target, listingId, applicantPartyId: f.tenant }))
              yield* Effect.flip(
                convertEnquiry({ ...actor, organisationId: OrganisationId.make("other") }, target),
              )
              yield* Effect.flip(convertEnquiry({ ...actor, branchIds: [] }, target))
              const convert = Effect.result(convertEnquiry(actor, target))
              const results = yield* Effect.all([convert, convert], { concurrency: 2 })
              const success = results.filter(Result.isSuccess)
              assert.lengthOf(success, 1)
              assert.equal(success[0]?.success.applicantPartyId, lead?.applicantPartyId)
              assert.equal(success[0]?.success.requirementId, lead?.requirementId)
              assert.equal(success[0]?.success.source, "portal")
              assert.isEmpty(yield* listDemand(actor, { listingId }))
              assert.equal((yield* listingSummary(actor, { listingId })).portalEnquiries, 1)
            }),
          ),
      )
      test.effect(
        "surfaces newly affordable matches once and preserves property price history",
        () =>
          withViewings((f) =>
            Effect.gen(function* () {
              const db = yield* Database,
                { actor } = f,
                listingId = f.sale.id
              const before = materialInfoFor("sales")
              yield* db
                .update(listings)
                .set({ materialInfo: before, pricePence: before.priceOrRentPence })
                .where(eq(listings.id, listingId))
              yield* recordEnquiry(actor, {
                listingId,
                source: "enquiry",
                applicant,
                qualification: { kind: "buying", maxPricePence: 44000000 },
              })
              const price = (amount: number) =>
                listingUpdateMaterialInfo(actor, {
                  listingId,
                  materialInfo: { ...before, priceOrRentPence: Pence.make(amount) },
                })
              const matches = listDemand(actor, { listingId }).pipe(
                Effect.map((items) => items.filter((i) => i.source === "match")),
              )
              assert.isEmpty(yield* matches)
              yield* price(43500000)
              yield* price(43500000)
              const result = yield* matches
              assert.lengthOf(result, 1)
              assert.lengthOf(
                yield* db.query.propertyChangeLog.findMany({
                  where: { listingId, field: "material_info.priceOrRentPence" },
                }),
                1,
              )
              assert.isEmpty(yield* listDemand(actor, { listingId: f.letting.id }))
              yield* price(46000000)
              assert.isEmpty(yield* matches)
              yield* price(43000000)
              assert.lengthOf(yield* matches, 1)
              const match = result[0]
              if (!match) return yield* Effect.die("No match")
              yield* Effect.flip(
                book(actor, { ...slot, listingId, applicantPartyId: f.tenant, matchId: match.id }),
              )
              yield* book(actor, {
                ...slot,
                listingId,
                applicantPartyId: match.applicantPartyId,
                matchId: match.id,
              })
              assert.isEmpty(yield* matches)
            }),
          ),
      )
    },
  )
})
