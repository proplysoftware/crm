import type { FunnelStep } from "@proply/ui/components/funnel"
import type { IncidentUpdate } from "@proply/ui/components/incident-banner"
import type { MetricRange, MetricSeries } from "@proply/ui/components/metric-card"
import type { CarrierEvent } from "@proply/ui/components/order-tracker"
import type { SavedView, ViewIssue } from "@proply/ui/components/saved-views"
import type { UploadTrayFile } from "@proply/ui/components/upload-tray"
import type { AgendaCalendar, AgendaEvent } from "@proply/ui/components/week-agenda"
import type { BranchId } from "./lettings-applicants"

export const WORKFLOW_CONFIG = {
  pencePerPound: 100,
  monthsPerYear: 12,
  bpsMultiplier: 10000,
  bpsToPercentDivisor: 100,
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

export function formatYieldFromBps(bps: number): string {
  return `${(bps / WORKFLOW_CONFIG.bpsToPercentDivisor).toFixed(2)}%`
}

export function computeGrossYieldBps(annualRentPence: number, salePricePence: number): number {
  if (salePricePence <= 0) return 0
  return Math.round((annualRentPence / salePricePence) * WORKFLOW_CONFIG.bpsMultiplier)
}

export type ValuationScope = "sales" | "lettings" | "sales_and_lettings"

export type ValuationLegStatus =
  | "pending"
  | "completed"
  | "awaiting_response"
  | "instructed"
  | "lost"
  | "deferred"
  | "cancelled"

export type OverallValuationOutcome =
  | "open"
  | "awaiting_response"
  | "instructed_sales"
  | "instructed_lettings"
  | "instructed_both"
  | "partially_instructed"
  | "lost"
  | "cancelled"

export type SalesAgencyType = "sole" | "joint_sole" | "multi_agency" | "auction"
export type LettingsServiceLevel = "let_only" | "rent_collection" | "fully_managed"

export interface SalesAppraisalLeg {
  valuer: string
  legStatus: ValuationLegStatus
  lowPricePence: number
  highPricePence: number
  recommendedPricePence: number
  ownerExpectationPence: number
  agencyType: SalesAgencyType
  feePercent: number
  contractWeeks: number
  netProceedsPence: number
  complianceNote: string
}

export interface LettingsAppraisalLeg {
  valuer: string
  legStatus: ValuationLegStatus
  lowRentPcmPence: number
  highRentPcmPence: number
  recommendedRentPcmPence: number
  serviceLevel: LettingsServiceLevel
  managementFeePercent: number
  setupFeePence: number
  annualNetIncomePence: number
  epcRating: "B" | "C" | "D" | "E" | "F"
  complianceGaps: string[]
}

export interface DualLegValuationRecord {
  id: string
  reference: string
  propertyAddress: string
  postcode: string
  branchId: BranchId
  ownerName: string
  ownerEmail: string
  appointmentDate: string
  appointmentStatus: "provisional" | "booked" | "completed" | "not_attended" | "cancelled"
  valuationType: ValuationScope
  overallOutcome: OverallValuationOutcome
  moveReason: string
  yearsOwned: number
  proposalViewCount: number
  proposalLastViewedAt: string | null
  estimatedGrossYieldBps: number | null
  tobSigned: boolean
  coolingOffWaived: boolean
  salesLeg: SalesAppraisalLeg | null
  lettingsLeg: LettingsAppraisalLeg | null
}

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

export interface CompetitorSignalRecord {
  id: string
  propertyAddress: string
  postcode: string
  branchId: BranchId
  ownerName: string
  signalType:
    | "withdrawn"
    | "price_reduced"
    | "long_on_market"
    | "expiring_sole_term"
    | "tenancy_expiring"
  marketKind: "sale" | "letting"
  competitorAgency: string
  listedPricePence: number
  daysOnMarket: number
  priceDropPercent: number | null
  reapproachPriority: "urgent" | "high" | "normal"
  recommendedAngle: string
  lastValuationRef: string
}

export const SALES_AGENCY_LABELS: Record<SalesAgencyType, string> = {
  sole: "Sole Agency",
  joint_sole: "Joint Sole",
  multi_agency: "Multi-Agency",
  auction: "Modern Auction",
}

export const LETTINGS_SERVICE_LABELS: Record<LettingsServiceLevel, string> = {
  let_only: "Let Only",
  rent_collection: "Rent Collection",
  fully_managed: "Fully Managed",
}

export const VALUATION_SCOPE_LABELS: Record<ValuationScope, string> = {
  sales: "Sales",
  lettings: "Lettings",
  sales_and_lettings: "Sales & Lettings",
}

export const INITIAL_DUAL_VALUATIONS: DualLegValuationRecord[] = [
  {
    id: "val-501",
    reference: "VAL-2601",
    propertyAddress: "14 Pembridge Villas, Notting Hill",
    postcode: "W11 2SU",
    branchId: "kensington",
    ownerName: "Eleanor & Hugo Vance",
    ownerEmail: "eleanor.vance@vancetrust.co.uk",
    appointmentDate: "09 Dec 2026, 10:30",
    appointmentStatus: "completed",
    valuationType: "sales_and_lettings",
    overallOutcome: "awaiting_response",
    moveReason: "Relocating to Zurich for 3 years",
    yearsOwned: 9,
    proposalViewCount: 7,
    proposalLastViewedAt: "Today, 09:14",
    estimatedGrossYieldBps: 423,
    tobSigned: false,
    coolingOffWaived: false,
    salesLeg: {
      valuer: "Oliver Grant",
      legStatus: "awaiting_response",
      lowPricePence: 235000000,
      highPricePence: 255000000,
      recommendedPricePence: 245000000,
      ownerExpectationPence: 250000000,
      agencyType: "sole",
      feePercent: 1.5,
      contractWeeks: 16,
      netProceedsPence: 239860000,
      complianceNote: "EPC Band C valid until 2031; Material Info Part A verified",
    },
    lettingsLeg: {
      valuer: "Charlotte Davies",
      legStatus: "awaiting_response",
      lowRentPcmPence: 825000,
      highRentPcmPence: 900000,
      recommendedRentPcmPence: 865000,
      serviceLevel: "fully_managed",
      managementFeePercent: 12,
      setupFeePence: 72000,
      annualNetIncomePence: 8814000,
      epcRating: "C",
      complianceGaps: ["EICR renewal due before move-in", "CP12 gas safety booked"],
    },
  },
  {
    id: "val-502",
    reference: "VAL-2602",
    propertyAddress: "88 Eaton Mews North, Belgravia",
    postcode: "SW1X 8AR",
    branchId: "mayfair",
    ownerName: "Alistair Reid",
    ownerEmail: "alistair.reid@reidcapital.uk",
    appointmentDate: "07 Dec 2026, 14:00",
    appointmentStatus: "completed",
    valuationType: "sales_and_lettings",
    overallOutcome: "instructed_both",
    moveReason: "Portfolio liquidity or corporate let",
    yearsOwned: 12,
    proposalViewCount: 11,
    proposalLastViewedAt: "Yesterday, 18:42",
    estimatedGrossYieldBps: 446,
    tobSigned: true,
    coolingOffWaived: true,
    salesLeg: {
      valuer: "Charlotte Davies",
      legStatus: "instructed",
      lowPricePence: 310000000,
      highPricePence: 335000000,
      recommendedPricePence: 325000000,
      ownerExpectationPence: 325000000,
      agencyType: "sole",
      feePercent: 1.75,
      contractWeeks: 16,
      netProceedsPence: 317475000,
      complianceNote: "AML CDD & HM Land Registry title cleared; discreet off-market ready",
    },
    lettingsLeg: {
      valuer: "Priya Shah",
      legStatus: "instructed",
      lowRentPcmPence: 1150000,
      highRentPcmPence: 1250000,
      recommendedRentPcmPence: 1208000,
      serviceLevel: "fully_managed",
      managementFeePercent: 11,
      setupFeePence: 90000,
      annualNetIncomePence: 12582000,
      epcRating: "C",
      complianceGaps: [],
    },
  },
  {
    id: "val-503",
    reference: "VAL-2603",
    propertyAddress: "Flat 12, Wharfside Point, Canary Wharf",
    postcode: "E14 9QJ",
    branchId: "canary-wharf",
    ownerName: "Mei & Daniel Chen",
    ownerEmail: "mei.chen@pacificventures.co.uk",
    appointmentDate: "10 Dec 2026, 11:15",
    appointmentStatus: "completed",
    valuationType: "sales",
    overallOutcome: "open",
    moveReason: "Testing sale price before tenancy renewal",
    yearsOwned: 6,
    proposalViewCount: 4,
    proposalLastViewedAt: "Today, 08:05",
    estimatedGrossYieldBps: null,
    tobSigned: false,
    coolingOffWaived: false,
    salesLeg: {
      valuer: "Liam O'Connor",
      legStatus: "completed",
      lowPricePence: 69500000,
      highPricePence: 74000000,
      recommendedPricePence: 72500000,
      ownerExpectationPence: 73500000,
      agencyType: "sole",
      feePercent: 1.25,
      contractWeeks: 12,
      netProceedsPence: 71120000,
      complianceNote: "Leasehold 118 years remaining; service charge pack requested",
    },
    lettingsLeg: null,
  },
  {
    id: "val-504",
    reference: "VAL-2604",
    propertyAddress: "31 Holland Park Mews, Kensington",
    postcode: "W11 3TA",
    branchId: "kensington",
    ownerName: "Dr Farhana Al-Mansoor",
    ownerEmail: "f.almansoor@harleyclinic.org.uk",
    appointmentDate: "05 Dec 2026, 16:00",
    appointmentStatus: "completed",
    valuationType: "sales_and_lettings",
    overallOutcome: "partially_instructed",
    moveReason: "EPC Band F blocks letting until heat pump fitted",
    yearsOwned: 15,
    proposalViewCount: 6,
    proposalLastViewedAt: "08 Dec 2026, 15:20",
    estimatedGrossYieldBps: 392,
    tobSigned: true,
    coolingOffWaived: true,
    salesLeg: {
      valuer: "Oliver Grant",
      legStatus: "instructed",
      lowPricePence: 185000000,
      highPricePence: 198000000,
      recommendedPricePence: 192500000,
      ownerExpectationPence: 195000000,
      agencyType: "joint_sole",
      feePercent: 1.5,
      contractWeeks: 16,
      netProceedsPence: 188425000,
      complianceNote: "MEES asymmetry: EPC F permits sale marketing with valid certificate",
    },
    lettingsLeg: {
      valuer: "Priya Shah",
      legStatus: "deferred",
      lowRentPcmPence: 610000,
      highRentPcmPence: 650000,
      recommendedRentPcmPence: 630000,
      serviceLevel: "fully_managed",
      managementFeePercent: 12,
      setupFeePence: 65000,
      annualNetIncomePence: 6380000,
      epcRating: "F",
      complianceGaps: ["EPC Band F fails MEES E+ gate", "PRS exemption not registered"],
    },
  },
  {
    id: "val-505",
    reference: "VAL-2605",
    propertyAddress: "42 Park Crescent Terrace, Marylebone",
    postcode: "W1B 1PT",
    branchId: "mayfair",
    ownerName: "Sovereign Residential Holdings Ltd",
    ownerEmail: "assets@sovereignresidential.co.uk",
    appointmentDate: "11 Dec 2026, 09:30",
    appointmentStatus: "completed",
    valuationType: "lettings",
    overallOutcome: "awaiting_response",
    moveReason: "Switching from self-managed to agency management",
    yearsOwned: 4,
    proposalViewCount: 3,
    proposalLastViewedAt: "Today, 10:22",
    estimatedGrossYieldBps: null,
    tobSigned: false,
    coolingOffWaived: false,
    salesLeg: null,
    lettingsLeg: {
      valuer: "Charlotte Davies",
      legStatus: "awaiting_response",
      lowRentPcmPence: 540000,
      highRentPcmPence: 585000,
      recommendedRentPcmPence: 565000,
      serviceLevel: "rent_collection",
      managementFeePercent: 8,
      setupFeePence: 60000,
      annualNetIncomePence: 6178000,
      epcRating: "B",
      complianceGaps: ["Additional HMO licence renewal pending council receipt"],
    },
  },
  {
    id: "val-506",
    reference: "VAL-2606",
    propertyAddress: "92 Chiswick Mall, Chiswick",
    postcode: "W4 2PR",
    branchId: "kensington",
    ownerName: "Catherine Bell",
    ownerEmail: "catherine.bell@bellstudio.co.uk",
    appointmentDate: "12 Dec 2026, 10:00",
    appointmentStatus: "booked",
    valuationType: "sales_and_lettings",
    overallOutcome: "open",
    moveReason: "Downsizing or retaining as family income asset",
    yearsOwned: 18,
    proposalViewCount: 0,
    proposalLastViewedAt: null,
    estimatedGrossYieldBps: 379,
    tobSigned: false,
    coolingOffWaived: false,
    salesLeg: {
      valuer: "Oliver Grant",
      legStatus: "pending",
      lowPricePence: 275000000,
      highPricePence: 295000000,
      recommendedPricePence: 285000000,
      ownerExpectationPence: 290000000,
      agencyType: "sole",
      feePercent: 1.5,
      contractWeeks: 16,
      netProceedsPence: 279200000,
      complianceNote: "Grade II listed EPC exemption check scheduled at visit",
    },
    lettingsLeg: {
      valuer: "Priya Shah",
      legStatus: "pending",
      lowRentPcmPence: 860000,
      highRentPcmPence: 920000,
      recommendedRentPcmPence: 900000,
      serviceLevel: "fully_managed",
      managementFeePercent: 12,
      setupFeePence: 75000,
      annualNetIncomePence: 9240000,
      epcRating: "D",
      complianceGaps: ["Flood defence covenant check", "Smoke and CO alarm audit"],
    },
  },
]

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

export const COMPETITOR_SIGNALS: CompetitorSignalRecord[] = [
  {
    id: "sig-01",
    propertyAddress: "7 Clarendon Road, Holland Park",
    postcode: "W11 4JB",
    branchId: "kensington",
    ownerName: "Julian & Tessa Mercer",
    signalType: "expiring_sole_term",
    marketKind: "sale",
    competitorAgency: "Westbridge Residential",
    listedPricePence: 295000000,
    daysOnMarket: 104,
    priceDropPercent: 6.5,
    reapproachPriority: "urgent",
    recommendedAngle: "16-week sole agency expires in 8 days; pitch dual Sell + Let yield bridge",
    lastValuationRef: "VAL-2488",
  },
  {
    id: "sig-02",
    propertyAddress: "Flat 31, Landmark Pinnacle, Canary Wharf",
    postcode: "E14 9BT",
    branchId: "canary-wharf",
    ownerName: "Harbour View Asset Trust",
    signalType: "withdrawn",
    marketKind: "letting",
    competitorAgency: "Docklands Lettings Group",
    listedPricePence: 345000,
    daysOnMarket: 52,
    priceDropPercent: null,
    reapproachPriority: "high",
    recommendedAngle:
      "Withdrawn unlet after 52 days; pitch corporate relocation desk at £3,300 pcm",
    lastValuationRef: "VAL-2519",
  },
  {
    id: "sig-03",
    propertyAddress: "19 Charles Street, Mayfair",
    postcode: "W1J 5DT",
    branchId: "mayfair",
    ownerName: "Bramwell Family Trustees",
    signalType: "price_reduced",
    marketKind: "sale",
    competitorAgency: "Mayfair Crown Partners",
    listedPricePence: 465000000,
    daysOnMarket: 87,
    priceDropPercent: 8.2,
    reapproachPriority: "urgent",
    recommendedAngle:
      "Second price reduction in 90 days; propose discreet off-market private buyers",
    lastValuationRef: "VAL-2441",
  },
  {
    id: "sig-04",
    propertyAddress: "112 Westferry Circus, Canary Wharf",
    postcode: "E14 8RR",
    branchId: "canary-wharf",
    ownerName: "Nadia Osei",
    signalType: "tenancy_expiring",
    marketKind: "letting",
    competitorAgency: "Self-Managed Landlord",
    listedPricePence: 295000,
    daysOnMarket: 0,
    priceDropPercent: null,
    reapproachPriority: "normal",
    recommendedAngle: "RRA 2025 compliance transition check + Section 13 market rent review",
    lastValuationRef: "VAL-2310",
  },
]

export const VALUATION_FUNNEL_STEPS: FunnelStep[] = [
  {
    id: "booked",
    label: "Appraisals booked",
    value: 94,
    breakdown: [
      { label: "Sales", value: 42 },
      { label: "Lettings", value: 28 },
      { label: "Dual (Sell + Let)", value: 24 },
    ],
  },
  {
    id: "attended",
    label: "Visits completed",
    value: 82,
    medianTime: "2.1 days",
    breakdown: [
      { label: "Sales", value: 36 },
      { label: "Lettings", value: 24 },
      { label: "Dual (Sell + Let)", value: 22 },
    ],
  },
  {
    id: "viewed",
    label: "Proposal viewed by owner",
    value: 68,
    medianTime: "4.5 hours",
    breakdown: [
      { label: "Sales", value: 29 },
      { label: "Lettings", value: 19 },
      { label: "Dual (Sell + Let)", value: 20 },
    ],
  },
  {
    id: "instructed",
    label: "Instructed (Sales / Lettings / Dual)",
    value: 44,
    medianTime: "5.2 days",
    breakdown: [
      { label: "Sales", value: 17 },
      { label: "Lettings", value: 13 },
      { label: "Dual (Sell + Let)", value: 14 },
    ],
  },
]

export const VALUATION_METRIC_SERIES: MetricSeries[] = [
  { name: "Instruction conversion %" },
  { name: "Dual-mandate capture %" },
]

export const VALUATION_METRIC_RANGES: MetricRange[] = [
  {
    id: "30d",
    label: "30D",
    caption: "Last 30 days",
    points: [
      { label: "Nov 15", values: [42, 24] },
      { label: "Nov 20", values: [44, 26] },
      { label: "Nov 25", values: [46, 29] },
      { label: "Nov 30", values: [45, 31] },
      { label: "Dec 5", values: [48, 33] },
      { label: "Dec 11", values: [52, 36] },
    ],
  },
  {
    id: "90d",
    label: "90D",
    caption: "Quarter to date",
    points: [
      { label: "Sep", values: [39, 19] },
      { label: "Oct", values: [43, 25] },
      { label: "Nov", values: [47, 30] },
      { label: "Dec", values: [52, 36] },
    ],
  },
]

export const VALUATION_SAVED_VIEWS: SavedView[] = [
  {
    id: "dual-active",
    name: "Dual Appraisals",
    query: {
      kind: "group",
      combinator: "and",
      children: [{ kind: "rule", field: "labels", operator: "hasAny", value: ["feature"] }],
    },
  },
  {
    id: "proposal-opened",
    name: "Proposal Opened",
    query: {
      kind: "group",
      combinator: "and",
      children: [{ kind: "rule", field: "status", operator: "in", value: ["in_review"] }],
    },
  },
  {
    id: "competitor-reapproach",
    name: "Competitor Re-Approach",
    query: {
      kind: "group",
      combinator: "and",
      children: [{ kind: "rule", field: "priority", operator: "in", value: ["urgent", "high"] }],
    },
  },
]

export const VALUATION_VIEW_ISSUES: ViewIssue[] = [
  {
    id: "VAL-2601",
    title: "14 Pembridge Villas — Dual Sell vs Let opened 7 times",
    status: "in_review",
    assignee: "riley",
    priority: "urgent",
    labels: ["feature"],
  },
  {
    id: "VAL-2602",
    title: "88 Eaton Mews North — Dual Mandate instructed & TOB signed",
    status: "done",
    assignee: "noor",
    priority: "high",
    labels: ["feature"],
  },
  {
    id: "VAL-2603",
    title: "Flat 12 Wharfside Point — Add Lettings Leg requested",
    status: "in_progress",
    assignee: "sam",
    priority: "medium",
    labels: ["perf"],
  },
  {
    id: "VAL-2604",
    title: "31 Holland Park Mews — Sales instructed, Lettings deferred (EPC F)",
    status: "in_review",
    assignee: "riley",
    priority: "high",
    labels: ["feature", "bug"],
  },
  {
    id: "SIG-2488",
    title: "7 Clarendon Road — Competitor sole term expires in 8 days",
    status: "todo",
    assignee: "kai",
    priority: "urgent",
    labels: ["design"],
  },
  {
    id: "SIG-2441",
    title: "19 Charles Street — Second competitor price cut (-8.2%)",
    status: "todo",
    assignee: "noor",
    priority: "urgent",
    labels: ["design"],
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

export type DecantType = "EmergencyTemporary" | "PlannedTemporary" | "Permanent"

export type RentTreatmentModel =
  | "model_a_full_abatement"
  | "model_b_rent_continues_funded"
  | "model_c_partial_abatement"

export type DecantStatus =
  | "triggered"
  | "vulnerability_assessed"
  | "insurer_approved"
  | "placed"
  | "remedial_works"
  | "habitability_signoff"
  | "returned"

export const RENT_TREATMENT_META: Record<
  RentTreatmentModel,
  { label: string; shortLabel: string; summary: string }
> = {
  model_a_full_abatement: {
    label: "Model A — Full Rent Abatement (100%)",
    shortLabel: "Model A (100% Abated)",
    summary:
      "Primary rent suspended 100%; WF-11 arrears hard-suppressed; tenant self-sources stay.",
  },
  model_b_rent_continues_funded: {
    label: "Model B — Rent Continues + Funded Alternative",
    shortLabel: "Model B (Insurer Funded)",
    summary:
      "Primary rent continues; insurer or landlord funds 100% of temporary housing and subsistence.",
  },
  model_c_partial_abatement: {
    label: "Model C — Partial Uninhabitability Abatement",
    shortLabel: "Model C (Partial Abatement)",
    summary:
      "Habitable in situ with agreed percentage abatement; WF-11 suppressed on abated portion.",
  },
}

export interface DecantCaseRecord {
  id: string
  reference: string
  tenancyRef: string
  propertyAddress: string
  postcode: string
  branchId: BranchId
  tenantNames: string
  landlordName: string
  decantType: DecantType
  triggerHazard: string
  awaabsLawDeadlineHours: number | null
  status: DecantStatus
  trackerStepIndex: number
  checklistDoneCount: number
  vulnerabilityFlags: string[]
  suitabilityNotes: string
  accommodationProvider: string
  accommodationAddress: string
  nightlyRatePence: number
  rentTreatmentModel: RentTreatmentModel
  rentAbatementBps: number
  wf11ArrearsSuppressed: boolean
  insurerName: string
  insurerClaimRef: string
  insurerApprovedCapPence: number
  spendToDatePence: number
  displacementStartDate: string
  targetReturnDate: string
  checkoutExtensionAlert: boolean
  trackerEvents: CarrierEvent[]
  incidentUpdates: IncidentUpdate[]
  initialDocuments: UploadTrayFile[]
}

export const INITIAL_DECANT_CASES: DecantCaseRecord[] = [
  {
    id: "dec-1201",
    reference: "DEC-2026-019",
    tenancyRef: "TEN-1042",
    propertyAddress: "Flat 9, 44 Grosvenor Hill, Mayfair",
    postcode: "W1K 3QQ",
    branchId: "mayfair",
    tenantNames: "Clara & Thomas Lind (2 children)",
    landlordName: "Grosvenor Estates Ltd",
    decantType: "EmergencyTemporary",
    triggerHazard: "Burst rising main & Category 1 HHSRS damp hazard (Awaab's Law 24h emergency)",
    awaabsLawDeadlineHours: 14,
    status: "remedial_works",
    trackerStepIndex: 4,
    checklistDoneCount: 4,
    vulnerabilityFlags: [
      "2 children under 10 (W1 school catchment <= 20 min)",
      "Medication refrigeration required",
      "Self-catering kitchen required (> 7 nights)",
    ],
    suitabilityNotes:
      "2-bed serviced apartment with full kitchen and dedicated fridge secured 0.4 miles from school.",
    accommodationProvider: "Mayfair Residence Serviced Suites",
    accommodationAddress: "Suite 4B, 19 Carlos Place, W1K 2AL",
    nightlyRatePence: 29500,
    rentTreatmentModel: "model_b_rent_continues_funded",
    rentAbatementBps: 0,
    wf11ArrearsSuppressed: true,
    insurerName: "Aviva Buildings Residential",
    insurerClaimRef: "AVV-BLD-2026-88412",
    insurerApprovedCapPence: 950000,
    spendToDatePence: 531000,
    displacementStartDate: "03 Dec 2026",
    targetReturnDate: "21 Dec 2026",
    checkoutExtensionAlert: true,
    trackerEvents: [
      {
        id: "ev-1",
        day: "Today",
        time: "09:40",
        title: "Dehumidifier moisture check logged; plasterboard replacement 75% complete",
        location: "Flat 9, 44 Grosvenor Hill",
      },
      {
        id: "ev-2",
        day: "08 Dec",
        time: "16:15",
        title: "T-5d extension alert triggered; loss adjuster reviewing 5-night cap uplift",
        location: "Aviva Buildings Claim AVV-BLD-2026-88412",
      },
      {
        id: "ev-3",
        day: "04 Dec",
        time: "11:20",
        title: "DecantAgreement signed, closing meter readings logged, contractor key set issued",
        location: "Suite 4B, 19 Carlos Place",
      },
      {
        id: "ev-4",
        day: "03 Dec",
        time: "19:05",
        title: "Emergency agency override authorised within £2,500 out-of-hours float cap",
        location: "Mayfair Branch Duty Desk",
      },
    ],
    incidentUpdates: [
      {
        id: "iu-1",
        stage: "investigating",
        at: "17:45",
        message:
          "Emergency callout logged for burst rising main affecting kitchen and bedroom ceiling.",
      },
      {
        id: "iu-2",
        stage: "identified",
        at: "19:05",
        message:
          "Category 1 HHSRS damp and electrical hazard confirmed; Awaab's Law 24h emergency decant triggered.",
      },
      {
        id: "iu-3",
        stage: "monitoring",
        at: "10:15",
        message:
          "Family placed in W1K serviced suite; dehumidification and EICR re-test in progress for 21 Dec return.",
      },
    ],
    initialDocuments: [
      { name: "Aviva-Loss-Adjuster-Cap-Approval-88412.pdf", size: 1_240_000 },
      { name: "Signed-Decant-Agreement-TEN-1042.pdf", size: 860_000 },
      { name: "Mayfair-Residence-Invoice-Week1-2.pdf", size: 540_000 },
    ],
  },
  {
    id: "dec-1202",
    reference: "DEC-2026-020",
    tenancyRef: "TEN-1071",
    propertyAddress: "62 Abingdon Road, Kensington",
    postcode: "W8 6AP",
    branchId: "kensington",
    tenantNames: "Hannah & Benji Morris",
    landlordName: "Fiona McAllister",
    decantType: "PlannedTemporary",
    triggerHazard: "Full consumer-unit rewire & licensed asbestos floor-tile remediation",
    awaabsLawDeadlineHours: null,
    status: "habitability_signoff",
    trackerStepIndex: 5,
    checklistDoneCount: 5,
    vulnerabilityFlags: [
      "1 domestic dog (licensed pet-friendly flat)",
      "Remote work high-speed broadband required",
    ],
    suitabilityNotes:
      "Pet-friendly portfolio void flat in W8 allocated under temporary licence addendum; TDP untouched.",
    accommodationProvider: "Agency Portfolio Void Unit",
    accommodationAddress: "Flat 2, 14 Scarsdale Villas, W8 6PR",
    nightlyRatePence: 0,
    rentTreatmentModel: "model_a_full_abatement",
    rentAbatementBps: 10000,
    wf11ArrearsSuppressed: true,
    insurerName: "Landlord Funded Planned Works",
    insurerClaimRef: "LL-DIRECT-W8-020",
    insurerApprovedCapPence: 320000,
    spendToDatePence: 195000,
    displacementStartDate: "18 Nov 2026",
    targetReturnDate: "15 Dec 2026",
    checkoutExtensionAlert: false,
    trackerEvents: [
      {
        id: "ev-21",
        day: "Today",
        time: "08:50",
        title: "Clearance air-test certificate & satisfactory EICR uploaded for final sign-off",
        location: "62 Abingdon Road, W8 6AP",
      },
      {
        id: "ev-22",
        day: "07 Dec",
        time: "14:00",
        title: "7-day formal return notice served to tenants with joint check-in inspection slot",
        location: "Kensington Property Management",
      },
      {
        id: "ev-23",
        day: "18 Nov",
        time: "10:00",
        title: "Model A 100% rent abatement activated; WF-11 arrears chasing suppressed",
        location: "Client Accounting Ledger",
      },
    ],
    incidentUpdates: [
      {
        id: "iu-21",
        stage: "identified",
        at: "09:00",
        message:
          "Planned asbestos tile removal and full rewire scheduled with 14 days advance notice.",
      },
      {
        id: "iu-22",
        stage: "monitoring",
        at: "14:30",
        message:
          "Works completed; post-works habitability inspection and re-opening meters booked for 15 Dec.",
      },
    ],
    initialDocuments: [
      { name: "Asbestos-4-Stage-Clearance-Cert-W8.pdf", size: 1_820_000 },
      { name: "Satisfactory-EICR-62-Abingdon-Rd.pdf", size: 910_000 },
    ],
  },
  {
    id: "dec-1203",
    reference: "DEC-2026-021",
    tenancyRef: "TEN-1095",
    propertyAddress: "104 Westferry Road, Canary Wharf",
    postcode: "E14 8QB",
    branchId: "canary-wharf",
    tenantNames: "Elena & Marco Rossi",
    landlordName: "Thames Residential Holdings",
    decantType: "Permanent",
    triggerHazard: "Local Authority Prohibition Order following structural balcony failure",
    awaabsLawDeadlineHours: 48,
    status: "placed",
    trackerStepIndex: 3,
    checklistDoneCount: 3,
    vulnerabilityFlags: [
      "Step-free lift access required (mobility aid)",
      "Guaranteed right of permanent rehousing / mutual surrender",
    ],
    suitabilityNotes:
      "Staging apartment confirmed while Deed of Mutual Surrender and WF-04 replacement tenancy execute.",
    accommodationProvider: "Canary Wharf Corporate Apartments",
    accommodationAddress: "Apt 1804, 10 Park Drive, E14 9ZW",
    nightlyRatePence: 21500,
    rentTreatmentModel: "model_a_full_abatement",
    rentAbatementBps: 10000,
    wf11ArrearsSuppressed: true,
    insurerName: "Zurich Block Buildings Cover",
    insurerClaimRef: "ZUR-BLK-2026-4419",
    insurerApprovedCapPence: 1800000,
    spendToDatePence: 344000,
    displacementStartDate: "01 Dec 2026",
    targetReturnDate: "15 Jan 2027 (Permanent)",
    checkoutExtensionAlert: false,
    trackerEvents: [
      {
        id: "ev-31",
        day: "Yesterday",
        time: "15:10",
        title: "Replacement tenancy offer accepted on step-free E14 portfolio unit",
        location: "Canary Wharf Lettings Desk",
      },
      {
        id: "ev-32",
        day: "02 Dec",
        time: "12:00",
        title: "Deed of Mutual Surrender drafted; TDP deposit transfer schedule prepared",
        location: "Document Vault",
      },
    ],
    incidentUpdates: [
      {
        id: "iu-31",
        stage: "investigating",
        at: "11:00",
        message: "Structural engineer flagged external balcony support fracture.",
      },
      {
        id: "iu-32",
        stage: "identified",
        at: "16:20",
        message:
          "Local Authority Prohibition Order issued; escalated to Permanent Decant with 100% rent suspension.",
      },
    ],
    initialDocuments: [
      { name: "LA-Prohibition-Order-104-Westferry.pdf", size: 1_450_000 },
      { name: "Zurich-Block-Insurer-Approval-4419.pdf", size: 780_000 },
    ],
  },
  {
    id: "dec-1204",
    reference: "DEC-2026-022",
    tenancyRef: "TEN-1088",
    propertyAddress: "18B Pan Peninsula Square, Canary Wharf",
    postcode: "E14 9HN",
    branchId: "canary-wharf",
    tenantNames: "Rohan Deshmukh",
    landlordName: "Daniel & Mei Chen",
    decantType: "PlannedTemporary",
    triggerHazard: "Main bathroom stack leak (2nd bathroom habitable in situ)",
    awaabsLawDeadlineHours: null,
    status: "insurer_approved",
    trackerStepIndex: 2,
    checklistDoneCount: 2,
    vulnerabilityFlags: ["In-situ stay elected by tenant", "30% partial rent abatement agreed"],
    suitabilityNotes:
      "No physical relocation required; 30% rent abatement applied on abated days with WF-11 partial guard.",
    accommodationProvider: "In-Situ Partial Abatement",
    accommodationAddress: "18B Pan Peninsula Square, E14 9HN",
    nightlyRatePence: 0,
    rentTreatmentModel: "model_c_partial_abatement",
    rentAbatementBps: 3000,
    wf11ArrearsSuppressed: true,
    insurerName: "Landlord Direct Abatement",
    insurerClaimRef: "LL-ABATE-E14-022",
    insurerApprovedCapPence: 120000,
    spendToDatePence: 58000,
    displacementStartDate: "09 Dec 2026",
    targetReturnDate: "19 Dec 2026",
    checkoutExtensionAlert: false,
    trackerEvents: [
      {
        id: "ev-41",
        day: "Today",
        time: "10:05",
        title: "30% Model C abatement credit journal posted to Module 13 ledger",
        location: "Client Accounting",
      },
    ],
    incidentUpdates: [
      {
        id: "iu-41",
        stage: "monitoring",
        at: "09:30",
        message: "En-suite bathroom strip-out underway; main bathroom remains operational in situ.",
      },
    ],
    initialDocuments: [{ name: "Model-C-Partial-Abatement-Agreement-E14.pdf", size: 420_000 }],
  },
]
