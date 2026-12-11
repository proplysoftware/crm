import { assert, describe, layer } from "@effect/vitest"
import { Effect } from "effect"

import {
  Forbidden,
  type InstructionId,
  IsoDateTime,
  ListingId,
  Pence,
  PreconditionFailed,
  PropertyId,
  type StaffActor,
} from "@proply/contracts/appraisal"
import { Database } from "@proply/db"

import { addLondonDays, londonDate } from "../domain"
import { complianceDecide, complianceListHolds, complianceReportSuspicion } from "./compliance"
import {
  instructionEvaluateGates,
  instructionGet,
  instructionRecordFinanceSetup,
  instructionRecordOwnershipVerified,
  instructionRecordSigned,
  instructionRevoke,
} from "./instructions"
import { listingGet, listingSetMarketState } from "./listings"
import { propertyRecordEpcStatus } from "./properties"
import { hasDatabase, type TestOrganisation } from "./test-fixtures"
import {
  epcValidFor,
  instruct,
  prepareListing,
  pricedValuation,
  ScenarioServices,
  setEpc,
  staffActor,
  withScenarioOrganisation,
} from "./test-scenarios"
import { verificationList, verificationRecordManual } from "./verifications"

const DAY = 24 * 60 * 60 * 1000

const isoAgo = (ms: number) => IsoDateTime.make(new Date(Date.now() - ms).toISOString())

const failure = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.flip(effect).pipe(
    Effect.map((error) => (error instanceof PreconditionFailed ? error : null)),
  )

const sign = (
  actor: StaffActor,
  instructionId: InstructionId,
  options: {
    readonly channel?: "on_premises" | "off_premises" | "distance"
    readonly signedAt?: IsoDateTime
    readonly waiver?: boolean
  } = {},
) =>
  instructionRecordSigned(actor, {
    instructionId,
    signingChannel: options.channel ?? "on_premises",
    ownerIsConsumer: true,
    signedAt: options.signedAt ?? isoAgo(0),
    earlyStartWaiver: options.waiver ?? false,
    evidenceNote: "Signed copy scanned to the file.",
  })

const passOwnerChecks = (actor: StaffActor, instructionId: InstructionId) =>
  Effect.gen(function* () {
    const checks = yield* verificationList(actor, instructionId)
    for (const check of checks) {
      if (check.status !== "pending") continue
      yield* verificationRecordManual(actor, {
        verificationId: check.id,
        identity: "passed",
        sanctions: "clear",
        pepFlag: false,
        evidenceNote: "Passport and utility bill checked in branch.",
      })
    }
    yield* instructionRecordOwnershipVerified(actor, {
      instructionId,
      evidenceNote: "Title register matches the owner.",
    })
  })

const listingIdFor = (actor: StaffActor, instructionId: InstructionId) =>
  Effect.map(listingGet(actor, instructionId), (listing) => ListingId.make(listing.id))

const readySalesInstruction = (organisation: TestOrganisation) =>
  Effect.gen(function* () {
    const actor = organisation.actor
    const priced = yield* pricedValuation(organisation)
    const created = yield* instruct(organisation, priced, ["sales"])
    if (created.sales === null) return yield* Effect.die("No sales instruction")
    const instructionId = created.sales
    yield* setEpc(priced.propertyId, { band: "C", currentRating: 72, expiresOn: epcValidFor(5) })
    yield* prepareListing(organisation, instructionId, "sales", priced.propertyId)
    yield* sign(actor, instructionId)
    yield* passOwnerChecks(actor, instructionId)
    return { instructionId, listingId: yield* listingIdFor(actor, instructionId) }
  })

describe.skipIf(!hasDatabase)(
  "instruction services (Postgres; skipped when DATABASE_URL is unset)",
  () => {
    layer(ScenarioServices(), { excludeTestServices: true })("instructions", (it) => {
      it.effect("lists every failing gate at once, and blocks EPC band F only for lettings", () =>
        withScenarioOrganisation((organisation) =>
          Effect.gen(function* () {
            const actor = organisation.actor
            const priced = yield* pricedValuation(organisation, {
              valuationType: "sales_and_lettings",
            })
            const created = yield* instruct(organisation, priced, ["sales", "lettings"])
            if (created.sales === null || created.lettings === null) {
              return yield* Effect.die("Expected both instructions")
            }
            const salesId = created.sales
            const lettingsId = created.lettings

            const fresh = yield* instructionEvaluateGates(actor, lettingsId)
            const freshCodes = fresh.failed.map((gate) => gate.code)
            assert.deepStrictEqual(freshCodes, [
              "INSTRUCTION_NOT_SIGNED",
              "AML_INCOMPLETE_OWNERS",
              "OWNERSHIP_UNVERIFIED",
              "LETTINGS_FINANCE_SETUP_INCOMPLETE",
              "MATERIAL_INFO_PART_A_INCOMPLETE",
              "EPC_MISSING_OR_EXPIRED",
              "PRIMARY_PHOTO_MISSING",
            ])
            const lettingsListing = yield* listingIdFor(actor, lettingsId)
            const blocked = yield* failure(
              listingSetMarketState(actor, {
                listingId: lettingsListing,
                target: "public",
                marketFrom: null,
                marketTo: null,
                reason: null,
              }),
            )
            assert.strictEqual(blocked?.code, "LAUNCH_GATES_FAILED")
            assert.deepStrictEqual(blocked?.gates, freshCodes)

            yield* setEpc(priced.propertyId, {
              band: "F",
              currentRating: 30,
              expiresOn: epcValidFor(5),
            })
            yield* prepareListing(organisation, salesId, "sales", priced.propertyId)
            yield* prepareListing(organisation, lettingsId, "lettings", priced.propertyId)
            yield* sign(actor, salesId)
            yield* passOwnerChecks(actor, salesId)
            const lettingsSigned = yield* sign(actor, lettingsId)
            assert.strictEqual(lettingsSigned.status, "owner_checks")
            const reusedChecks = yield* verificationList(actor, lettingsId)
            assert.strictEqual(reusedChecks.length, 0)
            yield* instructionRecordOwnershipVerified(actor, {
              instructionId: lettingsId,
              evidenceNote: "Title register matches the owner.",
            })
            const financed = yield* instructionRecordFinanceSetup(actor, {
              instructionId: lettingsId,
              bankAccountVerified: true,
              nrlStatus: "uk_resident",
              landlordWalPence: Pence.make(50_000),
              minimumBalancePence: Pence.make(20_000),
            })
            assert.strictEqual(financed.status, "pre_marketing")
            assert.isNotNull(financed.ownerComplianceClearedAt)

            const salesGates = yield* instructionEvaluateGates(actor, salesId)
            assert.isTrue(salesGates.passed)
            const lettingsGates = yield* instructionEvaluateGates(actor, lettingsId)
            assert.deepStrictEqual(
              lettingsGates.failed.map((gate) => gate.code),
              ["MEES_BELOW_MINIMUM_BAND_E"],
            )

            const salesListing = yield* listingIdFor(actor, salesId)
            const live = yield* listingSetMarketState(actor, {
              listingId: salesListing,
              target: "public",
              marketFrom: null,
              marketTo: null,
              reason: null,
            })
            assert.strictEqual(live.status, "available")
            assert.isTrue(live.onMarket)
            assert.isTrue(live.effectivelyOnMarket)
            const meesBlocked = yield* failure(
              listingSetMarketState(actor, {
                listingId: lettingsListing,
                target: "public",
                marketFrom: null,
                marketTo: null,
                reason: null,
              }),
            )
            assert.deepStrictEqual(meesBlocked?.gates, ["MEES_BELOW_MINIMUM_BAND_E"])
            const salesInstruction = yield* instructionGet(actor, salesId)
            assert.strictEqual(salesInstruction.status, "active")
            assert.strictEqual(salesInstruction.propertyAddress.postcode, "N1 2HR")
            assert.deepStrictEqual(
              salesInstruction.owners.map((owner) => owner.displayName),
              ["Olive Owner"],
            )
          }),
        ),
      )

      it.effect(
        "launches a sale on a recently commissioned EPC and a band F letting with an exemption",
        () =>
          withScenarioOrganisation((organisation) =>
            Effect.gen(function* () {
              const db = yield* Database
              const actor = organisation.actor
              const priced = yield* pricedValuation(organisation, {
                valuationType: "sales_and_lettings",
              })
              const created = yield* instruct(organisation, priced, ["sales", "lettings"])
              if (created.sales === null || created.lettings === null) {
                return yield* Effect.die("Expected both instructions")
              }
              const salesId = created.sales
              const lettingsId = created.lettings
              const propertyId = PropertyId.make(priced.propertyId)
              const today = londonDate(new Date())
              const codes = (instructionId: InstructionId) =>
                Effect.map(instructionEvaluateGates(actor, instructionId), (result) =>
                  result.failed.map((gate) => gate.code),
                )
              const goPublic = (instructionId: InstructionId) =>
                Effect.flatMap(listingIdFor(actor, instructionId), (listingId) =>
                  listingSetMarketState(actor, {
                    listingId,
                    target: "public",
                    marketFrom: null,
                    marketTo: null,
                    reason: null,
                  }),
                )

              yield* prepareListing(organisation, salesId, "sales", priced.propertyId)
              yield* prepareListing(organisation, lettingsId, "lettings", priced.propertyId)
              yield* sign(actor, salesId)
              yield* passOwnerChecks(actor, salesId)
              yield* sign(actor, lettingsId)
              yield* instructionRecordOwnershipVerified(actor, {
                instructionId: lettingsId,
                evidenceNote: "Title register matches the owner.",
              })
              yield* instructionRecordFinanceSetup(actor, {
                instructionId: lettingsId,
                bankAccountVerified: true,
                nrlStatus: "uk_resident",
                landlordWalPence: Pence.make(50_000),
                minimumBalancePence: Pence.make(20_000),
              })
              assert.deepStrictEqual(yield* codes(salesId), ["EPC_MISSING_OR_EXPIRED"])

              const future = yield* failure(
                propertyRecordEpcStatus(actor, {
                  propertyId,
                  epcCommissionedAt: isoAgo(-DAY),
                  meesExemption: null,
                }),
              )
              assert.strictEqual(future?.code, "INVALID_TRANSITION")

              yield* propertyRecordEpcStatus(actor, {
                propertyId,
                epcCommissionedAt: isoAgo(8 * DAY),
                meesExemption: null,
              })
              assert.deepStrictEqual(yield* codes(salesId), ["EPC_MISSING_OR_EXPIRED"])

              const commissionedAt = isoAgo(2 * DAY)
              yield* propertyRecordEpcStatus(actor, {
                propertyId,
                epcCommissionedAt: commissionedAt,
                meesExemption: null,
              })
              assert.deepStrictEqual(yield* codes(salesId), [])
              assert.deepStrictEqual(yield* codes(lettingsId), ["EPC_MISSING_OR_EXPIRED"])
              const sale = yield* goPublic(salesId)
              assert.strictEqual(sale.status, "available")
              assert.isTrue(sale.onMarket)

              yield* setEpc(priced.propertyId, {
                band: "F",
                currentRating: 30,
                expiresOn: epcValidFor(5),
              })
              assert.deepStrictEqual(yield* codes(lettingsId), ["MEES_BELOW_MINIMUM_BAND_E"])

              yield* propertyRecordEpcStatus(actor, {
                propertyId,
                epcCommissionedAt: commissionedAt,
                meesExemption: {
                  registerRef: "PRSE-2020-0001",
                  exemptionType: "high_cost",
                  registeredOn: addLondonDays(today, -5 * 365),
                  expiresOn: today,
                },
              })
              assert.deepStrictEqual(yield* codes(lettingsId), ["MEES_BELOW_MINIMUM_BAND_E"])

              const exemption = {
                registerRef: "PRSE-2026-0042",
                exemptionType: "all_improvements_made",
                registeredOn: addLondonDays(today, -30),
                expiresOn: addLondonDays(today, 5 * 365),
              } as const
              yield* propertyRecordEpcStatus(actor, {
                propertyId,
                epcCommissionedAt: commissionedAt,
                meesExemption: exemption,
              })
              assert.deepStrictEqual(yield* codes(lettingsId), [])
              const letting = yield* goPublic(lettingsId)
              assert.strictEqual(letting.status, "available")
              assert.isTrue(letting.onMarket)

              const lettingsInstruction = yield* instructionGet(actor, lettingsId)
              assert.deepStrictEqual(lettingsInstruction.meesExemption, exemption)
              assert.strictEqual(lettingsInstruction.epcCommissionedAt, commissionedAt)
              const audits = yield* db.query.auditEvents
                .findMany({
                  where: {
                    organisationId: organisation.organisationId,
                    action: "property.epc_status_recorded",
                  },
                })
                .pipe(Effect.orDie)
              assert.strictEqual(audits.length, 4)
              const events = yield* db.query.outboxEvents
                .findMany({
                  where: {
                    organisationId: organisation.organisationId,
                    topic: "property.epc_status.recorded",
                  },
                })
                .pipe(Effect.orDie)
              assert.strictEqual(events.length, 4)
            }),
          ),
      )

      it.effect("holds a public launch during cooling-off unless the owner waived it", () =>
        withScenarioOrganisation((organisation) =>
          Effect.gen(function* () {
            const actor = organisation.actor
            const create = Effect.gen(function* () {
              const priced = yield* pricedValuation(organisation)
              const created = yield* instruct(organisation, priced, ["sales"])
              if (created.sales === null) return yield* Effect.die("No sales instruction")
              return created.sales
            })
            const codes = (instructionId: InstructionId) =>
              Effect.map(instructionEvaluateGates(actor, instructionId), (result) =>
                result.failed.map((gate) => gate.code),
              )

            const noWaiver = yield* create
            const signed = yield* sign(actor, noWaiver, { channel: "off_premises" })
            assert.isNotNull(signed.coolingOffEndsAt)
            assert.isNull(signed.earlyStartWaiverSignedAt)
            assert.include(yield* codes(noWaiver), "COOLING_OFF_HOLD_ACTIVE")

            const waived = yield* create
            const waivedSigned = yield* sign(actor, waived, { channel: "distance", waiver: true })
            assert.isNotNull(waivedSigned.coolingOffEndsAt)
            assert.isNotNull(waivedSigned.earlyStartWaiverSignedAt)
            assert.notInclude(yield* codes(waived), "COOLING_OFF_HOLD_ACTIVE")

            const lapsed = yield* create
            yield* sign(actor, lapsed, { channel: "off_premises", signedAt: isoAgo(20 * DAY) })
            assert.notInclude(yield* codes(lapsed), "COOLING_OFF_HOLD_ACTIVE")

            const inBranch = yield* create
            const branchSigned = yield* sign(actor, inBranch, { channel: "on_premises" })
            assert.isNull(branchSigned.coolingOffEndsAt)

            const cancelled = yield* instructionRevoke(actor, {
              instructionId: noWaiver,
              reason: "cooling_off_cancellation",
              note: "Owner cancelled within the cooling-off period.",
            })
            assert.strictEqual(cancelled.status, "revoked")
            assert.strictEqual(cancelled.revocationReason, "cooling_off_cancellation")
            const closedListing = yield* listingGet(actor, noWaiver)
            assert.strictEqual(closedListing.status, "withdrawn")
            assert.isFalse(closedListing.onMarket)

            const tooLate = yield* failure(
              instructionRevoke(actor, {
                instructionId: lapsed,
                reason: "cooling_off_cancellation",
                note: "Too late.",
              }),
            )
            assert.strictEqual(tooLate?.code, "INVALID_TRANSITION")
          }),
        ),
      )

      it.effect("blocks market changes while a compliance hold is active", () =>
        withScenarioOrganisation((organisation) =>
          Effect.gen(function* () {
            const db = yield* Database
            const actor = organisation.actor
            const officer = yield* staffActor(organisation, "mlro", "manager", [
              "nominated_officer",
            ])
            const { instructionId, listingId } = yield* readySalesInstruction(organisation)
            const discreet = yield* listingSetMarketState(actor, {
              listingId,
              target: "discreet",
              marketFrom: null,
              marketTo: null,
              reason: null,
            })
            assert.strictEqual(discreet.status, "instructed")
            assert.strictEqual((yield* instructionGet(actor, instructionId)).status, "active")

            const reported = yield* complianceReportSuspicion(actor, {
              instructionId,
              reportText: "Owner asked to pay the fee in cash from a third party.",
            })
            assert.isTrue(reported.reported)
            assert.isTrue((yield* instructionGet(actor, instructionId)).complianceHoldActive)

            const publicBlocked = yield* failure(
              listingSetMarketState(actor, {
                listingId,
                target: "public",
                marketFrom: null,
                marketTo: null,
                reason: null,
              }),
            )
            assert.strictEqual(publicBlocked?.code, "LAUNCH_GATES_FAILED")
            assert.deepStrictEqual(publicBlocked?.gates, ["COMPLIANCE_HOLD_ACTIVE"])
            assert.notInclude(publicBlocked?.message ?? "", "cash")
            const suspendBlocked = yield* failure(
              listingSetMarketState(actor, {
                listingId,
                target: "suspended",
                marketFrom: null,
                marketTo: null,
                reason: "Owner asked to pause.",
              }),
            )
            assert.strictEqual(suspendBlocked?.code, "COMPLIANCE_HOLD_ACTIVE")

            const forbidden = yield* Effect.flip(complianceListHolds(actor, undefined))
            assert.instanceOf(forbidden, Forbidden)
            const holds = yield* complianceListHolds(officer, "active")
            assert.strictEqual(holds.length, 1)
            const restrictedEvents = yield* db.query.outboxEvents
              .findMany({
                where: { organisationId: organisation.organisationId, audience: "restricted" },
              })
              .pipe(Effect.orDie)
            assert.includeMembers(
              restrictedEvents.map((event) => event.topic),
              ["compliance.hold_placed", "compliance.internal_report_made"],
            )
            const branchEvents = yield* db.query.outboxEvents
              .findMany({
                where: { organisationId: organisation.organisationId, audience: "branch" },
              })
              .pipe(Effect.orDie)
            assert.isFalse(branchEvents.some((event) => event.topic.startsWith("compliance.")))

            const hold = holds[0]
            if (hold === undefined) return yield* Effect.die("Expected a hold")
            const released = yield* complianceDecide(officer, {
              holdId: hold.id,
              decision: "no_grounds",
              note: "Third-party payment explained by a documented gift.",
            })
            assert.strictEqual(released.status, "released")

            const live = yield* listingSetMarketState(actor, {
              listingId,
              target: "public",
              marketFrom: null,
              marketTo: null,
              reason: null,
            })
            assert.strictEqual(live.status, "available")
            const changes = yield* db.query.propertyChangeLog
              .findMany({ where: { listingId } })
              .pipe(Effect.orDie)
            assert.isTrue(
              changes.some(
                (change) => change.field === "status" && change.newValue === "available",
              ),
            )
          }),
        ),
      )
    })
  },
)
