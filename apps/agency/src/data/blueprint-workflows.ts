import type { IncidentUpdate } from "@proply/ui/components/incident-banner"
import type { MetricRange, MetricSeries } from "@proply/ui/components/metric-card"
import type { CarrierEvent } from "@proply/ui/components/order-tracker"
import type { UploadTrayFile } from "@proply/ui/components/upload-tray"
import type { AgendaCalendar, AgendaEvent } from "@proply/ui/components/week-agenda"
import type { BranchId } from "./lettings-applicants"

export const WORKFLOW_CONFIG = {
  pencePerPound: 100,
  minTenantNoticeHours: 24,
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
