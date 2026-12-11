import type { DatePreview, Method, RentReviewSource } from "@proply/contracts/rent-increases"

import { addLondonDays, addLondonMonths, londonDate } from "../appraisal/domain/dates"
import { DAY_MS } from "../units"
import { ENGLAND_WALES_HOLIDAYS, REVIEW } from "./config"
import { calendarError, problem } from "./errors"

type Terms = Pick<
  RentReviewSource,
  "frequency" | "originalTermStartDate" | "periodAnchor" | "firstIncrease" | "lastIncrease"
>

const clock = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/London",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
})
export const later = (a: string, b: string) => (a > b ? a : b)
export const days = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / DAY_MS
export const covered = (date: string) =>
  date >= REVIEW.calendarFrom && date <= REVIEW.calendarThrough
export const workingDay = (date: string) => {
  const weekday = new Date(date).getUTCDay()
  return weekday !== 0 && weekday !== 6 && !ENGLAND_WALES_HOLIDAYS.has(date)
}

export const addWorkingDays = (date: string, count: number) => {
  let result = date
  for (let left = Math.abs(count); left > 0;) {
    result = addLondonDays(result, Math.sign(count))
    if (workingDay(result)) left--
  }
  return result
}

const monthIndex = (value: string) => Number(value.slice(0, 4)) * 12 + Number(value.slice(5, 7))

export const nextPeriod = (terms: Terms, date: string) => {
  const anchor = terms.periodAnchor
  if (date <= anchor) return anchor
  if (terms.frequency !== "monthly") {
    const interval = REVIEW.daysPerWeek * (terms.frequency === "weekly" ? 1 : 4)
    return addLondonDays(anchor, Math.ceil(days(anchor, date) / interval) * interval)
  }
  const count = monthIndex(date) - monthIndex(anchor)
  const candidate = addLondonMonths(anchor, count)
  return candidate >= date ? candidate : addLondonMonths(anchor, count + 1)
}

export const anniversary = (terms: Terms) => {
  const anchor = later(
    terms.originalTermStartDate,
    terms.lastIncrease ?? terms.originalTermStartDate,
  )
  const policy = addLondonMonths(anchor, REVIEW.intervalMonths)
  if (!terms.firstIncrease || !terms.lastIncrease) return policy
  const week53 = addLondonDays(anchor, REVIEW.weeksPerYear * REVIEW.daysPerWeek)
  const year = Number(policy.slice(0, 4))
  const firstYear = Number(terms.firstIncrease.slice(0, 4))
  const anniversaries = [year - 1, year, year + 1].map((y) =>
    addLondonMonths(terms.firstIncrease ?? anchor, (y - firstYear) * 12),
  )
  const nearest = anniversaries.toSorted(
    (a, b) => Math.abs(days(a, week53)) - Math.abs(days(b, week53)),
  )[0]
  return nearest && days(week53, nearest) > REVIEW.driftDays
    ? later(policy, addLondonDays(week53, REVIEW.daysPerWeek))
    : policy
}

export const previewDates = (terms: Terms, method: Method, dispatch: Date): DatePreview => {
  const date = londonDate(dispatch)
  const post = method === "first_class_post" || method === "recorded_plus_first_class"
  const deemedServiceDate = post
    ? addWorkingDays(date, REVIEW.postalDays)
    : workingDay(date) && clock.format(dispatch) < REVIEW.cutoff
      ? date
      : addWorkingDays(date, 1)
  const minNoticeDate = addLondonMonths(deemedServiceDate, REVIEW.noticeMonths)
  const minAnniversaryDate = anniversary(terms)
  return {
    deemedServiceDate,
    minNoticeDate,
    minAnniversaryDate,
    earliestValidEffectiveDate: nextPeriod(terms, later(minNoticeDate, minAnniversaryDate)),
  }
}

export const dateError = (terms: Terms, method: Method, dispatch: Date, target: string) => {
  const preview = previewDates(terms, method, dispatch)
  const earliest = preview.earliestValidEffectiveDate
  if (londonDate(dispatch) < REVIEW.commencement)
    return problem("UNSUPPORTED_TENANCY", "Form 4A starts on 1 May 2026.")
  if (!covered(preview.deemedServiceDate) || !covered(target)) return calendarError()
  if (target < preview.minAnniversaryDate)
    return problem(
      "TWELVE_MONTH_INTERVAL_NOT_MET",
      "The annual review interval has not elapsed.",
      412,
      earliest,
    )
  if (target < preview.minNoticeDate)
    return problem(
      "TWO_MONTH_NOTICE_PERIOD_SHORT",
      "Allow two full calendar months after service.",
      412,
      earliest,
    )
  if (nextPeriod(terms, target) !== target)
    return problem(
      "EFFECTIVE_DATE_NOT_PERIOD_START",
      "Choose the first day of a rent period.",
      412,
      earliest,
    )
  return null
}
