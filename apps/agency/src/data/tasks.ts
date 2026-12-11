import type { StatusTone } from "@proply/ui/components/status-dot"
import type { BranchId, StaffMember } from "./people"

export type TaskCategory =
  | "callback"
  | "document_chase"
  | "compliance_renewal"
  | "offer_chase"
  | "tenancy_admin"
  | "general"

export type TaskPriority = "urgent" | "high" | "normal" | "low"

export type TaskDueState = "overdue" | "today" | "upcoming" | "completed"

export interface TaskItem {
  id: string
  reference: string
  subject: string
  category: TaskCategory
  priority: TaskPriority
  dueState: TaskDueState
  dueDateIso: string
  assignee: StaffMember
  branchId: BranchId
  branchName: string
  linkedPropertyId: string | null
  linkedRecordLabel: string
  description: string
  completedAt: string | null
}

export type EventKind = "Viewing" | "Valuation" | "Appointment"

export type FollowUpOutcome =
  | "awaiting_follow_up"
  | "further_viewing"
  | "made_offer"
  | "under_consideration"
  | "consulting_partner"
  | "shortlisted"
  | "requested_more_info"
  | "left_message"
  | "not_interested"
  | "no_show"
  | "not_known"

export interface EventFollowUpItem {
  id: string
  reference: string
  eventType: EventKind
  eventDateIso: string
  followUpDueDateIso: string
  applicantName: string
  propertyId: string
  propertyAddress: string
  negotiator: StaffMember
  branchId: BranchId
  branchName: string
  outcome: FollowUpOutcome
  feedbackNotes: string
  updatedAt: string
}

export const REFERENCE_TODAY_ISO = "2026-12-09"

export const SNOOZE_OFFSETS = {
  shortDays: 2,
  weekDays: 7,
} as const

export const TASK_CATEGORY_META: Record<TaskCategory, { label: string; tone: StatusTone }> = {
  callback: { label: "Callback", tone: "info" },
  document_chase: { label: "Document chase", tone: "warning" },
  compliance_renewal: { label: "Compliance renewal", tone: "destructive" },
  offer_chase: { label: "Offer chase", tone: "violet" },
  tenancy_admin: { label: "Tenancy admin", tone: "teal" },
  general: { label: "General", tone: "neutral" },
}

export const TASK_PRIORITY_META: Record<TaskPriority, { label: string; tone: StatusTone }> = {
  urgent: { label: "Urgent", tone: "destructive" },
  high: { label: "High", tone: "orange" },
  normal: { label: "Normal", tone: "info" },
  low: { label: "Low", tone: "neutral" },
}

export const TASK_DUE_STATE_META: Record<TaskDueState, { label: string; tone: StatusTone }> = {
  overdue: { label: "Overdue", tone: "destructive" },
  today: { label: "Due today", tone: "warning" },
  upcoming: { label: "Upcoming", tone: "info" },
  completed: { label: "Completed", tone: "success" },
}

export const FOLLOW_UP_OUTCOME_META: Record<FollowUpOutcome, { label: string; tone: StatusTone }> =
  {
    awaiting_follow_up: { label: "Awaiting follow-up", tone: "warning" },
    further_viewing: { label: "Further viewing", tone: "info" },
    made_offer: { label: "Made offer", tone: "success" },
    under_consideration: { label: "Under consideration", tone: "violet" },
    consulting_partner: { label: "Consulting partner", tone: "teal" },
    shortlisted: { label: "Shortlisted", tone: "info" },
    requested_more_info: { label: "Requested more info", tone: "orange" },
    left_message: { label: "Left message", tone: "neutral" },
    not_interested: { label: "Not interested", tone: "destructive" },
    no_show: { label: "No show", tone: "destructive" },
    not_known: { label: "Not known", tone: "neutral" },
  }

export const FOLLOW_UP_OUTCOME_OPTIONS: readonly FollowUpOutcome[] = [
  "awaiting_follow_up",
  "further_viewing",
  "made_offer",
  "under_consideration",
  "consulting_partner",
  "shortlisted",
  "requested_more_info",
  "left_message",
  "not_interested",
  "no_show",
  "not_known",
] as const

export const EVENT_KIND_TONE: Record<EventKind, StatusTone> = {
  Viewing: "info",
  Valuation: "violet",
  Appointment: "teal",
}

const DATE_DISPLAY_FORMATTER = new Intl.DateTimeFormat("en-GB", {
  day: "2-digit",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
})

export function formatIsoDate(iso: string): string {
  const parsed = new Date(`${iso}T00:00:00Z`)
  if (Number.isNaN(parsed.getTime())) {
    return iso
  }
  return DATE_DISPLAY_FORMATTER.format(parsed)
}

export function addDaysToIso(iso: string, days: number): string {
  const parsed = new Date(`${iso}T00:00:00Z`)
  if (Number.isNaN(parsed.getTime())) {
    return iso
  }
  parsed.setUTCDate(parsed.getUTCDate() + days)
  return parsed.toISOString().slice(0, 10)
}

export function computeDueState(iso: string, isCompleted: boolean): TaskDueState {
  if (isCompleted) return "completed"
  if (iso < REFERENCE_TODAY_ISO) return "overdue"
  if (iso === REFERENCE_TODAY_ISO) return "today"
  return "upcoming"
}

export const INITIAL_TASKS: TaskItem[] = [
  {
    id: "tsk-01",
    reference: "TSK-301",
    subject: "Chase HMRC NRL1 certificate & enhanced AML docs",
    category: "document_chase",
    priority: "urgent",
    dueState: "overdue",
    dueDateIso: "2026-12-07",
    assignee: { name: "Priya Patel", initials: "PP" },
    branchId: "canary-wharf",
    branchName: "City Centre",
    linkedPropertyId: "prop-03",
    linkedRecordLabel: "Apt 412, Wardian East Tower (Kenji Takahashi)",
    description:
      "Obtain certified overseas address proof and HMRC non-resident landlord exemption letter before marketing launch.",
    completedAt: null,
  },
  {
    id: "tsk-02",
    reference: "TSK-302",
    subject: "Renew expiring EICR certificate before tenancy renewal",
    category: "compliance_renewal",
    priority: "urgent",
    dueState: "overdue",
    dueDateIso: "2026-12-08",
    assignee: { name: "Hannah Brooks", initials: "HB" },
    branchId: "canary-wharf",
    branchName: "City Centre",
    linkedPropertyId: "prop-10",
    linkedRecordLabel: "18B Pan Peninsula Square (Daniel & Mei Chen)",
    description:
      "Confirm access window with current tenant and instruct Crown Electrical Compliance under WO-8854.",
    completedAt: null,
  },
  {
    id: "tsk-03",
    reference: "TSK-303",
    subject: "Call James Whitfield for Coutts proof of funds",
    category: "offer_chase",
    priority: "high",
    dueState: "today",
    dueDateIso: "2026-12-09",
    assignee: { name: "Charlotte Davies", initials: "CD" },
    branchId: "mayfair",
    branchName: "Head Office",
    linkedPropertyId: "prop-01",
    linkedRecordLabel: "14 Mount Street, Mayfair (James Whitfield)",
    description:
      "Confirm funds verification before submitting formal offer to Alistair & Claire Pemberton.",
    completedAt: null,
  },
  {
    id: "tsk-04",
    reference: "TSK-304",
    subject: "Confirm CP12 boiler service access with tenant",
    category: "compliance_renewal",
    priority: "high",
    dueState: "today",
    dueDateIso: "2026-12-09",
    assignee: { name: "Hannah Brooks", initials: "HB" },
    branchId: "mayfair",
    branchName: "Head Office",
    linkedPropertyId: "prop-09",
    linkedRecordLabel: "Flat 9, 44 Grosvenor Hill (Amara Okafor)",
    description:
      "Thames Heating & Gas booked for 11 Dec morning slot; send written 24-hour entry notice.",
    completedAt: null,
  },
  {
    id: "tsk-05",
    reference: "TSK-305",
    subject: "Chase leasehold management pack from managing agent",
    category: "document_chase",
    priority: "normal",
    dueState: "today",
    dueDateIso: "2026-12-09",
    assignee: { name: "Oliver Bennett", initials: "OB" },
    branchId: "kensington",
    branchName: "West End",
    linkedPropertyId: "prop-02",
    linkedRecordLabel: "28 Kensington Park Road (Dr. Hannah Lindqvist)",
    description:
      "Farrer & Co awaiting LPE1 pack and last three years service charge accounts to issue draft contract.",
    completedAt: null,
  },
  {
    id: "tsk-06",
    reference: "TSK-306",
    subject: "Send AML identity link to Sonia Patel",
    category: "document_chase",
    priority: "normal",
    dueState: "upcoming",
    dueDateIso: "2026-12-11",
    assignee: { name: "Tom Harrison", initials: "TH" },
    branchId: "canary-wharf",
    branchName: "City Centre",
    linkedPropertyId: "prop-06",
    linkedRecordLabel: "35 Narrow Street, Limehouse (Sonia Patel)",
    description: "Resend biometric verification link and collect signed sole agency agreement.",
    completedAt: null,
  },
  {
    id: "tsk-07",
    reference: "TSK-307",
    subject: "Issue Section 13 rent review proposal to landlord",
    category: "tenancy_admin",
    priority: "normal",
    dueState: "upcoming",
    dueDateIso: "2026-12-14",
    assignee: { name: "Hannah Brooks", initials: "HB" },
    branchId: "kensington",
    branchName: "West End",
    linkedPropertyId: "prop-11",
    linkedRecordLabel: "62 Abingdon Road (Fiona McAllister)",
    description: "Prepare comparable rental evidence pack for January renewal discussion.",
    completedAt: null,
  },
  {
    id: "tsk-08",
    reference: "TSK-308",
    subject: "Return callback to Savills relocation desk",
    category: "callback",
    priority: "low",
    dueState: "upcoming",
    dueDateIso: "2026-12-15",
    assignee: { name: "Charlotte Davies", initials: "CD" },
    branchId: "mayfair",
    branchName: "Head Office",
    linkedPropertyId: null,
    linkedRecordLabel: "Corporate incoming pipeline (Q1 2027)",
    description: "Share off-market 3-bed Mayfair rental shortlist for incoming banking executive.",
    completedAt: null,
  },
  {
    id: "tsk-09",
    reference: "TSK-298",
    subject: "Register TDS deposit protection & issue prescribed info",
    category: "tenancy_admin",
    priority: "high",
    dueState: "completed",
    dueDateIso: "2026-12-06",
    assignee: { name: "Priya Patel", initials: "PP" },
    branchId: "canary-wharf",
    branchName: "City Centre",
    linkedPropertyId: "prop-12",
    linkedRecordLabel: "104 Westferry Road (Thames Residential Holdings)",
    description:
      "Deposit certificate and How to Rent booklet served within statutory 30-day window.",
    completedAt: "06 Dec 2026",
  },
  {
    id: "tsk-10",
    reference: "TSK-295",
    subject: "Confirm photography & floorplan sign-off with vendors",
    category: "general",
    priority: "normal",
    dueState: "completed",
    dueDateIso: "2026-12-05",
    assignee: { name: "Oliver Bennett", initials: "OB" },
    branchId: "kensington",
    branchName: "West End",
    linkedPropertyId: "prop-04",
    linkedRecordLabel: "7B Holland Park Mews (Marcus & Elena Rossi)",
    description: "Brochure proofs signed off and live feeds enabled across portals.",
    completedAt: "05 Dec 2026",
  },
]

export const INITIAL_FOLLOW_UPS: EventFollowUpItem[] = [
  {
    id: "fup-01",
    reference: "EVF-501",
    eventType: "Viewing",
    eventDateIso: "2026-12-08",
    followUpDueDateIso: "2026-12-09",
    applicantName: "James Whitfield",
    propertyId: "prop-01",
    propertyAddress: "14 Mount Street, Mayfair",
    negotiator: { name: "Charlotte Davies", initials: "CD" },
    branchId: "mayfair",
    branchName: "Head Office",
    outcome: "further_viewing",
    feedbackNotes:
      "Loved reception proportions and quiet rear aspect. Bringing interior designer Thursday.",
    updatedAt: "08 Dec 2026",
  },
  {
    id: "fup-02",
    reference: "EVF-502",
    eventType: "Viewing",
    eventDateIso: "2026-12-08",
    followUpDueDateIso: "2026-12-09",
    applicantName: "Victoria Hargreaves",
    propertyId: "prop-04",
    propertyAddress: "7B Holland Park Mews",
    negotiator: { name: "Oliver Bennett", initials: "OB" },
    branchId: "kensington",
    branchName: "West End",
    outcome: "awaiting_follow_up",
    feedbackNotes:
      "First viewing completed yesterday afternoon; call to gather feedback and check chain status.",
    updatedAt: "08 Dec 2026",
  },
  {
    id: "fup-03",
    reference: "EVF-503",
    eventType: "Valuation",
    eventDateIso: "2026-12-07",
    followUpDueDateIso: "2026-12-09",
    applicantName: "Sonia Patel",
    propertyId: "prop-06",
    propertyAddress: "35 Narrow Street, Limehouse",
    negotiator: { name: "Tom Harrison", initials: "TH" },
    branchId: "canary-wharf",
    branchName: "City Centre",
    outcome: "under_consideration",
    feedbackNotes:
      "Reviewing sole agency fee proposal of 1.5% + VAT against rival high-street quote.",
    updatedAt: "08 Dec 2026",
  },
  {
    id: "fup-04",
    reference: "EVF-504",
    eventType: "Viewing",
    eventDateIso: "2026-12-07",
    followUpDueDateIso: "2026-12-08",
    applicantName: "Dr. Ravi Subramanian",
    propertyId: "prop-02",
    propertyAddress: "28 Kensington Park Road",
    negotiator: { name: "Oliver Bennett", initials: "OB" },
    branchId: "kensington",
    branchName: "West End",
    outcome: "consulting_partner",
    feedbackNotes:
      "Positive on garden orientation; discussing school catchment with spouse before second visit.",
    updatedAt: "08 Dec 2026",
  },
  {
    id: "fup-05",
    reference: "EVF-505",
    eventType: "Viewing",
    eventDateIso: "2026-12-06",
    followUpDueDateIso: "2026-12-08",
    applicantName: "Lucas Meyer",
    propertyId: "prop-10",
    propertyAddress: "18B Pan Peninsula Square",
    negotiator: { name: "Priya Patel", initials: "PP" },
    branchId: "canary-wharf",
    branchName: "City Centre",
    outcome: "requested_more_info",
    feedbackNotes:
      "Requested confirmation on underground parking space allocation and concierge parcel policy.",
    updatedAt: "07 Dec 2026",
  },
  {
    id: "fup-06",
    reference: "EVF-506",
    eventType: "Appointment",
    eventDateIso: "2026-12-05",
    followUpDueDateIso: "2026-12-09",
    applicantName: "Helena & Peter Novak",
    propertyId: "prop-03",
    propertyAddress: "Apt 412, Wardian East Tower",
    negotiator: { name: "Priya Patel", initials: "PP" },
    branchId: "canary-wharf",
    branchName: "City Centre",
    outcome: "made_offer",
    feedbackNotes:
      "Submitted written offer at £715,000 subject to mortgage survey and EWS1 confirmation.",
    updatedAt: "06 Dec 2026",
  },
  {
    id: "fup-07",
    reference: "EVF-507",
    eventType: "Viewing",
    eventDateIso: "2026-12-05",
    followUpDueDateIso: "2026-12-07",
    applicantName: "Callum Fraser",
    propertyId: "prop-11",
    propertyAddress: "62 Abingdon Road",
    negotiator: { name: "Hannah Brooks", initials: "HB" },
    branchId: "kensington",
    branchName: "West End",
    outcome: "left_message",
    feedbackNotes: "Voicemail and follow-up email sent; requested pet clause clarification.",
    updatedAt: "07 Dec 2026",
  },
]
