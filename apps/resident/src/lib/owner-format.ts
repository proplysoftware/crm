import type {
  Address,
  CertificateStatus,
  ConsentStatus,
  Furnishing,
  LegKind,
  LettingsServiceLevel,
  MarketSource,
  MoveReason,
  Occupancy,
  OnwardPosition,
  OwnerResponse,
  PriceQualifier,
  PropertyType,
  RentFrequency,
  Residence,
  SalesAgencyType,
  Tenure,
  VatType,
} from "@proply/contracts/appraisal"

import { MINUTE_MS, OWNER_LOCALE, OWNER_UNITS } from "./owner-config"

const wholePounds = new Intl.NumberFormat(OWNER_LOCALE.locale, {
  style: "currency",
  currency: OWNER_LOCALE.currency,
  maximumFractionDigits: 0,
})

const exactPounds = new Intl.NumberFormat(OWNER_LOCALE.locale, {
  style: "currency",
  currency: OWNER_LOCALE.currency,
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})

const percentNumber = new Intl.NumberFormat(OWNER_LOCALE.locale, {
  maximumFractionDigits: 2,
})

const decimalNumber = new Intl.NumberFormat(OWNER_LOCALE.locale, {
  maximumFractionDigits: 1,
})

const longDate = new Intl.DateTimeFormat(OWNER_LOCALE.locale, {
  timeZone: OWNER_LOCALE.timeZone,
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
})

const shortDateTime = new Intl.DateTimeFormat(OWNER_LOCALE.locale, {
  timeZone: OWNER_LOCALE.timeZone,
  day: "numeric",
  month: "long",
  year: "numeric",
})

const clockTime = new Intl.DateTimeFormat(OWNER_LOCALE.locale, {
  timeZone: OWNER_LOCALE.timeZone,
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
})

const calendarDate = new Intl.DateTimeFormat(OWNER_LOCALE.locale, {
  timeZone: "UTC",
  day: "numeric",
  month: "short",
  year: "numeric",
})

const calendarMonth = new Intl.DateTimeFormat(OWNER_LOCALE.locale, {
  timeZone: "UTC",
  month: "long",
  year: "numeric",
})

export function formatPence(pence: number): string {
  const pounds = pence / OWNER_UNITS.pencePerPound
  return Number.isInteger(pounds) ? wholePounds.format(pounds) : exactPounds.format(pounds)
}

export function formatPenceRange(low: number | null, high: number | null): string | null {
  if (low === null || high === null) return null
  return `${formatPence(low)} to ${formatPence(high)}`
}

export const RENT_FREQUENCY_LABEL: Record<RentFrequency, string> = {
  monthly: "a month",
  weekly: "a week",
  four_weekly: "every 4 weeks",
}

export function formatRent(pence: number, frequency: RentFrequency | null): string {
  return frequency === null
    ? formatPence(pence)
    : `${formatPence(pence)} ${RENT_FREQUENCY_LABEL[frequency]}`
}

export function formatLongDate(isoDateTime: string): string {
  return longDate.format(new Date(isoDateTime))
}

export function formatDateTimeDay(isoDateTime: string): string {
  return shortDateTime.format(new Date(isoDateTime))
}

export function formatClock(isoDateTime: string): string {
  return clockTime.format(new Date(isoDateTime)).replace(/\s/gu, "").toLowerCase()
}

export function minutesBetween(startIso: string, endIso: string): number {
  return Math.round((new Date(endIso).getTime() - new Date(startIso).getTime()) / MINUTE_MS)
}

function utcNoon(isoDate: string): Date {
  return new Date(`${isoDate}T12:00:00Z`)
}

export function formatCalendarDate(isoDate: string): string {
  return calendarDate.format(utcNoon(isoDate))
}

export function formatCalendarMonth(isoDate: string): string {
  return calendarMonth.format(utcNoon(isoDate))
}

export function formatPeriod(fromIsoDate: string, toIsoDate: string): string {
  return `${formatCalendarDate(fromIsoDate)} to ${formatCalendarDate(toIsoDate)}`
}

export function formatDistance(metres: number): string {
  const miles = metres / OWNER_UNITS.metresPerMile
  if (miles < OWNER_UNITS.shortDistanceMiles) return "Under 0.1 miles"
  return `${decimalNumber.format(miles)} miles`
}

export function formatPercent(value: number): string {
  return `${percentNumber.format(value)}%`
}

export function formatBasisPoints(basisPoints: number): string {
  return formatPercent(basisPoints / OWNER_UNITS.basisPointsPerPercent)
}

export function formatAddress(address: Address): string {
  return [address.line1, address.line2, address.town, address.county, address.postcode]
    .filter((part): part is string => part !== null && part.trim().length > 0)
    .join(", ")
}

export function withVat(amount: number, vatType: VatType, vatRateBps: number): number {
  if (vatType === "inc_vat") return amount
  return amount * (1 + vatRateBps / OWNER_UNITS.basisPointsPerWhole)
}

export function withVatPence(pence: number, vatType: VatType, vatRateBps: number): number {
  return Math.round(withVat(pence, vatType, vatRateBps))
}

export function joinNames(names: ReadonlyArray<string>): string {
  if (names.length <= 1) return names.join("")
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`
}

export const PRICE_QUALIFIER_LABEL: Record<PriceQualifier, string | null> = {
  none: null,
  asking_price: "Asking price",
  poa: "Price on application",
  guide_price: "Guide price",
  fixed_price: "Fixed price",
  oieo: "Offers in excess of",
  oiro: "Offers in the region of",
  from: "From",
  sale_by_tender: "Sale by tender",
  shared_ownership: "Shared ownership",
}

export const PRICE_QUALIFIER_REASON: Record<PriceQualifier, string | null> = {
  none: null,
  asking_price:
    "A clear asking price lets buyers judge quickly whether your home is right for them.",
  poa: "Buyers ask us for the price, so we can qualify them before they view.",
  guide_price:
    "A guide price shows the level we expect offers around and draws in a wider range of buyers.",
  fixed_price: "A fixed price tells buyers the figure is not open to negotiation.",
  oieo: "Offers in excess of sets a floor and invites buyers to compete above it.",
  oiro: "Offers in the region of signals some room for negotiation around the figure.",
  from: "A starting figure shows the lowest price buyers should expect.",
  sale_by_tender: "Buyers submit sealed bids by a set date, which suits homes with strong demand.",
  shared_ownership: "The price shown is for the share being sold.",
}

export const PROPERTY_TYPE_LABEL: Record<PropertyType, string> = {
  detached: "Detached",
  semi_detached: "Semi-detached",
  terraced: "Terraced",
  end_terrace: "End of terrace",
  flat: "Flat",
  maisonette: "Maisonette",
  bungalow: "Bungalow",
  cottage: "Cottage",
  land: "Land",
  other: "Other",
}

export const TENURE_LABEL: Record<Tenure, string> = {
  freehold: "Freehold",
  leasehold: "Leasehold",
  share_of_freehold: "Share of freehold",
  leasehold_with_share_of_freehold: "Leasehold with a share of the freehold",
  flying_freehold: "Flying freehold",
  commonhold: "Commonhold",
  unknown: "Not sure",
}

export const MARKET_SOURCE_LABEL: Record<MarketSource, string> = {
  agency_completed: "Our completed sales and lets",
  hmlr_ppd: "HM Land Registry",
  provider: "Market data provider",
  manual: "Our research",
}

export const LEG_TITLE: Record<LegKind, string> = {
  sales: "Selling",
  lettings: "Letting",
}

export const SALES_AGENCY_TYPE: Record<SalesAgencyType, { label: string; explanation: string }> = {
  sole: {
    label: "Sole agency",
    explanation:
      "We are your only agent for the agreed period. Our fee is due if your home sells through any agent during that time.",
  },
  joint_sole: {
    label: "Joint sole agency",
    explanation:
      "We market your home together with one other agent. One fee is shared between us when either of us finds the buyer.",
  },
  multi_agency: {
    label: "Multi-agency",
    explanation:
      "You can instruct other agents as well. Only the agent who introduces the buyer is paid.",
  },
  auction: {
    label: "Auction",
    explanation:
      "Your home is offered at auction. Contracts are exchanged when the winning bid is accepted.",
  },
}

export const SOLE_SELLING_RIGHTS_EXPLANATION =
  "This agreement includes sole selling rights. Our fee is also due if you find the buyer yourself during the agreed period."

export const SERVICE_LEVEL: Record<LettingsServiceLevel, { label: string; explanation: string }> = {
  let_only: {
    label: "Let only",
    explanation: "We find and move in your tenant. You collect the rent and look after the home.",
  },
  rent_collection: {
    label: "Rent collection",
    explanation: "We find your tenant and collect the rent each month. You look after the home.",
  },
  fully_managed: {
    label: "Fully managed",
    explanation:
      "We find your tenant, collect the rent, and look after the home day to day for you.",
  },
}

export const SERVICE_LEVEL_ORDER: ReadonlyArray<LettingsServiceLevel> = [
  "let_only",
  "rent_collection",
  "fully_managed",
]

export const OWNER_RESPONSE: Record<OwnerResponse, { label: string; thanks: string }> = {
  interested: {
    label: "I'd like to proceed",
    thanks: "Thank you. We'll be in touch shortly to get things moving.",
  },
  has_questions: {
    label: "I have questions",
    thanks: "Thank you. We'll contact you soon to answer your questions.",
  },
  not_now: {
    label: "Not right now",
    thanks: "Thanks for letting us know. This proposal stays here if you change your mind.",
  },
  declined: {
    label: "No thanks",
    thanks: "Thanks for letting us know. If anything changes, we're here to help.",
  },
}

export const OWNER_RESPONSE_ORDER: ReadonlyArray<OwnerResponse> = [
  "interested",
  "has_questions",
  "not_now",
  "declined",
]

export const MOVE_REASON_LABEL: Record<MoveReason, string> = {
  relocating: "Relocating",
  upsizing: "Need more space",
  downsizing: "Downsizing",
  lifestyle: "Lifestyle change",
  moving_with_partner: "Moving in with a partner",
  separation: "Separation",
  inherited: "Inherited the property",
  probate: "Selling as part of probate",
  repossession: "Repossession",
  investor: "Investment decision",
  self_managed: "I manage it myself and want help",
  other_agent: "Changing from another agent",
  new_rental: "Letting for the first time",
  other: "Something else",
}

export const SALES_MOVE_REASONS: ReadonlyArray<MoveReason> = [
  "relocating",
  "upsizing",
  "downsizing",
  "lifestyle",
  "moving_with_partner",
  "separation",
  "inherited",
  "probate",
  "investor",
  "other",
]

export const LETTINGS_MOVE_REASONS: ReadonlyArray<MoveReason> = [
  "new_rental",
  "self_managed",
  "other_agent",
  "relocating",
  "inherited",
  "investor",
  "other",
]

export const ONWARD_POSITION_LABEL: Record<OnwardPosition, string> = {
  not_looking: "Not looking yet",
  looking: "Looking for somewhere",
  offer_accepted: "Offer accepted on my next home",
  not_applicable: "Not buying another home",
}

export const OCCUPANCY_LABEL: Record<Occupancy, string> = {
  vacant: "Empty",
  owner_occupied: "I live there",
  tenanted: "Tenants live there",
}

export const FURNISHING_LABEL: Record<Furnishing, string> = {
  furnished: "Furnished",
  part_furnished: "Part furnished",
  unfurnished: "Unfurnished",
  flexible: "Not decided",
}

export const CERTIFICATE_STATUS_LABEL: Record<CertificateStatus, string> = {
  valid: "Yes, in date",
  expired: "Yes, but expired",
  missing: "No",
  unknown: "Not sure",
  not_applicable: "Not needed",
}

export const CONSENT_STATUS_LABEL: Record<ConsentStatus, string> = {
  obtained: "Yes, I have it",
  needed: "Needed, not yet obtained",
  not_needed: "Not needed",
  unknown: "Not sure",
}

export const RESIDENCE_LABEL: Record<Residence, string> = {
  uk: "In the UK",
  overseas: "Outside the UK",
  unknown: "Not sure",
}

export const MOBILE_COVERAGE_LABEL: Record<"good" | "variable" | "none" | "unknown", string> = {
  good: "Good",
  variable: "Variable",
  none: "None",
  unknown: "Unknown",
}
