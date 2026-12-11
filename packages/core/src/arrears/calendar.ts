import type { BankGate, Region } from "@proply/contracts/arrears"
import { addLondonDays, londonDate } from "../appraisal/domain/dates"
import { DAY_MS } from "../units"
import { ARREARS_CONFIG as C } from "./arrears-config"
import { holidays } from "../accounting/bank-holidays"
const UK_HOLIDAYS: Readonly<Record<Region, readonly string[]>> = holidays

const londonHour = new Intl.DateTimeFormat("en-GB", {
  hour: "2-digit",
  hourCycle: "h23",
  timeZone: "Europe/London",
})
export const hour = (time: Date) => Number(londonHour.format(time))
export const days = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / DAY_MS
export const covered = (day: string) =>
  Number(day.slice(0, 4)) >= C.firstYear && Number(day.slice(0, 4)) <= C.lastYear
export const sendWindow = (time: Date) => hour(time) >= C.sendFrom && hour(time) < C.sendUntil
const weekend = (day: string) => [0, 6].includes(new Date(day).getUTCDay())
export const isWorkingDay = (day: string, region: Region) =>
  !weekend(day) && !UK_HOLIDAYS[region].includes(day)
export function workingDay(date: string, region: Region) {
  let current = date
  while (!isWorkingDay(current, region)) current = addLondonDays(current, 1)
  return current
}
export function afterWorkingDays(date: string, count: number, region: Region) {
  let result = workingDay(date, region)
  for (let i = 0; i < count; i++) result = workingDay(addLondonDays(result, 1), region)
  return result
}
export function workingDays(from: string, to: string, region: Region) {
  const span = days(from, to)
  if (span <= 0) return 0
  const weeks = Math.floor(span / C.daysInWeek)
  let count = weeks * 5
  for (let n = weeks * C.daysInWeek + 1; n <= span; n++)
    if (!weekend(addLondonDays(from, n))) count++
  return (
    count - UK_HOLIDAYS[region].filter((day) => day > from && day <= to && !weekend(day)).length
  )
}
export function bankGate(
  at: Date,
  region: Region,
  feed: Date | null,
  manual: Date | null,
  aborted: boolean,
): BankGate {
  const today = londonDate(at)
  if (!covered(today)) return "calendar_unavailable"
  if (!isWorkingDay(today, region)) return "non_working_day"
  if (aborted) return "aborted"
  for (const stamp of [feed, manual]) {
    if (
      stamp &&
      stamp <= at &&
      londonDate(stamp) === today &&
      hour(stamp) >= C.feedHour &&
      hour(stamp) < C.cutoffHour
    )
      return "verified"
  }
  return hour(at) >= C.cutoffHour ? "aborted" : "waiting"
}
