import { assert, describe, layer } from "@effect/vitest"
import { Effect } from "effect"

import { Pence, Postcode } from "@proply/contracts/appraisal"
import { Database } from "@proply/db"

import { addLondonDays, londonDate, londonDayStart, reapproachDueOn } from "../domain"
import { TASK_TIMING } from "../config"
import { dashboardStats } from "./dashboard"
import {
  conflictOf,
  preconditionOf,
  hasDatabase,
  ServicesTest,
  slotFrom,
  type TestOrganisation,
  withOrganisation,
} from "./test-fixtures"
import {
  valuationAddLeg,
  valuationBook,
  valuationComplete,
  valuationConfirm,
  valuationConvertToInstructions,
  valuationList,
  valuationMarkLegLost,
  valuationRebook,
  valuationRecordNoShow,
  valuationUpdateLettingsLeg,
  valuationUpdateSalesLeg,
  type ValuationBookInput,
} from "./valuations"

const bookInput = (
  organisation: TestOrganisation,
  overrides: Partial<ValuationBookInput> = {},
): ValuationBookInput => ({
  branchId: organisation.branchId,
  brandId: organisation.brandId,
  propertyId: null,
  newProperty: {
    address: {
      line1: "12 Test Road",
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
      displayName: "Helen Owner",
      email: "Helen@Example.test",
      phone: "07700 900123",
      marketingConsent: false,
      sharePercent: 100,
      role: "owner",
    },
  ],
  valuationType: "sales",
  provisional: false,
  slot: slotFrom(48, organisation.valuerId),
  lettingsValuerUserId: null,
  leadSource: "phone",
  moveReason: null,
  desiredMoveTimeframe: null,
  acknowledgeDuplicates: false,
  ...overrides,
})

const otherAddress = (line1: string) => ({
  address: {
    line1,
    line2: null,
    town: "London",
    county: null,
    postcode: Postcode.make("E8 4RP"),
    uprn: null,
  },
  propertyType: null,
  bedrooms: null,
  tenure: "unknown" as const,
})

const otherOwner = (overrides: {
  readonly email: string | null
  readonly phone: string | null
}) => ({
  existingPartyId: null,
  kind: "person" as const,
  displayName: "Sam Other",
  marketingConsent: false,
  sharePercent: null,
  role: "owner" as const,
  ...overrides,
})

const openTasks = (valuationId: string) =>
  Effect.gen(function* () {
    const db = yield* Database
    return yield* db.query.tasks.findMany({ where: { valuationId } }).pipe(Effect.orDie)
  })

describe.skipIf(!hasDatabase)(
  "valuation services (Postgres; skipped when DATABASE_URL is unset)",
  () => {
    layer(ServicesTest, { excludeTestServices: true })("valuations", (it) => {
      it.effect(
        "books a valuation, normalises contacts, and rejects duplicates until acknowledged",
        () =>
          withOrganisation((organisation) =>
            Effect.gen(function* () {
              const { actor } = organisation
              const booked = yield* valuationBook(actor, bookInput(organisation))
              assert.match(booked.reference, /^VAL-\d{6}$/)
              assert.strictEqual(booked.appointmentStatus, "booked")
              assert.strictEqual(booked.overallOutcome, "open")
              assert.strictEqual(booked.salesLeg?.legStatus, "pending")
              assert.isNull(booked.lettingsLeg)
              assert.strictEqual(booked.appointments.length, 1)
              assert.strictEqual(booked.owners[0]?.email, "helen@example.test")
              assert.strictEqual(booked.owners[0]?.phone, "+447700900123")
              assert.strictEqual(booked.property.address.postcode, "N1 2HR")

              const sameEmail = yield* Effect.flip(
                valuationBook(
                  actor,
                  bookInput(organisation, {
                    newProperty: otherAddress("1 Elsewhere Street"),
                    owners: [otherOwner({ email: " HELEN@example.test ", phone: null })],
                  }),
                ),
              )
              assert.strictEqual(conflictOf(sameEmail)?.code, "DUPLICATE_PARTY")
              assert.strictEqual(conflictOf(sameEmail)?.existingId, booked.owners[0]?.id)

              const samePhone = yield* Effect.flip(
                valuationBook(
                  actor,
                  bookInput(organisation, {
                    newProperty: otherAddress("2 Elsewhere Street"),
                    owners: [otherOwner({ email: null, phone: "+44 7700-900123" })],
                  }),
                ),
              )
              assert.strictEqual(conflictOf(samePhone)?.code, "DUPLICATE_PARTY")

              const sameAddress = yield* Effect.flip(
                valuationBook(
                  actor,
                  bookInput(organisation, {
                    newProperty: {
                      ...otherAddress("12, test road"),
                      address: {
                        ...otherAddress("12, test road").address,
                        postcode: Postcode.make("n12hr"),
                      },
                    },
                    owners: [otherOwner({ email: "sam@example.test", phone: null })],
                  }),
                ),
              )
              assert.strictEqual(conflictOf(sameAddress)?.code, "DUPLICATE_PROPERTY")
              assert.strictEqual(conflictOf(sameAddress)?.existingId, booked.property.id)

              const acknowledged = yield* valuationBook(
                actor,
                bookInput(organisation, { acknowledgeDuplicates: true, provisional: true }),
              )
              assert.notStrictEqual(acknowledged.property.id, booked.property.id)
              assert.strictEqual(acknowledged.appointmentStatus, "provisional")

              const stale = yield* Effect.flip(
                valuationConfirm(actor, acknowledged.id, acknowledged.version + 5),
              )
              assert.strictEqual(conflictOf(stale)?.code, "VALUATION_VERSION_CONFLICT")
              const confirmed = yield* valuationConfirm(
                actor,
                acknowledged.id,
                acknowledged.version,
              )
              assert.strictEqual(confirmed.appointmentStatus, "booked")
              assert.strictEqual(confirmed.version, acknowledged.version + 1)

              const firstPage = yield* valuationList(actor, { maxResults: 1 })
              assert.strictEqual(firstPage.items.length, 1)
              assert.isNotNull(firstPage.nextCursor)
              const secondPage = yield* valuationList(actor, {
                maxResults: 1,
                ...(firstPage.nextCursor === null ? {} : { cursor: firstPage.nextCursor }),
              })
              assert.strictEqual(secondPage.items.length, 1)
              assert.isNull(secondPage.nextCursor)
              assert.notStrictEqual(secondPage.items[0]?.id, firstPage.items[0]?.id)
              const searched = yield* valuationList(actor, { search: "helen" })
              assert.strictEqual(searched.items.length, 2)

              const db = yield* Database
              const messages = yield* db.query.outboundMessages
                .findMany({ where: { organisationId: organisation.organisationId } })
                .pipe(Effect.orDie)
              assert.isTrue(
                messages.some((message) => message.template === "valuation_confirmation"),
              )
              assert.isTrue(messages.every((message) => message.status === "sent"))
            }),
          ),
      )

      it.effect("loops through no-shows, rebooks, and escalates after repeated misses", () =>
        withOrganisation((organisation) =>
          Effect.gen(function* () {
            const { actor } = organisation
            const future = yield* valuationBook(actor, bookInput(organisation))
            const tooEarly = yield* Effect.flip(
              valuationRecordNoShow(actor, future.id, future.version, "owner_no_show"),
            )
            assert.strictEqual(preconditionOf(tooEarly)?.code, "NO_SHOW_TOO_EARLY")

            const booked = yield* valuationBook(
              actor,
              bookInput(organisation, {
                acknowledgeDuplicates: true,
                slot: slotFrom(-2, organisation.valuerId),
              }),
            )
            const missed = yield* valuationRecordNoShow(
              actor,
              booked.id,
              booked.version,
              "owner_no_show",
            )
            assert.strictEqual(missed.appointmentStatus, "not_attended")
            assert.strictEqual(missed.noShowCount, 1)
            assert.strictEqual(missed.salesLeg?.legStatus, "pending")
            assert.strictEqual(missed.overallOutcome, "open")
            const afterFirst = yield* openTasks(booked.id)
            assert.isTrue(
              afterFirst.some((task) => task.kind === "rebook" && task.status === "open"),
            )

            const rebooked = yield* valuationRebook(
              actor,
              booked.id,
              missed.version,
              slotFrom(-1, organisation.valuerId),
            )
            assert.strictEqual(rebooked.appointmentStatus, "booked")
            assert.strictEqual(rebooked.appointments.length, 2)
            const afterRebook = yield* openTasks(booked.id)
            assert.isFalse(
              afterRebook.some((task) => task.kind === "rebook" && task.status === "open"),
            )

            const missedAgain = yield* valuationRecordNoShow(
              actor,
              booked.id,
              rebooked.version,
              "no_access",
            )
            assert.strictEqual(missedAgain.noShowCount, 2)
            const escalations = (yield* openTasks(booked.id)).filter(
              (task) => task.kind === "stale_valuation" && task.status === "open",
            )
            assert.strictEqual(escalations.length, 1)
            assert.isTrue(escalations[0]?.urgent)

            const third = yield* valuationRebook(
              actor,
              booked.id,
              missedAgain.version,
              slotFrom(-1, organisation.valuerId),
            )
            const agencyFault = yield* valuationRecordNoShow(
              actor,
              booked.id,
              third.version,
              "wrong_address_or_time",
            )
            assert.strictEqual(agencyFault.noShowCount, 2)
            assert.strictEqual(agencyFault.appointments.length, 3)
          }),
        ),
      )

      it.effect("adds a lettings leg mid-visit and recomputes yield from both legs", () =>
        withOrganisation((organisation) =>
          Effect.gen(function* () {
            const { actor } = organisation
            const booked = yield* valuationBook(actor, bookInput(organisation))
            const dual = yield* valuationAddLeg(actor, {
              valuationId: booked.id,
              expectedVersion: booked.version,
              leg: "lettings",
              valuerUserId: null,
            })
            assert.strictEqual(dual.valuationType, "sales_and_lettings")
            assert.strictEqual(dual.lettingsLeg?.legStatus, "pending")
            assert.strictEqual(dual.appointments.length, 1)

            const again = yield* Effect.flip(
              valuationAddLeg(actor, {
                valuationId: booked.id,
                expectedVersion: dual.version,
                leg: "lettings",
                valuerUserId: null,
              }),
            )
            assert.strictEqual(conflictOf(again)?.code, "LEG_ALREADY_EXISTS")

            const priced = yield* valuationUpdateSalesLeg(actor, {
              valuationId: booked.id,
              expectedVersion: dual.version,
              terms: { recommendedAmountPence: Pence.make(50_000_000) },
            })
            assert.strictEqual(priced.salesLeg?.legStatus, "completed")
            const rented = yield* valuationUpdateLettingsLeg(actor, {
              valuationId: booked.id,
              expectedVersion: priced.version,
              terms: { recommendedRentPence: Pence.make(200_000), rentFrequency: "monthly" },
            })
            assert.strictEqual(rented.lettingsLeg?.estimatedAnnualRentPence, 2_400_000)
            assert.strictEqual(rented.lettingsLeg?.estimatedGrossYieldBps, 480)

            const badFee = yield* Effect.flip(
              valuationUpdateLettingsLeg(actor, {
                valuationId: booked.id,
                expectedVersion: rented.version,
                terms: { managementFeeType: "percentage", managementFeeValue: 60 },
              }),
            )
            assert.deepStrictEqual(preconditionOf(badFee)?.details ?? [], [
              "terms.managementFeeValue",
            ])
          }),
        ),
      )

      it.effect("converts both legs into draft instructions with off-market listings", () =>
        withOrganisation((organisation) =>
          Effect.gen(function* () {
            const { actor } = organisation
            const booked = yield* valuationBook(
              actor,
              bookInput(organisation, { valuationType: "sales_and_lettings" }),
            )
            const completed = yield* valuationComplete(actor, booked.id, booked.version)
            const sales = yield* valuationUpdateSalesLeg(actor, {
              valuationId: booked.id,
              expectedVersion: completed.version,
              terms: {
                recommendedAmountPence: Pence.make(65_000_000),
                priceQualifier: "guide_price",
                agencyType: "sole",
                feeType: "percentage",
                feeValue: 1.2,
              },
            })
            const both = yield* valuationUpdateLettingsLeg(actor, {
              valuationId: booked.id,
              expectedVersion: sales.version,
              terms: {
                recommendedRentPence: Pence.make(250_000),
                proposedServiceLevel: "fully_managed",
              },
            })
            const converted = yield* valuationConvertToInstructions(actor, {
              valuationId: booked.id,
              expectedVersion: both.version,
              legs: ["sales", "lettings"],
            })
            assert.deepStrictEqual(
              converted.map((instruction) => [instruction.kind, instruction.status]),
              [
                ["sales", "draft"],
                ["lettings", "draft"],
              ],
            )
            assert.strictEqual(converted[0]?.salesTerms?.recommendedAmountPence, 65_000_000)
            assert.strictEqual(converted[1]?.lettingsTerms?.recommendedRentPence, 250_000)

            const db = yield* Database
            const listingRows = yield* db.query.listings
              .findMany({ where: { organisationId: organisation.organisationId } })
              .pipe(Effect.orDie)
            assert.strictEqual(listingRows.length, 2)
            assert.isTrue(listingRows.every((row) => row.status === "instructed" && !row.onMarket))
            const saleListing = listingRows.find((row) => row.kind === "sale")
            assert.strictEqual(saleListing?.pricePence, 65_000_000)

            const after = yield* valuationList(actor, {})
            const summary = after.items.find((item) => item.id === booked.id)
            assert.strictEqual(summary?.overallOutcome, "instructed_both")

            const repeat = yield* Effect.flip(
              valuationConvertToInstructions(actor, {
                valuationId: booked.id,
                expectedVersion: both.version + 1,
                legs: ["sales"],
              }),
            )
            assert.strictEqual(conflictOf(repeat)?.code, "LEG_ALREADY_INSTRUCTED")
            assert.strictEqual(conflictOf(repeat)?.existingId, converted[0]?.id)
          }),
        ),
      )

      it.effect("marks a leg lost, records the lock-in, and schedules the re-approach", () =>
        withOrganisation((organisation) =>
          Effect.gen(function* () {
            const { actor } = organisation
            const booked = yield* valuationBook(actor, bookInput(organisation))
            const lost = yield* valuationMarkLegLost(actor, {
              valuationId: booked.id,
              expectedVersion: booked.version,
              leg: "sales",
              lostReason: "chose_competitor",
              competitorAgency: "Rival Homes",
              competitorFigurePence: 70_000_000,
              competitorFeeType: "percentage",
              competitorFeeValue: 1,
              competitorContractLengthWeeks: 12,
              note: null,
            })
            const lockIn = addLondonDays(londonDate(new Date()), 84)
            assert.strictEqual(lost.salesLeg?.legStatus, "lost")
            assert.strictEqual(lost.salesLeg?.lostDetail?.competitorLockInEndsOn, lockIn)
            assert.strictEqual(lost.overallOutcome, "lost")

            const reapproach = (yield* openTasks(booked.id)).filter(
              (task) => task.kind === "reapproach",
            )
            assert.strictEqual(reapproach.length, 1)
            assert.strictEqual(
              reapproach[0]?.dueAt.getTime(),
              londonDayStart(reapproachDueOn(lockIn)).getTime() + TASK_TIMING.workdayStartMs,
            )
            assert.strictEqual(reapproach[0]?.legKind, "sales")

            const today = londonDate(new Date())
            const stats = yield* dashboardStats(actor, { from: today, to: today })
            assert.strictEqual(stats.valuationsBooked, 1)
            assert.deepStrictEqual(stats.lostToCompetitors, [{ agency: "Rival Homes", count: 1 }])
          }),
        ),
      )
    })
  },
)
