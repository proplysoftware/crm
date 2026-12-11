import type { StatusTone } from "@proply/ui/components/status-dot"
import type { BranchId } from "./lettings-applicants"

export type MaintenanceUrgency = "emergency" | "urgent" | "routine"

export type MaintenanceCategory =
  | "Heating & Hot Water"
  | "Plumbing & Bathroom"
  | "Electrical & Lighting"
  | "Kitchen & Appliances"
  | "Doors, Windows & Locks"
  | "Roof & Exterior"
  | "Security & Alarms"

export type MaintenanceStatus =
  | "reported"
  | "triaged"
  | "awaiting_quote"
  | "awaiting_approval"
  | "instructed"
  | "scheduled"
  | "completed"
  | "closed"

export type InstructionType = "direct" | "quote"

export type TenantAccessArrangement = "tenant_present" | "office_keys" | "entry_notice"

export type CostAllocation = "landlord" | "tenant_recharge" | "agency"

export interface MaintenanceTimelineEntry {
  id: string
  text: string
  detail: string
  when: string
}

export interface MaintenanceIssueRecord {
  id: string
  reference: string
  title: string
  description: string
  urgency: MaintenanceUrgency
  category: MaintenanceCategory
  status: MaintenanceStatus
  propertyId: string
  propertyReference: string
  propertyAddress: string
  postcode: string
  branchId: BranchId
  branchName: string
  assignedUser: {
    name: string
    initials: string
  }
  tenantReporter: string
  landlordName: string
  landlordFloatPence: number
  quotedCostPence: number | null
  contractorName: string | null
  contractorTrade: string | null
  instructionType: InstructionType
  tenantAccess: TenantAccessArrangement
  slaTargetDate: string
  scheduledDate: string | null
  scheduledThisWeek: boolean
  invoiceRef: string | null
  costAllocation: CostAllocation
  reportedAt: string
  timeline: MaintenanceTimelineEntry[]
}

export const MAINTENANCE_CONFIG = {
  pencePerPound: 100,
  defaultLandlordFloatPence: 30000,
  referenceSeed: 5211,
  slaHoursEmergency: 24,
} as const

export const URGENCY_META: Record<
  MaintenanceUrgency,
  { label: string; slaLabel: string; tone: StatusTone }
> = {
  emergency: { label: "Emergency", slaLabel: "24h SLA", tone: "destructive" },
  urgent: { label: "Urgent", slaLabel: "3–5d SLA", tone: "warning" },
  routine: { label: "Routine", slaLabel: "14–28d SLA", tone: "info" },
}

export const MAINTENANCE_STATUS_META: Record<
  MaintenanceStatus,
  { label: string; tone: StatusTone }
> = {
  reported: { label: "Reported", tone: "warning" },
  triaged: { label: "Triaged", tone: "info" },
  awaiting_quote: { label: "Awaiting Quote", tone: "violet" },
  awaiting_approval: { label: "Awaiting Approval", tone: "orange" },
  instructed: { label: "Instructed", tone: "info" },
  scheduled: { label: "Scheduled", tone: "teal" },
  completed: { label: "Completed", tone: "success" },
  closed: { label: "Closed", tone: "neutral" },
}

export const MAINTENANCE_CATEGORIES: MaintenanceCategory[] = [
  "Heating & Hot Water",
  "Plumbing & Bathroom",
  "Electrical & Lighting",
  "Kitchen & Appliances",
  "Doors, Windows & Locks",
  "Roof & Exterior",
  "Security & Alarms",
]

export const TENANT_ACCESS_LABELS: Record<TenantAccessArrangement, string> = {
  tenant_present: "Tenant present",
  office_keys: "Office management keys",
  entry_notice: "24h statutory notice",
}

export const COST_ALLOCATION_LABELS: Record<CostAllocation, string> = {
  landlord: "Landlord account",
  tenant_recharge: "Tenant recharge",
  agency: "Agency absorbed",
}

export const INSTRUCTION_TYPE_LABELS: Record<InstructionType, string> = {
  direct: "Direct works order",
  quote: "Quote required first",
}

export function exceedsLandlordFloat(issue: MaintenanceIssueRecord): boolean {
  return issue.quotedCostPence !== null && issue.quotedCostPence > issue.landlordFloatPence
}

export const INITIAL_MAINTENANCE_ISSUES: MaintenanceIssueRecord[] = [
  {
    id: "mnt-01",
    reference: "WO-5201",
    title: "No heating or hot water — Vaillant boiler F28 lockout",
    description:
      "Boiler losing ignition repeatedly since 06:30. Reset cleared briefly then locked out with F28 fault code.",
    urgency: "emergency",
    category: "Heating & Hot Water",
    status: "scheduled",
    propertyId: "prop-09",
    propertyReference: "LET-2014",
    propertyAddress: "Flat 9, 44 Grosvenor Hill",
    postcode: "W1K 3QQ",
    branchId: "mayfair",
    branchName: "Head Office",
    assignedUser: { name: "Charlotte Davies", initials: "CD" },
    tenantReporter: "Marcus Lind",
    landlordName: "Grosvenor Estates Ltd",
    landlordFloatPence: 50000,
    quotedCostPence: 34000,
    contractorName: "Thames Valley Heating Ltd",
    contractorTrade: "Gas Safe Heating Engineer",
    instructionType: "direct",
    tenantAccess: "office_keys",
    slaTargetDate: "11 Dec 2026",
    scheduledDate: "10 Dec 2026, 14:00",
    scheduledThisWeek: true,
    invoiceRef: null,
    costAllocation: "landlord",
    reportedAt: "Today 07:15",
    timeline: [
      {
        id: "mt-101",
        text: "Emergency callout booked for 14:00 today",
        detail: "Thames Valley Heating Ltd (within £500 landlord float)",
        when: "2h ago",
      },
      {
        id: "mt-102",
        text: "Issue reported by resident via portal",
        detail: "Classified Emergency (24h statutory heating SLA)",
        when: "4h ago",
      },
    ],
  },
  {
    id: "mnt-02",
    reference: "WO-5202",
    title: "Mains water leak under en-suite basin affecting ceiling below",
    description:
      "Flexi hose joint weeping onto timber boxing; concierge isolated cold riser temporarily.",
    urgency: "emergency",
    category: "Plumbing & Bathroom",
    status: "instructed",
    propertyId: "prop-10",
    propertyReference: "LET-2019",
    propertyAddress: "18B Pan Peninsula Square",
    postcode: "E14 9HN",
    branchId: "canary-wharf",
    branchName: "City Centre",
    assignedUser: { name: "Priya Patel", initials: "PP" },
    tenantReporter: "Ananya Subramanian",
    landlordName: "Daniel & Mei Chen",
    landlordFloatPence: 30000,
    quotedCostPence: 26500,
    contractorName: "Canary Plumbing & Drainage",
    contractorTrade: "Emergency Plumber",
    instructionType: "direct",
    tenantAccess: "office_keys",
    slaTargetDate: "11 Dec 2026",
    scheduledDate: null,
    scheduledThisWeek: false,
    invoiceRef: null,
    costAllocation: "landlord",
    reportedAt: "Today 09:05",
    timeline: [
      {
        id: "mt-201",
        text: "Direct works order issued to Canary Plumbing & Drainage",
        detail: "Estimate £265 within £300 pre-approved float (Priya Patel)",
        when: "1h ago",
      },
    ],
  },
  {
    id: "mnt-03",
    reference: "WO-5203",
    title: "Consumer unit RCD tripping on kitchen ring circuit",
    description:
      "RCD trips whenever dishwasher and kettle run together. Needs circuit insulation test and RCBO upgrade.",
    urgency: "urgent",
    category: "Electrical & Lighting",
    status: "awaiting_approval",
    propertyId: "prop-12",
    propertyReference: "LET-2027",
    propertyAddress: "104 Westferry Road",
    postcode: "E14 8QB",
    branchId: "canary-wharf",
    branchName: "City Centre",
    assignedUser: { name: "Tom Harrison", initials: "TH" },
    tenantReporter: "Chloe Barker",
    landlordName: "Thames Residential Holdings",
    landlordFloatPence: 35000,
    quotedCostPence: 78500,
    contractorName: "East London NICEIC Electrical",
    contractorTrade: "NICEIC Electrician",
    instructionType: "quote",
    tenantAccess: "entry_notice",
    slaTargetDate: "14 Dec 2026",
    scheduledDate: null,
    scheduledThisWeek: false,
    invoiceRef: null,
    costAllocation: "landlord",
    reportedAt: "08 Dec 2026",
    timeline: [
      {
        id: "mt-301",
        text: "Quote £785 sent for landlord approval",
        detail: "Exceeds £350 pre-approved float by £435 (Tom Harrison)",
        when: "Yesterday",
      },
      {
        id: "mt-302",
        text: "Diagnostic visit completed by East London NICEIC Electrical",
        detail: "Recommended split-load RCBO board remedial",
        when: "2d ago",
      },
    ],
  },
  {
    id: "mnt-04",
    reference: "WO-5204",
    title: "Integrated Miele oven fan motor seized",
    description:
      "Main oven fails to heat on fan setting; grill still functional. Appliance is 7 years old.",
    urgency: "urgent",
    category: "Kitchen & Appliances",
    status: "awaiting_approval",
    propertyId: "prop-11",
    propertyReference: "LET-2023",
    propertyAddress: "62 Abingdon Road",
    postcode: "W8 6AP",
    branchId: "kensington",
    branchName: "West End",
    assignedUser: { name: "Oliver Bennett", initials: "OB" },
    tenantReporter: "Fiona McAllister (Pre-check-in)",
    landlordName: "Fiona McAllister",
    landlordFloatPence: 40000,
    quotedCostPence: 62000,
    contractorName: "Kensington Appliance Care",
    contractorTrade: "Domestic Appliance Engineer",
    instructionType: "quote",
    tenantAccess: "office_keys",
    slaTargetDate: "15 Dec 2026",
    scheduledDate: null,
    scheduledThisWeek: false,
    invoiceRef: null,
    costAllocation: "landlord",
    reportedAt: "07 Dec 2026",
    timeline: [
      {
        id: "mt-401",
        text: "Quote £620 exceeds £400 float — landlord emailed",
        detail: "Option to replace element/fan (£620) or fit new unit",
        when: "Yesterday",
      },
    ],
  },
  {
    id: "mnt-05",
    reference: "WO-5205",
    title: "Rear patio French door multi-point lock sticking",
    description:
      "Handle requires heavy lift to engage deadbolt; alignment dropped slightly on lower hinge.",
    urgency: "urgent",
    category: "Doors, Windows & Locks",
    status: "scheduled",
    propertyId: "prop-11",
    propertyReference: "MAN-124",
    propertyAddress: "14B Earl's Court Square",
    postcode: "SW5 9DP",
    branchId: "kensington",
    branchName: "West End",
    assignedUser: { name: "Hannah Brooks", initials: "HB" },
    tenantReporter: "Owen Griffiths",
    landlordName: "Kensington Residential LLP",
    landlordFloatPence: 30000,
    quotedCostPence: 19500,
    contractorName: "West London Lock & Glaze",
    contractorTrade: "MLA Locksmith",
    instructionType: "direct",
    tenantAccess: "tenant_present",
    slaTargetDate: "13 Dec 2026",
    scheduledDate: "12 Dec 2026, 10:30",
    scheduledThisWeek: true,
    invoiceRef: null,
    costAllocation: "landlord",
    reportedAt: "06 Dec 2026",
    timeline: [
      {
        id: "mt-501",
        text: "Appointment confirmed with tenant for 12 Dec 10:30",
        detail: "West London Lock & Glaze (Hannah Brooks)",
        when: "2d ago",
      },
    ],
  },
  {
    id: "mnt-06",
    reference: "WO-5206",
    title: "Flashing lifted along rear parapet gutter causing damp patch",
    description:
      "Small water stain noted in top-floor hallway after heavy rain. Requires roof ladder inspection.",
    urgency: "routine",
    category: "Roof & Exterior",
    status: "awaiting_quote",
    propertyId: "prop-09",
    propertyReference: "MAN-118",
    propertyAddress: "Flat 3, 21 Mount Row, Mayfair",
    postcode: "W1K 3RN",
    branchId: "mayfair",
    branchName: "Head Office",
    assignedUser: { name: "Charlotte Davies", initials: "CD" },
    tenantReporter: "Sebastian Ward",
    landlordName: "Mayfair Heritage Trust",
    landlordFloatPence: 50000,
    quotedCostPence: null,
    contractorName: "Belgravia Roofing & Leadwork",
    contractorTrade: "Roofing Contractor",
    instructionType: "quote",
    tenantAccess: "entry_notice",
    slaTargetDate: "24 Dec 2026",
    scheduledDate: null,
    scheduledThisWeek: false,
    invoiceRef: null,
    costAllocation: "landlord",
    reportedAt: "05 Dec 2026",
    timeline: [
      {
        id: "mt-601",
        text: "Quote requested from Belgravia Roofing & Leadwork",
        detail: "Photos shared; site inspection pencilled for 14 Dec",
        when: "3d ago",
      },
    ],
  },
  {
    id: "mnt-07",
    reference: "WO-5207",
    title: "Intercom handset buzzer intermittent on communal entry",
    description: "Voice audio works but door release button fails intermittently for visitors.",
    urgency: "routine",
    category: "Security & Alarms",
    status: "reported",
    propertyId: "prop-12",
    propertyReference: "MAN-131",
    propertyAddress: "Apt 904, Landmark Pinnacle",
    postcode: "E14 9GB",
    branchId: "canary-wharf",
    branchName: "City Centre",
    assignedUser: { name: "Priya Patel", initials: "PP" },
    tenantReporter: "Wei-Lin Zhou",
    landlordName: "Docklands Capital Partners",
    landlordFloatPence: 25000,
    quotedCostPence: null,
    contractorName: null,
    contractorTrade: null,
    instructionType: "quote",
    tenantAccess: "tenant_present",
    slaTargetDate: "28 Dec 2026",
    scheduledDate: null,
    scheduledThisWeek: false,
    invoiceRef: null,
    costAllocation: "landlord",
    reportedAt: "Today 08:40",
    timeline: [
      {
        id: "mt-701",
        text: "New issue submitted by tenant",
        detail: "Check whether handset or block managing agent riser fault",
        when: "3h ago",
      },
    ],
  },
  {
    id: "mnt-08",
    reference: "WO-5208",
    title: "Broken glass shelf inside fridge-freezer door",
    description:
      "Tenant reported cracked lower bottle shelf during cleaning and requested replacement part.",
    urgency: "routine",
    category: "Kitchen & Appliances",
    status: "triaged",
    propertyId: "prop-10",
    propertyReference: "LET-2019",
    propertyAddress: "18B Pan Peninsula Square",
    postcode: "E14 9HN",
    branchId: "canary-wharf",
    branchName: "City Centre",
    assignedUser: { name: "Tom Harrison", initials: "TH" },
    tenantReporter: "Ananya Subramanian",
    landlordName: "Daniel & Mei Chen",
    landlordFloatPence: 30000,
    quotedCostPence: 8500,
    contractorName: "Canary Appliance Parts",
    contractorTrade: "Appliance Supplier",
    instructionType: "direct",
    tenantAccess: "tenant_present",
    slaTargetDate: "26 Dec 2026",
    scheduledDate: null,
    scheduledThisWeek: false,
    invoiceRef: null,
    costAllocation: "tenant_recharge",
    reportedAt: "Yesterday",
    timeline: [
      {
        id: "mt-801",
        text: "Triaged as tenant recharge (£85 OEM shelf)",
        detail: "Tenant confirmed accidental damage, awaiting order confirmation",
        when: "Yesterday",
      },
    ],
  },
  {
    id: "mnt-09",
    reference: "WO-5194",
    title: "Bathroom extractor fan noisy bearing replacement",
    description: "Replaced humidistat extractor fan in main bathroom and tested overrun timer.",
    urgency: "routine",
    category: "Electrical & Lighting",
    status: "completed",
    propertyId: "prop-09",
    propertyReference: "MAN-142",
    propertyAddress: "Flat 5, 17 Carlos Place",
    postcode: "W1K 2AP",
    branchId: "mayfair",
    branchName: "Head Office",
    assignedUser: { name: "Hannah Brooks", initials: "HB" },
    tenantReporter: "Camille Beauregard",
    landlordName: "Lady Margaret Ashworth",
    landlordFloatPence: 40000,
    quotedCostPence: 21000,
    contractorName: "Mayfair Electrical Services",
    contractorTrade: "NICEIC Electrician",
    instructionType: "direct",
    tenantAccess: "office_keys",
    slaTargetDate: "09 Dec 2026",
    scheduledDate: "08 Dec 2026, 11:00",
    scheduledThisWeek: false,
    invoiceRef: "INV-MES-4418",
    costAllocation: "landlord",
    reportedAt: "29 Nov 2026",
    timeline: [
      {
        id: "mt-901",
        text: "Works completed & invoice INV-MES-4418 uploaded (£210)",
        detail: "Deduction queued on next landlord statement",
        when: "2d ago",
      },
    ],
  },
  {
    id: "mnt-10",
    reference: "WO-5182",
    title: "Annual thermostatic radiator valve bleed & balancing",
    description: "Balanced all 6 radiators and replaced faulty TRV head in guest bedroom.",
    urgency: "routine",
    category: "Heating & Hot Water",
    status: "closed",
    propertyId: "prop-11",
    propertyReference: "LET-2023",
    propertyAddress: "62 Abingdon Road",
    postcode: "W8 6AP",
    branchId: "kensington",
    branchName: "West End",
    assignedUser: { name: "Oliver Bennett", initials: "OB" },
    tenantReporter: "Oliver Bennett (Inspection)",
    landlordName: "Fiona McAllister",
    landlordFloatPence: 40000,
    quotedCostPence: 16500,
    contractorName: "Thames Valley Heating Ltd",
    contractorTrade: "Gas Safe Heating Engineer",
    instructionType: "direct",
    tenantAccess: "office_keys",
    slaTargetDate: "02 Dec 2026",
    scheduledDate: "01 Dec 2026, 09:30",
    scheduledThisWeek: false,
    invoiceRef: "INV-TVH-8821",
    costAllocation: "landlord",
    reportedAt: "20 Nov 2026",
    timeline: [
      {
        id: "mt-1001",
        text: "Invoice settled from landlord client account & closed",
        detail: "INV-TVH-8821 (£165 paid)",
        when: "6d ago",
      },
    ],
  },
]
