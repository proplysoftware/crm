import type { LinkKind } from "@proply/contracts/decants"
import type { StaffActor } from "@proply/contracts/appraisal"
import {
  DecantError,
  type ActionName,
  type DecantCase,
  type Due,
  type Intake,
  type Offer,
  type SignOff,
} from "@proply/contracts/decants"

import { addLondonDays, londonDate, londonDayStart } from "../appraisal/domain/dates"
import { DAY_MS } from "../units"
import { DECANT_CONFIG } from "./config"

export const { limits, timing } = DECANT_CONFIG
export const fail = (code: DecantError["code"], message: string) =>
  new DecantError({ code, message })
export const days = (start: string, end: string) => (Date.parse(end) - Date.parse(start)) / DAY_MS
export const later = (at: Date, ms: number) => new Date(at.getTime() + ms).toISOString()
export const nextWeekday = (at: Date) => {
  let date = addLondonDays(londonDate(at), 1)
  while ([0, 6].includes(new Date(date).getUTCDay())) date = addLondonDays(date, 1)
  return londonDayStart(addLondonDays(date, 1)).toISOString()
}
export const rentCredit = (
  bill: { totalPence: bigint; periodStartDate: string; periodEndDate: string },
  from: string,
  until: string,
  bps: number,
) => {
  const next = addLondonDays(bill.periodEndDate, 1)
  const start = from > bill.periodStartDate ? from : bill.periodStartDate
  const end = until < next ? until : next
  const periodDays = days(bill.periodStartDate, next)
  if (periodDays <= 0) throw fail("LEDGER_BLOCKED", "Invalid rent period.")
  return (
    (bill.totalPence * BigInt(Math.max(0, days(start, end))) * BigInt(bps)) /
    (BigInt(periodDays) * BigInt(limits.fullRentAbatementBps))
  )
}
type Plan = NonNullable<DecantCase["request"]>
export const selfArranged = (item: DecantCase) =>
  item.request?.rentTreatmentModel === "model_a_full_abatement"
export const inSitu = (item: DecantCase) =>
  item.request?.rentTreatmentModel === "model_c_partial_abatement"
export const emergency = (item: DecantCase) => item.decantType === "EmergencyTemporaryDecant"
export const insured = (funding: Plan["funding"]) =>
  funding === "buildings_insurer" || funding === "split"
export const terminal = (item: DecantCase) =>
  item.status === "Closed" || item.status === "Cancelled"
export const senior = (actor: StaffActor) => actor.role === "admin" || actor.role === "manager"
export const canAccess = (actor: StaffActor, item: DecantCase) =>
  actor.organisationId === item.tenancy.organisationId &&
  actor.branchIds.some((id) => id === item.branchId) &&
  actor.role !== "valuer"
export const currentPlacement = (item: DecantCase) =>
  item.placements.findLast((p) => p.status !== "ended")
export const signed = (item: DecantCase) => item.agreementRef !== null
export const requiresWatch = (item: DecantCase) => {
  const stay = currentPlacement(item)
  return (
    stay &&
    (["fire", "flood"].includes(item.intake.trigger) ||
      days(item.placements[0]?.checkInDate ?? stay.checkInDate, stay.checkoutDate) * DAY_MS >=
        timing.unoccupiedInsuranceWatchTriggerMs)
  )
}
export function checkPlan(p: Plan, type: DecantCase["decantType"], hazard: Intake["hazard"]) {
  const bps = p.rentAbatementBps
  const valid =
    p.rentTreatmentModel === "model_a_full_abatement"
      ? bps === limits.fullRentAbatementBps
      : p.rentTreatmentModel === "model_b_rent_continues_funded"
        ? bps === 0 && p.estimatedCostPence > 0n && type !== "PermanentDecant"
        : bps >= limits.minPartialAbatementBps &&
          bps <= limits.maxPartialAbatementBps &&
          type !== "PermanentDecant" &&
          hazard !== "immediate_danger"
  if (!valid)
    throw fail(
      "DOUBLE_CHARGE",
      "Use 100% for self-arranged or permanent moves, 0% for fully funded housing and 1–99% for safe in-place repairs.",
    )
}
export const assessmentGaps = (item: DecantCase, offer: Offer) => {
  const a = item.intake
  const gaps: string[] = []
  if (offer.bedrooms < a.minBedroomsRequired) gaps.push("Insufficient bedrooms")
  if (offer.capacity < item.tenancy.affectedOccupierPartyIds.length)
    gaps.push("Insufficient occupancy limit")
  if (
    a.schoolPostcode &&
    !offer.schoolTransportFunded &&
    (offer.schoolMinutes === null ||
      offer.schoolMinutes > (a.maxCommuteMinutes ?? limits.maxSchoolCommuteMinutes))
  )
    gaps.push("School journey")
  for (const need of a.needs) {
    if (
      need === "elderly" ||
      offer.provisions.includes(need) ||
      (need === "pets" && offer.boardingFunded) ||
      (need === "cooking" && offer.subsistenceFunded)
    )
      continue
    gaps.push(need.replaceAll("_", " "))
  }
  if (
    days(offer.checkInDate, offer.checkoutDate) * DAY_MS > timing.selfCateringRequiredAfterMs &&
    !offer.provisions.includes("cooking") &&
    !offer.subsistenceFunded &&
    !gaps.includes("cooking")
  )
    gaps.push("Kitchen or subsistence")
  return gaps
}
export const signOffGaps = (item: DecantCase, check: SignOff) => {
  const gaps: string[] = []
  const certificates = {
    gas: check.gasCertificate,
    electrical: check.electricalCertificate,
    smoke_co: check.alarmTest,
    asbestos: check.asbestosClearance,
    dry_out: check.dryOutCertificate,
  }
  for (const system of item.intake.systems) if (!certificates[system]) gaps.push(system)
  if (!inSitu(item)) {
    if (!check.keysReturned) gaps.push("key return")
    if (!check.meterEvidence || !item.vacate) gaps.push("meter photographs")
    for (const meter of ["gas", "electric", "water"] as const) {
      const start = item.vacate?.[meter]
      const end = check[meter]
      if (start != null && (end == null || end < start)) gaps.push(meter + " meter")
    }
  }
  return gaps
}
export const managerActions = new Set<ActionName>([
  "recordAuthorisation",
  "authoriseEmergencyOverride",
  "recordMandate",
  "ratify",
  "recordAgreement",
  "confirmPlacement",
  "confirmTransfer",
  "decideExtension",
  "transferAccommodation",
  "escalateToPermanent",
  "initiatePermanentRehousing",
  "completePermanentRehousing",
  "recordLiability",
  "completeReturn",
  "closeCase",
  "setComplaint",
  "electSelfSource",
])
const finance = new Set<ActionName>([
  "approveExpense",
  "rejectExpense",
  "settleInsurerClaim",
  "reimburse",
  "startCostReconciliation",
  "upsertInsurerClaim",
  "logExpense",
])
export function choices(item: DecantCase, role: StaffActor["role"]): ActionName[] {
  if (terminal(item) || role === "valuer") return []
  const actions: ActionName[] = []
  const seniorRole = role === "manager" || role === "admin"
  const displaced = !!currentPlacement(item)
  const plan = item.request
  if (item.tenancy.serviceLevel === "let_only" && !item.mandate)
    return seniorRole ? ["recordMandate", "cancelCase"] : []
  switch (item.status) {
    case "Assessed":
      actions.push("requestAuthorisation", "update")
      if (emergency(item)) actions.push("authoriseEmergencyOverride")
      break
    case "AwaitingAuthorisation":
      actions.push("recordAuthorisation")
      break
    case "Authorised":
      actions.push(
        inSitu(item)
          ? "completeInsituWorks"
          : item.decantType === "PermanentDecant"
            ? "initiatePermanentRehousing"
            : "startSourcing",
      )
      break
    case "SourcingAccommodation":
      if (!selfArranged(item)) {
        actions.push("recordSuitabilityOffer")
        if (item.offers.some((o) => o.status === "pending")) actions.push("respondToOffer")
        if (!displaced && item.offers.some((o) => o.status === "declined"))
          actions.push("electSelfSource")
      }
      if (!signed(item)) actions.push("sendDecantAgreement", "recordAgreement")
      if (selfArranged(item) || item.offers.some((o) => o.status === "accepted"))
        actions.push(displaced ? "confirmTransfer" : "confirmPlacement")
      break
    case "PlacedInTemporary":
      actions.push("markReadyForReturn", "requestExtension", "escalateToPermanent")
      break
    case "ExtensionRequested":
      actions.push("decideExtension", "transferAccommodation", "escalateToPermanent")
      break
    case "ReadyForReturn":
      actions.push("startHabitabilitySignOff")
      break
    case "PostWorksHabitabilitySignOff":
      actions.push("completeReturn", "failHabitabilitySignOff")
      break
    case "PermanentRehousing":
      actions.push("completePermanentRehousing")
      if (displaced)
        actions.push(
          ...(item.extension ? ["decideExtension" as const] : ["requestExtension" as const]),
        )
      break
    case "ReturnedToProperty":
    case "SurrenderAndNewTenancy":
      actions.push("startCostReconciliation")
      break
    case "CostReconciliation":
      if (!item.settled && (item.insurerDuePence > 0n || item.floatPence > 0n))
        actions.push("settleInsurerClaim")
      actions.push("closeCase")
      break
  }
  if (displaced) actions.push("returnKeys")
  if (displaced && !signed(item)) actions.push("recordAgreement")
  if (item.overrideUntil) actions.push("ratify")
  if (item.tasks.some((t) => t.kind === "inspection")) actions.push("recordInspection")
  if (
    !displaced &&
    ["Assessed", "AwaitingAuthorisation", "Authorised", "SourcingAccommodation"].includes(
      item.status,
    )
  )
    actions.push("cancelCase")
  if (!item.approvedAt || item.overrideUntil) actions.push("upsertInsurerClaim")
  if (item.approvedAt && plan && item.status !== "CostReconciliation") {
    actions.push("logExpense")
    if (item.expenses.some((e) => e.status === "pending"))
      actions.push("approveExpense", "rejectExpense")
  }
  if (item.expenses.some((e) => e.status === "approved" && e.tenantReimbursement))
    actions.push("reimburse")
  actions.push("setComplaint", "recordLiability")
  return [...new Set(actions)].filter((name) =>
    role === "accounts"
      ? finance.has(name)
      : seniorRole || (!managerActions.has(name) && (!finance.has(name) || name === "logExpense")),
  )
}
export type Draft = { -readonly [K in keyof DecantCase]: DecantCase[K] }
export function finish(item: Draft, ...kinds: Due["kind"][]) {
  item.tasks = item.tasks.filter((task) => !kinds.includes(task.kind))
}
export function schedule(item: Draft, kind: Due["kind"], title: string, dueAt: string) {
  finish(item, kind)
  item.tasks = [...item.tasks, { kind, title, dueAt, alerted: false }]
}
export function summarise(item: Draft) {
  item.nextDue = item.tasks.toSorted((a, b) => a.dueAt.localeCompare(b.dueAt))[0] ?? null
  item.checkoutDate = currentPlacement(item)?.checkoutDate ?? null
  return item
}

export const pendingOffer = (item: DecantCase) =>
  item.offers.findLast((o) => o.status === "pending")
export const activeLink = (item: DecantCase, kind: LinkKind) => {
  if (terminal(item)) return false
  switch (kind) {
    case "authorisation":
      return item.status === "AwaitingAuthorisation"
    case "extension":
      return !!item.extension
    case "offer":
      return item.status === "SourcingAccommodation" && !!pendingOffer(item)
    case "consent":
      return (
        item.status === "SourcingAccommodation" &&
        emergency(item) &&
        !item.agreementRef &&
        !item.interimConsent
      )
  }
}
