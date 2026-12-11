import { IsoDate, IsoDateTime } from "@proply/contracts/appraisal"

const LONDON_TIME_ZONE = "Europe/London"
const ISO_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/

const londonFormatter = new Intl.DateTimeFormat("en-GB", {
  timeZone: LONDON_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
})

interface CalendarParts {
  readonly year: number
  readonly month: number
  readonly day: number
}

interface ClockParts extends CalendarParts {
  readonly hour: number
  readonly minute: number
  readonly second: number
}

const partValue = (
  parts: ReadonlyArray<Intl.DateTimeFormatPart>,
  type: Intl.DateTimeFormatPartTypes,
) => Number(parts.find((part) => part.type === type)?.value ?? Number.NaN)

const londonClock = (instant: Date): ClockParts => {
  const parts = londonFormatter.formatToParts(instant)
  return {
    year: partValue(parts, "year"),
    month: partValue(parts, "month"),
    day: partValue(parts, "day"),
    hour: partValue(parts, "hour"),
    minute: partValue(parts, "minute"),
    second: partValue(parts, "second"),
  }
}

const pad = (value: number, width: number) => String(value).padStart(width, "0")

const formatCalendar = (parts: CalendarParts): IsoDate =>
  IsoDate.make(`${pad(parts.year, 4)}-${pad(parts.month, 2)}-${pad(parts.day, 2)}`)

const parseCalendar = (date: string): CalendarParts => {
  const match = ISO_DATE_PATTERN.exec(date)
  if (match === null) {
    throw new RangeError(`Expected a YYYY-MM-DD date, received "${date}"`)
  }
  return { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) }
}

const fromUtcCalendar = (utc: Date): IsoDate =>
  formatCalendar({
    year: utc.getUTCFullYear(),
    month: utc.getUTCMonth() + 1,
    day: utc.getUTCDate(),
  })

export const londonDate = (instant: Date): IsoDate => formatCalendar(londonClock(instant))

export const addLondonDays = (date: string, days: number): IsoDate => {
  const { year, month, day } = parseCalendar(date)
  return fromUtcCalendar(new Date(Date.UTC(year, month - 1, day + days)))
}

export const addLondonMonths = (date: string, months: number): IsoDate => {
  const { year, month, day } = parseCalendar(date)
  const lastDayOfTarget = new Date(Date.UTC(year, month - 1 + months + 1, 0)).getUTCDate()
  return fromUtcCalendar(
    new Date(Date.UTC(year, month - 1 + months, Math.min(day, lastDayOfTarget))),
  )
}

export const londonDayStart = (date: string): Date => {
  const { year, month, day } = parseCalendar(date)
  const utcMidnight = Date.UTC(year, month - 1, day)
  const clock = londonClock(new Date(utcMidnight))
  const londonWallClock = Date.UTC(
    clock.year,
    clock.month - 1,
    clock.day,
    clock.hour,
    clock.minute,
    clock.second,
  )
  return new Date(utcMidnight - (londonWallClock - utcMidnight))
}

export const isoNow = (now: Date): IsoDateTime => IsoDateTime.make(now.toISOString())

export const addMs = (instant: Date, ms: number): Date => new Date(instant.getTime() + ms)

export const msBetween = (from: Date, to: Date): number => to.getTime() - from.getTime()
