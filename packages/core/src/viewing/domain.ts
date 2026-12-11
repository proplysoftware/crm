import { Effect } from "effect"
import type { ListingKind } from "@proply/contracts/appraisal"
import {
  type Booking,
  type Access,
  type StaffViewingFeedback,
  type OwnerViewingFeedbackReport,
  type Summary,
  ViewingError,
} from "@proply/contracts/viewing"
import { addLondonDays, londonDate, londonDayStart } from "../appraisal/domain/dates"
import { DAY_MS, HOUR_MS } from "../units"
import { VIEWING_CONFIG as C } from "./viewing.config"

export const invalid = (message: string) =>
  new ViewingError({ status: 422, code: "VALIDATION_ERROR", message, details: [] })
export const blocked = (code: string, message: string) =>
  new ViewingError({ status: 412, code, message, details: [] })
export const conflict = (code: string, message: string, details: readonly string[] = []) =>
  new ViewingError({ status: 409, code, message, details })
export const inactive = () =>
  new ViewingError({
    status: 410,
    code: "INACTIVE",
    message: "This link is no longer available. Contact the branch for a new one.",
    details: [],
  })
export const validDay = (day: string) => {
  if (!/^[1-9]\d{3}-\d\d-\d\d$/.test(day)) return false
  const date = new Date(day)
  return Number.isFinite(date.getTime()) && date.toISOString().startsWith(day)
}
export const parseInstant = (value: string) => {
  if (
    !validDay(value.slice(0, 10)) ||
    !/^.{10}T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/.test(value)
  )
    return null
  const date = new Date(value)
  return Number.isFinite(date.getTime()) ? date : null
}
export const slot = (start: string, end: string) =>
  Effect.gen(function* () {
    const startAt = parseInstant(start),
      endAt = parseInstant(end)
    if (!startAt || !endAt || startAt >= endAt)
      return yield* invalid("Choose a valid start and a later end time with a UTC offset.")
    return { startAt, endAt }
  })
export const followUpDueAt = (start: Date, days: number | null) => {
  if (days === null) return null
  const tomorrow = addLondonDays(londonDate(start), days + 1)
  return new Date(londonDayStart(tomorrow).getTime() - DAY_MS + C.followUpHour * HOUR_MS)
}
export const followUp = (
  start: Date,
  input: Pick<Booking, "followUpDays" | "followUpEnabled">,
  previous: number | null = C.followUpDays,
) =>
  Effect.gen(function* () {
    const enabled = input.followUpEnabled ?? (input.followUpDays !== undefined || previous !== null)
    const days = enabled ? (input.followUpDays ?? previous ?? C.followUpDays) : null
    if (days !== null && (!Number.isInteger(days) || days < 0 || days > C.maxDays))
      return yield* invalid("Enter a valid number of follow-up days.")
    return { followUpDays: days, followUpDueAt: followUpDueAt(start, days) }
  })
export const listingGuard = (kind: ListingKind, status: string, onMarket: boolean) => {
  if (["available", kind === "sale" ? "under_offer_marketing" : "let_marketing"].includes(status))
    return onMarket ? "allow" : "override"
  const warn = kind === "sale" ? ["sold_stc", "reserved"] : ["let_agreed"]
  return ["instructed", "under_offer", "suspended", "withdrawn", ...warn].includes(status)
    ? "override"
    : "block"
}
export const unknownAccess: Access = {
  occupantType: "unknown",
  viewingArrangements: "accompanied",
  accessMethod: "unknown",
  keySetId: null,
  occupantNoticeRequiredHours: C.noticeHours,
}
export const accessAllowed = (a: Access, unaccompanied: boolean, provisional: boolean) => {
  const { occupantType, viewingArrangements: mode, accessMethod: method, keySetId } = a
  if ((method === "office_keys") !== (keySetId !== null)) return false
  if (occupantType === "unknown") return provisional && method === "unknown"
  if (mode === "unaccompanied")
    return unaccompanied && occupantType === "vacant" && ["key_holder", "lockbox"].includes(method)
  if (occupantType === "tenants")
    return method === "meet_tenant" || (method === "office_keys" && mode === "accompanied")
  if (occupantType === "owner")
    return method === "meet_owner" || (mode === "accompanied" && method === "office_keys")
  return mode === "accompanied" && ["office_keys", "lockbox", "key_holder"].includes(method)
}
export const isTerminal = (status: string) => ["attended", "no_show", "cancelled"].includes(status)
export const shortNotice = (start: Date, sent: Date, hours: number) =>
  start.getTime() - sent.getTime() < Math.max(C.noticeHours, hours) * HOUR_MS
export const initialStatus = (provisional: boolean, a: Access) =>
  provisional
    ? "provisional"
    : a.occupantType === "tenants"
      ? "awaiting_tenant_notice"
      : "awaiting_confirmation"

const bps = (a: number, b: number) => (b === 0 ? 0 : Math.round((a * C.bps) / b))
interface Signal {
  status: string
  provisional: boolean
  applicantPartyId: string
  parentViewingId: string | null
  cancelledBy: string | null
  convertedOfferId: string | null
  feedback: StaffViewingFeedback | null
  ownerReport: OwnerViewingFeedbackReport | null
  source?: string
}
export const summarize = (listingId: string, rows: readonly Signal[], matchesSent = 0): Summary => {
  const attended = rows.filter((r) => r.status === "attended")
  const countCancelled = (by: string) => rows.filter((r) => r.cancelledBy === by).length
  const uniqueAttendedApplicants = new Set(attended.map((r) => r.applicantPartyId)).size
  const noShowCount = rows.filter((r) => r.status === "no_show").length
  const offersCount = attended.filter((r) => r.convertedOfferId !== null).length
  const secondViewingCount = attended.filter((r) => r.parentViewingId !== null).length
  const pricePerceptionBreakdown = { underpriced: 0, fair: 0, overpriced: 0, unrated: 0 }
  const objections = new Map<string, number>()
  for (const r of attended) {
    pricePerceptionBreakdown[r.feedback?.pricePerception ?? "unrated"]++
    for (const tag of new Set(r.feedback?.objections ?? []))
      objections.set(tag, (objections.get(tag) ?? 0) + 1)
  }
  return {
    listingId,
    totalBookedCount: rows.filter((r) => !r.provisional).length,
    cancelledCount: rows.filter((r) => r.status === "cancelled").length,
    cancelledBy: {
      office: countCancelled("office"),
      owner: countCancelled("owner"),
      tenant: countCancelled("tenant"),
      applicant: countCancelled("applicant"),
    },
    attendedCount: attended.length,
    uniqueAttendedApplicants,
    noShowCount,
    noShowRateBps: bps(noShowCount, noShowCount + attended.length),
    secondViewingCount,
    secondViewingRateBps: bps(secondViewingCount, attended.length),
    offersCount,
    viewingToOfferRateBps: bps(offersCount, uniqueAttendedApplicants),
    pricePerceptionBreakdown,
    topObjections: Array.from(objections, ([tag, count]) => ({ tag, count })).toSorted(
      (a, b) => b.count - a.count || a.tag.localeCompare(b.tag),
    ),
    sharedSummaries: attended.flatMap((r) =>
      r.ownerReport ? [r.ownerReport.vendorSafeSummary] : [],
    ),
    portalEnquiries: rows.filter((r) => r.source === "portal").length,
    matchesSent,
  }
}
export const shouldReview = (summary: Summary, days: number) => {
  const { minAttendees, minDays, minRatings, thresholdBps } = C.priceReview
  const { overpriced, underpriced, fair } = summary.pricePerceptionBreakdown
  const rated = overpriced + underpriced + fair
  return (
    (summary.uniqueAttendedApplicants >= minAttendees &&
      summary.offersCount === 0 &&
      days >= minDays) ||
    (rated >= minRatings && overpriced * C.bps >= thresholdBps * rated)
  )
}
