import { DAY_MS, MINUTE_MS } from "../units"
export const FINANCE = {
  base: 10000n,
  rates: { standard: 2000n, reduced: 500n, zero_rated: 0n, exempt: 0n },
  billingHorizon: 5,
  invoiceLinkTtl: 30 * DAY_MS,
  graceDays: 2,
  depositWarnings: [14, 21, 28, 30],
  arrears: [1, 31, 61],
  batch: 100,
  interval: 15 * MINUTE_MS,
} as const
export const GOVERNANCE = {
  ack: 3,
  ackRisk: 2,
  stage: 15,
  stageRisk: 12,
  final: 56,
  finalRisk: [42, 49],
  referralMonths: 12,
  alertHour: 9,
  interval: 15 * MINUTE_MS,
} as const
export const SIGNING = {
  expiry: 14 * DAY_MS,
  copyExpiry: 30 * DAY_MS,
  workerInterval: MINUTE_MS,
  retry: 5 * MINUTE_MS,
  agentLimit: 512,
  pseudonymLength: 16,
  consent: "v1",
  maxPages: 200,
} as const
