const MINUTE_MS = 60_000
const HOUR_MS = 60 * MINUTE_MS
const DAY_MS = 24 * HOUR_MS

export const TIME = {
  minuteMs: MINUTE_MS,
  hourMs: HOUR_MS,
  dayMs: DAY_MS,
} as const

export const DISPLAY = {
  locale: "en-GB",
  timeZone: "Europe/London",
  currency: "GBP",
  pencePerPound: 100,
} as const

export const INSTRUCTION_RULES = {
  coolingOffPeriodDays: 14,
  uboOwnershipThresholdPercent: 25,
} as const

export const QUERY_TIMING = {
  workspaceStaleMs: 5 * MINUTE_MS,
  settingsStaleMs: MINUTE_MS,
  copyFeedbackMs: 2_000,
} as const

export const QUEUE_SNOOZE_OPTIONS = [
  { id: "tomorrow", label: "Until tomorrow", ms: DAY_MS },
  { id: "three-days", label: "For 3 days", ms: 3 * DAY_MS },
  { id: "week", label: "For a week", ms: 7 * DAY_MS },
] as const

export const DASHBOARD_PERIODS = [
  { id: "30d", label: "Last 30 days", days: 30 },
  { id: "90d", label: "Last 90 days", days: 90 },
  { id: "12m", label: "Last 12 months", days: 365 },
] as const

export const FORM_LIMITS = {
  shortText: 200,
  longText: 5_000,
} as const

export const LIST_LIMITS = {
  partySearchResults: 8,
  partySearchMinChars: 2,
} as const
