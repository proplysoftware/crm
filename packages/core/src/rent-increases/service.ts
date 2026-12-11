import { isDeepStrictEqual } from "node:util"
import { Effect } from "effect"

import type { StaffActor } from "@proply/contracts/appraisal"
import {
  RentReviewSource,
  ReviewState,
  type PortalCommand,
  type RentReviewLifecycle,
  type ReviewCommand,
  type ReviewCreate,
  type ReviewEvent,
} from "@proply/contracts/rent-increases"
import {
  and,
  Database,
  eq,
  inArray,
  notInArray,
  rentIncreaseCases as cases,
  rentIncreaseDocuments as documents,
  rentIncreaseLinks as links,
  rentIncreaseSettings as settings,
  type tenancies,
} from "@proply/db"

import { addLondonDays, addLondonMonths, londonDate } from "../appraisal/domain/dates"
import { now } from "../platform"
import { createCharge } from "../accounting"
import { commitChange, scheduleBilling } from "./billing"
import { REVIEW } from "./config"
import { saveDocument, tribunalPack } from "./documents"
import { billingError, duplicate, forbidden, inactive, stale } from "./errors"
import { resolveLink } from "./links"
import { reviewTask } from "./tasks"
import { updateReminders } from "./reminders"
import { noOtherReview, sourceFor } from "./source"
import {
  atomic,
  encode,
  isManager,
  lockTenancy,
  makeId,
  once,
  readCase,
  record,
  sha256,
  staffAccess,
  staffScope,
  type ReviewCase,
} from "./store"
import {
  canContinue,
  closed,
  eligibility,
  initial,
  transition,
  type InternalAction,
} from "./transition"

const save = Effect.fn("RentIncrease.save")(function* (review: ReviewCase, fresh = false) {
  const db = yield* Database
  const { source: t, state: s } = review
  const values = {
    status: s.status,
    version: review.version,
    state: yield* encode(ReviewState, s),
    updatedAt: review.updatedAt,
    proposedRentPence: s.proposal?.proposedRentPence ?? null,
    effectiveDate: s.outcome?.effectiveDate ?? s.proposal?.effectiveDate ?? null,
  }
  if (fresh) {
    const rows = yield* db
      .insert(cases)
      .values({
        ...values,
        id: review.id,
        organisationId: t.organisationId,
        branchId: t.branchId,
        tenancyId: t.tenancyId,
        currentRentPence: t.rentPence,
        source: yield* encode(RentReviewSource, t),
        createdAt: review.updatedAt,
      })
      .onConflictDoNothing()
      .returning({ id: cases.id })
      .pipe(Effect.orDie)
    if (!rows.length) return yield* duplicate()
  } else {
    const rows = yield* db
      .update(cases)
      .set(values)
      .where(and(eq(cases.id, review.id), eq(cases.version, review.version - 1)))
      .returning({ id: cases.id })
      .pipe(Effect.orDie)
    if (!rows.length) return yield* stale()
  }
  if (fresh || closed(s.status) || s.status === "ChallengedAtTribunal") {
    const nextReview =
      s.status === "EffectiveAndApplied" && s.outcome
        ? addLondonDays(
            addLondonMonths(s.outcome.effectiveDate, REVIEW.intervalMonths),
            -REVIEW.triggerDays,
          )
        : closed(s.status)
          ? (s.deferredUntil ??
            addLondonMonths(londonDate(review.updatedAt), REVIEW.intervalMonths))
          : null
    yield* db
      .update(settings)
      .set({ nextReview })
      .where(
        and(eq(settings.organisationId, t.organisationId), eq(settings.tenancyId, t.tenancyId)),
      )
      .pipe(Effect.orDie)
  }
})

const finalise = Effect.fn("RentIncrease.finalise")(function* (
  review: ReviewCase,
  events: ReviewEvent[],
  actor: StaffActor | null,
  partyId?: string,
  note?: string,
) {
  const { state } = review
  const db = yield* Database
  if (
    events.some((event) =>
      [
        "reopened",
        "revision_requested",
        "proposed",
        "invalidated",
        "withdrawn",
        "remediated",
        "tribunal_referred",
        "negotiated_lower",
      ].includes(event),
    )
  ) {
    const keepNotice = events.includes("tribunal_referred") || events.includes("negotiated_lower")
    yield* db
      .update(documents)
      .set({ voided: true })
      .where(
        and(
          eq(documents.caseId, review.id),
          keepNotice
            ? inArray(documents.kind, ["payment_notice", "confirmation"])
            : notInArray(documents.kind, ["evidence", "certificate"]),
        ),
      )
      .pipe(Effect.orDie)
  }
  if (events.includes("proposed")) yield* saveDocument(review, "market_review")
  if (events.includes("notice_ready")) yield* saveDocument(review, "form_4a")
  if (events.includes("notice_served")) {
    yield* saveDocument(review, "certificate")
    const t = review.source
    if (t.reviewFeePence > 0n) {
      if (!actor) return yield* forbidden()
      yield* createCharge(actor, {
        branchId: t.branchId,
        tenancyId: t.tenancyId,
        idempotencyKey: "rent-review-fee:" + review.id,
        description: "Rent review " + t.reference,
        kind: "landlord_invoice",
        dueDate: londonDate(review.updatedAt),
        amountPence: t.reviewFeePence,
        vat: t.vatBps === 0 ? "exempt" : "standard",
        inclusive: true,
      }).pipe(Effect.mapError(billingError))
    }
  }
  if (events.includes("tribunal_referred") && review.source.serviceLevel === "fully_managed") {
    yield* tribunalPack(review, note).pipe(
      Effect.catch(() => reviewTask(review, "Compile the tribunal bundle manually", true)),
    )
  }
  if (events.includes("scheduled")) {
    yield* scheduleBilling(review)
    yield* saveDocument(review, "confirmation")
  }
  if (events.includes("withdrawn") && state.service) yield* saveDocument(review, "withdrawal")
  if (events.includes("invalidated") || events.includes("remediated"))
    yield* saveDocument(review, "correction")
  for (const event of events) yield* record(review, event, actor?.userId ?? null, partyId, note)
  yield* updateReminders(review, events)
  return { caseId: review.id, version: review.version }
})

export const openReview = Effect.fn("RentIncrease.open")(function* (
  t: typeof tenancies.$inferSelect,
  actor: StaffActor | null,
) {
  yield* noOtherReview(t.id)
  const source = yield* sourceFor(t)
  const at = yield* now
  const error = eligibility(source, londonDate(at), actor !== null)
  if (error) return yield* error
  const review = { id: makeId("ri"), source, state: initial, version: 1, updatedAt: at }
  yield* save(review, true)
  return yield* finalise(review, ["review_due"], actor)
})
export const createReview = (actor: StaffActor, input: ReviewCreate) =>
  once(
    staffScope(actor),
    input.idempotencyKey,
    { create: input },
    Effect.gen(function* () {
      yield* staffAccess(actor, true)
      const tenancy = yield* lockTenancy(actor.organisationId, actor.branchIds, input.tenancyId)
      return yield* openReview(tenancy, actor)
    }),
  )

const matchingFacts = (s: RentReviewSource) => ({
  property: s.propertyId,
  address: s.address,
  tenants: s.tenants,
  owners: s.owners,
  instructionId: s.instructionId,
  rent: s.rentPence,
  frequency: s.frequency,
  start: s.originalTermStartDate,
  lastIncrease: s.lastIncrease,
  service: s.serviceLevel,
  fee: s.feeBps,
  fixed: s.fixedFeePence,
  vat: s.vatInclusive,
})

export const changeLocked = Effect.fn("RentIncrease.changeLocked")(function* (
  old: ReviewCase,
  action: InternalAction,
  actor: StaffActor | null,
  partyId?: string,
) {
  const at = yield* now
  const original = old.source
  const t = yield* lockTenancy(original.organisationId, [original.branchId], original.tenancyId)
  const applied = old.state.status === "EffectiveAndApplied"
  const clone = action.type === "clone-reserve"
  if (applied || clone) yield* noOtherReview(t.id)
  const exit =
    action.type === "cancel-tenancy" || action.type === "invalidate" || action.type === "withdraw"
  const occupiedAt =
    action.type === "apply"
      ? old.state.outcome?.effectiveDate
      : action.type === "expire"
        ? old.state.proposal?.effectiveDate
        : undefined
  const source = exit || applied ? original : yield* sourceFor(t, { occupiedAt })
  if (!clone && !isDeepStrictEqual(matchingFacts(source), matchingFacts(original)))
    return yield* stale()
  if (clone) {
    const error = eligibility(source, londonDate(at), true)
    if (error) return yield* error
  }
  const evidence =
    "evidence" in action
      ? yield* saveDocument({ ...old, updatedAt: at }, "evidence", [], action.evidence)
      : null
  const { state, events } = yield* transition({
    source,
    state: old.state,
    unchangedInstruction: clone && isDeepStrictEqual(source, original),
    action,
    at,
    partyId,
    evidenceId: evidence?.id,
  })
  let review: ReviewCase = {
    id: clone ? makeId("ri") : old.id,
    version: clone ? 1 : old.version + 1,
    updatedAt: at,
    state,
    source: clone ? source : original,
  }
  if (events.includes("signed")) {
    const signed = yield* saveDocument(review, "signed_form_4a")
    review = { ...review, state: { ...state, formHash: signed.hash } }
  }
  if (applied || action.type === "apply") {
    const change = yield* commitChange(actor, old, review, t)
    yield* save(review)
    const result = yield* finalise(review, events, actor, partyId, evidence?.id)
    if (change.depositOverNewCapAdvisory)
      yield* reviewTask(review, "Check deposit after rent reduction")
    return result
  }
  yield* save(review, clone)
  return yield* finalise(review, events, actor, partyId, clone ? old.id : evidence?.id)
})

export const changeReview = (actor: StaffActor, input: ReviewCommand) =>
  once(
    staffScope(actor),
    input.idempotencyKey,
    { change: input },
    Effect.gen(function* () {
      const type = input.action.type
      yield* staffAccess(actor, type !== "apply")
      if (
        [
          "invalidate",
          "remediate-invalid-applied",
          "sign",
          "serve",
          "withdraw",
          "landlord-decision",
          "tenant-accept",
          "negotiate-lower",
          "tribunal-withdraw",
          "tribunal-determination",
        ].includes(type) &&
        !isManager(actor)
      )
        return yield* forbidden()
      if (type === "apply" && !isManager(actor) && actor.role !== "accounts")
        return yield* forbidden()
      const old = yield* readCase(input.caseId, actor, true)
      if (old.version !== input.version) return yield* stale()
      if (old.state.status === "EffectiveAndApplied" && !isManager(actor)) return yield* forbidden()
      return yield* changeLocked(old, input.action, actor)
    }),
  )

export const respondReview = (input: PortalCommand) =>
  once(
    sha256(input.token),
    input.idempotencyKey,
    input.action,
    Effect.gen(function* () {
      const db = yield* Database
      const { review, link, audience } = yield* resolveLink(input.token, true)
      if (link.respondedAt || (input.action.type === "tenant-accept") !== (audience === "tenant"))
        return yield* inactive()
      const result = yield* changeLocked(review, input.action, null, link.partyId)
      yield* db
        .update(links)
        .set({ respondedAt: yield* now })
        .where(eq(links.tokenHash, link.tokenHash))
        .pipe(Effect.orDie)
      return result
    }),
  )

export const syncRentReviewLifecycle = (actor: StaffActor, input: RentReviewLifecycle) =>
  atomic(
    Effect.gen(function* () {
      yield* staffAccess(actor, true)
      if (
        input.organisationId !== actor.organisationId ||
        !actor.branchIds.some((b) => b === input.branchId)
      )
        return yield* forbidden()
      const t = yield* lockTenancy(input.organisationId, [input.branchId], input.tenancyId)
      const db = yield* Database
      const row = yield* db.query.rentIncreaseSettings
        .findFirst({ where: { tenancyId: t.id, organisationId: t.organisationId } })
        .pipe(Effect.orDie)
      if (!row || row.lifecycleVersion >= input.version) return
      const latest = yield* db.query.rentIncreaseCases
        .findFirst({
          where: { tenancyId: t.id, organisationId: t.organisationId, branchId: t.branchId },
          orderBy: { createdAt: "desc" },
        })
        .pipe(Effect.orDie)
      if (!latest) return
      if (input.version !== t.version || input.vacateDate !== t.vacateDate) return yield* stale()
      const review = yield* readCase(latest.id, actor, true)
      const s = review.state
      const at = yield* now
      if (
        !closed(s.status) &&
        !canContinue(
          { ...review.source, ...input },
          s.outcome?.effectiveDate ?? s.proposal?.effectiveDate ?? REVIEW.calendarThrough,
        )
      )
        yield* changeLocked(review, { type: "cancel-tenancy" }, actor)
      if (input.status === "active" && s.reason === "TENANT_VACATING_BEFORE_EFFECTIVE_DATE")
        yield* reviewTask(
          { ...review, updatedAt: at },
          "Start a fresh review after notice withdrawal",
        )
      yield* db
        .update(settings)
        .set({ lifecycleVersion: input.version })
        .where(and(eq(settings.organisationId, t.organisationId), eq(settings.tenancyId, t.id)))
        .pipe(Effect.orDie)
    }),
  )
