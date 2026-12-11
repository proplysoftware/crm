import { assert, describe, layer } from "@effect/vitest"
import { Effect } from "effect"
import { OrganisationId, type StaffActor } from "@proply/contracts/appraisal"
import type { Action, Create, Intake } from "@proply/contracts/decants"
import { Database, eq, keySets, tenancies } from "@proply/db"
import { configureBilling } from "../accounting"
import { getArrearsCase, reviewTenancy } from "../arrears"
import { withBooks } from "../accounting/fixtures"
import { addLondonDays, londonDate } from "../appraisal/domain/dates"
import { hasDatabase } from "../appraisal/services/test-fixtures"
import { ScenarioServices } from "../appraisal/services/test-scenarios"
import { now } from "../platform"
import { keySetAvailable } from "../viewing"
import {
  hasDecantHold,
  createCase,
  execute,
  getCase,
  listCases,
  searchTenancies,
} from "@proply/core/decants"

const request = (tenancyId: string, changes: Partial<Intake> = {}): Create => ({
  idempotencyKey: "create",
  intake: {
    tenancyId,
    decantType: "PlannedTemporaryDecant",
    trigger: "major_works",
    hazard: "none",
    findings: "Kitchen renewal",
    childCount: 0,
    minBedroomsRequired: 1,
    schoolPostcode: null,
    maxCommuteMinutes: null,
    needs: [],
    systems: [],
    householdNotes: null,
    maintenanceIssueIds: [],
    complianceEventId: null,
    parentIncidentId: null,
    ...changes,
  },
})
const mutate = (actor: StaffActor, id: string) => (version: number, action: Action) =>
  execute(actor, {
    id,
    expectedVersion: version,
    idempotencyKey: `${action._tag}-${version}`,
    action,
  })
const partial = (start: string) =>
  ({
    _tag: "requestAuthorisation",
    rentTreatmentModel: "model_c_partial_abatement",
    rentAbatementBps: 2500,
    estimatedCostPence: 0n,
    displacementStartDate: start,
    funding: "landlord",
  }) as const
const approve = {
  _tag: "recordAuthorisation",
  approvedBudgetCapPence: 0n,
  approvalRef: "LL-1",
  insurerApproval: null,
} as const
const ready = {
  _tag: "completeInsituWorks",
  worksEvidence: "WO1",
  completionPhotos: "doc:1",
  completedIssueIds: [],
} as const
const pass = {
  _tag: "completeReturn",
  inspectionRef: "inspection-1",
  deepCleanEvidence: "photos",
  gasCertificate: null,
  electricalCertificate: null,
  alarmTest: null,
  asbestosClearance: null,
  dryOutCertificate: null,
  gas: null,
  electric: null,
  water: null,
  meterEvidence: null,
  keysReturned: null,
} as const
const opening = (actor: StaffActor, tenancyId: string, changes: Partial<Intake> = {}) =>
  Effect.gen(function* () {
    const { id } = yield* createCase(actor, request(tenancyId, changes))
    const act = mutate(actor, id)
    const today = londonDate(yield* now)
    yield* act(1, partial(addLondonDays(today, -28)))
    yield* act(2, approve)
    yield* act(3, ready)
    return { id, act }
  })
describe.skipIf(!hasDatabase)("decants with PostgreSQL", () => {
  layer(ScenarioServices(), { excludeTestServices: true })("case commands", (test) => {
    test.effect(
      "scopes intake, prevents duplicate cases, detects conflicting replays and protects marketing",
      () =>
        withBooks(({ actor, tenancyId, propertyId }) =>
          Effect.gen(function* () {
            const other = { ...actor, organisationId: OrganisationId.make("other") }
            const denied = { ...actor, branchIds: [] }
            assert.equal(
              (yield* Effect.flip(createCase(actor, request("missing")))).code,
              "NOT_FOUND",
            )
            assert.equal(
              (yield* Effect.flip(createCase(other, request(tenancyId)))).code,
              "NOT_FOUND",
            )
            assert.equal(
              (yield* Effect.flip(createCase(denied, request(tenancyId)))).code,
              "NOT_FOUND",
            )
            const input = request(tenancyId)
            const first = yield* createCase(actor, input)
            assert.deepEqual(yield* createCase(actor, input), first)
            assert.equal(
              (yield* Effect.flip(createCase(actor, request(tenancyId, { childCount: 2 })))).code,
              "IDEMPOTENCY_CONFLICT",
            )
            assert.equal(
              (yield* Effect.flip(createCase(actor, { ...input, idempotencyKey: "different" })))
                .code,
              "OPEN_CASE",
            )
            assert.equal((yield* Effect.flip(getCase(other, first.id))).code, "NOT_FOUND")
            assert.equal((yield* Effect.flip(getCase(denied, first.id))).code, "NOT_FOUND")
            assert.lengthOf((yield* listCases(other, {})).items, 0)
            assert.lengthOf(yield* searchTenancies(denied, ""), 0)
            assert.isTrue(yield* hasDecantHold(actor, propertyId))
            const act = mutate(actor, first.id)
            const action = {
              _tag: "cancelCase",
              reason: "Works cancelled",
              madeSafe: null,
              disengagement: null,
            } as const
            assert.equal((yield* Effect.flip(act(2, action))).code, "VERSION_CONFLICT")
            yield* act(1, action)
            assert.isFalse(yield* hasDecantHold(actor, propertyId))
            assert.equal((yield* Effect.flip(act(2, action))).code, "INVALID_TRANSITION")
          }),
        ),
    )
    test.effect(
      "pauses arrears through the actual decant handoff and retains the hold on return",
      () =>
        withBooks(({ actor, tenancyId, branchId, organisationId }) =>
          Effect.gen(function* () {
            const scope = { branchId, tenancyId }
            yield* configureBilling(actor, {
              ...scope,
              idempotencyKey: "configure",
              feeBps: 0,
              vatRegistered: false,
              autoBill: true,
            })
            const { id, act } = yield* opening(actor, tenancyId)
            const tenancy = { ...scope, organisationId }
            const caseId = yield* reviewTenancy(tenancy)
            const active = yield* getArrearsCase(actor, caseId)
            assert.include(active.summary.blockedBy, "decant_rent_abatement")
            assert.lengthOf(active.abatement, 1)
            assert.equal(active.abatement[0]?.decantId, id)
            assert.isNull(active.abatement[0]?.endDate)
            yield* act(4, pass)
            yield* act(4, pass)
            assert.equal(yield* reviewTenancy(tenancy), caseId)
            const ended = yield* getArrearsCase(actor, caseId)
            const { item } = yield* getCase(actor, id)
            assert.lengthOf(ended.abatement, 1)
            assert.deepEqual(ended.abatement[0], item.abatement)
            assert.isNotNull(ended.abatement[0]?.resumeAfter)
            assert.include(ended.summary.blockedBy, "decant_rent_abatement")
            assert.isEmpty(ended.deliveries)
          }),
        ),
    )
    test.effect(
      "posts a single exact partial credit and a pair of durable arrears messages with a grace date",
      () =>
        withBooks(({ actor, tenancyId, propertyId, organisationId }) =>
          Effect.gen(function* () {
            const { id, act } = yield* opening(actor, tenancyId)
            const receipt = yield* act(4, pass)
            assert.deepEqual(yield* act(4, pass), receipt)
            const { item } = yield* getCase(actor, id)
            assert.equal(item.creditPence, 25000n)
            assert.isTrue(item.arrearsHeld)
            assert.isNotNull(item.abatement?.resumeAfter)
            const db = yield* Database
            assert.lengthOf(
              yield* db.query.journalEntries.findMany({ where: { organisationId, sourceId: id } }),
              1,
            )
            assert.lengthOf(yield* db.query.decantHandoffs.findMany({ where: { caseId: id } }), 2)
            yield* act(5, {
              _tag: "startCostReconciliation",
              checkoutEvidence: null,
              utilityResolution: null,
            })
            yield* act(6, {
              _tag: "closeCase",
              ledgerConfirmation: "control",
              archiveRef: "archive",
              safeToMarket: true,
            })
            assert.isFalse(yield* hasDecantHold(actor, propertyId))
            assert.isEmpty((yield* getCase(actor, id)).allowed)
          }),
        ),
    )
    test.effect(
      "blocks unverified certificates, opens a real remedial issue and requires completion after a failed in-place check",
      () =>
        withBooks(({ actor, tenancyId }) =>
          Effect.gen(function* () {
            const { id, act } = yield* opening(actor, tenancyId, { systems: ["gas"] })
            assert.equal(
              (yield* Effect.flip(act(4, { ...pass, gasCertificate: "unverified" }))).code,
              "HABITABILITY_SIGNOFF_INCOMPLETE",
            )
            yield* act(4, {
              _tag: "failHabitabilitySignOff",
              reason: "Gas check failed",
              failureEvidence: "photo",
            })
            const { item } = yield* getCase(actor, id)
            assert.equal(item.status, "Authorised")
            assert.isTrue(item.arrearsHeld)
            assert.lengthOf(item.intake.maintenanceIssueIds, 1)
            assert.equal(
              (yield* Effect.flip(
                act(5, { ...ready, completedIssueIds: item.intake.maintenanceIssueIds }),
              )).code,
              "HABITABILITY_SIGNOFF_INCOMPLETE",
            )
          }),
        ),
    )
    test.effect(
      "a let-only mandate cannot be bypassed and active hazards cannot be cancelled",
      () =>
        withBooks(({ actor, tenancyId }) =>
          Effect.gen(function* () {
            const db = yield* Database
            yield* db
              .update(tenancies)
              .set({ serviceLevel: "let_only" })
              .where(eq(tenancies.id, tenancyId))
            const { id } = yield* createCase(actor, request(tenancyId, { hazard: "statutory" }))
            const act = mutate(actor, id)
            assert.equal(
              (yield* Effect.flip(act(1, partial("2026-01-01")))).code,
              "INVALID_TRANSITION",
            )
            assert.equal(
              (yield* Effect.flip(
                act(1, {
                  _tag: "cancelCase",
                  reason: "Cancel",
                  madeSafe: null,
                  disengagement: null,
                }),
              )).code,
              "EVIDENCE_REQUIRED",
            )
          }),
        ),
    )
    test.effect(
      "validates the full stay cost and uses actual office float and key custody exactly once",
      () =>
        withBooks(({ actor, tenancyId, branchId, propertyId, organisationId, owner }) =>
          Effect.gen(function* () {
            const db = yield* Database
            const today = londonDate(yield* now)
            const checkoutDate = addLondonDays(today, 3)
            const { id } = yield* createCase(
              actor,
              request(tenancyId, {
                decantType: "EmergencyTemporaryDecant",
                trigger: "fire",
                needs: ["step_free"],
              }),
            )
            const act = mutate(actor, id)
            const auth = {
              _tag: "authoriseEmergencyOverride",
              funding: "agency",
              rentTreatmentModel: "model_b_rent_continues_funded",
              rentAbatementBps: 0,
              estimatedCostPence: 60000n,
              displacementStartDate: today,
              emergencyOverrideReason: "Urgent displacement",
            } as const
            assert.equal(
              (yield* Effect.flip(mutate({ ...actor, role: "negotiator" }, id)(1, auth))).code,
              "ACCESS_DENIED",
            )
            assert.equal(
              (yield* Effect.flip(act(1, { ...auth, estimatedCostPence: 100001n }))).code,
              "CAP_EXCEEDED",
            )
            yield* act(1, auth)
            yield* act(2, { _tag: "startSourcing" })
            const offer = {
              _tag: "recordSuitabilityOffer",
              unit: "House",
              checkInDate: today,
              checkoutDate,
              nightlyRatePence: 21000n,
              capacity: 2,
              bedrooms: 1,
              provisions: ["step_free"],
              schoolMinutes: null,
              schoolTransportFunded: false,
              boardingFunded: false,
              subsistenceFunded: false,
              evidence: "details",
              response: "accepted",
              refusalReason: null,
            } as const
            assert.equal(
              (yield* Effect.flip(act(3, { ...offer, provisions: [] }))).code,
              "EVIDENCE_REQUIRED",
            )
            yield* act(3, offer)
            const keySetId = "key_" + tenancyId
            const scope = { propertyId, branchId, keySetId, blockId: null }
            yield* db
              .insert(keySets)
              .values({ id: keySetId, organisationId, branchId, propertyId, tag: keySetId })
            const place = {
              _tag: "confirmPlacement",
              keySetId,
              holderPartyId: owner,
              bookingRef: "booking",
              gas: null,
              electric: 1000,
              water: null,
              meterEvidence: "meters",
              isolation: "drained",
              selfCheckoutDate: null,
              agreementRef: null,
              interimConsent: "SMS",
            } as const
            assert.equal((yield* Effect.flip(act(4, place))).code, "CAP_EXCEEDED")
            assert.isTrue(yield* keySetAvailable(actor, scope))
            yield* act(4, { ...offer, nightlyRatePence: 18000n })
            yield* act(5, place)
            yield* act(5, place)
            const { item } = yield* getCase(actor, id)
            assert.equal(item.floatPence, 54000n)
            assert.equal(item.postings[0]?.request.lines[1]?.bank, "office_account")
            assert.isFalse(yield* keySetAvailable(actor, scope))
            yield* act(6, { _tag: "returnKeys", lost: true, reason: "Missing" })
            assert.isFalse(yield* keySetAvailable(actor, scope))
          }),
        ),
    )
  })
})
