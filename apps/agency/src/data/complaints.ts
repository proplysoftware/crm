import type { StatusTone } from "@proply/ui/components/status-dot"
import type { BranchId, StaffMember } from "./people"

export type ComplaintStage =
  | "logged"
  | "acknowledged"
  | "investigating"
  | "stage_1_issued"
  | "stage_2_review"
  | "final_viewpoint"
  | "ombudsman_referred"
  | "resolved"

export type ComplaintSeverity = "high" | "medium" | "low"

export type ComplaintCategory =
  | "Repairs & Maintenance"
  | "Service & Communication"
  | "Fees & Accounts"
  | "Sales Progression"
  | "Misrepresentation"
  | "Data & GDPR"

export type ComplaintChannel = "Email" | "Letter" | "Phone" | "In Person"

export type SlaStatus = "on_track" | "at_risk" | "breached" | "met"

export interface ComplaintTimelineEntry {
  id: string
  actor: string
  summary: string
  detail: string
  when: string
}

export interface ComplaintRecord {
  id: string
  reference: string
  stage: ComplaintStage
  severity: ComplaintSeverity
  category: ComplaintCategory
  channel: ComplaintChannel
  complainantName: string
  complainantRole: string
  propertyId: string | null
  propertyAddress: string | null
  branchId: BranchId
  branchName: string
  owner: StaffMember
  receivedDate: string
  ackDueDate: string
  stage1DueDate: string
  finalViewpointDueDate: string
  slaStatus: SlaStatus
  summary: string
  rootCause: string
  redressOffered: string
  ombudsmanRef: string | null
  timeline: ComplaintTimelineEntry[]
}

export const TPO_SLA_STANDARDS = {
  ackWorkingDays: 3,
  stage1WorkingDays: 15,
  finalViewpointWeeks: 8,
} as const

export const COMPLAINT_CATEGORIES: readonly ComplaintCategory[] = [
  "Repairs & Maintenance",
  "Service & Communication",
  "Fees & Accounts",
  "Sales Progression",
  "Misrepresentation",
  "Data & GDPR",
] as const

export const COMPLAINT_CHANNELS: readonly ComplaintChannel[] = [
  "Email",
  "Letter",
  "Phone",
  "In Person",
] as const

export const COMPLAINT_STAGE_META: Record<ComplaintStage, { label: string; tone: StatusTone }> = {
  logged: { label: "Logged", tone: "neutral" },
  acknowledged: { label: "Acknowledged", tone: "info" },
  investigating: { label: "Investigating", tone: "warning" },
  stage_1_issued: { label: "Stage 1 Issued", tone: "teal" },
  stage_2_review: { label: "Stage 2 Review", tone: "orange" },
  final_viewpoint: { label: "Final Viewpoint", tone: "violet" },
  ombudsman_referred: { label: "Ombudsman Referred", tone: "destructive" },
  resolved: { label: "Resolved", tone: "success" },
}

export const COMPLAINT_SEVERITY_META: Record<
  ComplaintSeverity,
  { label: string; tone: StatusTone }
> = {
  high: { label: "High", tone: "destructive" },
  medium: { label: "Medium", tone: "warning" },
  low: { label: "Low", tone: "neutral" },
}

export const SLA_STATUS_META: Record<SlaStatus, { label: string; tone: StatusTone }> = {
  on_track: { label: "On track", tone: "success" },
  at_risk: { label: "At risk", tone: "warning" },
  breached: { label: "Breached", tone: "destructive" },
  met: { label: "SLA met", tone: "teal" },
}

export const INITIAL_COMPLAINTS: ComplaintRecord[] = [
  {
    id: "cmp-01",
    reference: "CMP-2026-001",
    stage: "logged",
    severity: "high",
    category: "Repairs & Maintenance",
    channel: "Email",
    complainantName: "Amara Okafor",
    complainantRole: "Tenant",
    propertyId: "prop-09",
    propertyAddress: "Flat 9, 44 Grosvenor Hill",
    branchId: "mayfair",
    branchName: "Head Office",
    owner: { name: "Hannah Brooks", initials: "HB" },
    receivedDate: "08 Dec 2026",
    ackDueDate: "11 Dec 2026",
    stage1DueDate: "30 Dec 2026",
    finalViewpointDueDate: "02 Feb 2027",
    slaStatus: "on_track",
    summary:
      "Intermittent hot water pressure reported twice in November with no confirmed plumber attendance date.",
    rootCause: "Pending investigation",
    redressOffered: "None yet",
    ombudsmanRef: null,
    timeline: [
      {
        id: "ct-01",
        actor: "Hannah Brooks",
        summary: "Formal complaint logged",
        detail:
          "Received via email; TPO 3-working-day acknowledgement deadline set for 11 Dec 2026.",
        when: "08 Dec 2026",
      },
    ],
  },
  {
    id: "cmp-02",
    reference: "CMP-2026-002",
    stage: "investigating",
    severity: "medium",
    category: "Sales Progression",
    channel: "Phone",
    complainantName: "Dr. Hannah Lindqvist",
    complainantRole: "Vendor",
    propertyId: "prop-02",
    propertyAddress: "28 Kensington Park Road",
    branchId: "kensington",
    branchName: "West End",
    owner: { name: "Oliver Bennett", initials: "OB" },
    receivedDate: "24 Nov 2026",
    ackDueDate: "27 Nov 2026",
    stage1DueDate: "15 Dec 2026",
    finalViewpointDueDate: "19 Jan 2027",
    slaStatus: "at_risk",
    summary:
      "Dissatisfied with frequency of weekly chain updates and delay requesting leasehold management pack.",
    rootCause: "Handover gap during negotiator leave between 10–14 Nov.",
    redressOffered: "Proposed £250 marketing fee credit on completion",
    ombudsmanRef: null,
    timeline: [
      {
        id: "ct-02",
        actor: "Oliver Bennett",
        summary: "Investigation underway",
        detail: "Audited call logs and solicitor correspondence; drafting Stage 1 response.",
        when: "04 Dec 2026",
      },
      {
        id: "ct-03",
        actor: "Oliver Bennett",
        summary: "Written acknowledgement sent",
        detail: "Sent TPO procedure sheet and assigned complaint owner.",
        when: "26 Nov 2026",
      },
    ],
  },
  {
    id: "cmp-03",
    reference: "CMP-2026-003",
    stage: "stage_2_review",
    severity: "high",
    category: "Fees & Accounts",
    channel: "Letter",
    complainantName: "Daniel & Mei Chen",
    complainantRole: "Landlord",
    propertyId: "prop-10",
    propertyAddress: "18B Pan Peninsula Square",
    branchId: "canary-wharf",
    branchName: "City Centre",
    owner: { name: "Charlotte Davies", initials: "CD" },
    receivedDate: "02 Nov 2026",
    ackDueDate: "05 Nov 2026",
    stage1DueDate: "23 Nov 2026",
    finalViewpointDueDate: "28 Dec 2026",
    slaStatus: "at_risk",
    summary:
      "Dispute over renewal commission rate charged on second-year tenancy extension and contractor markup.",
    rootCause: "Schedule of fees addendum differed from initial emailed renewal summary.",
    redressOffered: "Offered 2% renewal fee reduction (£640 credit to landlord ledger)",
    ombudsmanRef: null,
    timeline: [
      {
        id: "ct-04",
        actor: "Charlotte Davies",
        summary: "Escalated to Stage 2 Director review",
        detail: "Landlord rejected Stage 1 offer; senior review underway ahead of 8-week deadline.",
        when: "02 Dec 2026",
      },
      {
        id: "ct-05",
        actor: "Priya Patel",
        summary: "Stage 1 written response issued",
        detail: "Explained terms of business clause 6.2 and offered £640 goodwill fee adjustment.",
        when: "20 Nov 2026",
      },
    ],
  },
  {
    id: "cmp-04",
    reference: "CMP-2026-004",
    stage: "ombudsman_referred",
    severity: "high",
    category: "Misrepresentation",
    channel: "Letter",
    complainantName: "Edward & Catherine Sloane",
    complainantRole: "Buyer",
    propertyId: "prop-04",
    propertyAddress: "7B Holland Park Mews",
    branchId: "kensington",
    branchName: "West End",
    owner: { name: "Charlotte Davies", initials: "CD" },
    receivedDate: "14 Sep 2026",
    ackDueDate: "17 Sep 2026",
    stage1DueDate: "05 Oct 2026",
    finalViewpointDueDate: "09 Nov 2026",
    slaStatus: "breached",
    summary:
      "Alleges brochure floor area overstated usable internal space by 9 sq m including restricted eaves.",
    rootCause: "Third-party floorplan sketch included restricted head-height storage in GIA total.",
    redressOffered:
      "Final Viewpoint offered £500 survey cost contribution; rejected by complainant",
    ombudsmanRef: "TPO-2026-44918",
    timeline: [
      {
        id: "ct-06",
        actor: "Charlotte Davies",
        summary: "Referred to The Property Ombudsman",
        detail: "Evidence bundle submitted to TPO case officer under ref TPO-2026-44918.",
        when: "25 Nov 2026",
      },
      {
        id: "ct-07",
        actor: "Charlotte Davies",
        summary: "Final Viewpoint letter issued",
        detail: "Issued 8-week deadlock letter advising right to refer within 12 months.",
        when: "11 Nov 2026",
      },
    ],
  },
  {
    id: "cmp-05",
    reference: "CMP-2026-005",
    stage: "stage_1_issued",
    severity: "medium",
    category: "Service & Communication",
    channel: "Email",
    complainantName: "Fiona McAllister",
    complainantRole: "Landlord",
    propertyId: "prop-11",
    propertyAddress: "62 Abingdon Road",
    branchId: "kensington",
    branchName: "West End",
    owner: { name: "Hannah Brooks", initials: "HB" },
    receivedDate: "16 Nov 2026",
    ackDueDate: "19 Nov 2026",
    stage1DueDate: "07 Dec 2026",
    finalViewpointDueDate: "11 Jan 2027",
    slaStatus: "on_track",
    summary:
      "Mid-term inspection report delivered 10 days after inspection date without bathroom photographs.",
    rootCause: "Inventory clerk uploaded draft PDF missing photo appendix.",
    redressOffered: "Waived £145 mid-term inspection fee and re-issued full photographic report",
    ombudsmanRef: null,
    timeline: [
      {
        id: "ct-08",
        actor: "Hannah Brooks",
        summary: "Stage 1 response issued",
        detail:
          "Sent full photo report and confirmed £145 fee waiver; awaiting landlord confirmation.",
        when: "04 Dec 2026",
      },
    ],
  },
  {
    id: "cmp-06",
    reference: "CMP-2026-006",
    stage: "acknowledged",
    severity: "low",
    category: "Data & GDPR",
    channel: "Email",
    complainantName: "David Thornton",
    complainantRole: "Guarantor",
    propertyId: "prop-11",
    propertyAddress: "62 Abingdon Road",
    branchId: "kensington",
    branchName: "West End",
    owner: { name: "Tom Harrison", initials: "TH" },
    receivedDate: "05 Dec 2026",
    ackDueDate: "09 Dec 2026",
    stage1DueDate: "28 Dec 2026",
    finalViewpointDueDate: "30 Jan 2027",
    slaStatus: "on_track",
    summary:
      "Received automated market newsletter after requesting telephone-only contact during referencing.",
    rootCause: "Marketing suppression flag not toggled on guarantor profile import.",
    redressOffered: "Immediate Do Not Email suppression applied and written apology drafted",
    ombudsmanRef: null,
    timeline: [
      {
        id: "ct-09",
        actor: "Tom Harrison",
        summary: "Written acknowledgement issued",
        detail: "Confirmed immediate suppression on CRM profile and logged DPO review note.",
        when: "07 Dec 2026",
      },
    ],
  },
  {
    id: "cmp-07",
    reference: "CMP-2026-007",
    stage: "resolved",
    severity: "medium",
    category: "Repairs & Maintenance",
    channel: "In Person",
    complainantName: "Thames Residential Holdings",
    complainantRole: "Landlord",
    propertyId: "prop-12",
    propertyAddress: "104 Westferry Road",
    branchId: "canary-wharf",
    branchName: "City Centre",
    owner: { name: "Priya Patel", initials: "PP" },
    receivedDate: "19 Oct 2026",
    ackDueDate: "22 Oct 2026",
    stage1DueDate: "09 Nov 2026",
    finalViewpointDueDate: "14 Dec 2026",
    slaStatus: "met",
    summary:
      "Check-out cleaning invoice exceeded £350 pre-authorised maintenance limit without prior written sign-off.",
    rootCause: "Carpet stain extraction added on-site by contractor without office approval.",
    redressOffered: "Agency absorbed £110 excess over float; landlord accepted closure",
    ombudsmanRef: null,
    timeline: [
      {
        id: "ct-10",
        actor: "Priya Patel",
        summary: "Complaint resolved and closed",
        detail:
          "Landlord confirmed satisfaction in writing after £110 credit applied to statement.",
        when: "06 Nov 2026",
      },
      {
        id: "ct-11",
        actor: "Priya Patel",
        summary: "Stage 1 response issued",
        detail: "Apologised for spend-limit breach and offered immediate £110 statement credit.",
        when: "03 Nov 2026",
      },
    ],
  },
]
