import { permanentDecantSurrender } from "./decant"
import { lifecyclePack } from "./reports"
import { PDFDocument } from "pdf-lib"
import { signed, signing } from "./evidence-fixture"
import { RentReviewSetup, TenancyId } from "@proply/contracts/rent-increases"
import { RentReviewBillingLive, configureReview, createReview, getReview } from "../rent-increases"
import { terms } from "../rent-increases/fixtures"
import { assert, describe, layer } from "@effect/vitest"
import { Effect, Layer, Result, Schema as S } from "effect"
import { TestClock } from "effect/testing"
import { OrganisationId, type StaffActor } from "@proply/contracts/appraisal"
import { LifecycleView, type Action, type Command } from "@proply/contracts/tenancy"
import {
  Database,
  depositReviewLinks,
  eq,
  instructions,
  keySets,
  lettingMoveIns,
  parties,
  tenancies,
  tenancyParties,
  tenancyLifecycles,
  tenancyLifecycleEvents,
  tenancyTerms,
} from "@proply/db"
import {
  createCharge,
  outstandingRent,
  pendingAccountingRequests,
  getTenancyBalances,
  recordReceipt,
  remitDeposit,
} from "../accounting"
import { withBooks } from "../accounting/fixtures"
import { addLondonDays as days, londonDate } from "../appraisal/domain/dates"
import { hasDatabase } from "../appraisal/services/test-fixtures"
import { ScenarioServices } from "../appraisal/services/test-scenarios"
import { getTenancy } from "../lettings"
import { checkoutTenancyKeys, listTenancyKeys } from "../viewing"
import { withViewings } from "../viewing/fixtures"
import { sweepTenancy } from "./jobs"
import { LifecycleDependencies } from "./ports"
import { depositRespond, depositReview } from "./resident"
import { failure } from "./rules"
import { executeLifecycle, loadLifecycle } from "./service"

const today = londonDate(new Date())
const setup: Action<"setup"> = {
  _tag: "setup",
  inventory: "signed check-in",
  utilities: ["electric"],
  keySets: [],
  noKeysReason: "digital",
  noMetersReason: null,
  authority: null,
  protection: null,
  prescribedInfo: null,
  licenceLimit: null,
  householdLimit: null,
  breakFrom: null,
  breakTo: null,
  noticeDays: null,
}
const notice: Action<"notice"> = {
  _tag: "notice",
  kind: "tenant_notice",
  servedOn: days(today, -2),
  deemedOn: days(today, -2),
  expiresOn: today,
  method: "hand",
  grounds: [],
  agreement: "signed surrender",
  arrearsSchedule: null,
  evidence: "proof",
  excludedBenefitsPence: 0n,
}
const checkout: Action<"checkout"> = {
  _tag: "checkout",
  vacatedAt: today,
  inspection: "report",
  waiver: null,
  proof: "return confirmation",
  possession: "surrender",
  forwardingAddress: "London",
  abandonment: null,
  keys: [],
  meters: [{ _tag: "inaccessible", utility: "electric", reason: "sealed cupboard" }],
  defects: [],
}
const line = {
  id: "d1",
  kind: "other",
  description: "Agreed repair",
  evidence: "private invoice 123",
  defectId: null,
  invoiceId: null,
  amountPence: 30000n,
} as const

const open = Effect.fn("test.open")(function* (
  actor: StaffActor,
  tenancyId: string,
  depositPence = 0n,
) {
  const db = yield* Database
  yield* db
    .update(tenancies)
    .set({ activatedAt: new Date(), depositPence, lettingMinimumBalancePence: 0n })
    .where(eq(tenancies.id, tenancyId))
  const view = () => loadLifecycle(actor, tenancyId)
  const run = (command: Command, idempotencyKey: string = crypto.randomUUID()) =>
    Effect.gen(function* () {
      const { version } = yield* getTenancy(actor, tenancyId)
      return yield* executeLifecycle(actor, { tenancyId, command, version, idempotencyKey })
    })
  return { view, run, db }
})

describe.skipIf(!hasDatabase)("WF05 lifecycle", () => {
  layer(
    Layer.mergeAll(ScenarioServices(), LifecycleDependencies.live, RentReviewBillingLive, signing),
    {
      excludeTestServices: true,
    },
  )("PostgreSQL", (test) => {
    test.effect(
      "serialises independent staff writes, worker ticks and competing resident decisions",
      () =>
        withViewings(({ actor, occupy, tenancyId }) =>
          Effect.gen(function* () {
            yield* occupy
            const { db, view, run } = yield* open(actor, tenancyId, 100001n)
            yield* Effect.gen(function* () {
              const { version } = (yield* view()).source
              const first = executeLifecycle(actor, {
                tenancyId,
                version,
                command: setup,
                idempotencyKey: "setup-retry",
              })
              const [a, b] = yield* Effect.all([first, first], { concurrency: 2 })
              assert.deepEqual(a, b)
              const serve = (idempotencyKey: string) =>
                Effect.result(
                  executeLifecycle(actor, {
                    tenancyId,
                    version: a.version,
                    command: notice,
                    idempotencyKey,
                  }),
                )
              const attempts = yield* Effect.all([serve("serve-first"), serve("serve-second")], {
                concurrency: 2,
              })
              assert.lengthOf(attempts.filter(Result.isSuccess), 1)
              const tick = sweepTenancy(actor, tenancyId)
              const outcomes = yield* Effect.all([tick, tick], { concurrency: 2 })
              assert.sameMembers(outcomes, [true, false])
              yield* run(checkout)
              const receipt = yield* run({ _tag: "propose", lines: [line], authority: "Owner" })
              const token = receipt.reviewUrl?.split("/").at(-1) ?? ""
              const decide = (disputed: string[]) =>
                Effect.result(
                  depositRespond({
                    token,
                    idempotencyKey: crypto.randomUUID(),
                    response: { disputed, reason: disputed.length ? "Disputed" : null },
                  }),
                )
              const responses = yield* Effect.all([decide([]), decide([line.id])], {
                concurrency: 2,
              })
              assert.lengthOf(responses.filter(Result.isSuccess), 1)
              const final = yield* view()
              assert.equal(final.source.version, version + 6)
              assert.lengthOf(final.history, 6)
            }).pipe(
              Effect.ensuring(
                Effect.gen(function* () {
                  yield* db
                    .delete(depositReviewLinks)
                    .where(eq(depositReviewLinks.tenancyId, tenancyId))
                  yield* db
                    .delete(tenancyLifecycleEvents)
                    .where(eq(tenancyLifecycleEvents.tenancyId, tenancyId))
                  yield* db
                    .delete(tenancyLifecycles)
                    .where(eq(tenancyLifecycles.tenancyId, tenancyId))
                }).pipe(Effect.orDie),
              ),
            )
          }),
        ),
    )
    test.effect("requires a complete signed surrender with matching tenancy and category", () =>
      withBooks(({ actor, branchId, tenancyId }) =>
        Effect.gen(function* () {
          const { run, db } = yield* open(actor, tenancyId)
          const surrender = { ...notice, kind: "mutual_surrender" } as const
          yield* Effect.flip(run(surrender))
          const agreement = yield* signed(actor, branchId, tenancyId, "mutual_surrender")
          const pending = () =>
            pendingAccountingRequests(actor, { branchId, kind: "mutual_surrender" })
          assert.equal((yield* pending())[0]?.sourceId, agreement)
          yield* Effect.flip(run({ ...surrender, agreement, expiresOn: days(today, -10) }))
          assert.equal((yield* pending())[0]?.sourceId, agreement)
          yield* run({ ...surrender, agreement })
          assert.isEmpty(yield* pending())
          assert.equal(
            (yield* db.query.workflowRequests.findFirst({ where: { sourceId: agreement } }))
              ?.resultId,
            tenancyId,
          )
          yield* run({ _tag: "withdrawNotice", mutualConsent: "both parties" })
          yield* Effect.flip(run({ ...surrender, agreement }))
        }),
      ),
    )
    test.effect(
      "exports a scoped utility snapshot and attaches verified signed files to the evidence pack",
      () =>
        withBooks(({ actor, branchId, tenancyId }) =>
          Effect.gen(function* () {
            const { run, view } = yield* open(actor, tenancyId)
            yield* run(setup)
            const agreement = yield* signed(actor, branchId, tenancyId, "mutual_surrender")
            assert.equal((yield* view()).agreements[0]?.id, agreement)
            yield* run({ ...notice, kind: "mutual_surrender", agreement })
            yield* sweepTenancy(actor, tenancyId)
            const receipt = yield* run({
              ...checkout,
              meters: [
                {
                  _tag: "reading",
                  utility: "electric",
                  serial: "Meter-1",
                  reading: "13.012",
                  takenOn: today,
                  photo: "Photo",
                  supplyId: "MPAN",
                },
              ],
            })
            const request = { tenancyId, version: receipt.version, kind: "utilities" } as const
            const report = yield* lifecyclePack(actor, request)
            assert.include(report.manifest, "13.012")
            assert.include(report.manifest, "landlord")
            assert.notInclude(report.manifest, "signed surrender")
            yield* Effect.flip(lifecyclePack({ ...actor, branchIds: [] }, request))
            yield* Effect.flip(lifecyclePack({ ...actor, role: "negotiator" }, request))
            const { version } = yield* run({
              _tag: "propose",
              authority: "Landlord letter",
              lines: [],
            })
            yield* Effect.flip(lifecyclePack(actor, request))
            const packed = yield* lifecyclePack(actor, {
              tenancyId,
              version,
              kind: "deposit_evidence",
            })
            assert.include(packed.manifest, agreement + "-signed.pdf")
            assert.notInclude(packed.manifest, "forwardingAddress")
            const doc = yield* Effect.promise(() =>
              PDFDocument.load(Buffer.from(packed.pdf, "base64")),
            )
            assert.isAbove(doc.getPageCount(), 0)
          }),
        ),
    )
    test.effect(
      "terminates a verified permanent decant once and denies changed, wrong branch and open balance cases",
      () =>
        withBooks(({ actor, branchId, tenancyId }) =>
          Effect.gen(function* () {
            const { db, view } = yield* open(actor, tenancyId)
            const decantId = "dec_" + tenancyId
            const envelopeId = yield* signed(
              actor,
              branchId,
              decantId,
              "mutual_surrender",
              tenancyId,
            )
            const input = {
              tenancyId,
              branchId,
              decantId,
              envelopeId,
              vacateDate: today,
              depositSettlement: "No deposit",
            }
            yield* Effect.flip(permanentDecantSurrender(actor, { ...input, branchId: "wrong" }))
            yield* Effect.flip(permanentDecantSurrender(actor, { ...input, decantId: "other" }))
            const deps = yield* LifecycleDependencies
            yield* Effect.flip(
              permanentDecantSurrender(actor, input).pipe(
                Effect.provideService(LifecycleDependencies, {
                  ...deps,
                  countPendingRecharges: () => Effect.succeed(1),
                }),
              ),
            )
            assert.equal((yield* view()).state.stage, "active")
            assert.isNull(
              (yield* db.query.workflowRequests.findFirst({ where: { sourceId: envelopeId } }))
                ?.resultId,
            )
            const result = yield* permanentDecantSurrender(actor, input)
            assert.deepEqual(yield* permanentDecantSurrender(actor, input), result)
            assert.equal(
              (yield* db.query.workflowRequests.findFirst({ where: { sourceId: envelopeId } }))
                ?.resultId,
              tenancyId,
            )
            yield* Effect.flip(
              permanentDecantSurrender(actor, { ...input, depositSettlement: "changed" }),
            )
            const t = yield* view()
            assert.equal(t.state.stage, "terminated")
            assert.equal(t.source.vacateDate, today)
            assert.isTrue(t.source.parties.every((p) => p.movedOutDate === today))
            assert.lengthOf(
              yield* db.query.outboxEvents.findMany({
                where: { entityId: tenancyId, topic: "tenancy.terminated" },
              }),
              1,
            )
          }),
        ),
    )
    test.effect("preserves move-in inventory and utilities and supports a sole tenant estate", () =>
      withBooks(({ actor, tenancyId, lead }) =>
        Effect.gen(function* () {
          const { db, run, view } = yield* open(actor, tenancyId, 100001n)
          yield* db.insert(lettingMoveIns).values({
            tenancyId,
            inspection: {
              date: "2026-01-01",
              inventory: "signed inventory",
              keySetId: "keys_1",
              managementKeyId: "keys_2",
              recipientPartyId: lead,
              alarmTestProof: "alarms",
              readings: [{ utility: "gas", reading: "12", photo: "photo" }],
              landlordReceipt: null,
              overrideReason: null,
            },
          })
          assert.equal((yield* view()).state.handover?.inventory, "signed inventory")
          yield* Effect.flip(run(setup))
          yield* run({ _tag: "recordDeath", evidence: "estate contact" })
          assert.equal((yield* view()).state.stage, "active")
          const move = {
            _tag: "moveOut",
            on: today,
            inspection: true,
            remarketAuthority: null,
            availableFrom: null,
            agreement: null,
          } as const
          yield* Effect.flip(run(move))
          yield* run({ ...move, agreement: "Executor authority" })
          const out = {
            ...checkout,
            meters: [{ _tag: "inaccessible", utility: "gas", reason: "supply capped" }],
          } as const
          yield* Effect.flip(run(out))
          yield* run({ ...out, possession: "executor" })
          assert.isTrue((yield* view()).state.checkout?.possession === "executor")
          const proposal = yield* run({ _tag: "propose", lines: [line], authority: "Owner" })
          assert.isNull(proposal.reviewUrl)
          assert.notInclude((yield* view()).actions, "reviewLink")
          yield* Effect.flip(run({ _tag: "reviewLink" }))
          yield* run({
            _tag: "recordResponse",
            proof: "Signed executor response",
            disputed: [],
            reason: null,
          })
          assert.equal((yield* view()).state.settlement?.stage, "agreed")
        }),
      ),
    )
    test.effect(
      "escalates the deposit deadline once at each threshold without duplicate open tasks",
      () =>
        withBooks(({ actor, tenancyId, organisationId }) =>
          Effect.gen(function* () {
            const { db, run, view } = yield* open(actor, tenancyId, 100001n)
            yield* run(setup)
            yield* run(notice)
            yield* sweepTenancy(actor, tenancyId)
            yield* run(checkout)
            yield* run({ _tag: "propose", lines: [], authority: "Owner approval" })
            assert.equal((yield* view()).state.settlement?.dueOn, days(today, 10))
            for (const [day, alert] of [
              [6, null],
              [7, "warning"],
              [9, "urgent"],
              [11, "breach"],
            ] as const) {
              yield* Effect.gen(function* () {
                yield* TestClock.setTime(Date.parse(days(today, day) + "T12:00:00Z"))
                assert.equal(yield* sweepTenancy(actor, tenancyId), !!alert)
                assert.isFalse(yield* sweepTenancy(actor, tenancyId))
              }).pipe(Effect.provide(TestClock.layer()))
              assert.equal((yield* view()).state.settlement?.alert, alert)
              const tasks = yield* db.query.tasks.findMany({
                where: { organisationId, status: "open" },
              })
              assert.lengthOf(
                tasks.filter((t) => t.dedupeKey?.startsWith("wf05:" + tenancyId + ":release:")),
                1,
              )
            }
          }),
        ),
    )
    test.effect(
      "keeps Section 8 separate from vacancy and never bills ordinary rent on holdover",
      () =>
        withBooks(({ actor, tenancyId, organisationId }) =>
          Effect.gen(function* () {
            const { db, run, view } = yield* open(actor, tenancyId)
            yield* run(setup)
            const served = {
              ...notice,
              kind: "section_8",
              grounds: ["14"],
              agreement: null,
              expiresOn: days(today, -1),
            } as const
            yield* run(served)
            assert.isNull((yield* getTenancy(actor, tenancyId)).vacateDate)
            assert.isFalse(yield* sweepTenancy(actor, tenancyId))
            const move = {
              _tag: "moveOut",
              on: days(today, -1),
              inspection: true,
              remarketAuthority: null,
              availableFrom: null,
              agreement: null,
            } as const
            yield* Effect.flip(run(move))
            yield* run({ ...move, agreement: "Court order" })
            assert.lengthOf(
              yield* db.query.diaryEvents.findMany({
                where: { organisationId, kind: "check_out", status: "proposed" },
              }),
              1,
            )
            assert.isTrue(yield* sweepTenancy(actor, tenancyId))
            assert.isFalse(yield* sweepTenancy(actor, tenancyId))
            assert.equal((yield* view()).state.stage, "holdover_possession")
            assert.isNull((yield* getTenancy(actor, tenancyId)).nextRentDueDate)
            yield* Effect.flip(run({ _tag: "withdrawNotice", mutualConsent: "invalid" }))
            yield* Effect.flip(run({ ...checkout, possession: "bailiff" }))
            yield* run({
              _tag: "possession",
              claim: "N5",
              issuedOn: days(today, -1),
              hearing: today,
              order: today,
              warrant: "warrant",
              eviction: today,
            })
            yield* Effect.flip(run({ ...checkout, possession: "bailiff" }))
            yield* run({ ...checkout, possession: "bailiff", occupationAuthority: "Court order" })
            const bills = yield* db.query.lettingInvoices.findMany({
              where: { organisationId, tenancyId },
            })
            assert.lengthOf(bills, 1)
            assert.equal(bills[0]?.kind, "tenant_invoice")
            assert.include(bills[0]?.description ?? "", "mesne profits")
            assert.equal(bills[0]?.totalPence, 3562n)
          }),
        ),
    )
    test.effect("defers a wholly disputed custodial release until an award", () =>
      withBooks(({ actor, tenancyId }) =>
        Effect.gen(function* () {
          const { run, view, db } = yield* open(actor, tenancyId, line.amountPence)
          yield* db
            .update(tenancies)
            .set({ tdpScheme: "dps_custodial" })
            .where(eq(tenancies.id, tenancyId))
          yield* run(setup)
          yield* run(notice)
          yield* sweepTenancy(actor, tenancyId)
          yield* run(checkout)
          yield* run({ _tag: "propose", authority: "Owner", lines: [line] })
          yield* run({
            _tag: "recordResponse",
            proof: "Signed response",
            reason: "Disputed",
            disputed: [line.id],
          })
          assert.isNull((yield* view()).state.settlement?.dueOn)
          assert.notInclude((yield* view()).actions, "release")
          yield* run({ _tag: "disputeFiled", caseReference: "dps-123" })
          yield* Effect.gen(function* () {
            yield* TestClock.setTime(Date.parse(days(today, 14) + "T12:00:00Z"))
            assert.isFalse(yield* sweepTenancy(actor, tenancyId))
            yield* run({
              _tag: "adjudicate",
              awards: [{ lineId: line.id, amountPence: 12000n }],
              document: "DPS award",
            })
            const award = yield* view()
            assert.equal(award.state.settlement?.dueOn, days(today, 24))
            assert.equal(award.release?.refundPence, 18000n)
            assert.equal(award.release?.deductionsPence, 12000n)
          }).pipe(Effect.provide(TestClock.layer()))
        }),
      ),
    )
    test.effect(
      "freezes a signed future renewal on death and requires authorised estate surrender",
      () =>
        withBooks(({ actor, tenancyId, branchId }) =>
          Effect.gen(function* () {
            const { run, view, db } = yield* open(actor, tenancyId)
            yield* db
              .update(tenancies)
              .set({ tenancyType: "non_assured", endDate: days(today, 1), termMonths: 12 })
              .where(eq(tenancies.id, tenancyId))
            yield* run(setup)
            yield* run({
              _tag: "renew",
              months: 12,
              startDate: days(today, 2),
              feePence: 0n,
              authority: "Consent",
              rentPence: 110000n,
            })
            const agreement = yield* signed(actor, branchId, tenancyId, "tenancy_renewal_addendum")
            yield* run({ _tag: "commitRenewal", signedAgreement: agreement })
            yield* run({ _tag: "recordDeath", evidence: "Death certificate" })
            assert.isNull(
              (yield* db.query.tenancyLifecycles.findFirst({ where: { tenancyId } }))?.nextActionOn,
            )
            assert.include((yield* view()).actions, "moveOut")
            const move = {
              _tag: "moveOut",
              on: days(today, -1),
              inspection: true,
              remarketAuthority: null,
              availableFrom: null,
              agreement: "Executor surrender",
            } as const
            yield* Effect.flip(run({ ...move, agreement: null }))
            yield* run(move)
            yield* Effect.flip(run({ _tag: "holdover" }))
            yield* run({ ...checkout, possession: "executor" })
            assert.equal((yield* view()).state.stage, "check_out_completed")
          }),
        ),
    )
    test.effect("cancels the inspection when voluntary notice is withdrawn", () =>
      withBooks(({ actor, tenancyId, organisationId }) =>
        Effect.gen(function* () {
          const { db, run } = yield* open(actor, tenancyId)
          yield* run(notice)
          yield* sweepTenancy(actor, tenancyId)
          yield* run({ _tag: "withdrawNotice", mutualConsent: "Signed" })
          assert.lengthOf(
            yield* db.query.diaryEvents.findMany({
              where: { organisationId, kind: "check_out", status: "cancelled" },
            }),
            1,
          )
        }),
      ),
    )
    for (const existing of [true, false]) {
      test.effect(
        "reconciles rent through vacate and withdraws only once, existing bill " + existing,
        () =>
          withBooks(({ actor, branchId, tenancyId }) =>
            Effect.gen(function* () {
              const { db, run } = yield* open(actor, tenancyId)
              const on = "2026-08-01"
              yield* db
                .update(tenancies)
                .set({ firstRentDueDate: on, nextRentDueDate: on })
                .where(eq(tenancies.id, tenancyId))
              const due = {
                tenancyId,
                branchId,
                kind: "rent_demand" as const,
                idempotencyKey: "cycle",
                description: "Rent",
                amountPence: 100001n,
                vat: "exempt" as const,
                inclusive: true,
                dueDate: on,
              }
              if (existing) yield* createCharge(actor, due)
              yield* run({
                ...notice,
                servedOn: "2026-07-01",
                deemedOn: "2026-07-01",
                expiresOn: on,
              })
              if (!existing) yield* createCharge(actor, due)
              const total = () =>
                outstandingRent(actor, { branchId, tenancyId }).pipe(
                  Effect.map((items) => items.reduce((n, i) => n + i.balancePence, 0n)),
                )
              assert.equal(yield* total(), 3562n)
              yield* Effect.flip(
                createCharge(actor, { ...due, idempotencyKey: "after", dueDate: days(on, 1) }),
              )
              const input = {
                tenancyId,
                version: (yield* getTenancy(actor, tenancyId)).version,
                idempotencyKey: "withdraw-once",
                command: { _tag: "withdrawNotice" as const, mutualConsent: "both parties signed" },
              }
              yield* executeLifecycle(actor, input)
              yield* executeLifecycle(actor, input)
              assert.equal(yield* total(), 100001n)
              assert.equal((yield* getTenancy(actor, tenancyId)).nextRentDueDate, "2026-08-29")
            }),
          ),
      )
    }
    test.effect("schedules each expiry window once and appends an unchanged periodic term", () =>
      withBooks(({ actor, tenancyId }) =>
        Effect.gen(function* () {
          const { db, view } = yield* open(actor, tenancyId)
          const endDate = days(today, 90)
          yield* db
            .update(tenancies)
            .set({ tenancyType: "assured_shorthold", termMonths: 12, endDate })
            .where(eq(tenancies.id, tenancyId))
          yield* db.insert(tenancyTerms).values({
            id: "initial_" + tenancyId,
            tenancyId,
            startDate: "2026-01-01",
            endDate,
            rentPence: 100001n,
            termMonths: 12,
          })
          for (const [elapsed, alert] of [
            [0, 90],
            [30, 60],
            [91, null],
          ] as const) {
            yield* Effect.gen(function* () {
              yield* TestClock.setTime(Date.parse(days(today, elapsed) + "T12:00:00Z"))
              assert.isTrue(yield* sweepTenancy(actor, tenancyId))
              assert.isFalse(yield* sweepTenancy(actor, tenancyId))
              assert.equal((yield* view()).state.expiryAlert, alert)
            }).pipe(Effect.provide(TestClock.layer()))
          }
          const t = yield* getTenancy(actor, tenancyId)
          assert.equal(t.tenancyType, "assured_periodic")
          assert.equal(t.originalTermStartDate, "2026-01-01")
          assert.equal(t.startDate, days(endDate, 1))
          assert.isNull(t.endDate)
          assert.equal(t.rentPence, 100001n)
          assert.lengthOf(yield* db.query.tenancyTerms.findMany({ where: { tenancyId } }), 2)
        }),
      ),
    )
    test.effect(
      "rolls forward the next expiry after a signed renewal and keeps the original term",
      () =>
        withBooks(({ actor, tenancyId, branchId }) =>
          Effect.gen(function* () {
            const { run, db } = yield* open(actor, tenancyId)
            yield* db
              .update(tenancies)
              .set({ tenancyType: "company_let", endDate: days(today, -1), termMonths: 12 })
              .where(eq(tenancies.id, tenancyId))
            yield* run({
              _tag: "renew",
              months: 12,
              startDate: today,
              feePence: 0n,
              authority: "landlord approval",
              rentPence: 105001n,
            })
            yield* Effect.flip(run({ _tag: "commitRenewal", signedAgreement: "forged" }))
            const agreement = yield* signed(actor, branchId, tenancyId, "tenancy_renewal_addendum")
            yield* run({ _tag: "commitRenewal", signedAgreement: agreement })
            const t = yield* getTenancy(actor, tenancyId)
            assert.equal(
              (yield* db.query.workflowRequests.findFirst({ where: { sourceId: agreement } }))
                ?.resultId,
              tenancyId,
            )
            assert.equal(t.originalTermStartDate, "2026-01-01")
            assert.equal(t.rentPence, 105001n)
            const row = yield* db.query.tenancyLifecycles.findFirst({ where: { tenancyId } })
            assert.equal(row?.nextActionOn, t.renewalReminderDate)
            assert.isNotNull(row?.nextActionOn)
          }),
        ),
    )
    test.effect("cancels a live rent review using the committed version on notice", () =>
      withBooks(({ actor, tenancyId: id, instructionId }) =>
        Effect.gen(function* () {
          const { run, db, view } = yield* open(actor, id)
          yield* db
            .update(instructions)
            .set({ ownershipVerifiedAt: new Date(), signedAt: new Date() })
            .where(eq(instructions.id, instructionId))
          yield* db.insert(tenancyTerms).values({
            id: "term_" + id,
            tenancyId: id,
            startDate: "2026-01-01",
            rentPence: 100001n,
          })
          const tenancyId = TenancyId.make(id)
          yield* configureReview(
            actor,
            S.decodeUnknownSync(S.toType(RentReviewSetup))({
              ...terms,
              tenancyId,
              idempotencyKey: "setup-review",
              periodAnchor: "2026-01-01",
              emailConsents: [],
              doNotEmail: [],
              authorityReference: "Signed agreement",
            }),
          )
          const { caseId } = yield* createReview(actor, {
            tenancyId,
            idempotencyKey: "open-review",
          })
          const result = yield* run(notice)
          assert.isFalse((yield* view()).state.rentSyncDue)
          assert.equal(
            (yield* db.query.rentIncreaseSettings.findFirst({ where: { tenancyId } }))
              ?.lifecycleVersion,
            result.version,
          )
          assert.equal(
            (yield* getReview(actor, caseId)).state.reason,
            "TENANT_VACATING_BEFORE_EFFECTIVE_DATE",
          )
        }),
      ),
    )
    test.effect("accepts custody changes after handover and requires every live key once", () =>
      withBooks(({ actor, organisationId, branchId, propertyId, tenancyId, lead }) =>
        Effect.gen(function* () {
          const { run, db } = yield* open(actor, tenancyId)
          yield* run(setup)
          const keySetId = "new_" + tenancyId
          yield* db
            .insert(keySets)
            .values({ id: keySetId, branchId, organisationId, propertyId, tag: "New" })
          yield* checkoutTenancyKeys(actor, {
            branchId,
            propertyId,
            tenancyId,
            keySetId,
            holderPartyId: lead,
            blockId: null,
          })
          yield* run(notice)
          yield* sweepTenancy(actor, tenancyId)
          yield* Effect.flip(run(checkout))
          yield* run({ ...checkout, keys: [{ id: keySetId, status: "returned" }] })
          assert.isEmpty(yield* listTenancyKeys(actor, tenancyId))
        }),
      ),
    )
    test.effect(
      "locks access, rejects stale or changed requests, records a single audit and outbox event",
      () =>
        withBooks(({ actor, tenancyId }) =>
          Effect.gen(function* () {
            const { view, db } = yield* open(actor, tenancyId)
            const first = yield* view()
            assert.equal(first.source.rentPence, 100001n)
            assert.equal(S.encodeSync(LifecycleView)(first).source.rentPence, "100001")
            const input = {
              tenancyId,
              command: setup,
              version: first.source.version,
              idempotencyKey: "fixed-key",
            }
            for (const denied of [
              { ...actor, branchIds: [] },
              { ...actor, organisationId: OrganisationId.make("other") },
              { ...actor, role: "accounts" as const },
            ]) {
              yield* Effect.flip(executeLifecycle(denied, input))
            }
            yield* Effect.flip(loadLifecycle(actor, "ten_missing"))
            const one = yield* executeLifecycle(actor, input)
            assert.deepEqual(yield* executeLifecycle(actor, input), one)
            yield* Effect.flip(executeLifecycle(actor, { ...input, command: notice }))
            yield* Effect.flip(
              executeLifecycle(actor, { ...input, idempotencyKey: "different-key" }),
            )
            assert.lengthOf(
              yield* db.query.tenancyLifecycleEvents.findMany({ where: { tenancyId } }),
              1,
            )
            assert.lengthOf(
              yield* db.query.auditEvents.findMany({ where: { entityId: tenancyId } }),
              1,
            )
            assert.lengthOf(
              yield* db.query.outboxEvents.findMany({ where: { entityId: tenancyId } }),
              1,
            )
          }),
        ),
    )
    test.effect(
      "reconciles issued keys, checks meters and blocks closure when checks are unavailable",
      () =>
        withBooks(({ actor, branchId, propertyId, organisationId, lead, tenancyId }) =>
          Effect.gen(function* () {
            const { db, view, run } = yield* open(actor, tenancyId)
            const keySetId = "keys_" + tenancyId
            yield* db
              .insert(keySets)
              .values({ id: keySetId, branchId, organisationId, propertyId, tag: "Front" })
            yield* checkoutTenancyKeys(actor, {
              branchId,
              propertyId,
              tenancyId,
              keySetId,
              holderPartyId: lead,
              blockId: null,
            })
            yield* Effect.flip(run(setup))
            yield* run({ ...setup, keySets: [keySetId] })
            yield* run(notice)
            assert.isTrue(yield* sweepTenancy(actor, tenancyId))
            assert.isFalse(yield* sweepTenancy(actor, tenancyId))
            yield* Effect.flip(run(checkout))
            yield* Effect.flip(
              run({ ...checkout, meters: [], keys: [{ id: keySetId, status: "lost" }] }),
            )
            assert.lengthOf(yield* listTenancyKeys(actor, tenancyId), 1)
            const deps = yield* LifecycleDependencies
            const offline = {
              ...deps,
              intakeMaintenance: () => Effect.fail(failure("UNAVAILABLE", "Offline")),
            }
            yield* run({ ...checkout, keys: [{ id: keySetId, status: "lost" }] }).pipe(
              Effect.provideService(LifecycleDependencies, offline),
            )
            assert.isEmpty(yield* listTenancyKeys(actor, tenancyId))
            assert.isTrue((yield* view()).state.maintenanceDue)
            assert.isFalse(
              yield* sweepTenancy(actor, tenancyId).pipe(
                Effect.provideService(LifecycleDependencies, offline),
              ),
            )
            assert.isTrue(yield* sweepTenancy(actor, tenancyId))
            assert.isFalse(yield* sweepTenancy(actor, tenancyId))
            assert.isFalse((yield* view()).state.maintenanceDue)
            assert.lengthOf(
              yield* db.query.maintenanceIssues.findMany({ where: { organisationId } }),
              1,
            )
            yield* run({ _tag: "propose", lines: [], authority: "landlord" })
            assert.equal((yield* view()).state.settlement?.stage, "released")
            yield* Effect.flip(
              run({ _tag: "terminate" }).pipe(
                Effect.provideService(LifecycleDependencies, {
                  ...deps,
                  getClosingStatus: () => Effect.fail(failure("UNAVAILABLE", "offline")),
                }),
              ),
            )
            yield* run({ _tag: "terminate" })
            assert.equal((yield* view()).state.stage, "terminated")
            assert.isNull((yield* getTenancy(actor, tenancyId)).nextRentDueDate)
            yield* Effect.flip(run(notice))
          }),
        ),
    )
    test.effect(
      "uses WF08 for insured dispute, rolls back partial postings and closes only after the award",
      () =>
        withBooks(({ actor, branchId, tenancyId }) =>
          Effect.gen(function* () {
            const { db, run, view } = yield* open(actor, tenancyId, 100000n)
            const scope = { branchId, tenancyId }
            const deposit = yield* createCharge(actor, {
              ...scope,
              idempotencyKey: "charge",
              kind: "deposit_invoice",
              dueDate: today,
              amountPence: 100000n,
              vat: "exempt",
              inclusive: true,
              description: "Deposit",
            })
            yield* recordReceipt(actor, {
              ...scope,
              idempotencyKey: "cash",
              kind: "deposit_receipt",
              reference: "Payment",
              paymentDate: today,
              amountPence: 100000n,
            })
            yield* remitDeposit(actor, {
              ...scope,
              idempotencyKey: "protect",
              scheme: "DPS",
              reference: "123",
              invoiceId: deposit.id,
              insured: true,
              informationServed: true,
            })
            yield* run(setup)
            yield* run(notice)
            yield* sweepTenancy(actor, tenancyId)
            yield* run(checkout)
            yield* Effect.flip(
              run({
                _tag: "propose",
                lines: [{ ...line, amountPence: 100001n }],
                authority: "signed",
              }),
            )
            const receipt = yield* run({ _tag: "propose", lines: [line], authority: "signed" })
            const old = receipt.reviewUrl?.split("/").at(-1) ?? ""
            const review = yield* depositReview(old)
            assert.equal(review.refundPence, 70000n)
            assert.notProperty(review.lines[0] ?? {}, "evidence")
            yield* db
              .update(depositReviewLinks)
              .set({ expiresAt: new Date(0) })
              .where(eq(depositReviewLinks.tenancyId, tenancyId))
            yield* Effect.flip(depositReview(old))
            yield* Effect.flip(
              depositRespond({
                token: old,
                idempotencyKey: "expired-key",
                response: { disputed: [], reason: null },
              }),
            )
            const token = (yield* run({ _tag: "reviewLink" })).reviewUrl?.split("/").at(-1) ?? ""
            yield* Effect.flip(depositReview(old))
            const input = {
              token,
              idempotencyKey: "resident-key",
              response: { disputed: ["d1"], reason: "Already damaged" },
            }
            yield* depositRespond(input)
            yield* depositRespond(input)
            yield* Effect.flip(depositRespond({ ...input, idempotencyKey: "different" }))
            yield* Effect.flip(depositReview(token))
            const deps = yield* LifecycleDependencies
            const cmd: Action<"release"> = { _tag: "release", reference: "Bank evidence" }
            yield* Effect.flip(
              run(cmd).pipe(
                Effect.provideService(LifecycleDependencies, {
                  ...deps,
                  releaseDeposit: (user, i) =>
                    i.recipient === "tenant"
                      ? Effect.fail(failure("ACCOUNTING_FAILED", "lost connection"))
                      : deps.releaseDeposit(user, i),
                }),
              ),
            )
            assert.equal((yield* getTenancyBalances(actor, scope)).depositPence, 100000n)
            const version = (yield* view()).source.version
            const request = { tenancyId, version, idempotencyKey: "payment-one", command: cmd }
            yield* executeLifecycle(actor, request)
            yield* executeLifecycle(actor, request)
            assert.equal((yield* getTenancyBalances(actor, scope)).suspensePence, 30000n)
            yield* Effect.flip(run(cmd))
            yield* Effect.flip(run({ _tag: "terminate" }))
            yield* run({ _tag: "disputeFiled", caseReference: "DPS1" })
            yield* run({
              _tag: "adjudicate",
              awards: [{ lineId: "d1", amountPence: 0n }],
              document: "DPS ruling",
            })
            yield* run(cmd)
            assert.equal((yield* getTenancyBalances(actor, scope)).suspensePence, 0n)
            yield* run({ _tag: "terminate" })
            assert.equal((yield* getTenancy(actor, tenancyId)).status, "terminated")
            assert.lengthOf(
              yield* db
                .select()
                .from(depositReviewLinks)
                .where(eq(depositReviewLinks.tenancyId, tenancyId)),
              2,
            )
          }),
        ),
    )
    test.effect("enforces the continuing lead, retains party history and withdraws notice", () =>
      withBooks(({ actor, lead, organisationId, tenancyId, branchId, propertyId }) =>
        Effect.gen(function* () {
          const { run, db, view } = yield* open(actor, tenancyId, 100001n)
          const other = "other_" + tenancyId,
            incoming = "new_" + tenancyId
          yield* db
            .update(tenancies)
            .set({ depositPayerPartyId: lead })
            .where(eq(tenancies.id, tenancyId))
          yield* db.insert(parties).values(
            [other, incoming].map((id) => ({
              id,
              organisationId,
              displayName: id,
              email: id === incoming ? "incoming@example.test" : "continuing@example.test",
              kind: "person",
            })),
          )
          yield* db.insert(tenancyParties).values({ tenancyId, partyId: other, role: "tenant" })
          const keySetId = "front_" + tenancyId
          yield* db
            .insert(keySets)
            .values({ id: keySetId, branchId, organisationId, propertyId, tag: "Front" })
          yield* checkoutTenancyKeys(actor, {
            branchId,
            propertyId,
            tenancyId,
            keySetId,
            holderPartyId: lead,
            blockId: null,
          })
          const swap: Action<"sharerSwap"> = {
            _tag: "sharerSwap",
            outgoingId: lead,
            incomingId: incoming,
            leadTenantId: other,
            consent: "letter",
            contactProof: "Contact verified",
            households: 2,
            feePence: 0n,
            reasonableCost: null,
            tenantRequest: null,
          }
          yield* Effect.flip(run({ ...swap, leadTenantId: incoming }))
          yield* Effect.flip(run({ ...swap, feePence: 5001n, tenantRequest: "letter" }))
          yield* run(swap)
          assert.equal((yield* view()).state.stage, "sharer_swap_in_progress")
          const complete: Action<"completeSwap"> = {
            _tag: "completeSwap",
            dateOfBirth: "1990-05-14",
            method: "home_office_share_code",
            checkedOn: today,
            rightToRent: "verified status",
            referencing: "approved",
            annualIncomePence: 4000000n,
            keyTransfers: [{ keySetId, proof: "Signed handover" }],
            deed: "signed",
            expiresOn: days(today, 150),
            depositTransfer: "Scheme has accepted the transfer",
          }
          yield* Effect.flip(run(complete))
          yield* run({ _tag: "cancelSwap", reason: "Changed request" })
          yield* run(swap)
          const deed = yield* signed(
            actor,
            branchId,
            tenancyId,
            "tenancy_assignment_deed",
            tenancyId,
            ["continuing@example.test", "incoming@example.test"],
          )
          const ready = { ...complete, deed }
          yield* Effect.flip(run({ ...ready, keyTransfers: [] }))
          assert.equal((yield* listTenancyKeys(actor, tenancyId))[0]?.holderPartyId, lead)
          yield* Effect.flip(run({ ...ready, annualIncomePence: 1n }))
          yield* Effect.flip(run({ ...ready, depositTransfer: null }))
          yield* Effect.flip(run({ ...ready, dateOfBirth: today }))
          yield* Effect.flip(run({ ...ready, checkedOn: days(today, -29) }))
          yield* Effect.flip(run({ ...ready, expiresOn: days(today, -1) }))
          yield* db
            .update(parties)
            .set({ email: "unrelated@example.test" })
            .where(eq(parties.id, incoming))
          yield* Effect.flip(run(ready))
          yield* db
            .update(parties)
            .set({ email: "incoming@example.test" })
            .where(eq(parties.id, incoming))
          assert.equal((yield* getTenancy(actor, tenancyId)).leadTenantId, lead)
          assert.isNull(
            (yield* db.query.workflowRequests.findFirst({ where: { sourceId: deed } }))?.resultId,
          )
          yield* run(ready)
          assert.equal(
            (yield* db.query.workflowRequests.findFirst({ where: { sourceId: deed } }))?.resultId,
            tenancyId,
          )
          assert.equal((yield* listTenancyKeys(actor, tenancyId))[0]?.holderPartyId, incoming)
          const t = yield* getTenancy(actor, tenancyId)
          assert.equal(t.leadTenantId, other)
          assert.equal(t.parties.find((p) => p.partyId === lead)?.movedOutDate, today)
          assert.equal(
            t.parties.find((p) => p.partyId === incoming)?.dateOfBirth,
            complete.dateOfBirth,
          )
          const checks = yield* db.query.lettingChecks.findMany({
            where: { subjectId: tenancyId, partyId: incoming, current: true },
          })
          assert.sameMembers(
            checks.map((c) => c.result),
            ["passed", "time_limited"],
          )
          assert.isNotEmpty(
            yield* db.query.lettingReminders.findMany({
              where: { subjectId: tenancyId, kind: "right:" + incoming },
            }),
          )
          const messages = yield* db.query.outboundMessages.findMany({
            where: {
              organisationId,
              relatedId: tenancyId,
              template: "lettings",
              relatedEntity: "tenancy",
            },
          })
          assert.equal(messages[0]?.toAddress, "incoming@example.test")
          assert.equal((yield* view()).state.piDue, days(today, 30))
          const serve: Action<"servePI"> = {
            _tag: "servePI",
            certificate: "Signed certificate",
            roster: "Updated roster",
            recipients: [other, incoming, lead],
          }
          yield* Effect.flip(run({ ...serve, recipients: [other, incoming] }))
          yield* Effect.flip(run({ ...serve, recipients: [other, lead, lead] }))
          yield* run(serve)
          assert.isNull((yield* view()).state.piDue)
          yield* run(notice)
          yield* run({ _tag: "withdrawNotice", mutualConsent: "both signatures" })
          assert.equal((yield* view()).state.stage, "active")
          assert.isNull((yield* getTenancy(actor, tenancyId)).vacateDate)
        }),
      ),
    )
  })
})
