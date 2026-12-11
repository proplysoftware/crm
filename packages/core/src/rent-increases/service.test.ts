import { PDFDocument } from "pdf-lib"
import { assert, describe, layer } from "@effect/vitest"
import { Clock, Effect, Layer, Schema } from "effect"

import { OrganisationId } from "@proply/contracts/appraisal"
import {
  MandateCommand,
  RentReviewSetup,
  TenancyId,
  type ReviewAction,
} from "@proply/contracts/rent-increases"
import {
  Database,
  eq,
  instructions,
  tenancies,
  tenancyParties,
  tenancyTerms,
  outboundMessages,
} from "@proply/db"
import { DAY_MS } from "../units"
import { createCharge, getTenancyBalances, recordReceipt } from "../accounting"
import { withBooks } from "../accounting/fixtures"
import { dispatchQueuedMessages } from "../appraisal/services/messages"
import { hasDatabase } from "../appraisal/services/test-fixtures"
import { ScenarioServices } from "../appraisal/services/test-scenarios"
import { RentReviewBilling, RentReviewBillingLive } from "./billing"
import { scriptedHttpClient, envLayer } from "../integrations/testing"
import { processMandates } from "./collections"
import { REVIEW } from "./config"
import { proposal, terms } from "./fixtures"
import { processRequests, uncontestedExpirySweep, preAnniversarySweep } from "./jobs"
import { reviewLink } from "./links"
import {
  rentForecast,
  getReview,
  listReviews,
  portalDocument,
  portalReview,
  staffDocument,
} from "./queries"
import { changeReview, createReview, respondReview, syncRentReviewLifecycle } from "./service"
import { configureReview, previewReview } from "./source"

const scenario = Layer.merge(ScenarioServices(), RentReviewBillingLive)

describe.skipIf(!hasDatabase)("rent review transactions", () => {
  layer(scenario, { excludeTestServices: true })("workflow", (test) => {
    for (const scenarioName of [
      "last day",
      "retried last day",
      "early departure",
      "old standing order",
      "replacement",
      "full cycle",
    ])
      test.effect(
        scenarioName + " with a signed notice, isolated evidence, replay and linked billing",
        () =>
          withBooks((b) =>
            Effect.gen(function* () {
              const lastDay = scenarioName === "last day" || scenarioName === "retried last day"
              const db = yield* Database
              const actor = b.actor
              const tenancyId = TenancyId.make(b.tenancyId)
              const dispatchedAt = "2026-12-11T10:00:00.000Z"
              let time = Date.parse(dispatchedAt)
              const current = yield* Clock.Clock
              const clock: Clock.Clock = {
                sleep: (d) => current.sleep(d),
                currentTimeNanosUnsafe: () => BigInt(time) * 1000000n,
                currentTimeNanos: Effect.sync(() => BigInt(time) * 1000000n),
                monotonicTimeNanosUnsafe: () => current.monotonicTimeNanosUnsafe(),
                monotonicTimeNanos: current.monotonicTimeNanos,
                currentTimeMillis: Effect.sync(() => time),
                currentTimeMillisUnsafe: () => time,
              }
              yield* db
                .update(instructions)
                .set({ ownershipVerifiedAt: new Date(time), signedAt: new Date(time) })
                .where(eq(instructions.id, b.instructionId))
              yield* db.insert(tenancyTerms).values({
                id: "term_" + b.tenancyId,
                tenancyId,
                startDate: "2026-01-01",
                rentPence: 100001n,
              })
              const setup = Schema.decodeUnknownSync(Schema.toType(RentReviewSetup))({
                ...terms,
                paymentMethod:
                  lastDay || scenarioName === "old standing order"
                    ? "standing_order"
                    : "direct_debit",
                tenancyId,
                idempotencyKey: "setup",
                periodAnchor: "2026-01-01",
                emailConsents: [],
                doNotEmail: [],
                authorityReference: "Agreement",
              })
              const sent: MandateCommand[] = []
              const send = () =>
                processMandates().pipe(
                  Effect.provide(
                    scriptedHttpClient((call) => {
                      const data = Schema.decodeUnknownSync(Schema.fromJsonString(MandateCommand))(
                        call.body,
                      )
                      assert.equal(call.headers["idempotency-key"], data.requestId)
                      sent.push(data)
                      return {
                        status: 200,
                        json: {
                          ...Schema.encodeSync(MandateCommand)(data),
                          requestId: sent.length === 1 ? "incorrect" : data.requestId,
                          status:
                            data.action === "prepare"
                              ? "prepared"
                              : data.action === "activate"
                                ? "active"
                                : "cancelled",
                          receiptId: "receipt",
                          collectionDate: data.earliestCollection,
                          noticeReference: "notice",
                        },
                      }
                    }),
                  ),
                )
              yield* Effect.gen(function* () {
                yield* configureReview(actor, setup)
                const preview = yield* previewReview(actor, {
                  tenancyId,
                  method: "hand_delivery",
                  dispatchedAt,
                })
                const effectiveDate = preview.earliestValidEffectiveDate
                const open = { tenancyId, idempotencyKey: "open" }
                if (scenarioName === "early departure") {
                  assert.equal(yield* preAnniversarySweep(), 1)
                  assert.equal(yield* preAnniversarySweep(), 0)
                  const first = (yield* listReviews(actor, { tenancyId })).items[0]
                  if (!first) return yield* Effect.die("Expected automatic review")
                  const transition = {
                    type: "proposal",
                    proposal: { ...proposal, plannedDispatchAt: dispatchedAt, effectiveDate },
                  } as const
                  yield* changeReview(actor, {
                    ...first,
                    action: transition,
                    idempotencyKey: "proposal",
                  })
                  const vacateDate = "2026-12-30"
                  yield* db
                    .update(tenancies)
                    .set({ version: 2, vacateDate, status: "ending" })
                    .where(eq(tenancies.id, tenancyId))
                  const input = {
                    organisationId: actor.organisationId,
                    branchId: b.branchId,
                    tenancyId,
                    version: 2,
                    status: "ending",
                    vacateDate,
                  } as const
                  for (const stale of [
                    { ...input, version: 1 },
                    { ...input, vacateDate: "2026-12-29" },
                  ]) {
                    const failure = yield* Effect.flip(syncRentReviewLifecycle(actor, stale))
                    assert.equal(failure.code, "STALE_REVIEW")
                  }
                  assert.equal((yield* getReview(actor, first.caseId)).status, "DraftProposed")
                  yield* syncRentReviewLifecycle(actor, input)
                  yield* syncRentReviewLifecycle(actor, input)
                  yield* db.update(tenancies).set({ version: 3 }).where(eq(tenancies.id, tenancyId))
                  yield* syncRentReviewLifecycle(actor, input)
                  const withdrawn = yield* getReview(actor, first.caseId)
                  assert.equal(withdrawn.status, "WithdrawnByLandlord")
                  assert.equal(withdrawn.history.filter((h) => h.event === "withdrawn").length, 1)
                  assert.equal(withdrawn.revisions.length, 0)
                  return
                }
                let result = yield* createReview(actor, open)
                const { caseId } = result
                assert.deepEqual(yield* createReview(actor, open), result)
                assert.equal(
                  (yield* Effect.flip(
                    createReview(actor, { ...open, idempotencyKey: "duplicate" }),
                  )).code,
                  "ACTIVE_RENT_INCREASE_CASE_EXISTS",
                )
                assert.equal(
                  (yield* Effect.flip(
                    createReview(actor, { ...open, tenancyId: TenancyId.make("ten_bad") }),
                  )).code,
                  "IDEMPOTENCY_CONFLICT",
                )
                assert.equal(
                  (yield* listReviews(actor, { tenancyId })).items[0]?.currentRentPence,
                  100001n,
                )
                for (const denied of [
                  { ...actor, branchIds: [] },
                  { ...actor, organisationId: OrganisationId.make("other") },
                ]) {
                  assert.equal((yield* Effect.flip(getReview(denied, caseId))).status, 404)
                  assert.equal((yield* listReviews(denied, {})).items.length, 0)
                  assert.equal((yield* Effect.flip(createReview(denied, open))).status, 404)
                }
                const cmd = (action: ReviewAction) => ({
                  ...result,
                  idempotencyKey: "cmd" + result.version,
                  action,
                })
                const run = (action: ReviewAction) => changeReview(actor, cmd(action))
                result = yield* run({
                  type: "proposal",
                  proposal: { ...proposal, plannedDispatchAt: dispatchedAt, effectiveDate },
                })
                result = yield* run({ type: "request-approval" })
                const negotiator = { ...actor, role: "negotiator" } as const
                assert.equal(
                  (yield* Effect.flip(
                    reviewLink(negotiator, { caseId, partyId: b.owner, revoke: false }),
                  )).status,
                  403,
                )
                const link = yield* reviewLink(actor, { caseId, partyId: b.owner, revoke: false })
                if (!link) return yield* Effect.die("Expected owner link")
                const msgId = "msg_" + caseId
                yield* db.insert(outboundMessages).values({
                  id: msgId,
                  organisationId: b.organisationId,
                  channel: "email",
                  toAddress: "example@example.test",
                  template: "rent_review",
                  relatedId: caseId,
                  relatedEntity: "rent_increase",
                  body: "Private invitation " + link.token,
                })
                yield* dispatchQueuedMessages()
                assert.equal(
                  (yield* db.query.outboundMessages.findFirst({ where: { id: msgId } }))?.body,
                  "Private link removed",
                )
                const failedId = msgId + "_failed"
                yield* db.insert(outboundMessages).values({
                  id: failedId,
                  organisationId: b.organisationId,
                  channel: "email",
                  toAddress: "example@example.test",
                  template: "rent_review",
                  relatedId: caseId,
                  relatedEntity: "rent_increase",
                  body: "Invitation failed",
                  status: "failed",
                })
                yield* processRequests()
                yield* processRequests()
                assert.equal(
                  (yield* db.query.outboundMessages.findFirst({ where: { id: failedId } }))?.status,
                  "manual_follow_up",
                )
                assert.equal(
                  (yield* db.query.tasks.findMany({
                    where: { organisationId: b.organisationId, kind: "rent_review" },
                  })).filter((t) => t.title.startsWith("Rent review email failed")).length,
                  1,
                )
                const cancelledId = msgId + "_queued"
                yield* db.insert(outboundMessages).values({
                  id: cancelledId,
                  organisationId: b.organisationId,
                  channel: "email",
                  toAddress: "example@example.test",
                  template: "rent_review",
                  relatedId: caseId,
                  relatedEntity: "rent_increase",
                  body: "Queued " + link.token,
                })
                const decision = {
                  token: link.token,
                  idempotencyKey: "approve",
                  action: { type: "landlord-decision", decision: { decision: "approve" } },
                } as const
                assert.isTrue((yield* portalReview(link.token)).canRespond)
                assert.equal(
                  (yield* Effect.flip(
                    respondReview({ ...decision, action: { type: "tenant-accept" } }),
                  )).code,
                  "LINK_INACTIVE",
                )
                result = yield* respondReview(decision)
                const cancelled = yield* db.query.outboundMessages.findFirst({
                  where: { id: cancelledId },
                })
                assert.equal(cancelled?.status, "cancelled")
                assert.equal(cancelled?.body, "Private link removed")
                assert.deepEqual(yield* respondReview(decision), result)
                assert.equal(
                  (yield* Effect.flip(respondReview({ ...decision, idempotencyKey: "again" })))
                    .code,
                  "LINK_INACTIVE",
                )
                result = yield* run({ type: "sign", signature: "Agent" })
                const signed = (yield* getReview(actor, caseId)).documents.find(
                  (d) => d.kind === "signed_form_4a",
                )
                if (!signed) return yield* Effect.die("Expected notice")
                const evidence = (yield* staffDocument(actor, caseId, signed.id)).base64
                const serve = {
                  type: "serve",
                  dispatchedAt,
                  witness: "Witness",
                  formHash: signed.hash,
                  evidence,
                  proof: [{ partyId: b.lead, receipt: "Delivered", tracking: null }],
                } as const
                assert.equal(
                  (yield* Effect.flip(run({ ...serve, formHash: "invalid" }))).code,
                  "SERVICE_PROOF_REQUIRED",
                )
                result = yield* run(serve)
                if (scenarioName === "full cycle") {
                  assert.equal(yield* send(), 0)
                  assert.equal(yield* send(), 0)
                  assert.equal(sent.length, 1)
                  time += REVIEW.providerRetryMs
                  assert.equal(yield* send(), 1)
                  assert.deepEqual(sent[0], sent[1])
                  assert.equal(yield* send(), 0)
                }
                const served = yield* getReview(actor, caseId)
                assert.equal(served.documents.filter((d) => d.kind === "evidence").length, 1)
                if (scenarioName === "replacement") {
                  result = yield* run({
                    type: "invalidate",
                    defect: "SHORT_NOTICE_PERIOD",
                    reason: "First delivery missed",
                  })
                  const clone = cmd({
                    type: "clone-reserve",
                    method: "hand_delivery",
                    plannedDispatchAt: "2027-01-25T10:00:00Z",
                  })
                  const fresh = yield* changeReview(actor, clone)
                  assert.deepEqual(yield* changeReview(actor, clone), fresh)
                  assert.notEqual(fresh.caseId, caseId)
                  const replaced = yield* getReview(actor, fresh.caseId)
                  assert.equal(replaced.status, "NoticeReady")
                  assert.deepEqual(replaced.state.approvedBy, [b.owner])
                  assert.equal(replaced.state.approvedAt, served.state.approvedAt)
                  assert.isAbove(
                    replaced.state.proposal?.effectiveDate?.localeCompare(effectiveDate) ?? 0,
                    0,
                  )
                  assert.isNull(replaced.state.formHash)
                  assert.isNull(replaced.state.service)
                  assert.isTrue(replaced.documents.some((d) => d.kind === "form_4a"))
                  assert.isFalse(replaced.documents.some((d) => d.kind === "signed_form_4a"))
                  assert.isTrue(
                    (yield* getReview(actor, caseId)).documents.some(
                      (d) => d.id === signed.id && d.voided,
                    ),
                  )
                  return
                }
                const tenant = yield* reviewLink(actor, { caseId, partyId: b.lead, revoke: false })
                if (!tenant) return yield* Effect.die("Expected tenant link")
                if (lastDay)
                  yield* db
                    .update(tenancyParties)
                    .set({ movedOutDate: effectiveDate })
                    .where(eq(tenancyParties.tenancyId, tenancyId))
                const view = yield* portalReview(tenant.token)
                assert.isNull(view.projection)
                assert.equal(view.comparables.length, 0)
                assert.deepEqual(
                  view.documents.map((d) => d.kind),
                  ["signed_form_4a"],
                )
                assert.equal((yield* portalDocument(tenant.token, signed.id)).hash, signed.hash)
                const privateFile = served.documents.find((d) => d.kind === "evidence")
                if (!privateFile) return yield* Effect.die("Expected proof")
                assert.equal(
                  (yield* Effect.flip(portalDocument(tenant.token, privateFile.id))).status,
                  410,
                )
                yield* reviewLink(actor, { caseId, partyId: b.lead, revoke: true })
                assert.equal((yield* Effect.flip(portalReview(tenant.token))).status, 410)
                time = Date.parse(effectiveDate + "T10:00:00Z")
                if (lastDay) {
                  const candidate = (yield* listReviews(actor, { tenancyId })).candidates[0]
                  assert.equal(candidate?.tenants[0]?.id, b.lead)
                  const invite = yield* reviewLink(actor, {
                    caseId,
                    partyId: b.lead,
                    revoke: false,
                  })
                  if (!invite) return yield* Effect.die("Expected final day link")
                  assert.equal((yield* portalReview(invite.token)).status, "NoticeServed")
                  time += DAY_MS
                  assert.equal((yield* Effect.flip(portalReview(invite.token))).status, 410)
                  time -= DAY_MS
                }
                yield* uncontestedExpirySweep()
                const scheduled = yield* getReview(actor, caseId)
                assert.equal(scheduled.state.status, "ScheduledForEffectiveDate")
                result = { caseId, version: scheduled.version }
                const projected = yield* rentForecast(actor, { tenancyId })
                assert.equal(projected.items[0]?.rentPence, 111115n)
                assert.equal(
                  (yield* rentForecast({ ...actor, branchIds: [] }, { tenancyId })).items.length,
                  0,
                )
                assert.equal(
                  (yield* getTenancyBalances(actor, { branchId: b.branchId, tenancyId }))
                    .tenantPence,
                  0n,
                )
                const apply = cmd({ type: "apply" })
                const balances = () =>
                  getTenancyBalances(actor, { branchId: b.branchId, tenancyId })
                yield* createCharge(actor, {
                  tenancyId,
                  branchId: b.branchId,
                  idempotencyKey: "rent",
                  kind: "rent_demand",
                  dueDate: effectiveDate,
                  amountPence: 100001n,
                  description: "Rent",
                  vat: "exempt",
                  inclusive: true,
                })
                assert.equal((yield* balances()).tenantPence, 100001n)
                if (lastDay) {
                  const [saved] = yield* db
                    .update(tenancies)
                    .set({
                      status: "ending",
                      noticeServedDate: effectiveDate,
                      vacateDate: effectiveDate,
                      version: 2,
                    })
                    .where(eq(tenancies.id, tenancyId))
                    .returning()
                  if (!saved) return yield* Effect.die("No tenancy")
                  const lifecycle = {
                    organisationId: actor.organisationId,
                    branchId: b.branchId,
                    tenancyId,
                    version: saved.version,
                    status: "ending",
                    vacateDate: effectiveDate,
                  } as const
                  yield* syncRentReviewLifecycle(actor, lifecycle)
                  yield* syncRentReviewLifecycle(actor, lifecycle)
                }
                const failed = yield* Effect.flip(
                  changeReview(actor, apply).pipe(
                    Effect.provideService(RentReviewBilling, {
                      apply: () => Effect.succeed({ revisionId: "wrong" }),
                    }),
                  ),
                )
                assert.equal(failed.code, "BILLING_UNAVAILABLE")
                assert.equal((yield* getReview(actor, caseId)).revisions.length, 0)
                assert.equal((yield* balances()).tenantPence, 100001n)
                if (scenarioName === "retried last day") time += DAY_MS
                result = yield* changeReview(actor, apply)
                assert.deepEqual(yield* changeReview(actor, apply), result)
                yield* processRequests()
                const read = () => db.query.tenancies.findFirst({ where: { id: tenancyId } })
                assert.equal((yield* read())?.rentPence, 111115n)
                assert.equal((yield* getReview(actor, caseId)).revisions.length, 1)
                if (lastDay) {
                  assert.equal((yield* balances()).tenantPence, 3958n)
                  assert.equal(
                    (yield* getReview(actor, caseId)).revisions[0]?.billing?.transition.length,
                    1,
                  )
                  return
                }
                if (scenarioName === "old standing order") {
                  const bill = () =>
                    db.query.lettingInvoices.findMany({
                      where: { tenancyId, dueDate: effectiveDate, kind: "rent_demand" },
                    })
                  yield* recordReceipt(actor, {
                    branchId: b.branchId,
                    tenancyId,
                    kind: "rent_receipt",
                    amountPence: 100001n,
                    reference: "Standing order",
                    paymentDate: effectiveDate,
                    idempotencyKey: "old-rent",
                  })
                  time += REVIEW.standingCheckMs
                  yield* processRequests()
                  time += REVIEW.standingCheckMs
                  yield* processRequests()
                  const bills = yield* bill()
                  assert.equal(
                    bills.reduce((n, row) => n + row.balancePence, 0n),
                    11114n,
                  )
                  assert.isTrue(bills.every((row) => row.showInArrearsAfterDays === 5))
                  assert.equal(
                    (yield* getReview(actor, caseId)).history.filter(
                      (h) => h.note === "STANDING_ORDER_OLD_AMOUNT_DETECTED",
                    ).length,
                    1,
                  )
                  return
                }
                assert.equal(yield* send(), 1)
                assert.equal(sent.at(-1)?.action, "activate")
                assert.equal(sent.at(-1)?.preparationId, sent[0]?.requestId)
                assert.equal((yield* balances()).tenantPence, 111115n)
                const referral = cmd({
                  type: "tribunal-referral",
                  referral: {
                    reference: "FTT-1",
                    partyId: b.lead,
                    submittedDate: "2026-12-18",
                    lateAcceptanceReference: null,
                  },
                  evidence,
                })
                result = yield* changeReview(actor, referral)
                assert.deepEqual(yield* changeReview(actor, referral), result)
                assert.equal((yield* read())?.rentPence, 100001n)
                assert.isNull((yield* read())?.lastRentIncreaseEffectiveDate)
                assert.equal((yield* getReview(actor, caseId)).state.status, "ChallengedAtTribunal")
                assert.equal((yield* getReview(actor, caseId)).revisions.length, 2)
                assert.equal(yield* send(), 1)
                assert.equal(sent.at(-1)?.action, "cancel")
                assert.equal(yield* send(), 0)
                const pack = (yield* getReview(actor, caseId)).documents.find(
                  (d) => d.kind === "tribunal_pack",
                )
                if (!pack) return yield* Effect.die("Expected tribunal evidence")
                const packed = yield* staffDocument(actor, caseId, pack.id)
                const bundle = yield* Effect.promise(() =>
                  PDFDocument.load(Buffer.from(packed.base64, "base64")),
                )
                assert.isAtLeast(bundle.getPageCount(), 12)
                const order = {
                  determinationDate: effectiveDate,
                  effectiveDate,
                  orderedRentPence: 104321n,
                  marketRentPence: 104321n,
                  hardship: false,
                }
                const decide = {
                  type: "tribunal-determination",
                  determination: order,
                  evidence,
                } as const
                assert.equal(
                  (yield* Effect.flip(
                    run({ ...decide, determination: { ...order, orderedRentPence: 111116n } }),
                  )).code,
                  "TRIBUNAL_RENT_EXCEEDS_PROPOSED_CAP",
                )
                assert.equal(
                  (yield* Effect.flip(
                    run({ ...decide, determination: { ...order, effectiveDate: "2026-12-18" } }),
                  )).code,
                  "TRIBUNAL_BACKDATING_PROHIBITED_RRA",
                )
                result = yield* run(decide)
                yield* processRequests()
                yield* processRequests()
                assert.equal((yield* read())?.rentPence, 104321n)
                assert.equal((yield* balances()).tenantPence, 104321n)
                const determined = yield* getReview(actor, caseId)
                assert.equal(determined.revisions.length, 3)
                result = { caseId, version: determined.version }
                result = yield* run({
                  type: "remediate-invalid-applied",
                  defect: "WRONG_STATUTORY_FORM",
                  reason: "Defect discovered",
                  evidence,
                })
                assert.equal((yield* read())?.rentPence, 100001n)
                assert.equal((yield* balances()).tenantPence, 100001n)
                assert.equal(
                  (yield* Effect.flip(run({ type: "apply" }))).code,
                  "INVALID_TRANSITION",
                )
              }).pipe(
                Effect.provideService(Clock.Clock, clock),
                Effect.provide(
                  envLayer({
                    RENT_REVIEW_MANDATE_URL: "https://rent.example.test/mandate",
                    RENT_REVIEW_MANDATE_ORG: actor.organisationId,
                    RENT_REVIEW_MANDATE_SECRET: "test-only",
                  }),
                ),
              )
            }),
          ),
      )
  })
})
