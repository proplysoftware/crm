import type { StatusTone } from "@proply/ui/components/status-dot"
import type { PropertyTypeName } from "./properties"

export type BranchId = "mayfair" | "canary-wharf" | "kensington"

export type RequirementStatus = "active" | "inactive"

export type ApplicantRecordStatus = "in_use" | "archived"

export type BuyingPosition =
  | "cash_buyer"
  | "first_time_buyer"
  | "property_sold_stc"
  | "property_on_market"
  | "property_under_offer"
  | "investor"
  | "relocation"
  | "nothing_to_sell"

export type FinancingStatus =
  | "aip_confirmed"
  | "cash_verified"
  | "broker_instructed"
  | "pending_aip"

export type AmlStatus = "verified" | "pending" | "refer" | "not_started"

export type MustHaveFeature =
  | "Garden"
  | "Parking"
  | "Balcony"
  | "Period"
  | "Lift"
  | "Share of Freehold"

export type MatchState = "new" | "sent" | "dismissed"

export interface GdprConsents {
  email: boolean
  sms: boolean
  phone: boolean
  post: boolean
  doNotEmail: boolean
}

export interface ApplicantMatch {
  propertyId: string
  matchState: MatchState
  matchScore: number
  sentAt: string | null
}

export interface ApplicantActivityEntry {
  id: string
  summary: string
  detail: string
  user: string
  when: string
}

export interface StaffMember {
  name: string
  initials: string
}

export interface SalesApplicantRecord {
  id: string
  reference: string
  firstName: string
  lastName: string
  fullName: string
  email: string
  phone: string
  branchId: BranchId
  branchName: string
  requirementStatus: RequirementStatus
  recordStatus: ApplicantRecordStatus
  buyingPosition: BuyingPosition
  financingStatus: FinancingStatus
  financingDetail: string
  minBudgetPence: number
  maxBudgetPence: number
  minBedrooms: number
  preferredTypes: PropertyTypeName[]
  targetAreas: string[]
  mustHaves: MustHaveFeature[]
  gdpr: GdprConsents
  amlStatus: AmlStatus
  amlCheckedAt: string | null
  matches: ApplicantMatch[]
  lastContactedAt: string
  registeredAt: string
  assignedUser: StaffMember
  accentTone: StatusTone
  notes: string
  timeline: ApplicantActivityEntry[]
}

export const BRANCH_NAMES: Record<BranchId, string> = {
  mayfair: "Head Office",
  "canary-wharf": "City Centre",
  kensington: "West End",
}

export const AGENCY_STAFF: readonly StaffMember[] = [
  { name: "Charlotte Davies", initials: "CD" },
  { name: "Oliver Bennett", initials: "OB" },
  { name: "Priya Patel", initials: "PP" },
  { name: "Tom Harrison", initials: "TH" },
  { name: "Hannah Brooks", initials: "HB" },
] as const

export const BUYING_POSITION_META: Record<
  BuyingPosition,
  { label: string; tone: StatusTone; chainFree: boolean }
> = {
  cash_buyer: { label: "Cash Buyer", tone: "success", chainFree: true },
  first_time_buyer: { label: "First-Time Buyer", tone: "teal", chainFree: true },
  nothing_to_sell: { label: "Nothing to Sell", tone: "info", chainFree: true },
  investor: { label: "Investor", tone: "violet", chainFree: true },
  relocation: { label: "Relocation", tone: "info", chainFree: true },
  property_sold_stc: { label: "Property Sold STC", tone: "warning", chainFree: false },
  property_under_offer: { label: "Property Under Offer", tone: "orange", chainFree: false },
  property_on_market: { label: "Property on Market", tone: "neutral", chainFree: false },
}

export const BUYING_POSITIONS: BuyingPosition[] = [
  "cash_buyer",
  "first_time_buyer",
  "nothing_to_sell",
  "investor",
  "relocation",
  "property_sold_stc",
  "property_under_offer",
  "property_on_market",
]

export const FINANCING_STATUS_META: Record<FinancingStatus, { label: string; tone: StatusTone }> = {
  cash_verified: { label: "Cash funds verified", tone: "success" },
  aip_confirmed: { label: "AIP confirmed", tone: "teal" },
  broker_instructed: { label: "Mortgage broker instructed", tone: "info" },
  pending_aip: { label: "Pending AIP", tone: "warning" },
}

export const FINANCING_STATUSES: FinancingStatus[] = [
  "cash_verified",
  "aip_confirmed",
  "broker_instructed",
  "pending_aip",
]

export const AML_STATUS_META: Record<AmlStatus, { label: string; tone: StatusTone }> = {
  verified: { label: "Verified", tone: "success" },
  pending: { label: "Pending", tone: "warning" },
  refer: { label: "Refer", tone: "destructive" },
  not_started: { label: "Not Started", tone: "neutral" },
}

export const MATCH_STATE_META: Record<MatchState, { label: string; tone: StatusTone }> = {
  new: { label: "Unsent", tone: "warning" },
  sent: { label: "Sent", tone: "success" },
  dismissed: { label: "Dismissed", tone: "neutral" },
}

export const MUST_HAVE_FEATURES: MustHaveFeature[] = [
  "Garden",
  "Parking",
  "Balcony",
  "Period",
  "Lift",
  "Share of Freehold",
]

export const INITIAL_SALES_APPLICANTS: SalesApplicantRecord[] = [
  {
    id: "app-01",
    reference: "APP-3041",
    firstName: "Jonathan",
    lastName: "Hargreaves",
    fullName: "Jonathan Hargreaves",
    email: "j.hargreaves@hargreavescapital.co.uk",
    phone: "07700 900412",
    branchId: "mayfair",
    branchName: "Head Office",
    requirementStatus: "active",
    recordStatus: "in_use",
    buyingPosition: "cash_buyer",
    financingStatus: "cash_verified",
    financingDetail: "Coutts proof of funds verified up to £3.2m",
    minBudgetPence: 220000000,
    maxBudgetPence: 310000000,
    minBedrooms: 3,
    preferredTypes: ["Flat / Apartment", "Terraced"],
    targetAreas: ["Mayfair", "Marylebone", "St James's"],
    mustHaves: ["Lift", "Period"],
    gdpr: { email: true, sms: true, phone: true, post: false, doNotEmail: false },
    amlStatus: "verified",
    amlCheckedAt: "02 Dec 2026",
    matches: [
      { propertyId: "prop-01", matchState: "sent", matchScore: 96, sentAt: "04 Dec 2026" },
      { propertyId: "prop-07", matchState: "new", matchScore: 89, sentAt: null },
    ],
    lastContactedAt: "Today",
    registeredAt: "18 Nov 2026",
    assignedUser: { name: "Charlotte Davies", initials: "CD" },
    accentTone: "teal",
    notes: "Seeking lateral Mayfair flat for London base. Able to exchange within 21 days.",
    timeline: [
      {
        id: "at-01-1",
        summary: "Viewed 14 Mount Street, Mayfair",
        detail: "Very positive on ceiling heights; considering second viewing with spouse",
        user: "Charlotte Davies",
        when: "Today",
      },
      {
        id: "at-01-2",
        summary: "Matched property details sent",
        detail: "14 Mount Street, Mayfair (PRP-1042)",
        user: "Charlotte Davies",
        when: "04 Dec",
      },
      {
        id: "at-01-3",
        summary: "AML identity & source-of-funds verified",
        detail: "Electronic KYC passed, Coutts bank letter filed",
        user: "Hannah Brooks",
        when: "02 Dec",
      },
    ],
  },
  {
    id: "app-02",
    reference: "APP-3044",
    firstName: "Amelia",
    lastName: "Kensington",
    fullName: "Amelia Kensington",
    email: "amelia@kensingtonstudio.co.uk",
    phone: "07700 900518",
    branchId: "kensington",
    branchName: "West End",
    requirementStatus: "active",
    recordStatus: "in_use",
    buyingPosition: "property_sold_stc",
    financingStatus: "aip_confirmed",
    financingDetail: "Barclays Premier AIP for £2.6m, own Chelsea flat Sold STC",
    minBudgetPence: 320000000,
    maxBudgetPence: 450000000,
    minBedrooms: 4,
    preferredTypes: ["Terraced", "Detached"],
    targetAreas: ["Notting Hill", "Holland Park", "Kensington"],
    mustHaves: ["Garden", "Period"],
    gdpr: { email: true, sms: false, phone: true, post: true, doNotEmail: false },
    amlStatus: "verified",
    amlCheckedAt: "29 Nov 2026",
    matches: [
      { propertyId: "prop-02", matchState: "sent", matchScore: 94, sentAt: "30 Nov 2026" },
      { propertyId: "prop-04", matchState: "sent", matchScore: 86, sentAt: "25 Nov 2026" },
      { propertyId: "prop-05", matchState: "new", matchScore: 82, sentAt: null },
    ],
    lastContactedAt: "Yesterday",
    registeredAt: "14 Nov 2026",
    assignedUser: { name: "Oliver Bennett", initials: "OB" },
    accentTone: "orange",
    notes: "Family upsizing before September school term. South-facing garden essential.",
    timeline: [
      {
        id: "at-02-1",
        summary: "Offer submitted on 28 Kensington Park Road",
        detail: "£4,200,000 subject to survey and mortgage valuation",
        user: "Oliver Bennett",
        when: "Yesterday",
      },
      {
        id: "at-02-2",
        summary: "Agreement in Principle received",
        detail: "Barclays Premier valid until March 2027",
        user: "Oliver Bennett",
        when: "29 Nov",
      },
    ],
  },
  {
    id: "app-03",
    reference: "APP-3049",
    firstName: "Dev",
    lastName: "Malhotra",
    fullName: "Dev Malhotra",
    email: "dev.malhotra@canaryfin.co.uk",
    phone: "07700 900634",
    branchId: "canary-wharf",
    branchName: "City Centre",
    requirementStatus: "active",
    recordStatus: "in_use",
    buyingPosition: "first_time_buyer",
    financingStatus: "aip_confirmed",
    financingDetail: "HSBC Premier AIP £925k, 25% deposit in UK savings",
    minBudgetPence: 75000000,
    maxBudgetPence: 95000000,
    minBedrooms: 2,
    preferredTypes: ["Flat / Apartment"],
    targetAreas: ["Canary Wharf", "Isle of Dogs", "Limehouse"],
    mustHaves: ["Balcony", "Lift"],
    gdpr: { email: true, sms: true, phone: true, post: false, doNotEmail: false },
    amlStatus: "pending",
    amlCheckedAt: null,
    matches: [{ propertyId: "prop-03", matchState: "new", matchScore: 97, sentAt: null }],
    lastContactedAt: "2d ago",
    registeredAt: "01 Dec 2026",
    assignedUser: { name: "Priya Patel", initials: "PP" },
    accentTone: "violet",
    notes: "Works at Cabot Square; wants short walk to Elizabeth line and 24-hour concierge.",
    timeline: [
      {
        id: "at-03-1",
        summary: "Qualification call completed",
        detail: "Deposit gifted partly by parents; AML gift letter requested",
        user: "Priya Patel",
        when: "2d ago",
      },
      {
        id: "at-03-2",
        summary: "Applicant registered via portal enquiry",
        detail: "Enquired on 2-bed apartments in E14",
        user: "Priya Patel",
        when: "01 Dec",
      },
    ],
  },
  {
    id: "app-04",
    reference: "APP-3052",
    firstName: "Sophie",
    lastName: "Beaumont",
    fullName: "Sophie Beaumont",
    email: "sophie.beaumont@chambers-london.co.uk",
    phone: "07700 900741",
    branchId: "kensington",
    branchName: "West End",
    requirementStatus: "active",
    recordStatus: "in_use",
    buyingPosition: "nothing_to_sell",
    financingStatus: "broker_instructed",
    financingDetail: "Private Finance broker instructed, renting locally in W8",
    minBudgetPence: 200000000,
    maxBudgetPence: 260000000,
    minBedrooms: 3,
    preferredTypes: ["Terraced", "Flat / Apartment"],
    targetAreas: ["Holland Park", "Kensington", "Brook Green"],
    mustHaves: ["Garden", "Share of Freehold"],
    gdpr: { email: true, sms: true, phone: false, post: false, doNotEmail: false },
    amlStatus: "verified",
    amlCheckedAt: "05 Dec 2026",
    matches: [
      { propertyId: "prop-04", matchState: "sent", matchScore: 95, sentAt: "20 Nov 2026" },
      { propertyId: "prop-01", matchState: "new", matchScore: 81, sentAt: null },
    ],
    lastContactedAt: "3d ago",
    registeredAt: "09 Nov 2026",
    assignedUser: { name: "Oliver Bennett", initials: "OB" },
    accentTone: "info",
    notes: "Currently in rented flat on rolling notice; flexible completion window.",
    timeline: [
      {
        id: "at-04-1",
        summary: "Follow-up call on Holland Park Mews",
        detail: "Asked to be notified immediately if any similar freehold mews lists",
        user: "Oliver Bennett",
        when: "3d ago",
      },
    ],
  },
  {
    id: "app-05",
    reference: "APP-3056",
    firstName: "Marcus",
    lastName: "Aldridge",
    fullName: "Marcus Aldridge",
    email: "m.aldridge@aldridgeholdings.co.uk",
    phone: "07700 900825",
    branchId: "canary-wharf",
    branchName: "City Centre",
    requirementStatus: "active",
    recordStatus: "in_use",
    buyingPosition: "investor",
    financingStatus: "cash_verified",
    financingDetail: "SPV cash reserves verified, looking for 4.8%+ gross yield",
    minBudgetPence: 80000000,
    maxBudgetPence: 160000000,
    minBedrooms: 2,
    preferredTypes: ["Flat / Apartment", "Semi-Detached"],
    targetAreas: ["Canary Wharf", "Limehouse", "Wapping"],
    mustHaves: ["Parking", "Balcony"],
    gdpr: { email: true, sms: false, phone: true, post: false, doNotEmail: false },
    amlStatus: "refer",
    amlCheckedAt: "06 Dec 2026",
    matches: [
      { propertyId: "prop-03", matchState: "sent", matchScore: 91, sentAt: "03 Dec 2026" },
      { propertyId: "prop-06", matchState: "new", matchScore: 93, sentAt: null },
    ],
    lastContactedAt: "Yesterday",
    registeredAt: "22 Nov 2026",
    assignedUser: { name: "Priya Patel", initials: "PP" },
    accentTone: "warning",
    notes:
      "Buying through UK Ltd company; requires beneficial ownership check before formal offer.",
    timeline: [
      {
        id: "at-05-1",
        summary: "AML flagged for enhanced due diligence",
        detail: "Corporate SPV structure — UBO documents requested from solicitor",
        user: "Hannah Brooks",
        when: "06 Dec",
      },
      {
        id: "at-05-2",
        summary: "Requested service charge & ground rent schedule",
        detail: "Reviewing Wardian East Tower net yield",
        user: "Priya Patel",
        when: "03 Dec",
      },
    ],
  },
  {
    id: "app-06",
    reference: "APP-3060",
    firstName: "Claire",
    lastName: "Whittaker",
    fullName: "Claire Whittaker",
    email: "claire.whittaker@med-partners.co.uk",
    phone: "07700 900902",
    branchId: "mayfair",
    branchName: "Head Office",
    requirementStatus: "active",
    recordStatus: "in_use",
    buyingPosition: "relocation",
    financingStatus: "aip_confirmed",
    financingDetail: "Investec relocation mortgage AIP up to £3.6m",
    minBudgetPence: 260000000,
    maxBudgetPence: 360000000,
    minBedrooms: 3,
    preferredTypes: ["Terraced", "Flat / Apartment"],
    targetAreas: ["Mayfair", "Connaught Village", "Belgravia"],
    mustHaves: ["Period", "Lift"],
    gdpr: { email: true, sms: true, phone: true, post: true, doNotEmail: false },
    amlStatus: "pending",
    amlCheckedAt: null,
    matches: [
      { propertyId: "prop-01", matchState: "new", matchScore: 92, sentAt: null },
      { propertyId: "prop-07", matchState: "new", matchScore: 95, sentAt: null },
    ],
    lastContactedAt: "Today",
    registeredAt: "04 Dec 2026",
    assignedUser: { name: "Tom Harrison", initials: "TH" },
    accentTone: "info",
    notes: "Relocating from Zurich in Q1 2027. Flying in Thursday for back-to-back viewings.",
    timeline: [
      {
        id: "at-06-1",
        summary: "Video consultation held",
        detail: "Confirmed Connaught Square pre-market preview interest",
        user: "Tom Harrison",
        when: "Today",
      },
    ],
  },
  {
    id: "app-07",
    reference: "APP-3063",
    firstName: "Richard",
    lastName: "Pemberton",
    fullName: "Richard Pemberton",
    email: "r.pemberton@thamesadvisory.co.uk",
    phone: "07700 900977",
    branchId: "canary-wharf",
    branchName: "City Centre",
    requirementStatus: "active",
    recordStatus: "in_use",
    buyingPosition: "property_under_offer",
    financingStatus: "broker_instructed",
    financingDetail: "Savills Private Finance reviewing portability on £1.1m loan",
    minBudgetPence: 130000000,
    maxBudgetPence: 165000000,
    minBedrooms: 3,
    preferredTypes: ["Semi-Detached", "Terraced"],
    targetAreas: ["Limehouse", "Greenwich", "Wapping"],
    mustHaves: ["Garden", "Parking"],
    gdpr: { email: true, sms: false, phone: true, post: false, doNotEmail: false },
    amlStatus: "not_started",
    amlCheckedAt: null,
    matches: [{ propertyId: "prop-06", matchState: "sent", matchScore: 94, sentAt: "05 Dec 2026" }],
    lastContactedAt: "4d ago",
    registeredAt: "27 Nov 2026",
    assignedUser: { name: "Priya Patel", initials: "PP" },
    accentTone: "success",
    notes:
      "Accepted offer on Greenwich townhouse last week; keen on Narrow Street riverside access.",
    timeline: [
      {
        id: "at-07-1",
        summary: "Sent brochure for 35 Narrow Street, Limehouse",
        detail: "Notified about £75k price reduction",
        user: "Priya Patel",
        when: "05 Dec",
      },
    ],
  },
  {
    id: "app-08",
    reference: "APP-3067",
    firstName: "Nadia",
    lastName: "Al-Mansoor",
    fullName: "Nadia Al-Mansoor",
    email: "nadia.almansoor@gulf-office.co.uk",
    phone: "07700 901044",
    branchId: "kensington",
    branchName: "West End",
    requirementStatus: "active",
    recordStatus: "in_use",
    buyingPosition: "cash_buyer",
    financingStatus: "cash_verified",
    financingDetail: "UBS private banking liquidity letter confirmed up to £6m",
    minBudgetPence: 400000000,
    maxBudgetPence: 600000000,
    minBedrooms: 5,
    preferredTypes: ["Detached", "Terraced"],
    targetAreas: ["Chiswick Mall", "Kensington", "Holland Park"],
    mustHaves: ["Garden", "Parking", "Period"],
    gdpr: { email: false, sms: false, phone: true, post: false, doNotEmail: true },
    amlStatus: "verified",
    amlCheckedAt: "01 Dec 2026",
    matches: [
      { propertyId: "prop-05", matchState: "new", matchScore: 96, sentAt: null },
      { propertyId: "prop-02", matchState: "dismissed", matchScore: 84, sentAt: "28 Nov 2026" },
    ],
    lastContactedAt: "Yesterday",
    registeredAt: "19 Nov 2026",
    assignedUser: { name: "Charlotte Davies", initials: "CD" },
    accentTone: "teal",
    notes:
      "Prefers phone contact via PA only. Strong interest in river-facing Chiswick detached homes.",
    timeline: [
      {
        id: "at-08-1",
        summary: "Discreet preview discussed for 92 Chiswick Mall",
        detail: "Awaiting vendor photography approval before private tour",
        user: "Charlotte Davies",
        when: "Yesterday",
      },
    ],
  },
  {
    id: "app-09",
    reference: "APP-3071",
    firstName: "Gareth",
    lastName: "Pritchard",
    fullName: "Gareth Pritchard",
    email: "g.pritchard@archwaydesign.co.uk",
    phone: "07700 901122",
    branchId: "mayfair",
    branchName: "Head Office",
    requirementStatus: "inactive",
    recordStatus: "in_use",
    buyingPosition: "property_on_market",
    financingStatus: "pending_aip",
    financingDetail: "Awaiting buyer for Fulham house before re-confirming mortgage",
    minBudgetPence: 180000000,
    maxBudgetPence: 250000000,
    minBedrooms: 3,
    preferredTypes: ["Flat / Apartment", "Terraced"],
    targetAreas: ["Mayfair", "Fitzrovia", "Marylebone"],
    mustHaves: ["Share of Freehold", "Balcony"],
    gdpr: { email: true, sms: false, phone: true, post: false, doNotEmail: false },
    amlStatus: "not_started",
    amlCheckedAt: null,
    matches: [
      { propertyId: "prop-01", matchState: "dismissed", matchScore: 78, sentAt: "15 Nov 2026" },
    ],
    lastContactedAt: "18d ago",
    registeredAt: "02 Oct 2026",
    assignedUser: { name: "Tom Harrison", initials: "TH" },
    accentTone: "neutral",
    notes: "Paused search until January after taking Fulham home off market for festive period.",
    timeline: [
      {
        id: "at-09-1",
        summary: "Requirement set to Inactive",
        detail: "Applicant requested check-in mid-January 2027",
        user: "Tom Harrison",
        when: "21 Nov",
      },
    ],
  },
  {
    id: "app-10",
    reference: "APP-3074",
    firstName: "Helena",
    lastName: "Voss",
    fullName: "Helena Voss",
    email: "helena.voss@nordicventures.co.uk",
    phone: "07700 901208",
    branchId: "kensington",
    branchName: "West End",
    requirementStatus: "inactive",
    recordStatus: "in_use",
    buyingPosition: "property_on_market",
    financingStatus: "pending_aip",
    financingDetail: "Holding off until Wimbledon sale achieves offer",
    minBudgetPence: 210000000,
    maxBudgetPence: 280000000,
    minBedrooms: 3,
    preferredTypes: ["Terraced"],
    targetAreas: ["Holland Park", "Kensington"],
    mustHaves: ["Garden"],
    gdpr: { email: true, sms: true, phone: false, post: false, doNotEmail: false },
    amlStatus: "pending",
    amlCheckedAt: null,
    matches: [],
    lastContactedAt: "14d ago",
    registeredAt: "11 Oct 2026",
    assignedUser: { name: "Hannah Brooks", initials: "HB" },
    accentTone: "neutral",
    notes: "Check back once Wimbledon property receives offers.",
    timeline: [
      {
        id: "at-10-1",
        summary: "Marked inactive pending own sale",
        detail: "Wimbledon listing currently on market with another agent",
        user: "Hannah Brooks",
        when: "25 Nov",
      },
    ],
  },
  {
    id: "app-11",
    reference: "APP-2994",
    firstName: "Edward",
    lastName: "Sterling",
    fullName: "Edward Sterling",
    email: "edward.sterling@sterlinglaw.co.uk",
    phone: "07700 900215",
    branchId: "mayfair",
    branchName: "Head Office",
    requirementStatus: "inactive",
    recordStatus: "archived",
    buyingPosition: "cash_buyer",
    financingStatus: "cash_verified",
    financingDetail: "Completed purchase of 12 St James's Place at £1,925,000",
    minBudgetPence: 175000000,
    maxBudgetPence: 210000000,
    minBedrooms: 2,
    preferredTypes: ["Flat / Apartment"],
    targetAreas: ["St James's", "Mayfair"],
    mustHaves: ["Lift", "Period"],
    gdpr: { email: true, sms: false, phone: true, post: true, doNotEmail: false },
    amlStatus: "verified",
    amlCheckedAt: "08 Jul 2026",
    matches: [],
    lastContactedAt: "15 Oct 2026",
    registeredAt: "19 May 2026",
    assignedUser: { name: "Charlotte Davies", initials: "CD" },
    accentTone: "neutral",
    notes: "Archived following successful completion of 12 St James's Place.",
    timeline: [
      {
        id: "at-11-1",
        summary: "Applicant archived after completion",
        detail: "Purchased 12 St James's Place (PRP-0988)",
        user: "Charlotte Davies",
        when: "15 Oct",
      },
    ],
  },
]
