import { assert, describe, layer } from "@effect/vitest"
import { Effect, Layer } from "effect"
import { TestClock } from "effect/testing"
import { templates } from "../compliance/config"
import type { CycleData } from "@proply/contracts/compliance"
import { OrganisationId, type StaffActor } from "@proply/contracts/appraisal"
import type { Action, Create, Intake } from "@proply/contracts/decants"
import {
  Database,
  complianceDefinitions,
  complianceProgrammes,
  complianceEvents,
  complianceDocuments,
  complianceDeliveries,
  eq,
  keySets,
  tenancies,
  decantHandoffs,
  workflowRequests,
  parties,
  user,
  tenancyParties,
  listings,
} from "@proply/db"
import { recordReceipt, configureBilling, createCharge, listTenancyInvoices } from "../accounting"
import { checkDecant, deliverHandoff } from "./jobs"
import { getArrearsCase, listArrears, reviewTenancy } from "../arrears"
import { Storage } from "@proply/storage"
import { OutboundMessaging } from "../integrations"
import { openSigning, decideSigning, pendingAccountingRequests } from "../accounting"
import { processEnvelope } from "../accounting/signing-jobs"
import { inviteSigners, prepareDocument } from "./documents"
import { RentReviewBillingLive } from "../rent-increases"
import { LifecycleDependencies, permanentDecantSurrender } from "../tenancy"
import { ensureOpen, loadMarket } from "../viewing/state"
import { withBooks } from "../accounting/fixtures"
import { addLondonDays, londonDate } from "../appraisal/domain/dates"
import { hasDatabase } from "../appraisal/services/test-fixtures"
import { ScenarioServices } from "../appraisal/services/test-scenarios"
import { now, Transaction } from "../platform"
import { atomic } from "./store"
import { keySetAvailable } from "../viewing"
import {
  bindDecantSurrender,
  DecantSurrenderLive,
  issueLink,
  publicView,
  publicReply,
  residentCases,
  residentChange,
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
            const db = yield* Database
            yield* db
              .update(listings)
              .set({ onMarket: true, status: "available" })
              .where(eq(listings.propertyId, propertyId))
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
            const listing = yield* db.query.listings.findFirst({ where: { propertyId } })
            assert.equal(listing?.status, "suspended")
            assert.isFalse(listing?.onMarket)
            const market = yield* loadMarket(actor.organisationId, listing?.id ?? "", actor)
            assert.isTrue(market.hold)
            assert.equal((yield* Effect.flip(ensureOpen(market))).code, "DECANT_HOLD")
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
        withBooks(({ actor, tenancyId, propertyId, organisationId, branchId }) =>
          Effect.gen(function* () {
            yield* configureBilling(actor, {
              branchId,
              tenancyId,
              idempotencyKey: "bill",
              feeBps: 0,
              vatRegistered: false,
              autoBill: true,
            })
            const dueDate = addLondonDays(londonDate(yield* now), -28)
            const rent = yield* createCharge(actor, {
              branchId,
              tenancyId,
              kind: "rent_demand",
              description: "Four weeks",
              amountPence: 100001n,
              vat: "exempt",
              inclusive: true,
              dueDate,
              idempotencyKey: "rent:" + tenancyId + ":" + dueDate,
            })
            const { id, act } = yield* opening(actor, tenancyId)
            const locked = yield* Effect.flip(
              createCharge(actor, {
                branchId,
                tenancyId,
                kind: "rent_demand",
                description: "Next four weeks",
                amountPence: 100001n,
                vat: "exempt",
                inclusive: true,
                dueDate: addLondonDays(dueDate, 28),
                idempotencyKey: "next-rent",
              }),
            )
            assert.equal(locked.code, "RENT_HELD")
            const receipt = yield* act(4, pass)
            assert.deepEqual(yield* act(4, pass), receipt)
            const { item } = yield* getCase(actor, id)
            assert.equal(item.creditPence, 25000n)
            assert.isTrue(item.arrearsHeld)
            assert.isNotNull(item.abatement?.resumeAfter)
            const db = yield* Database
            assert.equal(
              (yield* listTenancyInvoices(actor, { branchId, tenancyId })).find(
                (i) => i.id === rent.id,
              )?.balancePence,
              75001n,
            )
            assert.lengthOf(
              yield* db.query.journalEntries.findMany({
                where: { organisationId, sourceId: rent.id, sourceType: "abatement" },
              }),
              1,
            )
            const [start, end] = yield* db.query.decantHandoffs.findMany({
              where: { caseId: id },
              orderBy: { version: "asc" },
            })
            assert.isDefined(start)
            assert.isDefined(end)
            const at = yield* now
            assert.equal(yield* deliverHandoff(end.id, at), 0)
            yield* db
              .update(decantHandoffs)
              .set({ payload: {} })
              .where(eq(decantHandoffs.id, start.id))
            assert.equal(yield* deliverHandoff(start.id, at), 0)
            const failed = yield* db.query.decantHandoffs.findFirst({ where: { id: start.id } })
            assert.isNull(failed?.acknowledgedAt)
            assert.equal(failed?.attempts, 1)
            assert.isTrue((failed?.nextAttemptAt.getTime() ?? 0) > at.getTime())
            yield* db
              .update(decantHandoffs)
              .set({ payload: start.payload, nextAttemptAt: at })
              .where(eq(decantHandoffs.id, start.id))
            assert.equal(yield* deliverHandoff(start.id, at), 1)
            assert.equal(yield* deliverHandoff(start.id, at), 0)
            assert.equal(yield* deliverHandoff(end.id, at), 1)
            assert.equal(yield* deliverHandoff(end.id, at), 0)
            const summary = (yield* listArrears(actor, { branchId, tenancyId })).items[0]
            assert.include(summary?.blockedBy ?? [], "decant_rent_abatement")
            assert.equal(summary?.principalPence, 75001n)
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
            const review = new Date(item.abatement?.resumeAfter ?? "")
            assert.equal(yield* checkDecant(id, review), 1)
            assert.equal(yield* checkDecant(id, review), 0)
          }),
        ),
    )
    test.effect(
      "permits a scoped property manager intake and invalidates stale landlord access",
      () =>
        withBooks(({ actor, owner, tenancyId }) =>
          Effect.gen(function* () {
            const db = yield* Database
            const manager = { ...actor, role: "property_manager" as const }
            const { id } = yield* createCase(manager, request(tenancyId))
            yield* mutate(manager, id)(1, partial(londonDate(yield* now)))
            const { url } = yield* issueLink(actor, {
              id,
              kind: "authorisation",
              expectedVersion: 2,
            })
            const token = url.split("/").at(-1) ?? ""
            yield* db
              .update(parties)
              .set({ email: "changed@example.test" })
              .where(eq(parties.id, owner))
            assert.equal((yield* Effect.flip(publicView(token))).code, "LINK_INACTIVE")
            assert.equal(
              (yield* Effect.flip(
                publicReply(token, { accept: true, name: "former", reason: null }),
              )).code,
              "LINK_INACTIVE",
            )
            assert.equal((yield* getCase(actor, id)).item.version, 2)
          }),
        ),
    )
    test.effect("revokes superseded grants and accepts a single scoped authorisation", () =>
      withBooks(({ actor, tenancyId }) =>
        Effect.gen(function* () {
          const { id } = yield* createCase(actor, request(tenancyId))
          yield* mutate(actor, id)(1, partial(londonDate(yield* now)))
          const requestLink = () =>
            issueLink(actor, { id, expectedVersion: 2, kind: "authorisation" }).pipe(
              Effect.map((link) => link.url.split("/").at(-1) ?? ""),
            )
          const first = yield* requestLink()
          const token = yield* requestLink()
          assert.equal((yield* Effect.flip(publicView(first))).code, "LINK_INACTIVE")
          const view = yield* publicView(token)
          assert.notProperty(view, "tenancy")
          const reply = { accept: true, name: "Owner", reason: null }
          assert.equal((yield* publicReply(token, reply)).version, 3)
          assert.equal((yield* Effect.flip(publicReply(token, reply))).code, "LINK_INACTIVE")
          const db = yield* Database
          assert.equal(
            (yield* db.query.rentAbatements.findFirst({ where: { decantId: id } }))?.percentBps,
            2500,
          )
          assert.equal((yield* getCase(actor, id)).item.status, "Authorised")
        }),
      ),
    )
    test.effect("does not credit an unbilled period", () =>
      withBooks(({ actor, tenancyId }) =>
        Effect.gen(function* () {
          const { id, act } = yield* opening(actor, tenancyId)
          yield* act(4, pass)
          assert.equal((yield* getCase(actor, id)).item.creditPence, 0n)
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
            const when = new Date(Date.parse(checkoutDate))
            assert.equal(yield* checkDecant(id, when), 1)
            assert.equal((yield* getCase(actor, id)).item.status, "ExtensionRequested")
            yield* checkDecant(id, when)
            assert.equal(yield* checkDecant(id, when), 0)
            assert.equal((yield* getCase(actor, id)).item.extension?.incrementalCostPence, 126000n)
          }),
        ),
    )
  })
})

const files = new Map<string, Uint8Array>()
const services = Layer.mergeAll(
  ScenarioServices(),
  Layer.succeed(
    Storage,
    Storage.of({
      enabled: true,
      put: (key, data) =>
        Effect.sync(() => {
          files.set(key, data)
          return true
        }),
      read: (key) => Effect.succeed(files.get(key) ?? null),
    }),
  ),
  Layer.succeed(OutboundMessaging, { ...OutboundMessaging.logging, mode: "smtp" }),
)
const sign = Effect.fn(function* (organisationId: string, branchId: string, id: string) {
  const db = yield* Database
  const messages = yield* db.query.outboundMessages.findMany({
    where: { organisationId, template: "signing_invite" },
  })
  assert.lengthOf(messages, 2)
  for (const invite of messages) {
    const token = invite.body.split("/").at(-1) ?? ""
    const evidence = { ip: "127.0.0.1", agent: "Decants test" }
    const target = yield* openSigning(token, evidence)
    yield* decideSigning(
      token,
      "sign-" + id,
      { action: "sign", signature: target.name, documentHash: target.sha256, consent: true },
      evidence,
    )
  }
  assert.equal(yield* processEnvelope({ organisationId, branchId, id }), 1)
})
describe.skipIf(!hasDatabase)("Decant access and evidence", () => {
  layer(services, { excludeTestServices: true })("documents", (test) => {
    test.effect(
      "only current verified tenants see a reduced case and can respond to a pending offer",
      () =>
        withBooks(({ actor, tenancyId, lead }) =>
          Effect.gen(function* () {
            const db = yield* Database
            const today = londonDate(yield* now)
            const email = lead + "@example.test"
            const session = { userId: "u-" + lead, name: "Resident", email }
            yield* db.update(parties).set({ email }).where(eq(parties.id, lead))
            yield* db
              .insert(user)
              .values({ id: session.userId, name: session.name, email, emailVerified: false })
            const { id } = yield* createCase(actor, request(tenancyId))
            assert.equal((yield* Effect.flip(residentCases(session))).code, "ACCESS_DENIED")
            yield* db.update(user).set({ emailVerified: true }).where(eq(user.id, session.userId))
            assert.equal(
              (yield* Effect.flip(residentCases({ ...session, email: "other@example.test" }))).code,
              "ACCESS_DENIED",
            )
            const act = mutate(actor, id)
            yield* act(1, {
              ...partial(today),
              rentTreatmentModel: "model_b_rent_continues_funded",
              rentAbatementBps: 0,
              estimatedCostPence: 80000n,
            })
            yield* act(2, { ...approve, approvedBudgetCapPence: 80000n })
            yield* act(3, { _tag: "startSourcing" })
            yield* act(4, {
              _tag: "recordSuitabilityOffer",
              unit: "One room",
              nightlyRatePence: 9000n,
              checkInDate: today,
              checkoutDate: addLondonDays(today, 3),
              bedrooms: 1,
              capacity: 1,
              provisions: [],
              schoolMinutes: null,
              schoolTransportFunded: false,
              subsistenceFunded: false,
              boardingFunded: false,
              evidence: "Offer",
              response: "pending",
              refusalReason: null,
            })
            const [view] = yield* residentCases(session)
            assert.isDefined(view)
            assert.notProperty(view, "policy")
            assert.notProperty(view, "tenancy")
            const reply = {
              id,
              expectedVersion: view.version,
              idempotencyKey: "offer",
              offerId: view.offer?.id ?? "",
              accepted: true,
              reason: null,
            }
            const accepted = yield* residentChange(session, reply)
            assert.deepEqual(yield* residentChange(session, reply), accepted)
            assert.equal(
              (yield* Effect.flip(
                residentChange(session, {
                  id,
                  expectedVersion: accepted.version,
                  idempotencyKey: "receipt",
                  category: "storage",
                  days: 1,
                  incurredOn: today,
                  payee: "owner",
                  receipt: "foreign-file",
                  tenantReimbursement: false,
                  amountPence: 1000n,
                }),
              )).code,
              "EVIDENCE_REQUIRED",
            )
            yield* db
              .update(tenancyParties)
              .set({ movedOutDate: addLondonDays(today, -1) })
              .where(eq(tenancyParties.partyId, lead))
            assert.isEmpty(yield* residentCases(session))
            assert.equal((yield* Effect.flip(residentChange(session, reply))).code, "ACCESS_DENIED")
          }),
        ),
    )
    test.effect(
      "protects rent during a funded-stay dispute or unpaid claim without reducing the demand",
      () =>
        withBooks(({ actor, tenancyId, branchId, organisationId }) =>
          Effect.gen(function* () {
            const db = yield* Database
            const today = londonDate(yield* now)
            yield* configureBilling(actor, {
              branchId,
              tenancyId,
              idempotencyKey: "billing",
              feeBps: 0,
              vatRegistered: false,
              autoBill: true,
            })
            yield* reviewTenancy({ branchId, organisationId, tenancyId })
            const blocked = () =>
              listArrears(actor, { branchId, tenancyId }).pipe(
                Effect.map((r) => r.items[0]?.blockedBy.includes("decant_review")),
              )
            const { id } = yield* createCase(actor, request(tenancyId))
            const act = mutate(actor, id)
            yield* act(1, {
              ...partial(today),
              rentTreatmentModel: "model_b_rent_continues_funded",
              rentAbatementBps: 0,
              estimatedCostPence: 90000n,
            })
            yield* act(2, { ...approve, approvedBudgetCapPence: 90000n })
            assert.isFalse(yield* blocked())
            yield* act(3, { _tag: "setComplaint", open: true, reference: "disputed overlap" })
            assert.isTrue(yield* blocked())
            yield* act(4, {
              _tag: "logExpense",
              category: "storage",
              amountPence: 10000n,
              tenantReimbursement: true,
              days: 1,
              payee: "tenant",
              receipt: "claim",
              incurredOn: today,
            })
            yield* act(5, { _tag: "setComplaint", open: false, reference: "resolved" })
            assert.isTrue(yield* blocked())
            const expenseId = (yield* getCase(actor, id)).item.expenses[0]?.id ?? ""
            const authorise = {
              _tag: "approveExpense",
              expenseId,
              approvalRef: "approved",
              payer: "landlord",
              insurerPence: 0n,
            } as const
            assert.equal((yield* Effect.flip(act(6, authorise))).code, "LEDGER_BLOCKED")
            const detail = yield* getCase(actor, id)
            assert.equal(detail.item.expenses[0]?.status, "pending")
            assert.equal(detail.item.version, 6)
            assert.isTrue(yield* blocked())
            yield* recordReceipt(actor, {
              branchId,
              tenancyId,
              kind: "landlord_receipt",
              idempotencyKey: "funds",
              reference: "Owner funds",
              amountPence: 30000n,
              paymentDate: today,
            })
            yield* act(6, authorise)
            assert.isTrue(yield* blocked())
            const payment = { _tag: "reimburse", expenseId, paymentRef: "paid-1" } as const
            const paid = yield* act(7, payment)
            assert.deepEqual(yield* act(7, payment), paid)
            assert.isFalse(yield* blocked())
            const settled = (yield* getCase(actor, id)).item
            assert.equal(settled.expenses[0]?.status, "paid")
            assert.lengthOf(settled.postings, 2)
            assert.isEmpty(yield* db.query.rentAbatements.findMany({ where: { decantId: id } }))
          }),
        ),
    )
    test.effect(
      "requires registered and served certificates, a completed PDF, current key custody and the agreed return date",
      () =>
        withBooks(({ actor, tenancyId, lead, owner, organisationId, branchId, propertyId }) =>
          Effect.gen(function* () {
            const db = yield* Database
            const at = yield* now
            const today = londonDate(at)
            const returnDate = addLondonDays(today, 3)
            yield* db
              .update(parties)
              .set({ email: "tenant@example.test" })
              .where(eq(parties.id, lead))
            yield* db
              .update(parties)
              .set({ email: "owner@example.test" })
              .where(eq(parties.id, owner))
            const keySetId = "key_" + tenancyId
            yield* db
              .insert(keySets)
              .values({ id: keySetId, propertyId, organisationId, branchId, tag: keySetId })
            const { id } = yield* createCase(
              actor,
              request(tenancyId, { decantType: "EmergencyTemporaryDecant", systems: ["gas"] }),
            )
            const act = mutate(actor, id)
            yield* act(1, {
              ...partial(today),
              rentTreatmentModel: "model_a_full_abatement",
              rentAbatementBps: 10000,
            })
            yield* act(2, approve)
            yield* act(3, { _tag: "startSourcing" })
            const doc = yield* prepareDocument(actor, { id, category: "decant_agreement" })
            const invitation = yield* inviteSigners(actor, {
              id,
              documentId: doc.id,
              expectedVersion: 4,
            })
            yield* act(4, { _tag: "sendDecantAgreement", envelopeId: invitation.id })
            yield* sign(organisationId, branchId, invitation.id)
            const requests = () =>
              pendingAccountingRequests(actor, { branchId, kind: "decant_agreement" })
            const [pending] = yield* requests()
            assert.ok(pending)
            assert.equal(pending.linkedEntityId, id)
            assert.equal(pending.sourceId, invitation.id)
            const record = { _tag: "recordAgreement", agreementRef: invitation.id } as const
            assert.equal(
              (yield* Effect.flip(mutate({ ...actor, role: "property_manager" }, id)(5, record)))
                .code,
              "ACCESS_DENIED",
            )
            const relink = (linkedEntityId: string) =>
              db
                .update(workflowRequests)
                .set({ linkedEntityId })
                .where(eq(workflowRequests.id, pending.id))
                .pipe(Effect.orDie)
            yield* relink("different-case")
            assert.equal((yield* Effect.flip(act(5, record))).code, "EVIDENCE_REQUIRED")
            yield* relink(id)
            assert.equal(
              yield* Effect.flip(atomic(Effect.andThen(act(5, record), Effect.fail("cancel")))),
              "cancel",
            )
            assert.lengthOf(yield* requests(), 1)
            assert.equal((yield* getCase(actor, id)).item.version, 5)
            const receipt = yield* act(5, record)
            assert.deepEqual(yield* act(5, record), receipt)
            assert.isEmpty(yield* requests())
            const applied = yield* db.query.workflowRequests.findFirst({
              where: { id: pending.id },
            })
            assert.equal(applied?.resultId, id)
            assert.ok(applied?.acknowledgedAt)
            yield* act(6, {
              _tag: "confirmPlacement",
              gas: 300,
              electric: 500,
              water: null,
              bookingRef: "self",
              selfCheckoutDate: returnDate,
              meterEvidence: "vacate",
              keySetId,
              holderPartyId: owner,
              isolation: "drained",
              agreementRef: invitation.id,
              interimConsent: null,
            })
            yield* act(7, { ...ready, _tag: "markReadyForReturn", returnDate })
            yield* act(8, { _tag: "startHabitabilitySignOff", inspectionSlot: returnDate })
            const complete = {
              ...pass,
              alarmTest: "smoke_alarm-" + id,
              gasCertificate: "gas_safety_cp12-" + id,
              electric: 500,
              gas: 300,
              meterEvidence: "return",
              keysReturned: "claimed",
            }
            assert.equal(
              (yield* Effect.flip(act(9, complete))).code,
              "HABITABILITY_SIGNOFF_INCOMPLETE",
            )
            const run = (v: number) =>
              Effect.andThen(
                TestClock.setTime(Date.parse(returnDate + "T12:00:00Z")),
                act(v, complete),
              ).pipe(Effect.provide(TestClock.layer()))
            assert.equal((yield* Effect.flip(run(9))).code, "HABITABILITY_SIGNOFF_INCOMPLETE")
            for (const def of templates.filter((d) =>
              [
                "gas_safety_cp12",
                "smoke_alarm",
                "carbon_monoxide",
                "electrical_eicr",
                "epc",
              ].includes(d.certificateType),
            )) {
              const documentId = def.certificateType + "-" + id
              const programmeId = "p-" + documentId
              const eventId = "e-" + documentId
              const expiry = addLondonDays(today, 365)
              yield* db
                .insert(complianceDefinitions)
                .values({ id: documentId, organisationId, code: def.code, settings: def })
              yield* db.insert(complianceProgrammes).values({
                id: programmeId,
                organisationId,
                branchId,
                propertyId,
                programmeDefId: documentId,
                mostRecentEventId: eventId,
                mostRecentCompliantEventId: eventId,
                serviceLevel: "fully_managed",
                currentExpiryDate: expiry,
              })
              const data: CycleData = {
                certificate: {
                  inspectionDate: today,
                  recommendedDate: null,
                  remedialBy: null,
                  contractorId: null,
                  registration: null,
                  registrationNumber: null,
                  engineerId: null,
                  energy: null,
                  licence: null,
                  defects: [],
                  notes: "Pass",
                  documentId,
                  expiry,
                  anniversaryPreserved: false,
                  uploadedBy: actor.userId,
                  uploadedAt: at.toISOString(),
                },
                review: {
                  decision: "approved",
                  note: "Inspected",
                  by: actor.userId,
                  at: at.toISOString(),
                },
                previousVerifiedId: null,
                deadline: null,
                remedialProofId: null,
                completionDate: today,
                authorityProof: null,
                cancellationReason: null,
                exemptionInvalidatedAt: null,
                instructionReminderAt: null,
                appointmentDate: null,
                contractorId: null,
                supplierWarning: false,
                approval: null,
                licenceApplication: null,
              }
              yield* db.insert(complianceEvents).values({
                id: eventId,
                programmeId,
                cycleNumber: 1,
                status: "complete",
                dueDate: today,
                instructionDate: today,
                data,
              })
              yield* db.insert(complianceDocuments).values({
                id: documentId,
                eventId,
                name: "report.pdf",
                mediaType: "application/pdf",
                digest: documentId,
                contents: Buffer.from("report"),
              })
              if (def.certificateType !== "gas_safety_cp12")
                yield* db.insert(complianceDeliveries).values({
                  documentId,
                  eventId,
                  partyId: lead,
                  tenancyId,
                  servedAt: at,
                  actorId: actor.userId,
                  channel: "email",
                  proof: "Delivered",
                })
            }
            const gasProof = {
              documentId: complete.gasCertificate,
              eventId: "e-" + complete.gasCertificate,
              partyId: lead,
              tenancyId,
              servedAt: at,
              actorId: actor.userId,
              channel: "email",
              proof: "Delivered",
            }
            assert.equal((yield* Effect.flip(run(9))).code, "HABITABILITY_SIGNOFF_INCOMPLETE")
            yield* act(9, { _tag: "returnKeys", reason: "Returned", lost: false })
            assert.equal((yield* Effect.flip(run(10))).code, "HABITABILITY_SIGNOFF_INCOMPLETE")
            yield* db.insert(complianceDeliveries).values(gasProof)
            const result = yield* run(10)
            assert.deepEqual(yield* run(10), result)
            const item = (yield* getCase(actor, id)).item
            assert.equal(item.status, "ReturnedToProperty")
            assert.equal(item.abatement?.endDate, returnDate)
            assert.isTrue(item.arrearsHeld)
          }),
        ),
    )
    test.effect(
      "rolls back rejected surrenders and terminates the original tenancy once after signing",
      () =>
        withBooks(({ actor, tenancyId, lead, owner, organisationId, branchId }) =>
          Effect.gen(function* () {
            const db = yield* Database
            const today = londonDate(yield* now)
            yield* db
              .update(parties)
              .set({ email: "tenant@example.test" })
              .where(eq(parties.id, lead))
            yield* db
              .update(parties)
              .set({ email: "owner@example.test" })
              .where(eq(parties.id, owner))
            const { id } = yield* createCase(
              actor,
              request(tenancyId, { decantType: "PermanentDecant" }),
            )
            const act = mutate(actor, id)
            yield* act(1, {
              ...partial(addLondonDays(today, -2)),
              rentTreatmentModel: "model_a_full_abatement",
              rentAbatementBps: 10000,
            })
            yield* act(2, approve)
            yield* act(3, {
              _tag: "initiatePermanentRehousing",
              instruction: "owner",
              determination: "Structural report",
            })
            const doc = yield* prepareDocument(actor, { id, category: "mutual_surrender" })
            const input = { id, documentId: doc.id, expectedVersion: 4 }
            const invitation = yield* inviteSigners(actor, input)
            assert.deepEqual(yield* inviteSigners(actor, input), invitation)
            yield* db
              .update(tenancies)
              .set({ activatedAt: yield* now, depositPence: 0n, lettingMinimumBalancePence: 0n })
              .where(eq(tenancies.id, tenancyId))
            const action = {
              _tag: "completePermanentRehousing",
              completedDeed: invitation.id,
              depositSettlement: "No funds held",
              zeroBalanceEvidence: "statement",
              replacementTenancyId: null,
              rightToRent: null,
              depositProtection: null,
              externalMove: "new address",
              keysReturned: "receipt",
            } as const
            assert.equal((yield* Effect.flip(act(4, action))).code, "EVIDENCE_REQUIRED")
            yield* sign(organisationId, branchId, invitation.id)
            assert.equal(
              (yield* Effect.flip(act(4, { ...action, replacementTenancyId: tenancyId }))).code,
              "EVIDENCE_REQUIRED",
            )
            assert.equal((yield* Effect.flip(act(4, action))).code, "DEPENDENCY_UNAVAILABLE")
            const wrongBranch = bindDecantSurrender((staff, params) =>
              permanentDecantSurrender(staff, { ...params, branchId: "foreign" }).pipe(
                Effect.provide([LifecycleDependencies.live, RentReviewBillingLive]),
              ),
            )
            assert.equal(
              (yield* Effect.flip(act(4, action).pipe(Effect.provide(wrongBranch)))).code,
              "LEDGER_BLOCKED",
            )
            const detail = yield* getCase(actor, id)
            assert.lengthOf(detail.history, 4)
            assert.equal(detail.item.status, "PermanentRehousing")
            assert.isNull(
              (yield* db.query.rentAbatements.findFirst({ where: { decantId: id } }))?.endDate,
            )
            assert.equal(
              (yield* db.query.tenancies.findFirst({ where: { id: tenancyId } }))?.status,
              "active",
            )
            const terminations = () =>
              db.query.outboxEvents.findMany({
                where: { entityId: tenancyId, topic: "tenancy.terminated" },
              })
            assert.isEmpty(yield* terminations())
            const complete = () => act(4, action).pipe(Effect.provide(DecantSurrenderLive))
            const deedRequest = () =>
              db.query.workflowRequests.findFirst({
                where: {
                  organisationId,
                  branchId,
                  sourceId: invitation.id,
                  kind: "mutual_surrender",
                  linkedEntityId: id,
                },
              })
            const tx = yield* Transaction
            const aborted = yield* Effect.flip(
              tx.run(complete().pipe(Effect.andThen(Effect.fail("rollback" as const)))),
            )
            assert.equal(aborted, "rollback")
            const pending = yield* deedRequest()
            assert.isNull(pending?.acknowledgedAt)
            assert.isNull(pending?.resultId)
            assert.isEmpty(yield* terminations())
            assert.lengthOf((yield* getCase(actor, id)).history, 4)
            assert.equal(
              (yield* db.query.tenancies.findFirst({ where: { id: tenancyId } }))?.status,
              "active",
            )
            const result = yield* complete()
            assert.deepEqual(yield* complete(), result)
            const applied = yield* deedRequest()
            assert.instanceOf(applied?.acknowledgedAt, Date)
            assert.equal(applied?.resultId, tenancyId)
            const completed = yield* getCase(actor, id)
            assert.equal(completed.item.status, "SurrenderAndNewTenancy")
            assert.lengthOf(completed.history, 5)
            assert.equal(
              (yield* db.query.tenancies.findFirst({ where: { id: tenancyId } }))?.status,
              "terminated",
            )
            assert.isTrue(
              (yield* db.query.rentAbatements.findFirst({ where: { decantId: id } }))?.permanent,
            )
            assert.lengthOf(yield* terminations(), 1)
          }),
        ),
    )
  })
})
