import type {
  Balances,
  Checkout,
  Defect,
  Handover,
  Notice,
  Source,
  State,
} from "@proply/contracts/tenancy"
import { LifecycleError } from "@proply/contracts/tenancy"
import { addLondonDays as days, addLondonMonths as months } from "../appraisal/domain/dates"
import { halfUp } from "../accounting/ledger"
import { annualRent, depositCaps } from "../lettings"
import { DAY_MS } from "../units"
import { TENANCY_LIFECYCLE_CONFIG as C } from "./lifecycle-config"

export const failure = (code: LifecycleError["code"], message: string) =>
  new LifecycleError({ code, message })
export const invalid = (message: string) => failure("INVALID_TRANSITION", message)
export const evidence = (message: string) => failure("INVALID_EVIDENCE", message)
export const unique = (values: ReadonlyArray<string>) => new Set(values).size === values.length
export const assured = (s: Pick<Source, "tenancyType">) =>
  s.tenancyType === "assured_periodic" || s.tenancyType === "assured_shorthold"
type Rent = Pick<
  Source,
  "rentPence" | "rentFrequencyUnit" | "rentFrequencyCount" | "firstRentDueDate"
>
type Tenure = Rent &
  Pick<
    Source,
    | "tenancyType"
    | "originalTermStartDate"
    | "endDate"
    | "depositPence"
    | "jurisdiction"
    | "protected"
    | "piServed"
  >
const dayDiff = (a: string, b: string) => (Date.parse(a) - Date.parse(b)) / DAY_MS
export function depositCap(s: Rent & Pick<Source, "tenancyType">) {
  if (!assured(s) && s.tenancyType !== "licence") return null
  return depositCaps(s).depositPence
}
export function fixedEnd(start: string, count: number) {
  const boundary = months(start, count)
  return boundary.slice(-2) === start.slice(-2) ? days(boundary, -1) : boundary
}
const periodAt = (s: Rent, n: number) =>
  s.rentFrequencyUnit === "weekly"
    ? days(s.firstRentDueDate, n * s.rentFrequencyCount * 7)
    : months(s.firstRentDueDate, n * s.rentFrequencyCount)
function periodIndex(s: Rent, on: string) {
  const anchor = s.firstRentDueDate
  const diff =
    s.rentFrequencyUnit === "weekly"
      ? dayDiff(on, anchor) / 7
      : (Number(on.slice(0, 4)) - Number(anchor.slice(0, 4))) * 12 +
        Number(on.slice(5, 7)) -
        Number(anchor.slice(5, 7))
  const n = Math.floor(diff / s.rentFrequencyCount)
  return periodAt(s, n) > on ? n - 1 : n
}
export const periodStart = (s: Rent, on: string) => periodAt(s, periodIndex(s, on))
export function finalPeriod(s: Rent, on: string) {
  const n = periodIndex(s, on)
  const finalPeriodStart = periodAt(s, n)
  const next = periodAt(s, n + 1)
  if (days(on, 1) === next) return { finalPeriodStart, finalRentPence: s.rentPence }
  return { finalPeriodStart, finalRentPence: prorate(s, finalPeriodStart, on) }
}

export const nextPeriod = (s: Rent, on: string) => periodAt(s, periodIndex(s, on) + 1)
export function prorate(s: Rent, from: string, through: string) {
  const annual = annualRent(s)
  let cursor = from
  let numerator = 0n
  let denominator = 1n
  while (cursor <= through) {
    const year = Number(cursor.slice(0, 4))
    const last = through.slice(0, 4) === cursor.slice(0, 4) ? through : year + "-12-31"
    const length = BigInt(dayDiff(year + 1 + "-01-01", year + "-01-01"))
    numerator = numerator * length + BigInt(dayDiff(last, cursor) + 1) * denominator
    denominator *= length
    cursor = days(last, 1)
  }
  return halfUp(annual.numerator * numerator, annual.denominator * denominator)
}

export const arrearsGround = (n: Notice) =>
  n.grounds.some((g) => g === "8" || g === "10" || g === "11")
export const restrictedRelet = (n: Notice) => n.grounds.some((g) => g === "1" || g === "1A")
export function noticeProblem(
  s: Tenure,
  h: Handover | null,
  n: Notice,
  today: string,
  arrears: bigint,
) {
  if (
    n.servedOn > today ||
    n.servedOn < s.originalTermStartDate ||
    n.deemedOn < n.servedOn ||
    n.expiresOn < n.deemedOn
  )
    return "Check service, delivery and expiry dates."
  if (n.kind === "section_21")
    return "New Section 21 notices are unavailable. Refer historic proceedings for legal review."
  if (n.kind !== "section_8" && n.grounds.length) return "Grounds only apply to Section 8."
  if (n.kind === "mutual_surrender")
    return n.agreement ? null : "Attach the surrender signed by both parties."
  if (n.kind === "break_clause" || n.kind === "company_ntq") {
    if (assured(s) || (n.kind === "company_ntq" && s.tenancyType !== "company_let"))
      return "This notice does not apply to this tenancy."
    if (!h?.noticeDays || n.expiresOn < days(n.deemedOn, h.noticeDays))
      return "Check the contractual notice period."
    if (
      n.kind === "break_clause" &&
      (!h.breakFrom || !h.breakTo || n.deemedOn < h.breakFrom || n.deemedOn > h.breakTo)
    )
      return "Outside the agreed break window."
    return null
  }
  if (!assured(s) || s.jurisdiction !== "england" || n.deemedOn < C.englandCommencement)
    return "This statutory route only supports current assured tenancies in England."
  if (n.kind === "tenant_notice") {
    if (n.agreement) return null
    if (n.expiresOn < months(n.deemedOn, C.tenantNoticeMonths))
      return "Allow two months or attach a written agreement."
    const next = days(n.expiresOn, 1)
    return periodStart(s, n.expiresOn) === n.expiresOn || periodStart(s, next) === next
      ? null
      : "End on a rent day or the previous day."
  }
  if (n.grounds.length === 0 || !unique(n.grounds))
    return "Select the grounds on the served Form 3A."
  if (s.depositPence > 0n && (!s.protected || !s.piServed))
    return "Confirm protection and service of prescribed information."
  if (arrearsGround(n) && !n.arrearsSchedule) return "Attach the arrears schedule at service."
  if (n.grounds.includes("8")) {
    if (
      s.rentPence === 0n ||
      (s.rentFrequencyUnit === "monthly" && s.rentFrequencyCount !== 1) ||
      (s.rentFrequencyUnit === "weekly" && s.rentFrequencyCount > 2)
    )
      return "Refer this payment interval for legal review."
    const minimum = s.rentFrequencyUnit === "monthly" ? C.arrearsMonths : C.arrearsWeeks
    if ((arrears - n.excludedBenefitsPence) * BigInt(s.rentFrequencyCount) < s.rentPence * minimum)
      return "Eligible unpaid rent falls below the Ground 8 threshold."
  }
  if (restrictedRelet(n) && n.expiresOn < months(s.originalTermStartDate, C.protectedMonths))
    return "The first twelve months are protected."
  if (n.grounds.includes("14")) return null
  if (
    (restrictedRelet(n) || n.grounds.includes("2")) &&
    n.expiresOn < months(n.deemedOn, C.possessionMonths)
  )
    return "Allow four months before applying to court."
  if (arrearsGround(n) && n.expiresOn < days(n.deemedOn, C.arrearsDays))
    return "Allow four weeks for the arrears grounds."
  if (n.grounds.includes("12") && n.expiresOn < days(n.deemedOn, C.breachDays))
    return "Allow two weeks for Ground 12."
  return null
}

export function claimable(d: Defect) {
  if (d.liability === "fair_wear_and_tear" || d.liability === "landlord_maintenance") return 0n
  return (d.costPence * BigInt(Math.max(0, d.lifeMonths - d.ageMonths))) / BigInt(d.lifeMonths)
}
const exact = (a: ReadonlyArray<string>, b: ReadonlyArray<string>) =>
  a.length === b.length && unique(b) && b.every((v) => a.includes(v))
export function checkoutProblem(
  s: Source,
  state: State,
  c: Checkout,
  today: string,
  manager: boolean,
) {
  const h = state.handover
  if (!h || !state.moveOut || c.vacatedAt < s.originalTermStartDate || c.vacatedAt > today)
    return "Record actual vacant possession within the tenancy."
  if (!c.inspection && !(s.serviceLevel === "let_only" && c.waiver))
    return "Attach the check-out inspection or a let-only waiver."
  if (
    !unique(c.keys.map((k) => k.id)) ||
    !exact(
      h.utilities,
      c.meters.map((m) => m.utility),
    )
  )
    return "Reconcile each issued key set and each utility exactly once."
  if (
    c.meters.some(
      (m) => m["_tag"] === "reading" && (m.takenOn > today || m.takenOn < s.originalTermStartDate),
    )
  )
    return "Check the meter dates."
  if (!unique(c.defects.map((d) => d.id))) return "Use a unique reference for each defect."
  if (state.deceased && c.possession !== "executor" && c.possession !== "public_trustee")
    return "Supply executor surrender or Public Trustee service evidence."
  if (!state.deceased && (c.possession === "executor" || c.possession === "public_trustee"))
    return "Record the estate before accepting this evidence."
  if (c.possession === "abandonment" && (!manager || !c.abandonment))
    return "Abandonment requires the full checklist and manager approval."
  if (
    c.possession === "bailiff" &&
    (!state.possession?.warrant ||
      !state.possession.eviction ||
      state.possession.eviction > c.vacatedAt)
  )
    return "Record the warrant and completed eviction first."
  return null
}
export function zeroBalanceProblem(b: Balances) {
  const blockers = Object.entries(b)
    .filter(([, v]) => v !== 0n && v !== 0)
    .map(([name, value]) => name + " = " + String(value))
  return blockers.length ? blockers.join(", ") : null
}
