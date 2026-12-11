import { MINUTE_MS, SECOND_MS } from "../units"

export const MARKET_ENDPOINTS = {
  postcodesIo: "https://api.postcodes.io",
  planningData: "https://www.planning.data.gov.uk",
  epc: "https://api.get-energy-performance-data.communities.gov.uk",
  ofcom: "https://api-proxy.ofcom.org.uk",
  propertyData: "https://api.propertydata.co.uk",
  pricePaid: "https://price-paid-data.publicdata.landregistry.gov.uk",
} as const

export const GEOCODE = {
  bulkLimit: 100,
} as const

export const PLANNING = {
  areaDatasets: [
    "conservation-area",
    "article-4-direction-area",
    "tree-preservation-zone",
    "flood-risk-zone",
    "green-belt",
  ],
  listedBuildingDatasets: ["listed-building", "listed-building-outline"],
  partialCoverageDatasets: ["article-4-direction-area", "tree-preservation-zone"],
  listedBuildingSearchMetres: 50,
  maxEntities: 100,
  metresPerDegreeLatitude: 111_320,
} as const

export const EPC = {
  searchPageSize: 100,
} as const

export const CONNECTIVITY = {
  gigabitMbps: 1_000,
  mobileGoodRating: 3,
  mobileVariableRating: 2,
  mobileGoodOperatorsMin: 3,
} as const

export const PRICE_PAID = {
  monthlyChangeFile: "pp-monthly-update-new-version.csv",
  yearlyFilePrefix: "pp-",
  includeAdditionalCategory: false,
  idPrefix: "mt_hmlr_",
} as const

export const VERIFICATION_ENDPOINTS = {
  didit: "https://verification.didit.me",
} as const

export const VERIFICATION_HTTP = {
  requestTimeoutMs: 15 * SECOND_MS,
  webhookToleranceMs: 5 * MINUTE_MS,
} as const

export const ATTRIBUTION = {
  postcodesIo: (year: number) =>
    `Contains OS data © Crown copyright and database right ${year}. Contains Royal Mail data © Royal Mail copyright and database right ${year}. Source: Office for National Statistics, licensed under the Open Government Licence v3.0.`,
  planning:
    "Contains public sector information from planning.data.gov.uk, licensed under the Open Government Licence v3.0.",
  epc: "Contains public sector information from the GOV.UK energy performance of buildings register, licensed under the Open Government Licence v3.0.",
  ofcom: "Source: Ofcom Connected Nations.",
  propertyData: "Source: PropertyData.",
  pricePaid: (year: number) =>
    `Contains HM Land Registry data © Crown copyright and database right ${year}, licensed under the Open Government Licence v3.0.`,
} as const
