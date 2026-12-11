const SECOND_MS = 1_000
export const MINUTE_MS = 60 * SECOND_MS

export const OWNER_LOCALE = {
  locale: "en-GB",
  timeZone: "Europe/London",
  currency: "GBP",
} as const

export const OWNER_UNITS = {
  pencePerPound: 100,
  basisPointsPerWhole: 10_000,
  basisPointsPerPercent: 100,
  percentPerWhole: 100,
  metresPerMile: 1_609.344,
  shortDistanceMiles: 0.1,
} as const

export const OWNER_QUERY = {
  retryLimit: 2,
} as const

export const OWNER_TRACKING = {
  visibleShare: 0.5,
  thresholdSteps: 20,
} as const

export const OWNER_FORM = {
  shortTextMax: 200,
  longTextMax: 5_000,
  earliestWorksYear: 1800,
  leaseYearsMax: 999,
  improvementsMax: 20,
  documentsMax: 20,
  documentNameMax: 120,
} as const

export const OWNER_CALENDAR = {
  productId: "-//Proply//Owner pack//EN",
  uidDomain: "proply.app",
  lineOctetLimit: 75,
} as const
