import { VIEWING_LIMITS } from "@proply/contracts/viewing"
import { DAY_MS, HOUR_MS, MINUTE_MS } from "../units"

export const VIEWING_CONFIG = {
  ...VIEWING_LIMITS,
  lockbox: { keyBytes: 32, nonceBytes: 12, tagBytes: 16 },
  publicTokenTtlMs: 14 * DAY_MS,
  correctionGraceMs: 30 * MINUTE_MS,
  noShowTaskMs: DAY_MS,
  noShowHistoryMs: 90 * DAY_MS,
  refusalHistoryMs: 14 * DAY_MS,
  refusalThreshold: 2,
  callbackMs: 48 * HOUR_MS,
  followUpHour: 9,
  pastDays: 30,
  futureDays: 7,
  priceReview: {
    minAttendees: 6,
    minDays: 21,
    minRatings: 4,
    thresholdBps: 5000,
    intervalMs: DAY_MS,
  },
  bps: 10000,
  batch: 100,
  tenancyKeyReviewMs: 365 * DAY_MS,
} as const
