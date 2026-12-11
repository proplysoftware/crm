import { DAY_MS, HOUR_MS, MINUTE_MS } from "../units"

export const STATUTORY = {
  coolingOffPeriodMs: 14 * DAY_MS,
  epcCommissionGraceMs: 7 * DAY_MS,
  epcStatutoryMaxMs: 28 * DAY_MS,
  epcValidityYears: 10,
  meesMinRatingScore: 39,
  highValueLetThresholdEur: 10_000,
  uboOwnershipThresholdPercent: 25,
  defaultTenantViewingNoticeMs: 24 * HOUR_MS,
  managementFeeMaxPercent: 50,
  eurGbpRateMaxAgeMs: 90 * DAY_MS,
  amlRecordRetentionYears: 5,
  vatRateBps: 2_000,
} as const

export const APPOINTMENTS = {
  noShowWaitMs: 15 * MINUTE_MS,
  noShowMaxRebooks: 2,
  noShowRebookWindowMs: 14 * DAY_MS,
  loneWorkerOverdueMs: 30 * MINUTE_MS,
  defaultDurationMs: 60 * MINUTE_MS,
} as const

export const PACK = {
  minLeadMs: 2 * HOUR_MS,
  reminderBeforeMs: 24 * HOUR_MS,
  tokenTtlAfterVisitMs: 30 * DAY_MS,
  statMinSample: 5,
  statLookbackMonths: 24,
  trackRecordRadiusMetres: 1_600,
  maxNearbySales: 6,
} as const

export const COMPARABLES = {
  searchRadiusMetres: 800,
  lookbackMonths: 18,
  minPerLeg: 3,
  maxInReport: 6,
  maxCandidates: 30,
  radiusWidenFactor: 2,
  scoreWeights: { propertyType: 40, bedrooms: 30, distance: 20, recency: 10 },
  bedroomNearMatchShare: 0.5,
} as const

export const MONEY = {
  pencePerPound: 100,
  percentPerWhole: 100,
  basisPointsPerWhole: 10_000,
  rentPeriodsPerYear: { monthly: 12, weekly: 52, four_weekly: 13 },
} as const

export const GEO = {
  earthRadiusMetres: 6_371_000,
} as const

export const PROPOSAL = {
  overvalueReviewPercent: 10,
  followUpDays: [1, 3, 7, 14],
  monthlyFollowUpMs: 30 * DAY_MS,
  unopenedAlertMs: 48 * HOUR_MS,
  hotViewCount: 3,
  hotViewWindowMs: 24 * HOUR_MS,
  staleMs: 60 * DAY_MS,
  reapproachLeadMs: 14 * DAY_MS,
} as const

export const MARKET_DATA = {
  ttlMs: {
    epc: 30 * DAY_MS,
    planning: 90 * DAY_MS,
    broadband: 90 * DAY_MS,
    askingMarket: 7 * DAY_MS,
    coordinates: 365 * DAY_MS,
    lastSale: 30 * DAY_MS,
  },
  ppdLookbackYears: 5,
  providerFailureThreshold: 5,
  providerCooldownMs: 30 * MINUTE_MS,
  requestTimeoutMs: 10 * 1_000,
} as const

export const VERIFICATION = {
  linkTtlMs: 7 * DAY_MS,
  reminderDays: [2, 5],
  maxAttempts: 3,
  referResponseMs: 7 * DAY_MS,
  pollIntervalMs: HOUR_MS,
  passedValidityMs: 365 * DAY_MS,
  providerUses: {
    manual: ["owner_aml", "right_to_rent"],
    didit: ["owner_aml"],
    trustid: ["owner_aml", "right_to_rent"],
  },
} as const

export const WORKER = {
  outboxPollMs: 2 * 1_000,
  schedulerTickMs: MINUTE_MS,
  outboxBatchSize: 100,
} as const

export const LISTS = {
  defaultPageSize: 25,
  searchDefaultLimit: 20,
  searchMaxLimit: 50,
  minSearchLength: 2,
} as const

export const TASK_TIMING = {
  workdayStartMs: 9 * HOUR_MS,
  reapproachWithoutLockInMs: 90 * DAY_MS,
} as const

export const PACK_SNAPSHOT = {
  maxTestimonials: 3,
} as const

export const COMPARABLE_SEARCH = {
  maxScanRows: 2_000,
} as const

export const CONTACT_MATCHING = {
  defaultCountryCode: "44",
  nationalNumberMaxDigits: 10,
  e164MinDigits: 8,
  e164MaxDigits: 15,
} as const

export const JOBS = {
  batchSize: 200,
  outboundBatchSize: 50,
  pricePaidCheckMs: DAY_MS,
  pricePaidChunkSize: 500,
  messageSendingStaleMs: 15 * MINUTE_MS,
  intelligenceRefreshWindowMs: DAY_MS,
  lockNamespace: 7_301,
} as const

export const PUBLIC_LINKS = {
  residentUrlEnv: "RESIDENT_APP_URL",
  apiUrlEnv: "BETTER_AUTH_URL",
  defaultResidentUrl: "http://localhost:3002",
  defaultApiUrl: "http://localhost:4000",
  proposalPath: "/proposal",
  packPath: "/pack",
  verificationWebhookPath: "/public/v1/webhooks/verification",
} as const

export const DASHBOARD = {
  percentDecimals: 1,
  maxCompetitors: 10,
} as const
