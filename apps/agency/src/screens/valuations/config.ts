export const SECOND_MS = 1_000
export const MINUTE_MS = 60 * SECOND_MS

export const VALUATION_LOCALE = {
  locale: "en-GB",
  timeZone: "Europe/London",
  currency: "GBP",
} as const

export const VALUATION_TEXT = {
  shortMax: 200,
  longMax: 5000,
} as const

export const VALUATION_LIST = {
  pageSize: 25,
  searchDebounceMs: 300,
} as const

export const VALUATION_SEARCH = {
  debounceMs: 300,
  minLength: 2,
  resultLimit: 8,
} as const

export const VALUATION_APPOINTMENTS = {
  defaultDurationMinutes: 60,
  durationChoicesMinutes: [30, 45, 60, 90, 120],
  defaultStartTime: "10:00",
  defaultLeadDays: 1,
  minutesPerDay: 24 * 60,
  noShowWaitMs: 15 * MINUTE_MS,
  noShowMaxRebooks: 2,
  clockTickMs: 30 * SECOND_MS,
} as const

export const VALUATION_VISIT = {
  deviceAutosaveMs: 3 * SECOND_MS,
  serverAutosaveMs: 30 * SECOND_MS,
  storageKeyPrefix: "proply.valuation-visit.",
  squareMetresPerSquareFoot: 0.092903,
} as const

export const VALUATION_EVIDENCE = {
  minComparablesPerLeg: 3,
  maxReportComparables: 6,
} as const

export const VALUATION_MONEY = {
  pencePerPound: 100,
  basisPointsPerPercent: 100,
  managementFeeMaxPercent: 50,
  feePercentMax: 100,
  rentPeriodsPerYear: {
    monthly: 12,
    weekly: 52,
    four_weekly: 13,
  },
} as const

export const VALUATION_LINKS = {
  residentOrigin: String(import.meta.env.VITE_RESIDENT_URL ?? "http://localhost:3002"),
  packPath: "/pack/",
  proposalPath: "/proposal/",
} as const
