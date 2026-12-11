import type { Cadence, Region } from "@proply/contracts/payouts"
import {
  addLondonDays,
  addLondonMonths,
  londonDate,
  londonDayStart,
} from "../appraisal/domain/dates"
import { holidays as publishedDates } from "../accounting/bank-holidays"
import { HOUR_MS } from "../units"
import { PAYOUTS as C } from "./config"

const monthEnd = (date: string) => addLondonDays(addLondonMonths(date.slice(0, 7) + "-01", 1), -1)
export function nextDue(date: string, cadence: Cadence, firstDue = date): string | null {
  switch (cadence) {
    case "move_in_only":
      return null
    case "on_receipt":
      return date
    case "weekly":
      return addLondonDays(date, 7)
    case "twice_monthly":
      return Number(date.slice(-2)) < C.fortnightDay
        ? date.slice(0, 8) + C.fortnightDay
        : addLondonMonths(date.slice(0, 8) + "01", 1)
    case "monthly_eom":
      return monthEnd(firstDue) === firstDue
        ? monthEnd(addLondonMonths(date, 1))
        : addLondonMonths(date, 1)
    case "quarter_days":
    case "quarterly": {
      const days = cadence === "quarter_days" ? C.quarterDays : C.quarterEnds
      const day = days.find((value) => value > date.slice(5))
      return day ? date.slice(0, 5) + day : String(Number(date.slice(0, 4)) + 1) + "-" + days[0]
    }
  }
}

export const validDue = (date: string, cadence: Cadence) => {
  const day = Number(date.slice(-2))
  if (cadence === "monthly_eom") return day <= C.maxFixedDay || date === monthEnd(date)
  if (cadence === "twice_monthly") return day === 1 || day === C.fortnightDay
  if (cadence === "quarterly" || cadence === "quarter_days")
    return nextDue(addLondonDays(date, -1), cadence) === date
  return true
}
export const workingCutoff = (nominal: string, holidays: ReadonlySet<string>) => {
  let date = nominal
  while ([0, 6].includes(new Date(date).getUTCDay()) || holidays.has(date))
    date = addLondonDays(date, -1)
  return date
}
const regionalDates = {
  "england-and-wales": publishedDates.england_wales,
  scotland: publishedDates.scotland,
  "northern-ireland": publishedDates.northern_ireland,
} as const

export const scheduledCutoff = (due: string, region: Region, live: readonly string[] | null) => {
  const covers = (date: string) => date.slice(0, 4) === due.slice(0, 4)
  const dates = live?.some(covers) ? live : regionalDates[region]
  if (!dates.some(covers)) return null
  return workingCutoff(due, new Set(dates))
}

export const cutoffPassed = (date: string, cadence: Cadence, now: Date) => {
  if (cadence === "on_receipt" || cadence === "move_in_only") return date <= londonDate(now)
  const hour = cadence === "weekly" ? C.workingHours.weekly : C.workingHours.monthly
  return now.getTime() >= londonDayStart(date).getTime() + hour * HOUR_MS
}
