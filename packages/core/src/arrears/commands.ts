import { randomUUID } from "node:crypto"
import { Effect } from "effect"
import type { StaffActor } from "@proply/contracts/appraisal"
import type { Action, CaseState, Plan } from "@proply/contracts/arrears"
import { and, arrearsResidents, Database, eq } from "@proply/db"
import { addLondonDays, londonDayStart } from "../appraisal/domain/dates"
import { hasRole } from "../platform"
import { ARREARS_CONFIG as C } from "./arrears-config"
import { cancelPending, confirmPost, queue } from "./delivery"
import {
  activePlan,
  allocations,
  blockers,
  overdue,
  planError,
  principal,
  readiness,
  tenants,
} from "./rules"
import { blocked, checkAccounts, checkManager, event, invalid, problem, task } from "./store"
import type { Review } from "./position"

export const authorize = (actor: StaffActor, action: Action) => {
  switch (action.kind) {
    case "hold":
    case "release":
    case "benefit":
    case "configure":
    case "notice":
    case "possession":
    case "write_off":
    case "transfer":
    case "link":
    case "escalate":
      return checkManager(actor)
    case "accrue":
    case "waive":
    case "notify":
    case "claim":
    case "payout":
    case "reimburse":
    case "sweep":
      return checkAccounts(actor)
    case "post":
    case "plan":
      return Effect.void
  }
}
export const setPause = (s: CaseState, today: string, paused: boolean): CaseState => {
  const active = s.pauses.at(-1)
  if (paused && active?.until !== null)
    return { ...s, pauses: [...s.pauses, { from: today, until: null }] }
  if (!paused && active?.until === null)
    return { ...s, pauses: s.pauses.map((x) => (x.until === null ? { ...x, until: today } : x)) }
  return s
}

const link = Effect.fn("Arrears.link")(function* (
  review: Review,
  actor: StaffActor,
  input: Extract<Action, { kind: "link" }>,
) {
  const db = yield* Database
  const { position: p, account, today } = review
  const party = [...tenants(p, today), ...p.parties.filter((x) => x.role === "landlord")].find(
    (x) => x.id === input.partyId,
  )
  if (input.userId) {
    const user = yield* db.query.user
      .findFirst({ where: { id: input.userId, emailVerified: true } })
      .pipe(Effect.orDie)
    if (!user || !party?.email || party.email.toLowerCase() !== user.email.toLowerCase())
      return yield* invalid("The verified user must match an active liable party.")
  }
  yield* db
    .delete(arrearsResidents)
    .where(
      and(eq(arrearsResidents.caseId, account.id), eq(arrearsResidents.partyId, input.partyId)),
    )
    .pipe(Effect.orDie)
  if (input.userId)
    yield* db
      .insert(arrearsResidents)
      .values({
        caseId: account.id,
        partyId: input.partyId,
        userId: input.userId,
        actorId: actor.userId,
      })
      .pipe(Effect.orDie)
  yield* event(account, account.id, actor.userId, "arrears.resident.link_changed", input.evidence)
})
export const command = Effect.fn("Arrears.command")(function* (
  review: Review,
  actor: StaffActor,
  input: Action,
) {
  const { account: a, position: p, today, at, gate, life } = review
  const s = a.state
  const emit = (topic: string, detail?: string) => event(a, a.id, actor.userId, topic, detail)
  const balance = principal(overdue(p, today))
  const plan = activePlan(s)
  const current = s.outcome === "open" && balance > 0n
  switch (input.kind) {
    case "configure": {
      const policy = input.policy
      if (policy.interestBasis !== "disabled" && !policy.clauseEvidence)
        return yield* invalid("Record the signed interest clause first.")
      if (s.insurerReference && policy.rgi?.policyNumber !== a.policy.rgi?.policyNumber)
        return yield* blocked("The insurer is already notified.")
      if (
        policy.guarantees.some(
          (g) =>
            !p.parties.some((x) => x.id === g.partyId && x.role === "guarantor" && !x.movedOutDate),
        )
      )
        return yield* invalid("Use an active guarantor on this tenancy.")
      if (new Set(policy.guarantees.map((g) => g.partyId)).size !== policy.guarantees.length)
        return yield* invalid("Record one guarantee for each party.")
      a.policy = policy
      if (policy.rgi && s.oldestDue && s.oldestDue <= policy.rgi.expires) {
        const date = addLondonDays(s.oldestDue, policy.rgi.notifyWithinDays)
        a.state = {
          ...s,
          rgiDeadline: s.rgiDeadline && s.rgiDeadline < date ? s.rgiDeadline : date,
        }
      } else if (!s.insurerReference) a.state = { ...s, rgiDeadline: null }
      yield* cancelPending(a.id)
      yield* emit("arrears.policy.updated", policy.clauseEvidence ?? undefined)
      break
    }
    case "link":
      yield* link(review, actor, input)
      break
    case "post":
      yield* confirmPost(review, input.deliveryId, input.evidence, actor.userId)
      break
    case "hold": {
      const h = input.hold
      if (
        h.reviewDate <= today ||
        (![
          "decant_rent_abatement",
          "uc_apa_active",
          "sole_tenant_deceased",
          "breathing_space",
          "court_stay",
        ].includes(h.reason) &&
          h.reviewDate > addLondonDays(today, C.reviewDays))
      )
        return yield* invalid("Choose a future review date within the hold limit.")
      if (h.reason.startsWith("uc_") && !input.benefit)
        return yield* invalid("Record verified benefit details first.")
      if (
        h.reason === "uc_apa_active" &&
        (!input.benefit?.nextExpectedDate || input.benefit.expectedFourWeeklyPence <= 0n)
      )
        return yield* invalid("Record the next transfer date and expected amount.")
      if (!h.reason.startsWith("uc_") && input.benefit)
        return yield* invalid("Use a benefit hold for a verified claim.")
      a.state = setPause(
        {
          ...s,
          holds: [...s.holds.filter((x) => x.reason !== h.reason), h],
          benefit: input.benefit ?? s.benefit,
        },
        today,
        true,
      )
      yield* cancelPending(a.id)
      yield* task(
        a,
        "review:" + h.reason + ":" + h.reviewDate,
        "Review " + h.reason.replaceAll("_", " ") + " for " + p.reference,
        londonDayStart(h.reviewDate),
        false,
      )
      yield* emit("arrears.case.placed_on_hold", h.reason + " " + h.note)
      break
    }
    case "release": {
      const decants =
        input.reason === "decant_rent_abatement"
          ? s.abatements.filter((d) => !s.decantReleases.includes(d.decantId))
          : []
      if (!s.holds.some((x) => x.reason === input.reason) && decants.length === 0)
        return yield* blocked("Hold not found.")
      if (input.reason === "sole_tenant_deceased" && p.deceased)
        return yield* blocked("The tenancy still records a death.")
      if (
        decants.some(
          (d) =>
            !d.endDate ||
            d.endDate > today ||
            d.permanent ||
            !d.resumeAfter ||
            Date.parse(d.resumeAfter) > at.getTime(),
        )
      )
        return yield* blocked("Wait until the verified return and grace period have ended.")
      a.state = {
        ...s,
        holds: s.holds.filter((x) => x.reason !== input.reason),
        decantReleases: [...s.decantReleases, ...decants.map((d) => d.decantId)],
      }
      yield* emit("arrears.case.hold_released", input.note)
      break
    }
    case "benefit": {
      if (!input.benefit && s.holds.some((h) => h.reason.startsWith("uc_")))
        return yield* blocked("Release the benefit hold first.")
      a.state = { ...s, benefit: input.benefit }
      yield* emit("arrears.benefit.verified", input.evidence)
      break
    }
    case "plan": {
      if (
        !current ||
        s.stage === 0 ||
        s.proceedings ||
        blockers(p, s, today, at, a.policy.region).length
      )
        return yield* blocked("An open, unblocked arrears stage is required.")
      if ((plan?.id ?? null) !== input.replaceId)
        return yield* blocked("Review the current plan before replacing it.")
      const reason = planError(input.plan, p, today, hasRole(actor, ["admin", "manager"]))
      if (reason) return yield* invalid(reason)
      const next: Plan = {
        ...input.plan,
        id: randomUUID(),
        createdOn: today,
        stageBeforePlan: s.stage,
        baseline: allocations(p).map((x) => x.id),
        paidCount: 0,
        status: "active",
      }
      a.state = {
        ...s,
        plans: [
          ...s.plans.map((x): Plan => (x.status === "active" ? { ...x, status: "replaced" } : x)),
          next,
        ],
      }
      yield* cancelPending(a.id)
      yield* queue(review, "plan", next.id)
      yield* emit("payment_plan.activated", next.approval)
      break
    }
    case "notify": {
      if (
        !current ||
        !a.policy.rgi ||
        !s.rgiDeadline ||
        s.insurerReference ||
        input.notifiedOn > today ||
        (s.oldestDue && input.notifiedOn < s.oldestDue)
      )
        return yield* blocked("Verify the policy and actual insurer notification date.")
      a.state = { ...s, insurerReference: input.reference, notifiedOn: input.notifiedOn }
      yield* emit("rgi.insurer.notified", input.reference)
      break
    }
    case "claim": {
      if (!current || !s.insurerReference || s.claimReference || !a.policy.evidence.length)
        return yield* blocked(
          "Record the notification, claim evidence and insurer reference first.",
        )
      a.state = { ...s, claimReference: input.reference }
      yield* emit("rgi.claim.submitted", input.reference)
      break
    }
    case "notice": {
      const n = input.notice
      const eligible = readiness(p, s, today, at, a.policy.region)
      if (
        !current ||
        s.notice ||
        s.stage < (n.ground === 11 ? 3 : 4) ||
        gate !== "verified" ||
        n.serviceDate > today ||
        n.expiryDate < addLondonDays(n.serviceDate, C.noticeDays)
      )
        return yield* blocked("Check stage, service dates, bank sign-off and written instructions.")
      if (n.ground === 8 && !eligible.ground8 && s.benefit?.pendingPence)
        return yield* problem(
          "GROUND_8_BLOCKED_UC_PROTECTION",
          "Verified delayed benefits reduce eligible rent.",
        )
      if (
        !(n.ground === 8
          ? eligible.ground8
          : n.ground === 10
            ? eligible.ground10
            : eligible.ground11)
      )
        return yield* blocked("The selected ground is unavailable.")
      const expected = tenants(p, today).map((t) => t.id)
      if (
        expected.length !== n.servedPartyIds.length ||
        expected.some((id) => !n.servedPartyIds.includes(id))
      )
        return yield* invalid("Confirm service to every liable party.")
      if (
        life?.notice?.kind !== "section_8" ||
        life.notice.deemedOn !== n.serviceDate ||
        life.notice.evidence !== n.certificate ||
        !life.notice.arrearsSchedule ||
        life.notice.excludedBenefitsPence !== (s.benefit?.pendingPence ?? 0n) ||
        life.notice.expiresOn !== n.expiryDate ||
        !life.notice.grounds.includes(String(n.ground))
      )
        return yield* blocked("Record matching Form 3A service in the tenancy lifecycle first.")
      a.state = { ...s, notice: n, stage: 5, stageOn: today }
      yield* cancelPending(a.id)
      yield* emit("arrears.legal.notice_served", n.certificate)
      break
    }
    case "possession": {
      if (
        !current ||
        gate !== "verified" ||
        !s.notice ||
        s.proceedings ||
        today <= s.notice.expiryDate ||
        plan ||
        p.deceased ||
        s.holds.length ||
        s.abatements.some((d) => !s.decantReleases.includes(d.decantId)) ||
        p.accountingHold ||
        p.decantReview ||
        p.status !== "holdover_possession" ||
        life?.notice?.kind !== "section_8" ||
        life.notice.evidence !== s.notice.certificate ||
        life.notice.expiresOn !== s.notice.expiryDate ||
        life?.possession?.claim !== input.proceedings.claim ||
        life.possession.hearing !== input.proceedings.hearingDate
      )
        return yield* blocked(
          "Confirm the expired notice, continued occupation and possession claim in the tenancy lifecycle.",
        )
      a.state = { ...s, proceedings: input.proceedings }
      yield* emit("arrears.possession.opened", input.proceedings.claim)
      break
    }
    default:
      return yield* blocked("This action needs the accounts or escalation service.")
  }
})
