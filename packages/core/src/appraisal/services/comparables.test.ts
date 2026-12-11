import { assert, describe, layer } from "@effect/vitest"
import { Effect } from "effect"

import { MarketTransactionId, Pence, Postcode, PropertyId } from "@proply/contracts/appraisal"
import { Database, marketTransactions } from "@proply/db"

import { addLondonMonths, londonDate } from "../domain"
import {
  valuationListComparables,
  valuationSetComparables,
  valuationSuggestComparables,
} from "./comparables"
import { partySearch, propertyCorrectIntelligence, propertySearch } from "./properties"
import {
  hasDatabase,
  preconditionOf,
  ServicesTest,
  slotFrom,
  withOrganisation,
} from "./test-fixtures"
import { valuationBook } from "./valuations"
import { valuationGetPrep } from "./visits"

const monthsAgo = (months: number) => addLondonMonths(londonDate(new Date()), -months)

describe.skipIf(!hasDatabase)(
  "comparable services (Postgres; skipped when DATABASE_URL is unset)",
  () => {
    layer(ServicesTest, { excludeTestServices: true })("comparables", (it) => {
      it.effect("suggests nearby evidence and stores selections with provenance", () =>
        withOrganisation((organisation) =>
          Effect.gen(function* () {
            const { actor } = organisation
            const db = yield* Database
            const booked = yield* valuationBook(actor, {
              branchId: organisation.branchId,
              brandId: organisation.brandId,
              propertyId: null,
              newProperty: {
                address: {
                  line1: "9 Comparable Close",
                  line2: null,
                  town: "London",
                  county: null,
                  postcode: Postcode.make("N1 2HR"),
                  uprn: null,
                },
                propertyType: "terraced",
                bedrooms: 3,
                tenure: "freehold",
              },
              owners: [
                {
                  existingPartyId: null,
                  kind: "person",
                  displayName: "Chris Seller",
                  email: "chris@example.test",
                  phone: "020 7946 0111",
                  marketingConsent: false,
                  sharePercent: null,
                  role: "owner",
                },
              ],
              valuationType: "sales",
              provisional: false,
              slot: slotFrom(24, organisation.valuerId),
              lettingsValuerUserId: null,
              leadSource: "referral",
              moveReason: null,
              desiredMoveTimeframe: null,
              acknowledgeDuplicates: false,
            })

            const rows = [
              {
                suffix: "a",
                type: "terraced",
                bedrooms: 3,
                amount: 61_000_000,
                months: 2,
                lat: 51.5431,
                lng: -0.0925,
              },
              {
                suffix: "b",
                type: "terraced",
                bedrooms: 2,
                amount: 55_000_000,
                months: 4,
                lat: 51.544,
                lng: -0.093,
              },
              {
                suffix: "c",
                type: "flat",
                bedrooms: 3,
                amount: 48_000_000,
                months: 6,
                lat: 51.542,
                lng: -0.09,
              },
              {
                suffix: "d",
                type: "terraced",
                bedrooms: 3,
                amount: 99_000_000,
                months: 30,
                lat: 51.5431,
                lng: -0.0925,
              },
            ]
            yield* db
              .insert(marketTransactions)
              .values(
                rows.map((row) => ({
                  id: `mkt_${organisation.organisationId}_${row.suffix}`,
                  organisationId: organisation.organisationId,
                  source: row.suffix === "a" ? "agency_completed" : "manual",
                  sourceRecordId: `${organisation.organisationId}_${row.suffix}`,
                  kind: "sold",
                  address: `${row.suffix.toUpperCase()} Canonbury Road, London`,
                  postcode: "N1 2AB",
                  outwardCode: "N1",
                  latitude: row.lat,
                  longitude: row.lng,
                  propertyType: row.type,
                  bedrooms: row.bedrooms,
                  amountPence: row.amount,
                  transactedOn: monthsAgo(row.months),
                  attribution: row.suffix === "b" ? "Test attribution" : null,
                })),
              )
              .pipe(Effect.orDie)

            const suggested = yield* valuationSuggestComparables(actor, booked.id, "sales")
            assert.deepStrictEqual(
              suggested.map((candidate) => candidate.marketTransactionId),
              ["a", "b", "c"].map((suffix) => `mkt_${organisation.organisationId}_${suffix}`),
            )
            assert.isTrue(suggested.every((candidate) => candidate.distanceMetres === null))

            yield* propertyCorrectIntelligence(actor, {
              propertyId: PropertyId.make(booked.property.id),
              coordinates: { latitude: 51.5426, longitude: -0.0921 },
              councilTaxBand: "E",
            })

            const selected = yield* valuationSetComparables(actor, booked.id, "sales", [
              {
                marketTransactionId: MarketTransactionId.make(
                  `mkt_${organisation.organisationId}_b`,
                ),
                manual: null,
                adjustmentPence: 2_000_000,
                adjustmentReason: "Smaller garden",
              },
              {
                marketTransactionId: null,
                manual: {
                  kind: "sold",
                  address: "3 Manual Mews",
                  postcode: Postcode.make("N1 2HQ"),
                  propertyType: "terraced",
                  bedrooms: 3,
                  floorAreaSqFt: 1_100,
                  amountPence: Pence.make(60_000_000),
                  rentFrequency: null,
                  transactedOn: monthsAgo(1),
                },
                adjustmentPence: 0,
                adjustmentReason: null,
              },
            ])
            assert.strictEqual(selected.length, 2)
            const fromMarket = selected.find((item) => item.marketTransactionId !== null)
            assert.strictEqual(fromMarket?.source, "manual")
            assert.strictEqual(fromMarket?.attribution, "Test attribution")
            assert.strictEqual(fromMarket?.adjustmentPence, 2_000_000)
            assert.isNotNull(fromMarket?.distanceMetres)
            assert.strictEqual(
              selected.find((item) => item.marketTransactionId === null)?.source,
              "manual",
            )

            const wrongKind = yield* Effect.flip(
              valuationSetComparables(actor, booked.id, "sales", [
                {
                  marketTransactionId: null,
                  manual: {
                    kind: "let",
                    address: "Flat 1",
                    postcode: Postcode.make("N1 2HQ"),
                    propertyType: null,
                    bedrooms: null,
                    floorAreaSqFt: null,
                    amountPence: Pence.make(200_000),
                    rentFrequency: "monthly",
                    transactedOn: monthsAgo(1),
                  },
                  adjustmentPence: 0,
                  adjustmentReason: null,
                },
              ]),
            )
            assert.strictEqual(preconditionOf(wrongKind)?.code, "INVALID_TRANSITION")

            const listed = yield* valuationListComparables(actor, booked.id)
            assert.strictEqual(listed.length, 2)
            const again = yield* valuationSuggestComparables(actor, booked.id, "sales")
            const markedB = again.find((candidate) => candidate.marketTransactionId.endsWith("_b"))
            assert.isTrue(markedB?.alreadySelected)
            assert.isNotNull(markedB?.distanceMetres)

            const prep = yield* valuationGetPrep(actor, booked.id)
            assert.strictEqual(prep.valuation.id, booked.id)
            assert.strictEqual(prep.intelligence?.councilTaxBand?.value, "E")
            assert.isTrue(prep.intelligence?.coordinates?.manual)
            assert.strictEqual(prep.owners.length, 1)
            assert.strictEqual(prep.suggestedComparables.length, 3)

            const foundProperties = yield* propertySearch(actor, "n1 2h")
            assert.isTrue(foundProperties.some((property) => property.id === booked.property.id))
            const foundByPhone = yield* partySearch(actor, "+44 20 7946 0111")
            assert.strictEqual(foundByPhone[0]?.displayName, "Chris Seller")
          }),
        ),
      )
    })
  },
)
