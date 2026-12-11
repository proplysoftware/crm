import { Option } from "effect"

import {
  type Address,
  IsoDate,
  IsoDateTime,
  Pence,
  Postcode,
  type RentFrequency,
  type StaffMember,
  ValuationId,
  type Workspace,
} from "@proply/contracts/appraisal"

import { MINUTE_MS, SECOND_MS, VALUATION_LOCALE, VALUATION_MONEY } from "./config"

const GBP = new Intl.NumberFormat(VALUATION_LOCALE.locale, {
  style: "currency",
  currency: VALUATION_LOCALE.currency,
  maximumFractionDigits: 0,
})
const GBP_EXACT = new Intl.NumberFormat(VALUATION_LOCALE.locale, {
  style: "currency",
  currency: VALUATION_LOCALE.currency,
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})
const DATE_TIME = new Intl.DateTimeFormat(VALUATION_LOCALE.locale, {
  timeZone: VALUATION_LOCALE.timeZone,
  weekday: "short",
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
})
const TIME = new Intl.DateTimeFormat(VALUATION_LOCALE.locale, {
  timeZone: VALUATION_LOCALE.timeZone,
  hour: "2-digit",
  minute: "2-digit",
})
const DATE = new Intl.DateTimeFormat(VALUATION_LOCALE.locale, {
  timeZone: "UTC",
  day: "numeric",
  month: "short",
  year: "numeric",
})
const LONDON_PARTS = new Intl.DateTimeFormat("en-CA", {
  timeZone: VALUATION_LOCALE.timeZone,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
})

export function toPence(value: number | null): Pence | null {
  if (value === null) return null
  return Option.getOrNull(Pence.makeOption(value))
}

export function toIsoDate(value: string): IsoDate | null {
  if (value.length === 0) return null
  return Option.getOrNull(IsoDate.makeOption(value))
}

function toIsoDateTime(value: string): IsoDateTime | null {
  return Option.getOrNull(IsoDateTime.makeOption(value))
}

export function toPostcode(value: string): Postcode | null {
  return Option.getOrNull(Postcode.makeOption(value.trim().toUpperCase()))
}

export function toValuationId(value: string): ValuationId | null {
  return Option.getOrNull(ValuationId.makeOption(value))
}

const WEB_PROTOCOLS = new Set(["http:", "https:"])

export function webLink(value: string): string | null {
  if (!URL.canParse(value)) return null
  const url = new URL(value)
  return WEB_PROTOCOLS.has(url.protocol) ? url.href : null
}

export function formatPence(pence: number | null | undefined, exact = false): string {
  if (pence === null || pence === undefined) return "Not set"
  const pounds = pence / VALUATION_MONEY.pencePerPound
  return exact ? GBP_EXACT.format(pounds) : GBP.format(pounds)
}

export function formatPenceRange(low: number | null, high: number | null): string {
  if (low === null && high === null) return "Not set"
  return `${formatPence(low)} to ${formatPence(high)}`
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "Not set"
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? iso : DATE_TIME.format(date)
}

export function formatTime(iso: string | null | undefined): string {
  if (!iso) return ""
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? iso : TIME.format(date)
}

export function formatSlot(startAt: string, endAt: string): string {
  return `${formatDateTime(startAt)} to ${formatTime(endAt)}`
}

export function formatDate(isoDate: string | null | undefined): string {
  if (!isoDate) return "Not set"
  const date = new Date(`${isoDate.slice(0, 10)}T00:00:00Z`)
  return Number.isNaN(date.getTime()) ? isoDate : DATE.format(date)
}

export function formatYield(bps: number | null | undefined): string {
  if (bps === null || bps === undefined) return "Not available"
  return `${(bps / VALUATION_MONEY.basisPointsPerPercent).toFixed(2)}%`
}

export function formatFee(
  feeType: "percentage" | "fixed" | null,
  feeValue: number | null,
  vatLabel: string,
  fixedPeriodLabel?: string,
): string {
  if (feeType === null || feeValue === null) return "Not set"
  const amount =
    feeType === "percentage"
      ? `${feeValue}%`
      : fixedPeriodLabel
        ? `${formatPence(feeValue, true)} ${fixedPeriodLabel.toLowerCase()}`
        : formatPence(feeValue)
  return `${amount} ${vatLabel.toLowerCase()}`
}

export function addressLine(address: Address): string {
  return [address.line1, address.line2, address.town]
    .filter((part) => part !== null && part.length > 0)
    .join(", ")
}

export function addressWithPostcode(address: Address): string {
  return `${addressLine(address)} ${address.postcode}`
}

export function annualRentPence(rentPence: number | null, frequency: RentFrequency): number | null {
  if (rentPence === null) return null
  return rentPence * VALUATION_MONEY.rentPeriodsPerYear[frequency]
}

export function grossYieldBps(salePence: number | null, annualRent: number | null): number | null {
  if (salePence === null || annualRent === null || salePence <= 0) return null
  const percentScale = VALUATION_MONEY.basisPointsPerPercent * VALUATION_MONEY.pencePerPound
  return Math.round((annualRent / salePence) * percentScale)
}

function staffById(workspace: Workspace | undefined, userId: string | null): StaffMember | null {
  if (!workspace || userId === null) return null
  return workspace.staff.find((member) => member.userId === userId) ?? null
}

export function staffName(workspace: Workspace | undefined, userId: string | null): string {
  if (userId === null) return "Unassigned"
  return staffById(workspace, userId)?.name ?? "Unknown staff member"
}

export function staffNames(
  workspace: Workspace | undefined,
  userIds: ReadonlyArray<string>,
): string {
  if (userIds.length === 0) return "Unassigned"
  return userIds.map((id) => staffName(workspace, id)).join(", ")
}

export function branchName(workspace: Workspace | undefined, branchId: string): string {
  return workspace?.branches.find((branch) => branch.id === branchId)?.name ?? "Unknown branch"
}

function londonOffsetMs(instant: Date): number {
  const parts = LONDON_PARTS.formatToParts(instant)
  const read = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((part) => part.type === type)?.value ?? "0")
  const asUtc = Date.UTC(
    read("year"),
    read("month") - 1,
    read("day"),
    read("hour"),
    read("minute"),
    read("second"),
  )
  return asUtc - Math.floor(instant.getTime() / SECOND_MS) * SECOND_MS
}

export function londonLocalToIso(local: string): IsoDateTime | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(local)
  if (!match) return null
  const [, year, month, day, hour, minute] = match
  const guess = Date.UTC(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute))
  const firstOffset = londonOffsetMs(new Date(guess))
  const candidate = guess - firstOffset
  const secondOffset = londonOffsetMs(new Date(candidate))
  const instant = new Date(guess - secondOffset)
  return toIsoDateTime(instant.toISOString())
}

export function isoToLondonLocal(iso: string | null): string {
  if (!iso) return ""
  const instant = new Date(iso)
  if (Number.isNaN(instant.getTime())) return ""
  const parts = LONDON_PARTS.formatToParts(instant)
  const read = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? "00"
  return `${read("year")}-${read("month")}-${read("day")}T${read("hour")}:${read("minute")}`
}

export function londonToday(now: Date): string {
  return isoToLondonLocal(now.toISOString()).slice(0, 10)
}

export function addMinutesToLocal(local: string, minutes: number): string {
  const iso = londonLocalToIso(local)
  if (iso === null) return local
  return isoToLondonLocal(new Date(new Date(iso).getTime() + minutes * MINUTE_MS).toISOString())
}

export function parseIntOrNull(text: string): number | null {
  const trimmed = text.trim()
  if (trimmed.length === 0) return null
  const value = Number(trimmed)
  return Number.isInteger(value) ? value : null
}

export function parseNumberOrNull(text: string): number | null {
  const trimmed = text.trim()
  if (trimmed.length === 0) return null
  const value = Number(trimmed)
  return Number.isFinite(value) ? value : null
}
