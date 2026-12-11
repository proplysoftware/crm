import { DISPLAY, TIME } from "./config"

const dateFormat = new Intl.DateTimeFormat(DISPLAY.locale, {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: DISPLAY.timeZone,
})

const dateTimeFormat = new Intl.DateTimeFormat(DISPLAY.locale, {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: DISPLAY.timeZone,
})

const isoDateFormat = new Intl.DateTimeFormat("en-CA", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  timeZone: DISPLAY.timeZone,
})

const moneyFormat = new Intl.NumberFormat(DISPLAY.locale, {
  style: "currency",
  currency: DISPLAY.currency,
  maximumFractionDigits: 0,
})

const percentFormat = new Intl.NumberFormat(DISPLAY.locale, {
  maximumFractionDigits: 1,
})

const MIDDAY_SUFFIX = "T12:00:00Z"

export function formatDate(isoDate: string | null | undefined, fallback = "Not set"): string {
  if (!isoDate) return fallback
  const date = new Date(isoDate.length === 10 ? `${isoDate}${MIDDAY_SUFFIX}` : isoDate)
  return Number.isNaN(date.getTime()) ? fallback : dateFormat.format(date)
}

export function formatDateTime(iso: string | null | undefined, fallback = "Not set"): string {
  if (!iso) return fallback
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? fallback : dateTimeFormat.format(date)
}

export function formatPence(pence: number | null | undefined, fallback = "Not set"): string {
  if (pence === null || pence === undefined) return fallback
  return moneyFormat.format(pence / DISPLAY.pencePerPound)
}

export function formatPercent(value: number | null | undefined, fallback = "No data"): string {
  if (value === null || value === undefined) return fallback
  return `${percentFormat.format(value)}%`
}

function londonDate(date: Date): string {
  return isoDateFormat.format(date)
}

export function londonToday(): string {
  return londonDate(new Date())
}

export function shiftIsoDate(isoDate: string, days: number): string {
  const base = new Date(`${isoDate}${MIDDAY_SUFFIX}`)
  return londonDate(new Date(base.getTime() + days * TIME.dayMs))
}

export function addDays(iso: string, days: number): Date {
  return new Date(new Date(iso).getTime() + days * TIME.dayMs)
}

export function describeDue(iso: string, now: Date): { label: string; overdue: boolean } {
  const due = new Date(iso)
  const dueDay = londonDate(due)
  const today = londonDate(now)
  if (dueDay === today) {
    return { label: due < now ? "Due earlier today" : "Due today", overdue: due < now }
  }
  if (due < now) return { label: `Overdue since ${formatDate(dueDay)}`, overdue: true }
  return { label: `Due ${formatDate(dueDay)}`, overdue: false }
}

function pad(value: number): string {
  return String(value).padStart(2, "0")
}

export function sortedBy<T>(items: ReadonlyArray<T>, compare: (left: T, right: T) => number): T[] {
  return items.reduce<T[]>((sorted, item) => {
    const index = sorted.findIndex((existing) => compare(item, existing) < 0)
    return index === -1
      ? [...sorted, item]
      : [...sorted.slice(0, index), item, ...sorted.slice(index)]
  }, [])
}

export function toDateTimeLocalValue(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

export function penceToPoundsInput(pence: number | null | undefined): string {
  if (pence === null || pence === undefined) return ""
  return String(pence / DISPLAY.pencePerPound)
}

export function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  const first = parts[0]?.[0] ?? ""
  const last = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? "") : ""
  return `${first}${last}`.toUpperCase() || "?"
}
