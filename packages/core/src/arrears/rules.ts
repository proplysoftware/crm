import type {
  CaseState,
  Demand,
  Party,
  Plan,
  PlanTerms,
  Policy,
  Rate,
  Readiness,
  Region,
  RentPosition,
  Stage,
} from "@proply/contracts/arrears"
import { addLondonDays, addLondonMonths } from "../appraisal/domain/dates"
import { LETTINGS } from "../lettings/config"
import { ARREARS_CONFIG as C } from "./arrears-config"
import { afterWorkingDays, covered, days, workingDay, workingDays } from "./calendar"

export function prohibitedRentFee(tenancyType: string, kind: string, description: string) {
  if (
    tenancyType === "company_let" ||
    !["rent_demand", "tenant_invoice", "deposit_invoice"].includes(kind)
  )
    return false
  const line = description
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
  return (
    /\b(late fees?|late charges?|late interest|rent interest|interest on rent)\b/.test(line) ||
    (/\b(late rent|late payment|overdue rent|arrears|rent (chase|chasing|reminder|collection)|reminder letter|letter chasing|payment reminder)\b/.test(
      line,
    ) &&
      /\b(fees?|charges?|costs?|penalty|penalties|interest|admin|administration)\b/.test(line))
  )
}

export const defaultPolicy: Policy = {
  region: "england_wales",
  interestBasis: "disabled",
  clauseEvidence: null,
  rgi: null,
  guarantees: [],
  blockedEmails: [],
  bankInstructions: null,
  evidence: [],
}
export const initialState = (cycleId: string): CaseState => ({
  cycleId,
  stage: 0,
  stageOn: null,
  openedOn: null,
  oldestDue: null,
  initialPrincipalPence: 0n,
  outcome: "current",
  holds: [],
  benefit: null,
  suspenseUntil: null,
  plans: [],
  pauses: [],
  abatements: [],
  decantReleases: [],
  notice: null,
  proceedings: null,
  rgiDeadline: null,
  insurerReference: null,
  notifiedOn: null,
  claimReference: null,
  waivedThrough: null,
  lastPrincipalPence: 0n,
  lateCount: 0,
  indemnities: [],
  lastReminded: null,
})

export const activeStatus = (status: RentPosition["status"]) => {
  switch (status) {
    case "active":
    case "expiring":
    case "renewing":
    case "notice_served":
    case "ending":
      return true
    case "open":
    case "sharer_swap_in_progress":
    case "holdover_possession":
    case "check_out_completed":
    case "deposit_settlement":
    case "terminated":
    case "cancelled":
      return false
  }
}
export const principal = (demands: readonly Demand[]) =>
  demands.reduce((p, d) => p + d.balancePence, 0n)
export const overdue = (p: RentPosition, today: string) =>
  p.demands
    .filter((d) => !d.excludeFromArrears && d.dueDate < today && d.balancePence > 0n)
    .toSorted(
      (a, b) =>
        a.dueDate.localeCompare(b.dueDate) || a.invoiceNumber.localeCompare(b.invoiceNumber),
    )
export const grace = (d: Demand) => d.showInArrearsAfterDays ?? C.graceWorkingDays
export const pastGrace = (d: Demand, today: string, r: Region) =>
  covered(d.dueDate) && workingDays(workingDay(d.dueDate, r), today, r) > grace(d)
export function lateness(p: RentPosition, today: string, r: Region) {
  const from = addLondonMonths(today, -C.rollingMonths)
  return p.demands.filter((d) => {
    if (d.excludeFromArrears || d.dueDate < from || !pastGrace(d, today, r)) return false
    const latePaid = d.allocations
      .filter((a) => !a.reversed && pastGrace(d, a.paymentDate, r))
      .reduce((n, a) => n + a.amountPence, 0n)
    return d.balancePence + latePaid > 0n
  }).length
}
export function targetStage(age: number): Stage {
  if (age >= C.thresholds[4]) return 4
  if (age >= C.thresholds[3]) return 3
  if (age >= C.thresholds[2]) return 2
  return age >= C.thresholds[1] ? 1 : 0
}
export function nextStage(state: CaseState, today: string, breach: boolean): Stage {
  const target = state.oldestDue ? targetStage(days(state.oldestDue, today)) : 0
  const next = ([1, 2, 3, 4, 5, 5] as const)[state.stage]
  if (breach) return next > target ? next : target
  if (target <= state.stage || state.stageOn === today || state.stage >= 4) return state.stage
  if (state.stage === 1 && (!state.stageOn || days(state.stageOn, today) < C.formalDelay)) return 1
  return next
}
export const activePlan = (s: CaseState) => s.plans.find((plan) => plan.status === "active")
export const allocations = (p: RentPosition) =>
  p.demands.flatMap((d) => d.allocations.filter((a) => !a.reversed))
export function planError(plan: PlanTerms, p: RentPosition, today: string, manager: boolean) {
  if (plan.approvedOn > today) return "Landlord approval must already be recorded."
  let prior: string | null = null
  let total = 0n
  for (const item of plan.instalments) {
    if (item.dueDate < today || (prior && item.dueDate <= prior))
      return "Use increasing due dates from today."
    if (!manager && item.dueDate > addLondonMonths(today, C.maxPlanMonths))
      return "A longer schedule requires manager approval."
    if (item.ongoingRentPence !== p.rentPence || item.arrearsPence <= 0n)
      return "Cover each full rent interval plus a positive arrears instalment."
    prior = item.dueDate
    total += item.arrearsPence
  }
  return total === principal(overdue(p, today))
    ? null
    : "Instalments must repay the outstanding rent exactly."
}
export function planProgress(plan: Plan, p: RentPosition, today: string, r: Region) {
  const baseline = new Set(plan.baseline)
  const payments = allocations(p).filter(
    (a) => !baseline.has(a.id) && a.paymentDate >= plan.createdOn && a.paymentDate <= today,
  )
  let expected = 0n,
    paidCount = 0
  for (const item of plan.instalments) {
    expected += item.ongoingRentPence + item.arrearsPence
    const deadline = afterWorkingDays(item.dueDate, C.planGrace, r)
    const paid = payments.reduce((n, a) => (a.paymentDate <= deadline ? n + a.amountPence : n), 0n)
    if (paid < expected) return { paidCount, breached: today > deadline }
    paidCount++
  }
  return { paidCount, breached: false }
}
export const tenants = (p: RentPosition, today: string) =>
  p.parties.filter((person) => {
    if (person.movedOutDate !== null) return false
    if (p.tenancyType === "company_let") return person.role === "company"
    return (
      (person.role === "lead_tenant" || person.role === "tenant") &&
      person.birthDate !== null &&
      addLondonMonths(person.birthDate, C.adultYears * LETTINGS.monthsPerYear) <= today
    )
  })
export const beneficiaries = (
  p: RentPosition,
  policy: Policy,
  today: string,
  includeGuarantors: boolean,
  includeLandlord: boolean,
): Party[] => [
  ...tenants(p, today),
  ...p.parties.filter(
    (person) =>
      person.movedOutDate === null &&
      ((includeLandlord && person.role === "landlord") ||
        (includeGuarantors &&
          person.role === "guarantor" &&
          policy.guarantees.some((g) => g.partyId === person.id))),
  ),
]
export const normal = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, "")
export function suspectedReceipt(p: RentPosition, today: string, region: Region) {
  const keys = [
    p.paymentReference,
    p.postcode,
    ...tenants(p, today).map((person) => person.name.split(/\s+/).at(-1) ?? ""),
  ]
    .map(normal)
    .filter(Boolean)
  const house = p.address.match(/^\s*(\d+[A-Za-z]?)\b/)?.[1]?.toUpperCase()
  return p.suspense.find((payment) => {
    if (
      payment.paymentDate > today ||
      workingDays(payment.paymentDate, today, region) > C.suspenseLookback
    )
      return false
    const narrative = normal(payment.narrative)
    return (
      keys.some((key) => narrative.includes(key)) ||
      (house && payment.narrative.toUpperCase().split(/\W+/).includes(house)) ||
      p.demands.some((d) => !d.excludeFromArrears && d.balancePence === payment.amountPence)
    )
  })
}
export function blockers(p: RentPosition, s: CaseState, today: string, at: Date, region: Region) {
  const reasons: string[] = s.holds.map((h) => h.reason)
  if (!activeStatus(p.status)) reasons.push(p.status)
  if (p.serviceLevel === "let_only") reasons.push("let_only")
  if (p.decantReview) reasons.push("decant_review")
  if (p.deceased) reasons.push("sole_tenant_deceased")
  if (s.proceedings) reasons.push("possession")
  if (
    p.accountingHold ||
    s.abatements.some((a) => a.startDate <= today && !s.decantReleases.includes(a.decantId))
  )
    reasons.push("decant_rent_abatement")
  if (
    (s.suspenseUntil && Date.parse(s.suspenseUntil) > at.getTime()) ||
    suspectedReceipt(p, today, region)
  )
    reasons.push("pending_suspense_match")
  if (tenants(p, today).length === 0) reasons.push("no_verified_recipient")
  if (!covered(today) || overdue(p, today).some((d) => !covered(d.dueDate)))
    reasons.push("calendar_unavailable")
  return [...new Set(reasons)]
}
export const assured = (p: RentPosition) =>
  p.jurisdiction === "england" &&
  ["assured_periodic", "assured_shorthold", "hmo", "hmo_room"].includes(p.tenancyType)
export function readiness(
  p: RentPosition,
  s: CaseState,
  today: string,
  at: Date,
  r: Region,
): Readiness {
  const gross = principal(overdue(p, today))
  const pending = s.benefit?.pendingPence ?? 0n
  const effectivePence = gross > pending ? gross - pending : 0n
  const count = BigInt(p.rentFrequencyCount)
  const thresholdPence =
    p.rentFrequencyUnit === "monthly"
      ? count === 1n
        ? p.rentPence * C.monthlyThreshold
        : null
      : count === 1n || count === 2n
        ? (p.rentPence * C.weeklyThreshold + count - 1n) / count
        : null
  const blockedBy = blockers(p, s, today, at, r)
  if (!assured(p)) blockedBy.push("unsupported_regime")
  if (activePlan(s)) blockedBy.push("payment_plan")
  const ok = blockedBy.length === 0
  return {
    thresholdPence,
    effectivePence,
    blockedBy,
    ground8: ok && thresholdPence !== null && effectivePence >= thresholdPence,
    ground10: ok && gross > 0n,
    ground11: ok && lateness(p, today, r) >= C.persistentCount,
  }
}
export function interest(
  d: Demand,
  today: string,
  policy: Policy,
  s: CaseState,
  rates: readonly Rate[],
) {
  if (
    d.excludeFromArrears ||
    policy.interestBasis === "disabled" ||
    !policy.clauseEvidence ||
    days(d.dueDate, today) < C.minInterestDays
  )
    return 0n
  if (
    d.balancePence === 0n &&
    !d.allocations.some((a) => !a.reversed && days(d.dueDate, a.paymentDate) >= C.minInterestDays)
  )
    return 0n
  if (days(d.dueDate, today) > C.lookbackDays) return null
  const from = policy.interestBasis === "from_due_date" ? 1 : C.minInterestDays
  const sorted = [...rates].toSorted((a, b) => b.effectiveDate.localeCompare(a.effectiveDate))
  let total = 0n
  const payments = d.allocations.filter((a) => !a.reversed)
  for (let day: string = addLondonDays(d.dueDate, from); day < today; day = addLondonDays(day, 1)) {
    if (
      (s.waivedThrough && day <= s.waivedThrough) ||
      s.pauses.some((x) => day >= x.from && (!x.until || day < x.until)) ||
      s.abatements.some((x) => day >= x.startDate && (!x.endDate || day < x.endDate))
    )
      continue
    const owing =
      d.balancePence + payments.reduce((n, a) => (a.paymentDate > day ? n + a.amountPence : n), 0n)
    if (owing <= 0n) continue
    const rate = sorted.find((x) => x.effectiveDate <= day)
    if (!rate || rate.verifiedThrough < day) return null
    const year = new Date(day).getUTCFullYear()
    const length = new Date(Date.UTC(year, 1, 29)).getUTCMonth() === 1 ? C.leapYear : C.normalYear
    total += (owing * (BigInt(rate.baseRateBps) + C.spreadBps)) / (C.bpsScale * length)
  }
  return total
}
