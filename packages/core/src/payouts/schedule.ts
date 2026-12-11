import type { Cadence } from "@proply/contracts/payouts"
import {
  addLondonDays,
  addLondonMonths,
  londonDate,
  londonDayStart,
} from "../appraisal/domain/dates"
import { HOUR_MS } from "../units"
import { PAYOUTS as C } from "./config"

const monthEnd = (date: string) => addLondonDays(addLondonMonths(date.slice(0, 7) + "-01", 1), -1)
export function nextDue(date: string, cadence: Cadence): string | null {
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
      return monthEnd(date) === date ? monthEnd(addLondonMonths(date, 1)) : addLondonMonths(date, 1)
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
export const cutoffPassed = (date: string, cadence: Cadence, now: Date) => {
  if (cadence === "on_receipt" || cadence === "move_in_only") return date <= londonDate(now)
  const hour = cadence === "weekly" ? C.workingHours.weekly : C.workingHours.monthly
  return now.getTime() >= londonDayStart(date).getTime() + hour * HOUR_MS
}
