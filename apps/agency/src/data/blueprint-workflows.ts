import type { MetricRange, MetricSeries } from "@proply/ui/components/metric-card"
import type { AgendaCalendar, AgendaEvent } from "@proply/ui/components/week-agenda"
import type { BranchId } from "./lettings-applicants"

export const WORKFLOW_CONFIG = {
  pencePerPound: 100,
  minTenantNoticeHours: 24,
  rraNoticeMonths: 2,
  rraIntervalMonths: 12,
  rraMaxHardshipDeferralMonths: 2,
  coolingOffDays: 14,
  emergencyOutOfHoursFloatCapPence: 250000,
  dayMs: 86_400_000,
  hourMs: 3_600_000,
} as const

export function formatGbpFromPence(pence: number): string {
  return new Intl.NumberFormat("en-GB", {
    style: "currency",
    currency: "GBP",
    maximumFractionDigits: 0,
  }).format(pence / WORKFLOW_CONFIG.pencePerPound)
}

type LettingsServiceLevel = "let_only" | "rent_collection" | "fully_managed"

export interface ComparableEvidenceRecord {
  id: string
  reference: string
  kind: "sold" | "let"
  address: string
  postcode: string
  propertyType: string
  bedrooms: number
  floorAreaSqFt: number
  achievedAmountPence: number
  dateCompleted: string
  distanceMiles: number
  epcBand: "B" | "C" | "D" | "E"
  source: "HM Land Registry" | "Agency Completed" | "Verified Portal Archive"
  linkedValuationRef: string
  linkedToFttPack: boolean
}

export const SHARED_COMPARABLES: ComparableEvidenceRecord[] = [
  {
    id: "cmp-01",
    reference: "CMP-801",
    kind: "sold",
    address: "22 Pembridge Villas, Notting Hill",
    postcode: "W11 2SU",
    propertyType: "Semi-Detached Villa",
    bedrooms: 4,
    floorAreaSqFt: 2480,
    achievedAmountPence: 248500000,
    dateCompleted: "18 Oct 2026",
    distanceMiles: 0.1,
    epcBand: "C",
    source: "HM Land Registry",
    linkedValuationRef: "VAL-2601",
    linkedToFttPack: false,
  },
  {
    id: "cmp-02",
    reference: "CMP-802",
    kind: "let",
    address: "19 Chepstow Villas, Notting Hill",
    postcode: "W11 3DZ",
    propertyType: "Period House",
    bedrooms: 4,
    floorAreaSqFt: 2390,
    achievedAmountPence: 875000,
    dateCompleted: "02 Nov 2026",
    distanceMiles: 0.2,
    epcBand: "C",
    source: "Agency Completed",
    linkedValuationRef: "VAL-2601",
    linkedToFttPack: true,
  },
  {
    id: "cmp-03",
    reference: "CMP-803",
    kind: "let",
    address: "Flat 14, 44 Grosvenor Hill, Mayfair",
    postcode: "W1K 3QQ",
    propertyType: "Lateral Apartment",
    bedrooms: 2,
    floorAreaSqFt: 1185,
    achievedAmountPence: 465000,
    dateCompleted: "19 Nov 2026",
    distanceMiles: 0.1,
    epcBand: "B",
    source: "Agency Completed",
    linkedValuationRef: "VAL-2602",
    linkedToFttPack: true,
  },
  {
    id: "cmp-04",
    reference: "CMP-804",
    kind: "let",
    address: "Flat 7, Mount Street Mansions, Mayfair",
    postcode: "W1K 2RN",
    propertyType: "Lateral Apartment",
    bedrooms: 2,
    floorAreaSqFt: 1140,
    achievedAmountPence: 450000,
    dateCompleted: "28 Oct 2026",
    distanceMiles: 0.2,
    epcBand: "C",
    source: "Verified Portal Archive",
    linkedValuationRef: "VAL-2602",
    linkedToFttPack: true,
  },
  {
    id: "cmp-05",
    reference: "CMP-805",
    kind: "let",
    address: "24 Pan Peninsula West, Canary Wharf",
    postcode: "E14 9HN",
    propertyType: "High-Rise Apartment",
    bedrooms: 2,
    floorAreaSqFt: 960,
    achievedAmountPence: 315000,
    dateCompleted: "11 Nov 2026",
    distanceMiles: 0.1,
    epcBand: "B",
    source: "Agency Completed",
    linkedValuationRef: "VAL-2603",
    linkedToFttPack: true,
  },
  {
    id: "cmp-06",
    reference: "CMP-806",
    kind: "sold",
    address: "16 Wharfside Point, Canary Wharf",
    postcode: "E14 9QJ",
    propertyType: "Riverside Apartment",
    bedrooms: 2,
    floorAreaSqFt: 985,
    achievedAmountPence: 73000000,
    dateCompleted: "04 Nov 2026",
    distanceMiles: 0.1,
    epcBand: "B",
    source: "HM Land Registry",
    linkedValuationRef: "VAL-2603",
    linkedToFttPack: false,
  },
  {
    id: "cmp-07",
    reference: "CMP-807",
    kind: "let",
    address: "58 Abingdon Road, Kensington",
    postcode: "W8 6AP",
    propertyType: "Terraced House",
    bedrooms: 3,
    floorAreaSqFt: 1640,
    achievedAmountPence: 590000,
    dateCompleted: "25 Nov 2026",
    distanceMiles: 0.1,
    epcBand: "C",
    source: "Agency Completed",
    linkedValuationRef: "VAL-2604",
    linkedToFttPack: true,
  },
]

export type ListingKind = "sale" | "letting"
export type ViewingMode = "individual" | "block_slot" | "open_house"
export type OccupancyType = "vacant" | "owner" | "tenants"
export type ViewingStatus =
  | "provisional"
  | "awaiting_tenant_notice"
  | "awaiting_confirmation"
  | "confirmed"
  | "attended"
  | "no_show"
  | "cancelled"

export type ViewingFollowUpOutcome =
  | "awaiting_follow_up"
  | "not_known"
  | "further_viewing"
  | "made_offer"
  | "not_interested"
  | "no_show"
  | "requested_more_info"
  | "under_consideration"
  | "consulting_with_partner"
  | "shortlisted"
  | "left_message"

export const VIEWING_OUTCOME_LABELS: Record<ViewingFollowUpOutcome, string> = {
  awaiting_follow_up: "Awaiting follow-up",
  not_known: "Not known",
  further_viewing: "Further viewing",
  made_offer: "Made offer",
  not_interested: "Not interested",
  no_show: "No show",
  requested_more_info: "Requested more info",
  under_consideration: "Under consideration",
  consulting_with_partner: "Consulting with partner",
  shortlisted: "Shortlisted",
  left_message: "Left message",
}

export const VIEWING_PRICE_PERCEPTION_LABELS = [
  "Significantly overpriced",
  "Slightly high",
  "Fair market price",
  "Strong value",
  "Underpriced",
]

export interface ListingViewingRecord {
  id: string
  reference: string
  listingId: string
  listingKind: ListingKind
  propertyAddress: string
  postcode: string
  branchId: BranchId
  viewingMode: ViewingMode
  parentViewingRef: string | null
  negotiator: string
  applicantName: string
  applicantPosition: string
  slotDate: string
  slotTime: string
  durationMins: number
  occupancyType: OccupancyType
  tenancyRef: string | null
  occupantNoticeSentAt: string | null
  occupantNoticeHours: number | null
  accessMethod: "office_keys" | "meet_owner" | "meet_tenant" | "lockbox"
  keySetCode: string | null
  keyCheckedOut: boolean
  agentConfirmed: boolean
  occupantConfirmed: "confirmed" | "pending" | "not_required"
  applicantConfirmed: boolean
  status: ViewingStatus
  outcome: ViewingFollowUpOutcome
  starRating: number
  pricePerceptionIndex: number | null
  vendorSafeSummary: string
  internalNotes: string
  sharedWithOwnerAt: string | null
  convertedOfferRef: string | null
}

export const INITIAL_LISTING_VIEWINGS: ListingViewingRecord[] = [
  {
    id: "vw-601",
    reference: "VW-4101",
    listingId: "LST-S-104",
    listingKind: "sale",
    propertyAddress: "88 Eaton Mews North, Belgravia",
    postcode: "SW1X 8AR",
    branchId: "mayfair",
    viewingMode: "individual",
    parentViewingRef: "VW-4062",
    negotiator: "Charlotte Davies",
    applicantName: "Marcus & Claire Thornton",
    applicantPosition: "Cash buyer, proof of funds verified",
    slotDate: "11 Dec 2026",
    slotTime: "10:00",
    durationMins: 45,
    occupancyType: "owner",
    tenancyRef: null,
    occupantNoticeSentAt: null,
    occupantNoticeHours: null,
    accessMethod: "meet_owner",
    keySetCode: null,
    keyCheckedOut: false,
    agentConfirmed: true,
    occupantConfirmed: "confirmed",
    applicantConfirmed: true,
    status: "attended",
    outcome: "shortlisted",
    starRating: 4.5,
    pricePerceptionIndex: 2,
    vendorSafeSummary:
      "Second viewing with architect. Buyers love the south-facing terrace and mews frontage, reviewing completion window for January.",
    internalNotes: "Buyer indicated willingness to open around £3.18m if vendor includes lighting.",
    sharedWithOwnerAt: null,
    convertedOfferRef: null,
  },
  {
    id: "vw-602",
    reference: "VW-4102",
    listingId: "LST-L-209",
    listingKind: "letting",
    propertyAddress: "Flat 9, 44 Grosvenor Hill, Mayfair",
    postcode: "W1K 3QQ",
    branchId: "mayfair",
    viewingMode: "block_slot",
    parentViewingRef: null,
    negotiator: "Priya Shah",
    applicantName: "Soren Lindholm",
    applicantPosition: "Relocating executive, 3.8x rent income",
    slotDate: "11 Dec 2026",
    slotTime: "11:15",
    durationMins: 30,
    occupancyType: "tenants",
    tenancyRef: "TEN-1042",
    occupantNoticeSentAt: "09 Dec 2026, 09:30",
    occupantNoticeHours: 49,
    accessMethod: "office_keys",
    keySetCode: "KEY-MAY-09",
    keyCheckedOut: true,
    agentConfirmed: true,
    occupantConfirmed: "confirmed",
    applicantConfirmed: true,
    status: "confirmed",
    outcome: "awaiting_follow_up",
    starRating: 4,
    pricePerceptionIndex: 2,
    vendorSafeSummary:
      "Confirmed block-slot viewing with sitting tenant key permission logged 49 hours in advance.",
    internalNotes: "Needs 15 Jan move-in date; check company guarantor preference.",
    sharedWithOwnerAt: null,
    convertedOfferRef: null,
  },
  {
    id: "vw-603",
    reference: "VW-4103",
    listingId: "LST-L-215",
    listingKind: "letting",
    propertyAddress: "18B Pan Peninsula Square, Canary Wharf",
    postcode: "E14 9HN",
    branchId: "canary-wharf",
    viewingMode: "open_house",
    parentViewingRef: null,
    negotiator: "Liam O'Connor",
    applicantName: "Amara Okafor & Dev Patel",
    applicantPosition: "Joint sharers, Right to Rent ready",
    slotDate: "11 Dec 2026",
    slotTime: "14:00",
    durationMins: 60,
    occupancyType: "vacant",
    tenancyRef: null,
    occupantNoticeSentAt: null,
    occupantNoticeHours: null,
    accessMethod: "office_keys",
    keySetCode: "KEY-CWF-18B",
    keyCheckedOut: false,
    agentConfirmed: true,
    occupantConfirmed: "not_required",
    applicantConfirmed: true,
    status: "attended",
    outcome: "under_consideration",
    starRating: 4.5,
    pricePerceptionIndex: 3,
    vendorSafeSummary:
      "Impressed with concierge and dock views. Comparing commute time against one other E14 flat.",
    internalNotes: "Strong holding deposit candidate if landlord agrees 24-month break clause.",
    sharedWithOwnerAt: "Today, 15:10",
    convertedOfferRef: null,
  },
  {
    id: "vw-604",
    reference: "VW-4104",
    listingId: "LST-S-118",
    listingKind: "sale",
    propertyAddress: "62 Abingdon Road, Kensington",
    postcode: "W8 6AP",
    branchId: "kensington",
    viewingMode: "individual",
    parentViewingRef: null,
    negotiator: "Oliver Grant",
    applicantName: "Dr Helena Kowalski",
    applicantPosition: "Mortgage DIP verified, chain-free",
    slotDate: "12 Dec 2026",
    slotTime: "11:00",
    durationMins: 45,
    occupancyType: "tenants",
    tenancyRef: "TEN-1071",
    occupantNoticeSentAt: null,
    occupantNoticeHours: 19,
    accessMethod: "meet_tenant",
    keySetCode: null,
    keyCheckedOut: false,
    agentConfirmed: true,
    occupantConfirmed: "pending",
    applicantConfirmed: true,
    status: "awaiting_tenant_notice",
    outcome: "awaiting_follow_up",
    starRating: 0,
    pricePerceptionIndex: null,
    vendorSafeSummary:
      "Awaiting sitting tenant 24-hour written notice confirmation before locking slot.",
    internalNotes:
      "Slot falls under 24h window unless sitting tenant waives notice via portal link.",
    sharedWithOwnerAt: null,
    convertedOfferRef: null,
  },
  {
    id: "vw-605",
    reference: "VW-4105",
    listingId: "LST-S-122",
    listingKind: "sale",
    propertyAddress: "31 Holland Park Mews, Kensington",
    postcode: "W11 3TA",
    branchId: "kensington",
    viewingMode: "individual",
    parentViewingRef: null,
    negotiator: "Oliver Grant",
    applicantName: "Kieran Gallagher",
    applicantPosition: "Selling SSTC, upper chain complete",
    slotDate: "10 Dec 2026",
    slotTime: "15:30",
    durationMins: 30,
    occupancyType: "vacant",
    tenancyRef: null,
    occupantNoticeSentAt: null,
    occupantNoticeHours: null,
    accessMethod: "office_keys",
    keySetCode: "KEY-KEN-31",
    keyCheckedOut: false,
    agentConfirmed: true,
    occupantConfirmed: "not_required",
    applicantConfirmed: true,
    status: "attended",
    outcome: "consulting_with_partner",
    starRating: 3.5,
    pricePerceptionIndex: 1,
    vendorSafeSummary:
      "Liked the mews quietness and layout, flagged EPC F upgrade budget as key consideration on price.",
    internalNotes: "Mentioned £1.85m ceiling unless vendor provides heat-pump quotation.",
    sharedWithOwnerAt: null,
    convertedOfferRef: null,
  },
]

export const VIEWING_AGENDA_CALENDARS: AgendaCalendar[] = [
  { id: "sales-listings", name: "Sale Listings", tone: "info" },
  { id: "letting-listings", name: "Letting Listings", tone: "success" },
  { id: "open-house", name: "Block / Open House", tone: "warning" },
]

export function createViewingAgendaEvents(baseDay: Date): AgendaEvent[] {
  const y = baseDay.getFullYear()
  const m = baseDay.getMonth()
  const d = baseDay.getDate()
  return [
    {
      id: "ag-01",
      title: "VW-4101 88 Eaton Mews North (2nd Viewing)",
      calendarId: "sales-listings",
      start: new Date(y, m, d, 10, 0),
      end: new Date(y, m, d, 10, 45),
      location: "SW1X 8AR (Meet Owner)",
    },
    {
      id: "ag-02",
      title: "VW-4102 Flat 9 Grosvenor Hill (Block Slot)",
      calendarId: "letting-listings",
      start: new Date(y, m, d, 10, 30),
      end: new Date(y, m, d, 11, 15),
      location: "W1K 3QQ (KEY-MAY-09)",
    },
    {
      id: "ag-03",
      title: "VW-4103 18B Pan Peninsula Open House",
      calendarId: "open-house",
      start: new Date(y, m, d, 14, 0),
      end: new Date(y, m, d, 15, 0),
      location: "E14 9HN (KEY-CWF-18B)",
    },
    {
      id: "ag-04",
      title: "VW-4105 31 Holland Park Mews (Follow-On)",
      calendarId: "sales-listings",
      start: new Date(y, m, d + 1, 11, 0),
      end: new Date(y, m, d + 1, 11, 45),
      location: "W11 3TA (KEY-KEN-31)",
    },
    {
      id: "ag-05",
      title: "VW-4104 62 Abingdon Road (Tenant Notice)",
      calendarId: "sales-listings",
      start: new Date(y, m, d + 1, 15, 0),
      end: new Date(y, m, d + 1, 15, 45),
      location: "W8 6AP (Meet Tenant)",
    },
  ]
}

export const VIEWING_METRIC_SERIES: MetricSeries[] = [
  { name: "3-Party confirmation %" },
  { name: "Viewing-to-offer %" },
]

export const VIEWING_METRIC_RANGES: MetricRange[] = [
  {
    id: "30d",
    label: "30D",
    caption: "Last 30 days",
    points: [
      { label: "Wk 1", values: [84, 18] },
      { label: "Wk 2", values: [87, 21] },
      { label: "Wk 3", values: [91, 23] },
      { label: "Wk 4", values: [94, 27] },
    ],
  },
  {
    id: "90d",
    label: "90D",
    caption: "Last 90 days",
    points: [
      { label: "Sep", values: [81, 16] },
      { label: "Oct", values: [86, 19] },
      { label: "Nov", values: [90, 24] },
      { label: "Dec", values: [94, 27] },
    ],
  },
]

export type RentIncreaseStage =
  | "proposed"
  | "statutory_checks"
  | "form_4a_served"
  | "notice_window"
  | "ftt_review"
  | "hardship_deferral"
  | "billing_synced"

export type StatutoryRegime =
  | "england_rra_2025"
  | "wales_renting_homes_2016"
  | "scotland_prt_2016"
  | "common_law_company_let"

export interface RentIncreaseCaseRecord {
  id: string
  reference: string
  tenancyRef: string
  propertyAddress: string
  postcode: string
  branchId: BranchId
  tenantNames: string
  tenantEmail: string
  landlordName: string
  serviceLevel: LettingsServiceLevel
  statutoryRegime: StatutoryRegime
  formCode: "Form 4A" | "RHW12" | "PRT RIN" | "Contractual"
  currentRentPcmPence: number
  proposedRentPcmPence: number
  fttMarketRentPcmPence: number | null
  finalRentPcmPence: number
  paymentDay: number
  lastIncreaseOrStartDate: string
  earliestEligibleDate: string
  deemedServiceDate: string | null
  proposedEffectiveDate: string
  countdownDaysRemaining: number
  twelveMonthCapPassed: boolean
  twoMonthNoticePassed: boolean
  periodAlignedPassed: boolean
  stage: RentIncreaseStage
  milestoneDoneCount: number
  fttReferralRef: string | null
  hardshipDeferralMonths: 0 | 1 | 2
  billingSyncStatus: "pending" | "so_dd_notified" | "synced"
  paymentMethod: "direct_debit" | "standing_order"
}

export const INITIAL_RENT_INCREASE_CASES: RentIncreaseCaseRecord[] = [
  {
    id: "ric-901",
    reference: "S13-2026-041",
    tenancyRef: "TEN-1042",
    propertyAddress: "Flat 9, 44 Grosvenor Hill, Mayfair",
    postcode: "W1K 3QQ",
    branchId: "mayfair",
    tenantNames: "Clara & Thomas Lind",
    tenantEmail: "clara.lind@linddesign.co.uk",
    landlordName: "Grosvenor Estates Ltd",
    serviceLevel: "fully_managed",
    statutoryRegime: "england_rra_2025",
    formCode: "Form 4A",
    currentRentPcmPence: 430000,
    proposedRentPcmPence: 455000,
    fttMarketRentPcmPence: null,
    finalRentPcmPence: 455000,
    paymentDay: 1,
    lastIncreaseOrStartDate: "01 Feb 2026",
    earliestEligibleDate: "01 Feb 2027",
    deemedServiceDate: "28 Nov 2026",
    proposedEffectiveDate: "01 Feb 2027",
    countdownDaysRemaining: 52,
    twelveMonthCapPassed: true,
    twoMonthNoticePassed: true,
    periodAlignedPassed: true,
    stage: "notice_window",
    milestoneDoneCount: 4,
    fttReferralRef: null,
    hardshipDeferralMonths: 0,
    billingSyncStatus: "pending",
    paymentMethod: "direct_debit",
  },
  {
    id: "ric-902",
    reference: "S13-2026-042",
    tenancyRef: "TEN-1071",
    propertyAddress: "62 Abingdon Road, Kensington",
    postcode: "W8 6AP",
    branchId: "kensington",
    tenantNames: "Hannah & Benji Morris",
    tenantEmail: "hannah.morris@morriseditorial.uk",
    landlordName: "Fiona McAllister",
    serviceLevel: "fully_managed",
    statutoryRegime: "england_rra_2025",
    formCode: "Form 4A",
    currentRentPcmPence: 540000,
    proposedRentPcmPence: 585000,
    fttMarketRentPcmPence: 592000,
    finalRentPcmPence: 585000,
    paymentDay: 15,
    lastIncreaseOrStartDate: "15 Jan 2026",
    earliestEligibleDate: "15 Jan 2027",
    deemedServiceDate: "10 Nov 2026",
    proposedEffectiveDate: "15 Jan 2027",
    countdownDaysRemaining: 35,
    twelveMonthCapPassed: true,
    twoMonthNoticePassed: true,
    periodAlignedPassed: true,
    stage: "ftt_review",
    milestoneDoneCount: 4,
    fttReferralRef: "LON/00AW/MNR/2026/0814",
    hardshipDeferralMonths: 0,
    billingSyncStatus: "pending",
    paymentMethod: "standing_order",
  },
  {
    id: "ric-903",
    reference: "S13-2026-043",
    tenancyRef: "TEN-1088",
    propertyAddress: "18B Pan Peninsula Square, Canary Wharf",
    postcode: "E14 9HN",
    branchId: "canary-wharf",
    tenantNames: "Rohan Deshmukh",
    tenantEmail: "rohan.deshmukh@fintechuk.io",
    landlordName: "Daniel & Mei Chen",
    serviceLevel: "rent_collection",
    statutoryRegime: "england_rra_2025",
    formCode: "Form 4A",
    currentRentPcmPence: 295000,
    proposedRentPcmPence: 312000,
    fttMarketRentPcmPence: null,
    finalRentPcmPence: 312000,
    paymentDay: 1,
    lastIncreaseOrStartDate: "01 Mar 2026",
    earliestEligibleDate: "01 Mar 2027",
    deemedServiceDate: null,
    proposedEffectiveDate: "01 Mar 2027",
    countdownDaysRemaining: 80,
    twelveMonthCapPassed: true,
    twoMonthNoticePassed: true,
    periodAlignedPassed: true,
    stage: "statutory_checks",
    milestoneDoneCount: 2,
    fttReferralRef: null,
    hardshipDeferralMonths: 0,
    billingSyncStatus: "pending",
    paymentMethod: "direct_debit",
  },
  {
    id: "ric-904",
    reference: "S13-2026-044",
    tenancyRef: "TEN-1095",
    propertyAddress: "104 Westferry Road, Canary Wharf",
    postcode: "E14 8QB",
    branchId: "canary-wharf",
    tenantNames: "Elena & Marco Rossi",
    tenantEmail: "elena.rossi@studio-rossi.uk",
    landlordName: "Thames Residential Holdings",
    serviceLevel: "fully_managed",
    statutoryRegime: "england_rra_2025",
    formCode: "Form 4A",
    currentRentPcmPence: 270000,
    proposedRentPcmPence: 285000,
    fttMarketRentPcmPence: 280000,
    finalRentPcmPence: 280000,
    paymentDay: 1,
    lastIncreaseOrStartDate: "01 Nov 2025",
    earliestEligibleDate: "01 Nov 2026",
    deemedServiceDate: "28 Aug 2026",
    proposedEffectiveDate: "01 Feb 2027",
    countdownDaysRemaining: 52,
    twelveMonthCapPassed: true,
    twoMonthNoticePassed: true,
    periodAlignedPassed: true,
    stage: "hardship_deferral",
    milestoneDoneCount: 5,
    fttReferralRef: "LON/00BG/MNR/2026/0699",
    hardshipDeferralMonths: 2,
    billingSyncStatus: "so_dd_notified",
    paymentMethod: "direct_debit",
  },
  {
    id: "ric-905",
    reference: "S13-2026-045",
    tenancyRef: "TEN-1102",
    propertyAddress: "Flat 3, 27 Montpelier Street, Knightsbridge",
    postcode: "SW7 1HF",
    branchId: "mayfair",
    tenantNames: "Sophie Beaumont",
    tenantEmail: "sophie.beaumont@beaumontlaw.co.uk",
    landlordName: "Knightsbridge Mews Trust",
    serviceLevel: "fully_managed",
    statutoryRegime: "england_rra_2025",
    formCode: "Form 4A",
    currentRentPcmPence: 390000,
    proposedRentPcmPence: 410000,
    fttMarketRentPcmPence: null,
    finalRentPcmPence: 410000,
    paymentDay: 1,
    lastIncreaseOrStartDate: "01 Dec 2025",
    earliestEligibleDate: "01 Dec 2026",
    deemedServiceDate: "25 Sep 2026",
    proposedEffectiveDate: "01 Dec 2026",
    countdownDaysRemaining: 0,
    twelveMonthCapPassed: true,
    twoMonthNoticePassed: true,
    periodAlignedPassed: true,
    stage: "billing_synced",
    milestoneDoneCount: 6,
    fttReferralRef: null,
    hardshipDeferralMonths: 0,
    billingSyncStatus: "synced",
    paymentMethod: "direct_debit",
  },
]
