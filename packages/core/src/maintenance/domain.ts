import { Effect } from "effect"
import {
  REPAIR_LIMITS,
  RepairError,
  type Allocation,
  type Breakdown,
  type Draft,
  type Issue,
  type IssueStatus,
  type Lines,
  type Message,
  type Supplier,
  type Target,
  type TargetTerms,
  type WorkOrder,
} from "@proply/contracts/maintenance"
import { addLondonDays, londonDate, londonDayStart } from "../appraisal/domain/dates"
import { DAY_MS } from "../units"
import { REPAIRS as C } from "./config"

export const fail = (message: string, code: RepairError["code"] = "PRECONDITION") =>
  new RepairError({ code, message })
export const forbidden = () => fail("You do not have access to this repair or action.", "FORBIDDEN")
export const missing = () => fail("Repair record not found.", "NOT_FOUND")
export const conflict = () => fail("The record changed. Refresh before trying again.", "CONFLICT")
export type Mutable<T> = { -readonly [K in keyof T]: T[K] }
export type Repair = Mutable<Issue>
export const active = (order: WorkOrder) =>
  !["handed_back", "superseded_by_quote"].includes(order.status)
export const completed = (order: WorkOrder) =>
  ["confirmed", "invoice_submitted", "posting_pending", "invoiced"].includes(order.status)
export const settled = (order: WorkOrder) =>
  order.status === "invoiced" || (order.warranty && order.status === "confirmed")
export const outstanding = (issue: Issue) => issue.orders.filter(active)
export const hasKeys = (issue: Issue) =>
  issue.orders.some((o) => o.visits.some((v) => v.custody === "out"))
export const issueStatus = (issue: Issue): typeof IssueStatus.Type => {
  if (issue.closedReason) return "closed"
  if (issue.escalated) return "escalated"
  if (issue.authority === "landlord_self_managed") return "landlord_to_fix"
  if (issue.quotes.some((q) => q.status === "awaiting_approval")) return "awaiting_approval"
  if (issue.quotes.some((q) => q.status === "submitted")) return "quotes_submitted"
  if (issue.quotes.some((q) => q.status === "requested")) return "quotes_requested"
  const orders = outstanding(issue)
  if (!orders.length) return "reported"
  if (orders.every(settled)) return "invoiced"
  if (orders.some((o) => o.status === "on_hold" || o.status === "agency_review"))
    return "agency_review"
  if (orders.some((o) => o.status === "awaiting_sign_off")) return "awaiting_sign_off"
  if (orders.every(completed)) return "ready_to_invoice"
  return "works_ordered"
}

const holidays = new Set<string>(C.holidays)
export function workingDays(from: Date, days: number) {
  let day = londonDate(from)
  const offset = from.getTime() - londonDayStart(day).getTime()
  while (days > 0) {
    day = addLondonDays(day, 1)
    const weekday = new Date(day).getUTCDay()
    if (weekday !== 0 && weekday !== 6 && !holidays.has(day)) days--
  }
  return new Date(londonDayStart(day).getTime() + offset).toISOString()
}
export const hazardOrder = [
  "gas_leak",
  "electrical_hazard",
  "structural_security",
  "no_heating_hot_water",
  "damp_and_mould",
  "none",
]
export const priorities = ["emergency", "urgent", "routine_high", "routine_normal", "routine_low"]
const times = (
  priority: Issue["priority"],
  investigationDueAt: string,
  remediationDueAt: string,
) => ({ priority, investigationDueAt, remediationDueAt })
export function deadlines(
  at: Date,
  requested: Issue["priority"],
  hazard: Issue["hazard"],
  vulnerable = false,
) {
  const emergency =
    requested === "emergency" ||
    ["gas_leak", "electrical_hazard", "structural_security"].includes(hazard) ||
    (vulnerable && (requested === "urgent" || hazard === "no_heating_hot_water"))
  const add = (ms: number) => new Date(at.getTime() + ms).toISOString()
  if (emergency) return times("emergency", add(C.emergencyTriage), add(C.emergencyResolve))
  if (hazard === "damp_and_mould")
    return times(
      "urgent",
      workingDays(at, C.inspectionDays),
      workingDays(at, C.inspectionDays + C.findingsDays + C.remediationDays),
    )
  if (hazard === "no_heating_hot_water") {
    const month = Number(londonDate(at).slice(5, 7))
    return times(
      "urgent",
      add(C.heatingTriage),
      add(
        month >= C.summerStart && month <= C.summerEnd
          ? C.summerHeatingResolve
          : C.emergencyResolve,
      ),
    )
  }
  return times(
    requested,
    workingDays(at, C.triageDays[requested]),
    requested === "urgent"
      ? workingDays(at, C.urgentDays)
      : add(C.resolutionDays[requested] * DAY_MS),
  )
}

export const faults = [
  {
    id: "plumbing",
    label: "Leak or plumbing fault",
    advice: null,
    hazard: "none",
    priority: "urgent",
  },
  {
    id: "heating",
    label: "No heating or hot water",
    advice: null,
    hazard: "no_heating_hot_water",
    priority: "urgent",
  },
  {
    id: "gas",
    label: "Suspected gas leak",
    advice: null,
    hazard: "gas_leak",
    priority: "emergency",
  },
  {
    id: "electrical",
    label: "Electrical hazard",
    advice: null,
    hazard: "electrical_hazard",
    priority: "emergency",
  },
  {
    id: "security",
    label: "Unsafe structure or insecure home",
    advice: null,
    hazard: "structural_security",
    priority: "emergency",
  },
  {
    id: "damp",
    label: "Damp or mould",
    advice: null,
    hazard: "damp_and_mould",
    priority: "urgent",
  },
  {
    id: "condensation",
    label: "Condensation on windows",
    advice:
      "If the mist clears with ventilation and there is no damp or mould, you can mark this resolved. Report persistent moisture.",
    hazard: "none",
    priority: "routine_normal",
  },
  { id: "other", label: "Other repair", advice: null, hazard: "none", priority: "routine_normal" },
] as const
export const faultFor = (draft: Draft) => faults.find((f) => f.id === draft.fault) ?? faults[7]

export function authority(t: TargetTerms): Issue["authority"] {
  if (t.service === "unverified") return "unverified"
  if (t.service === "let_only" || (t.service === "rent_collection" && !t.addendum))
    return "landlord_self_managed"
  return "agency_managed"
}
export function wal(issue: Issue) {
  const t = issue.target.terms
  return issue.overrideWal ?? t.blockWal ?? t.landlordWal ?? t.agencyWal ?? 0
}
export const committed = (issue: Issue) =>
  outstanding(issue).reduce((sum, o) => sum + o.committedPence, 0)
export const covered = (issue: Issue, at: Date) =>
  !issue.warrantyDeclined &&
  issue.target.terms.warranty &&
  issue.target.terms.warranty.expires >= londonDate(at)
    ? issue.target.terms.warranty.contractorId
    : null
export function allocationFor(target: Target, costCodeId: string | null): Allocation {
  return {
    kind: target.blockId ? "block_cost_code" : "landlord",
    tenantBps: 0,
    costCodeId,
    evidence: null,
  }
}
export function checkAllocation(issue: Issue, a: Allocation) {
  if (issue.target.blockId !== null)
    return a.kind === "block_cost_code" && a.costCodeId !== null && a.tenantBps === 0
  if (a.kind === "block_cost_code" || a.costCodeId !== null) return false
  if (issue.source === "viewing") return a.kind === "agency" && a.tenantBps === 0
  if (issue.hazard !== "none" && a.kind !== "landlord") return false
  if (issue.source === "agency_remedial_work") return a.kind === "agency" && a.tenantBps === 0
  const t = issue.target.terms
  if (a.kind === "tenant_recharge" || a.kind === "split") {
    if (!t.tenancyId || !a.evidence || issue.authority === "one_off_authorised") return false
    return a.kind === "tenant_recharge"
      ? a.tenantBps === REPAIR_LIMITS.scale
      : !!t.landlordId && a.tenantBps > 0 && a.tenantBps < REPAIR_LIMITS.scale
  }
  return a.tenantBps === 0 && (a.kind === "agency" || !!t.landlordId)
}
const portion = (value: bigint, bps: number) =>
  (value * BigInt(bps) + BigInt(REPAIR_LIMITS.scale / 2)) / BigInt(REPAIR_LIMITS.scale)
export function price(lines: typeof Lines.Type, a: Allocation, markup: number): Breakdown | null {
  const net = lines.reduce((v, l) => v + BigInt(l.netPence), 0n)
  const vat = lines.reduce(
    (v, l) => v + portion(BigInt(l.netPence), l.vat * REPAIR_LIMITS.percent),
    0n,
  )
  const gross = net + vat
  const tenant = portion(gross, a.tenantBps)
  const fee =
    a.kind === "agency" || a.kind === "block_cost_code"
      ? 0n
      : portion(net - portion(net, a.tenantBps), markup)
  const tax =
    a.kind === "agency" || a.kind === "block_cost_code"
      ? 0n
      : portion(vat - portion(vat, a.tenantBps), markup)
  const amount = gross - tenant + fee + tax
  if (gross + fee + tax > BigInt(REPAIR_LIMITS.maximumPence)) return null
  return {
    netPence: Number(net),
    vatPence: Number(vat),
    tenantPence: Number(tenant),
    markupNetPence: Number(fee),
    markupVatPence: Number(tax),
    landlordPence: a.kind === "landlord" || a.kind === "split" ? Number(amount) : 0,
    agencyPence: a.kind === "agency" ? Number(gross) : 0,
    blockPence: a.kind === "block_cost_code" ? Number(amount) : 0,
  }
}
export const payable = (b: Breakdown) => b.netPence + b.vatPence
export const receivable = (b: Breakdown) => b.tenantPence + b.landlordPence + b.blockPence
export const budget = (b: Breakdown) => Math.max(payable(b), receivable(b))
export function directCommitment(limit: number, a: Allocation, markup: number) {
  return (
    limit +
    Number(
      portion(
        BigInt(limit),
        a.kind === "agency" || a.kind === "block_cost_code" || a.kind === "tenant_recharge"
          ? 0
          : markup,
      ),
    )
  )
}
type Trade = WorkOrder["trade"]
type Kind = Supplier["certificates"][number]["kind"]
export function certificateFailures(
  s: Supplier,
  t: TargetTerms,
  trade: Trade,
  day: string,
  override: boolean,
) {
  const required: Kind[][] = [["pli"]]
  if (s.hasEmployees || t.accredited) required.push(["employers_liability"])
  if (t.accredited) required.push(["safecontractor"])
  if (trade === "gas") required.push(["gas_safe"])
  if (trade === "electrical") required.push(["niceic", "napit"])
  if (trade === "solid_fuel") required.push(["hetas"])
  if (trade === "fgas") required.push(["fgas"])
  const failures = required
    .filter(
      (kinds) =>
        !s.certificates.some(
          (c) =>
            kinds.includes(c.kind) &&
            c.verified &&
            (c.kind !== "pli" || c.coverPence >= t.minPliPence) &&
            (c.expiryDate >= day || (override && c.kind !== "gas_safe")),
        ),
    )
    .map((k) => k.join(" or "))
  if (!s.active || !s.billingVerified || !s.trades.includes(trade))
    failures.push("active, verified supplier for this trade")
  return failures
}
export function checkSupplier(
  issue: Issue,
  supplier: Supplier,
  trade: Trade,
  at: Date,
  override = false,
) {
  const failures = certificateFailures(
    supplier,
    issue.target.terms,
    trade,
    londonDate(at),
    override,
  )
  if (issue.hazard === "gas_leak" && trade !== "gas") failures.push("gas trade")
  if (issue.hazard === "electrical_hazard" && trade !== "electrical")
    failures.push("electrical trade")
  return failures.length
    ? Effect.fail(
        fail("Required before dispatch: " + failures.join(", "), "CONTRACTOR_COMPLIANCE_BLOCKED"),
      )
    : Effect.void
}
export function preferred(
  target: Target,
  suppliers: readonly Supplier[],
  trade: Trade,
  day: string,
) {
  const t = target.terms
  const eligible = suppliers.filter((s) => !certificateFailures(s, t, trade, day, false).length)
  for (const id of [t.assetSupplier, t.propertySupplier, t.blockSupplier, t.landlordSupplier]) {
    if (id && eligible.some((s) => s.id === id)) return id
  }
  return eligible[0]?.id ?? null
}
export function note(
  issue: Repair,
  at: Date,
  audience: Message["audience"],
  body: string,
  contractorId: string | null = null,
) {
  issue.messages = [...issue.messages, { at: at.toISOString(), audience, body, contractorId }]
}
export function setOrder(issue: Repair, order: WorkOrder) {
  issue.orders = issue.orders.map((o) => (o.id === order.id ? order : o))
}
