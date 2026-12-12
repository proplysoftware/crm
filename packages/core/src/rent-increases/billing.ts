import type { RentChange as AccountingRentChange } from "@proply/contracts/accounting"
import { Context, Effect, Layer } from "effect"

import type { StaffActor } from "@proply/contracts/appraisal"
import {
  RentChange,
  RentReviewSetup,
  type Projection,
  type RentReviewSource,
  type Outcome,
} from "@proply/contracts/rent-increases"
import {
  and,
  Database,
  desc,
  eq,
  gt,
  isNull,
  lte,
  or,
  rentIncreaseRequests as requests,
  rentIncreaseRevisions as revisions,
  rentIncreaseSettings as settings,
  tenancies,
  tenancyTerms as terms,
} from "@proply/db"

import { applyRentChange, applyScheduledRentChange } from "../accounting"
import { Outbox } from "../platform"
import { addLondonDays } from "../appraisal/domain/dates"
import { REVIEW } from "./config"
import { days, nextPeriod } from "./dates"
import { billingError, stale } from "./errors"
import { encode, makeId, type ReviewCase, stored } from "./store"

const halfUp = (numerator: bigint, denominator: bigint) =>
  (numerator + denominator / 2n) / denominator
export const project = (t: RentReviewSource, rentPence: bigint): Projection => {
  const amount = t.fixedFeePence ?? halfUp(rentPence * BigInt(t.feeBps), REVIEW.bps)
  const vatPence = halfUp(
    amount * BigInt(t.vatBps),
    REVIEW.bps + (t.vatInclusive ? BigInt(t.vatBps) : 0n),
  )
  const feePence = amount - (t.vatInclusive ? vatPence : 0n)
  const net = rentPence - feePence - vatPence
  const withholdingPence =
    t.nrlWithholding && net > 0n ? halfUp(net * REVIEW.nrlBps, REVIEW.bps) : 0n
  return { rentPence, feePence, vatPence, withholdingPence, netPence: net - withholdingPence }
}

const segment = (from: string, until: string, annual: bigint) => {
  const newYear = String(Number(from.slice(0, 4)) + 1) + "-01-01"
  const start = from.slice(0, 4) + "-01-01"
  const end = String(Number(from.slice(0, 4)) + 2) + "-01-01"
  const first = BigInt(days(start, newYear))
  const second = BigInt(days(newYear, end))
  const numerator =
    until <= newYear
      ? BigInt(days(from, until)) * second
      : BigInt(days(from, newYear)) * second + BigInt(days(newYear, until)) * first
  return {
    from,
    through: addLondonDays(until, -1),
    rentPence: halfUp(annual * numerator, first * second),
  }
}
const periodStart = (t: RentReviewSource, date: string) => {
  let start = date
  while (start > t.periodAnchor && nextPeriod(t, start) !== start) start = addLondonDays(start, -1)
  return start
}
export const splitPeriod = (t: RentReviewSource, outcome: Outcome) => {
  const next = nextPeriod(t, outcome.effectiveDate)
  const periods = REVIEW.periods[t.frequency]
  const vacate = t.vacateDate
  const until = vacate ? addLondonDays(vacate, 1) : null
  const parts = []
  if (next !== outcome.effectiveDate && outcome.rentPence !== t.rentPence) {
    const start = periodStart(t, outcome.effectiveDate)
    parts.push(segment(start, outcome.effectiveDate, t.rentPence * periods))
    parts.push(
      segment(
        outcome.effectiveDate,
        until && until < next ? until : next,
        outcome.rentPence * periods,
      ),
    )
  }
  if (
    vacate &&
    until &&
    (vacate >= next || outcome.rentPence === t.rentPence) &&
    nextPeriod(t, until) !== until
  )
    parts.push(segment(periodStart(t, vacate), until, outcome.rentPence * periods))
  return parts
}

export const buildChange = (
  review: ReviewCase,
  outcome: Outcome,
  prior: RentChange | null = null,
): RentChange => {
  const t = review.source
  const date = outcome.effectiveDate
  const previous = prior?.newRentPence ?? t.rentPence
  const amount = prior ? t.rentPence : outcome.rentPence
  const increase = !prior && amount > previous
  const annual = amount * REVIEW.periods[t.frequency]
  const weeks = annual < REVIEW.annualThreshold ? REVIEW.lowerWeeks : REVIEW.upperWeeks
  const mechanism = prior
    ? review.state.status === "Invalidated"
      ? "defect_remediation_rollback"
      : "tribunal_hold_rollback"
    : outcome.basis === "tribunal"
      ? "tribunal"
      : outcome.basis === "negotiated_lower"
        ? "negotiated_lower"
        : "section_13_form_4a"
  return {
    revisionId: "rr_" + review.id + "_" + review.version,
    organisationId: t.organisationId,
    branchId: t.branchId,
    propertyId: t.propertyId,
    tenancyId: t.tenancyId,
    caseId: review.id,
    previousRentPence: previous,
    newRentPence: amount,
    effectiveDate: date,
    lastIncrease: increase ? date : t.lastIncrease,
    firstIncrease: increase ? (t.firstIncrease ?? date) : t.firstIncrease,
    mechanism,
    reverses: prior?.revisionId ?? null,
    countsTowardsTwelveMonthClock: increase,
    depositImpact: "no_change_non_retroactive",
    depositOverNewCapAdvisory:
      amount < previous && t.depositPence > (annual * weeks) / BigInt(REVIEW.weeksPerYear),
    billing:
      t.serviceLevel === "let_only"
        ? null
        : {
            before: project(t, previous),
            after: project(t, amount),
            paymentMethod: t.paymentMethod,
            graceUntil:
              increase && t.paymentMethod === "standing_order"
                ? addLondonDays(date, REVIEW.graceDays)
                : null,
            transition: splitPeriod(t, { ...outcome, rentPence: amount }),
          },
  }
}
export const accountingChange = (change: RentChange): AccountingRentChange | null => {
  const b = change.billing
  if (!b) return null
  return {
    revisionId: change.revisionId,
    organisationId: change.organisationId,
    branchId: change.branchId,
    propertyId: change.propertyId,
    tenancyId: change.tenancyId,
    caseId: change.caseId,
    previousRentPence: change.previousRentPence,
    newRentPence: change.newRentPence,
    effectiveDate: change.effectiveDate,
    previousFeePence: b.before.feePence,
    feePence: b.after.feePence,
    previousVatPence: b.before.vatPence,
    vatPence: b.after.vatPence,
    transition: b.transition,
    reverses: change.reverses,
  }
}
export type BillingInput = AccountingRentChange
interface Acknowledgement {
  readonly revisionId: string
}
export class RentReviewBilling extends Context.Service<
  RentReviewBilling,
  {
    readonly apply: (
      actor: StaffActor | null,
      input: BillingInput,
    ) => Effect.Effect<
      Acknowledgement,
      unknown,
      Effect.Services<ReturnType<typeof applyRentChange>>
    >
  }
>()("@proply/core/rent-increases/Billing") {}

export const scheduleBilling = Effect.fn("RentIncrease.scheduleBilling")(function* (
  review: ReviewCase,
) {
  if (!review.state.outcome) return yield* stale()
  const db = yield* Database
  const change = buildChange(review, review.state.outcome)
  yield* db
    .insert(requests)
    .values({
      id: change.revisionId,
      caseId: review.id,
      version: review.version,
      kind: "apply",
      due: change.effectiveDate,
      payload: yield* encode(RentChange, change),
    })
    .pipe(Effect.orDie)
})

const updateTerm = Effect.fn("RentIncrease.updateTerm")(function* (change: RentChange) {
  const db = yield* Database
  const { tenancyId, effectiveDate, newRentPence } = change
  const existing = yield* db
    .select()
    .from(terms)
    .where(
      and(
        eq(terms.tenancyId, tenancyId),
        or(isNull(terms.endDate), gt(terms.endDate, addLondonDays(effectiveDate, -1))),
      ),
    )
    .for("update")
    .pipe(Effect.orDie)
  const [term] = existing
  if (
    !term ||
    existing.length !== 1 ||
    term.startDate > effectiveDate ||
    term.rentPence !== change.previousRentPence
  )
    return yield* stale()
  if (term.startDate === effectiveDate) {
    if (!change.reverses) {
      const previous = yield* db.query.rentIncreaseRevisions
        .findFirst({
          where: { caseId: change.caseId, tenancyId, effectiveDate },
          orderBy: { version: "desc" },
        })
        .pipe(Effect.orDie)
      if (
        !previous?.reverses ||
        (yield* stored(RentChange, previous.change)).mechanism !== "tribunal_hold_rollback"
      )
        return yield* stale()
    }
    yield* db
      .update(terms)
      .set({ rentPence: newRentPence })
      .where(eq(terms.id, term.id))
      .pipe(Effect.orDie)
  } else {
    yield* db
      .update(terms)
      .set({ endDate: addLondonDays(effectiveDate, -1) })
      .where(eq(terms.id, term.id))
      .pipe(Effect.orDie)
    yield* db
      .insert(terms)
      .values({
        id: makeId("term"),
        tenancyId,
        rentPence: newRentPence,
        startDate: effectiveDate,
        endDate: term.endDate,
      })
      .pipe(Effect.orDie)
  }
})

export const commitChange = Effect.fn("RentIncrease.commitChange")(function* (
  actor: StaffActor | null,
  old: ReviewCase,
  review: ReviewCase,
  t: typeof tenancies.$inferSelect,
) {
  const db = yield* Database
  const rollback = old.state.status === "EffectiveAndApplied"
  const outcome = old.state.outcome
  if (!outcome) return yield* stale()
  let change: RentChange
  if (rollback) {
    const [last] = yield* db
      .select()
      .from(revisions)
      .where(eq(revisions.tenancyId, t.id))
      .orderBy(desc(revisions.effectiveDate), desc(revisions.createdAt), desc(revisions.version))
      .limit(1)
      .pipe(Effect.orDie)
    if (!last || last.caseId !== review.id || last.reverses) return yield* stale()
    change = buildChange(review, outcome, yield* stored(RentChange, last.change))
  } else {
    const [request] = yield* db
      .select()
      .from(requests)
      .where(
        and(
          eq(requests.caseId, review.id),
          eq(requests.kind, "apply"),
          eq(requests.version, old.version),
          isNull(requests.cancelledAt),
          isNull(requests.acknowledgedAt),
          lte(requests.due, outcome.effectiveDate),
        ),
      )
      .for("update")
      .pipe(Effect.orDie)
    if (!request) return yield* stale()
    change = yield* stored(RentChange, request.payload)
    if (
      change.revisionId !== request.id ||
      change.caseId !== review.id ||
      change.tenancyId !== t.id ||
      change.newRentPence !== outcome.rentPence ||
      change.organisationId !== t.organisationId ||
      change.branchId !== t.branchId ||
      change.effectiveDate !== outcome.effectiveDate ||
      (change.billing === null) !== (t.serviceLevel === "let_only")
    )
      return yield* stale()
  }
  if (t.rentPence !== change.previousRentPence) return yield* stale()
  if (change.billing) {
    const live = { ...old.source, vacateDate: t.vacateDate }
    change = {
      ...change,
      billing: {
        ...change.billing,
        transition: splitPeriod(live, { ...outcome, rentPence: change.newRentPence }),
      },
    }
  }
  const input = accountingChange(change)
  if (input) {
    const billing = yield* RentReviewBilling
    const ack = yield* billing.apply(actor, input).pipe(Effect.mapError(billingError))
    if (ack.revisionId !== change.revisionId) return yield* billingError()
  }
  yield* updateTerm(change)
  const updated = yield* db
    .update(tenancies)
    .set({
      rentPence: change.newRentPence,
      lastRentIncreaseEffectiveDate: change.lastIncrease,
      version: t.version + 1,
    })
    .where(
      and(
        eq(tenancies.id, t.id),
        eq(tenancies.organisationId, t.organisationId),
        eq(tenancies.branchId, t.branchId),
        eq(tenancies.version, t.version),
      ),
    )
    .returning({ id: tenancies.id })
    .pipe(Effect.orDie)
  if (!updated.length) return yield* stale()
  const row = yield* db.query.rentIncreaseSettings
    .findFirst({ where: { organisationId: t.organisationId, tenancyId: t.id } })
    .pipe(Effect.orDie)
  if (!row) return yield* stale()
  const setup = yield* stored(RentReviewSetup, row.settings)
  const charges = rollback
    ? review.source.charges
    : (review.state.proposal?.charges ?? review.source.charges)
  yield* db
    .update(settings)
    .set({
      settings: yield* encode(RentReviewSetup, {
        ...setup,
        firstIncrease: change.firstIncrease,
        charges,
      }),
    })
    .where(and(eq(settings.tenancyId, t.id), eq(settings.organisationId, t.organisationId)))
    .pipe(Effect.orDie)
  yield* db
    .insert(revisions)
    .values({
      id: change.revisionId,
      organisationId: t.organisationId,
      branchId: t.branchId,
      tenancyId: t.id,
      caseId: review.id,
      version: review.version,
      effectiveDate: change.effectiveDate,
      change: yield* encode(RentChange, change),
      reverses: change.reverses,
    })
    .pipe(Effect.orDie)
  if (!rollback)
    yield* db
      .update(requests)
      .set({ acknowledgedAt: review.updatedAt })
      .where(eq(requests.id, change.revisionId))
      .pipe(Effect.orDie)
  const outbox = yield* Outbox
  yield* outbox.enqueue(
    {
      organisationId: t.organisationId,
      branchId: t.branchId,
      topic: "tenancy.rent_changed",
      entity: "tenancy",
      entityId: t.id,
    },
    { schema: RentChange, value: change },
  )
  return change
})

export const RentReviewBillingLive = Layer.succeed(
  RentReviewBilling,
  RentReviewBilling.of({
    apply: (actor, input) =>
      actor ? applyRentChange(actor, input) : applyScheduledRentChange(input),
  }),
)
