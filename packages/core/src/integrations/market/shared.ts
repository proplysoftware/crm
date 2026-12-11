import type { ProviderUnavailable } from "@proply/contracts/appraisal"
import { DateTime, Effect, Schema } from "effect"

import { MARKET_DATA } from "../../appraisal/config"
import type { IntegrationFailure } from "../errors"
import { timedClient } from "../http"

export interface Sourced<A> {
  readonly value: A
  readonly provider: string
  readonly attribution: string | null
}

export type MarketDataError = IntegrationFailure | ProviderUnavailable

export const Numeric = Schema.Union([Schema.Finite, Schema.FiniteFromString])

export const normalisePostcode = (postcode: string): string =>
  postcode.replace(/\s+/g, "").toUpperCase()

export const formatPostcode = (postcode: string): string => {
  const compact = normalisePostcode(postcode)
  return compact.length > 3 ? `${compact.slice(0, -3)} ${compact.slice(-3)}` : compact
}

export const outwardCodeOf = (postcode: string): string => {
  const compact = normalisePostcode(postcode)
  return compact.length > 3 ? compact.slice(0, -3) : compact
}

export const postcodeAreaOf = (postcode: string): string => {
  const match = /^[A-Z]+/.exec(normalisePostcode(postcode))
  return match === null ? "" : match[0]
}

export const normaliseAddressLine = (line: string): string =>
  line
    .toUpperCase()
    .replace(/[^A-Z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()

export const sameAddressLine = (left: string | null, right: string | null): boolean =>
  left !== null &&
  right !== null &&
  normaliseAddressLine(left).length > 0 &&
  normaliseAddressLine(left) === normaliseAddressLine(right)

export const uprnKey = (value: string | number | null | undefined): string | null => {
  if (value === null || value === undefined) return null
  const digits = String(value).replace(/^0+/, "")
  return digits.length > 0 ? digits : null
}

const ISO_DATE_PREFIX = /^(\d{4})-(\d{2})-(\d{2})/

export const isoDatePrefix = (value: string | null | undefined): string | null => {
  const match = ISO_DATE_PREFIX.exec(value ?? "")
  return match === null ? null : match[0]
}

export const addYearsToIsoDate = (date: string, years: number): string | null => {
  const match = ISO_DATE_PREFIX.exec(date)
  if (match === null) return null
  const [, year, month, day] = match
  const targetYear = Number(year) + years
  const isLeap = new Date(Date.UTC(targetYear, 1, 29)).getUTCMonth() === 1
  const safeDay = month === "02" && day === "29" && !isLeap ? "28" : day
  return `${String(targetYear).padStart(4, "0")}-${month}-${safeDay}`
}

export const isoDateOf = (instant: Date): string => instant.toISOString().slice(0, 10)

export const currentYear: Effect.Effect<number> = DateTime.nowAsDate.pipe(
  Effect.map((now) => now.getUTCFullYear()),
)

export const marketClient = timedClient(MARKET_DATA.requestTimeoutMs)
