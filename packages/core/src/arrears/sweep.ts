import { randomUUID } from "node:crypto"
import { Effect, Schema } from "effect"
import { CaseState, type Plan } from "@proply/contracts/arrears"
import { arrearsBankChecks, arrearsCycles, Database } from "@proply/db"
import { addLondonDays } from "../appraisal/domain/dates"
import { ARREARS_CONFIG as C } from "./arrears-config"
import { days, sendWindow, workingDay, workingDays } from "./calendar"
import { setPause } from "./commands"
import { cancelPending, lastStageDelivery, queue } from "./delivery"
import { processInterest, reserveRecovery } from "./finance"
import { now } from "../platform"
import { readPosition, type Review } from "./position"
import {
  activePlan,
  activeStatus,
  blockers,
  initialState,
  lateness,
  nextStage,
  overdue,
  pastGrace,
  planProgress,
  principal,
  suspectedReceipt,
} from "./rules"
import { blocked, digest, event, problem, scope, task, save, lockCase, type Scope } from "./store"

const abortStale = Effect.fn("Arrears.abortStale")(function* (review: Review) {
  const { position: p, account: a, at, today } = review
  const db = yield* Database
  const [inserted] = yield* db
    .insert(arrearsBankChecks)
    .values({ ...scope(a), bankAccountId: p.bankAccountId, day: today, aborted: true })
    .onConflictDoNothing()
    .returning()
    .pipe(Effect.orDie)
  if (inserted) {
    yield* event(a, p.bankAccountId, null, "arrears.sweep.aborted_stale_bank_feed", today)
    yield* task(a, "bank:" + today, "Check the bank feed. Rent chasing stopped for " + today, at)
  }
})
const alerts = Effect.fn("Arrears.alerts")(function* (review: Review) {
  const { account: a, position: p, today, at } = review
  const s = a.state
  const next = s.benefit?.nextExpectedDate
  if (
    next &&
    s.holds.some((h) => h.reason === "uc_apa_active") &&
    workingDays(next, today, a.policy.region) > C.apaLateDays
  )
    yield* task(a, "apa:" + next, "Review missing benefit transfer for " + p.reference, at)
  if (s.rgiDeadline && !s.insurerReference) {
    const remaining = days(today, s.rgiDeadline)
    if (remaining <= C.rgiWarning || s.stage >= 3) {
      const level =
        remaining <= C.rgiCritical ? "critical" : remaining <= C.rgiWarning ? "urgent" : "due"
      const key = [s.cycleId, "rgi", s.rgiDeadline, level].join(":")
      const db = yield* Database
      if (
        !(yield* db.query.tasks
          .findFirst({ where: { dedupeKey: ["arrears", a.id, key].join(":") } })
          .pipe(Effect.orDie))
      ) {
        yield* task(
          a,
          key,
          (level === "critical" ? "Manager review. " : "") +
            "Notify rent insurer for " +
            p.reference +
            " by " +
            s.rgiDeadline,
          at,
        )
        yield* event(
          a,
          a.id,
          null,
          level === "due" ? "rgi.notification.due" : "rgi.notification.at_risk",
          s.rgiDeadline,
        )
      }
    }
  }
})
export const protect = Effect.fn("Arrears.protect")(function* (review: Review) {
  const { position: p, account: a, today, at } = review
  for (const d of a.state.abatements)
    if (d.endDate && !a.state.decantReleases.includes(d.decantId))
      yield* task(
        a,
        "decant:" + d.decantId,
        "Review rent before resuming collection",
        d.resumeAfter ? new Date(d.resumeAfter) : at,
      )
  const match = suspectedReceipt(p, today, a.policy.region)
  const expired = a.state.suspenseUntil && Date.parse(a.state.suspenseUntil) <= at.getTime()
  if (match && (!a.state.suspenseUntil || expired)) {
    a.state = { ...a.state, suspenseUntil: new Date(at.getTime() + C.suspenseHoldMs).toISOString() }
    yield* task(a, "match:" + match.id, "Match suspected rent receipt for " + p.reference, at)
    yield* event(a, a.id, null, "arrears.case.placed_on_hold", "pending_suspense_match")
  } else if (!match && (expired || principal(overdue(p, today)) === 0n) && a.state.suspenseUntil) {
    a.state = { ...a.state, suspenseUntil: null }
    yield* event(a, a.id, null, "arrears.case.hold_released", "pending_suspense_match")
  }
  if (p.deceased && !a.state.holds.some((h) => h.reason === "sole_tenant_deceased")) {
    a.state = {
      ...a.state,
      holds: [
        ...a.state.holds,
        {
          reason: "sole_tenant_deceased",
          reviewDate: addLondonDays(today, C.reviewDays),
          note: "Recorded by tenancy management",
        },
      ],
    }
    yield* task(
      a,
      "estate:" + a.state.cycleId,
      "Manager to review estate correspondence for " + p.reference,
      at,
    )
    yield* event(a, a.id, null, "arrears.case.placed_on_hold", "sole_tenant_deceased")
  }
  const reasons = blockers(p, a.state, today, at, a.policy.region)
  const paused = reasons.length > 0 || activePlan(a.state)?.waiveInterest === true
  a.state = setPause(a.state, today, paused)
  if (reasons.length) yield* cancelPending(a.id)
  if (reasons.includes("no_verified_recipient"))
    yield* task(
      a,
      "recipient:" + a.state.cycleId,
      "Verify liable adult contacts for " + p.reference,
      at,
    )
  return reasons
})

const advance = Effect.fn("Arrears.advance")(function* (
  review: Review,
  breach: boolean,
  userId: string | null,
) {
  const { account: a, today, at, position: p } = review
  const s = a.state
  if (!breach && s.stage > 0 && s.stage <= 4) {
    const delivered = yield* lastStageDelivery(review)
    if (!delivered) {
      yield* queue(review, "stage", "resume:" + a.version)
      if (userId)
        return yield* problem("DELIVERY_REQUIRED", "Record delivery to every liable tenant first.")
      return
    }
    if (delivered !== s.stageOn) a.state = { ...s, stageOn: delivered }
  }
  const next = nextStage(a.state, today, breach)
  if (next === s.stage && !breach) {
    if (userId) return yield* blocked("The next stage is not due.")
    return
  }
  yield* cancelPending(a.id)
  a.state = { ...a.state, stage: next, stageOn: today }
  yield* event(a, a.id, userId, "arrears.stage.escalated", String(next))
  const key = a.state.cycleId + ":" + next
  if (next === 2)
    yield* task(
      a,
      key + ":call",
      "Call about overdue rent for " + p.reference,
      new Date(at.valueOf() + C.callSlaMs),
    )
  if (next >= 4)
    yield* task(a, key + ":legal", "Review landlord instructions for " + p.reference, at)
  if (next < 5 || breach) yield* queue(review, breach ? "breach" : "stage", key)
})

const clear = Effect.fn("Arrears.clear")(function* (review: Review) {
  const { account: a, position: p, today } = review
  const s = a.state
  const current = activePlan(s)
  const lateCount = lateness(p, today, a.policy.region)
  const onTime = p.demands.some(
    (d) =>
      d.dueDate === s.oldestDue &&
      d.balancePence === 0n &&
      d.allocations.some((x) => !x.reversed) &&
      d.allocations.every((x) => x.reversed || !pastGrace(d, x.paymentDate, a.policy.region)),
  )
  yield* cancelPending(a.id)
  a.state = {
    ...s,
    plans: s.plans.map((x): Plan =>
      x.status === "active" ? { ...x, status: "completed", paidCount: x.instalments.length } : x,
    ),
    outcome: "cleared",
    lastPrincipalPence: 0n,
    lateCount,
  }
  if (current) yield* event(a, a.id, null, "payment_plan.completed", current.id)
  if (onTime && s.stage > 0) {
    const db = yield* Database
    const sent = yield* db.query.arrearsDeliveries
      .findFirst({
        where: {
          caseId: a.id,
          purpose: "stage",
          status: { in: ["sent", "posted"] },
          dedupeKey: { like: s.cycleId + ":%" },
        },
      })
      .pipe(Effect.orDie)
    if (sent) {
      yield* event(a, a.id, null, "arrears.chase.retracted")
      yield* queue(review, "retract", today)
    }
  } else yield* queue(review, "clear", today)
  yield* event(a, a.id, null, "arrears.case.cleared")
})
const open = Effect.fn("Arrears.open")(function* (
  review: Review,
  oldestDue: string,
  balance: bigint,
  reversed: boolean,
) {
  const { account: a, today, position: p } = review
  let s = a.state
  if (s.outcome === "cleared" && !reversed) {
    const db = yield* Database
    yield* db
      .insert(arrearsCycles)
      .values({ caseId: a.id, id: s.cycleId, snapshot: Schema.encodeSync(CaseState)(s) })
      .pipe(Effect.orDie)
    s = {
      ...initialState(randomUUID()),
      holds: s.holds,
      benefit: s.benefit,
      pauses: s.pauses,
      abatements: s.abatements,
      decantReleases: s.decantReleases,
    }
  }
  const policy = a.policy.rgi
  a.state = {
    ...s,
    outcome: "open",
    openedOn: today,
    oldestDue,
    initialPrincipalPence: balance,
    lastPrincipalPence: balance,
    rgiDeadline:
      s.rgiDeadline ??
      (policy && policy.expires >= oldestDue
        ? addLondonDays(oldestDue, policy.notifyWithinDays)
        : null),
  }
  if (reversed)
    yield* task(
      a,
      "reversed:" + s.cycleId + ":" + today,
      "Review dishonoured rent receipt for " + p.reference,
      review.at,
    )
  yield* event(a, a.id, null, reversed ? "arrears.case.reopened" : "arrears.case.opened", oldestDue)
})
export const reconcileRentReceipt = Effect.fn("Arrears.reconcileRentReceipt")(function* (
  ctx: Scope,
  tenancyId: string,
  reversed: boolean,
) {
  const db = yield* Database
  const row = yield* db.query.arrearsCases
    .findFirst({ where: { ...scope(ctx), tenancyId }, columns: { id: true } })
    .pipe(Effect.orDie)
  if (!row) return
  const current = yield* lockCase(row.id, { ...scope(ctx), tenancyId })
  if (["debt_recovery", "written_off"].includes(current.state.outcome)) return
  const at = yield* now
  const review = yield* readPosition(current, at, true)
  const { account: a, position: p, today } = review
  const due = overdue(p, today)
  const first = due[0]
  yield* reserveRecovery(review)
  if (!first && a.state.outcome === "open") {
    yield* processInterest(review, null, "auto")
    yield* clear(review)
    yield* save(a, at)
  } else if (reversed && first && activeStatus(p.status) && a.state.outcome !== "open") {
    yield* open(review, first.dueDate, principal(due), true)
    yield* save(a, at)
  } else if (a.state.outcome === "open") {
    yield* cancelPending(a.id)
    if (reversed)
      yield* task(
        a,
        "reversal:" + digest(p.demands),
        "Review dishonoured rent for " + p.reference,
        at,
      )
  }
})
export const sweep = Effect.fn("Arrears.sweep")(function* (
  review: Review,
  userId: string | null = null,
) {
  const { account: a, today, position: p, at, gate } = review
  const region = a.policy.region
  const due = overdue(p, today)
  const first = due[0]
  const balance = principal(due)
  if (gate === "aborted") yield* abortStale(review)
  if (["written_off", "debt_recovery"].includes(a.state.outcome)) return
  const guard = yield* protect(review)
  yield* reserveRecovery(review)
  if (!first && a.state.outcome === "open") {
    yield* processInterest(review, null, "auto")
    yield* clear(review)
    return
  }
  const ready = gate === "verified" && sendWindow(at)
  if (userId && !ready)
    return yield* problem(
      "BANK_GATE",
      "A working day, current bank check and permitted sending time are required.",
    )
  if (userId && guard.length)
    return yield* problem("HOLD", "Resolve the active hold before escalating.")
  if (
    a.state.outcome !== "open" &&
    first &&
    activeStatus(p.status) &&
    today > workingDay(first.dueDate, region)
  ) {
    const reversed = first.allocations.some((x) => x.reversed)
    if ((gate === "verified" && !guard.includes("pending_suspense_match")) || reversed)
      yield* open(review, first.dueDate, balance, reversed)
    else if (a.policy.rgi && a.policy.rgi.expires >= first.dueDate && !a.state.rgiDeadline)
      a.state = {
        ...a.state,
        rgiDeadline: addLondonDays(first.dueDate, a.policy.rgi.notifyWithinDays),
      }
  }
  if (a.state.outcome === "open" && first) {
    const changed = a.state.oldestDue !== first.dueDate
    const previous = a.state.lastPrincipalPence
    a.state = {
      ...a.state,
      oldestDue: first.dueDate,
      lastPrincipalPence: balance,
      lateCount: lateness(p, today, region),
    }
    if (previous !== balance || changed) {
      yield* cancelPending(a.id)
      yield* event(a, a.id, null, "arrears.balance.changed", balance.toString())
      if (previous > balance && balance > 0n) yield* queue(review, "receipt", digest(p.demands))
      if (previous < balance && first.allocations.some((x) => x.reversed))
        yield* task(
          a,
          "reversal:" + digest(first.allocations),
          "Review reversed payment for " + p.reference,
          at,
        )
    }
  }
  yield* alerts(review)
  if (review.life?.notice?.kind === "section_8" && !a.state.notice) {
    yield* cancelPending(a.id)
    yield* task(
      a,
      "notice:" + review.life.notice.deemedOn,
      "Verify Section 8 service for " + p.reference,
      at,
    )
    if (userId) return yield* blocked("A Section 8 notice already exists on this tenancy.")
    return
  }
  if (!ready || guard.length) return
  const plan = activePlan(a.state)
  if (plan && userId) return yield* blocked("An approved payment plan is active.")
  if (!plan && !a.state.notice && !first) {
    const next = p.demands.find(
      (d) =>
        !d.excludeFromArrears &&
        d.dueDate > today &&
        d.dueDate <= addLondonDays(today, C.leadDays) &&
        d.balancePence > 0n,
    )
    if (next && next.dueDate !== a.state.lastReminded) {
      a.state = { ...a.state, lastReminded: next.dueDate }
      yield* queue(review, "reminder", next.id)
    }
  }
  if (!first || a.state.outcome !== "open" || !pastGrace(first, today, region)) {
    if (userId) return yield* blocked("There is no rent beyond the grace period.")
    return
  }
  if (plan) {
    const progress = planProgress(plan, p, today, region)
    const status = progress.breached
      ? "breached"
      : progress.paidCount === plan.instalments.length
        ? "completed"
        : "active"
    const updated: Plan = { ...plan, paidCount: progress.paidCount, status }
    a.state = { ...a.state, plans: a.state.plans.map((x) => (x.id === plan.id ? updated : x)) }
    if (progress.breached) {
      yield* task(a, "breach:" + plan.id, "Review missed instalment for " + p.reference, at)
      yield* event(a, a.id, null, "payment_plan.breached", plan.id)
      yield* advance(review, true, null)
    } else if (progress.paidCount > plan.paidCount) {
      yield* queue(review, "progress", plan.id + ":" + progress.paidCount)
      yield* event(a, a.id, null, "payment_plan.instalment_paid", plan.id)
      if (status === "completed") yield* event(a, a.id, null, "payment_plan.completed", plan.id)
    }
  } else if (!a.state.notice) yield* advance(review, false, userId)
  yield* processInterest(review, null, "auto")
  yield* alerts(review)
})
