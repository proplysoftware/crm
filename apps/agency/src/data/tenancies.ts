import type { StatusTone } from "@proply/ui/components/status-dot"
import type { BranchId } from "./lettings-applicants"

export type TenancyStatus = "open" | "active" | "renewing" | "notice_served" | "terminated"

export type TenancyTenure = "AST" | "Assured Periodic" | "Company Let" | "HMO"

export type ServiceLevel = "Fully Managed" | "Rent Collection" | "Let Only"

export type DepositScheme = "DPS" | "MyDeposits" | "TDS"

export type MoveInChecklistKey =
  | "referencing"
  | "ast_signed"
  | "deposit_protected"
  | "compliance_pack"
  | "checkin_inventory"
  | "keys_handed_over"

export interface MoveInChecklistItem {
  key: MoveInChecklistKey
  label: string
  completed: boolean
}

export interface TenancyTimelineEntry {
  id: string
  text: string
  detail: string
  when: string
}

export interface TenancyRecord {
  id: string
  reference: string
  status: TenancyStatus
  tenure: TenancyTenure
  serviceLevel: ServiceLevel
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
  leadTenant: string
  coTenants: string[]
  guarantor: string | null
  landlordName: string
  rentPence: number
  depositPence: number
  depositScheme: DepositScheme
  depositSchemeRef: string
  prescribedInfoServedDate: string | null
  startDate: string
  fixedTermMonths: number
  endDate: string
  breakClauseDate: string | null
  daysToExpiry: number | null
  managementFeePercent: number
  tenantBalancePence: number
  checklist: MoveInChecklistItem[]
  timeline: TenancyTimelineEntry[]
}

export const TENANCY_CONFIG = {
  monthsPerYear: 12,
  weeksPerYear: 52,
  ukDepositCapWeeks: 5,
  renewalWarningDays: 60,
  pencePerPound: 100,
  defaultTermMonths: 12,
  defaultManagementFeePercent: 12,
  referenceSeed: 3110,
} as const

export const TENANCY_STATUS_META: Record<TenancyStatus, { label: string; tone: StatusTone }> = {
  open: { label: "Pre-move-in", tone: "info" },
  active: { label: "Active", tone: "success" },
  renewing: { label: "Renewing", tone: "violet" },
  notice_served: { label: "Notice Served", tone: "warning" },
  terminated: { label: "Terminated", tone: "neutral" },
}

export const SERVICE_LEVEL_OPTIONS: ServiceLevel[] = [
  "Fully Managed",
  "Rent Collection",
  "Let Only",
]

export const TENANCY_TENURE_OPTIONS: TenancyTenure[] = [
  "AST",
  "Assured Periodic",
  "Company Let",
  "HMO",
]

export const DEPOSIT_SCHEME_OPTIONS: DepositScheme[] = ["DPS", "MyDeposits", "TDS"]

export const DEFAULT_CHECKLIST_ITEMS: { key: MoveInChecklistKey; label: string }[] = [
  { key: "referencing", label: "Referencing & Right to Rent verified" },
  { key: "ast_signed", label: "Tenancy agreement executed by all parties" },
  { key: "deposit_protected", label: "Security deposit protected & Prescribed Info served" },
  { key: "compliance_pack", label: "EPC, CP12, EICR & How to Rent guide served" },
  { key: "checkin_inventory", label: "Independent check-in inventory completed" },
  { key: "keys_handed_over", label: "Keys & fobs signed over to tenant" },
]

export function calculateFiveWeekDepositCapPence(monthlyRentPence: number): number {
  return Math.round(
    ((monthlyRentPence * TENANCY_CONFIG.monthsPerYear) / TENANCY_CONFIG.weeksPerYear) *
      TENANCY_CONFIG.ukDepositCapWeeks,
  )
}

function makeChecklist(completedKeys: MoveInChecklistKey[]): MoveInChecklistItem[] {
  return DEFAULT_CHECKLIST_ITEMS.map((item) => ({
    key: item.key,
    label: item.label,
    completed: completedKeys.includes(item.key),
  }))
}

const ALL_CHECKLIST_KEYS: MoveInChecklistKey[] = [
  "referencing",
  "ast_signed",
  "deposit_protected",
  "compliance_pack",
  "checkin_inventory",
  "keys_handed_over",
]

export const INITIAL_TENANCIES: TenancyRecord[] = [
  {
    id: "ten-01",
    reference: "TEN-3101",
    status: "open",
    tenure: "AST",
    serviceLevel: "Fully Managed",
    propertyId: "prop-11",
    propertyReference: "LET-2023",
    propertyAddress: "62 Abingdon Road",
    postcode: "W8 6AP",
    branchId: "kensington",
    branchName: "West End",
    assignedUser: { name: "Oliver Bennett", initials: "OB" },
    leadTenant: "James Whitaker",
    coTenants: ["Sophie Whitaker"],
    guarantor: null,
    landlordName: "Fiona McAllister",
    rentPence: 580000,
    depositPence: 669200,
    depositScheme: "TDS",
    depositSchemeRef: "TDS-EW-884120",
    prescribedInfoServedDate: "08 Dec 2026",
    startDate: "01 Jan 2027",
    fixedTermMonths: 12,
    endDate: "31 Dec 2027",
    breakClauseDate: "01 Jul 2027",
    daysToExpiry: 386,
    managementFeePercent: 12,
    tenantBalancePence: 0,
    checklist: makeChecklist(["referencing", "ast_signed", "deposit_protected", "compliance_pack"]),
    timeline: [
      {
        id: "tt-101",
        text: "Deposit protected with TDS & Prescribed Information emailed",
        detail: "£6,692 protected under TDS-EW-884120 by Oliver Bennett",
        when: "2d ago",
      },
      {
        id: "tt-102",
        text: "12-month AST countersigned by landlord",
        detail: "Includes pet addendum and 6-month mutual break clause",
        when: "4d ago",
      },
    ],
  },
  {
    id: "ten-02",
    reference: "TEN-3102",
    status: "open",
    tenure: "HMO",
    serviceLevel: "Fully Managed",
    propertyId: "prop-12",
    propertyReference: "LET-2027",
    propertyAddress: "104 Westferry Road",
    postcode: "E14 8QB",
    branchId: "canary-wharf",
    branchName: "City Centre",
    assignedUser: { name: "Tom Harrison", initials: "TH" },
    leadTenant: "Chloe Barker",
    coTenants: ["Liam Patel", "Freya Jensen", "Samir Haddad"],
    guarantor: "Richard Barker (UK Homeowner)",
    landlordName: "Thames Residential Holdings",
    rentPence: 440000,
    depositPence: 507600,
    depositScheme: "DPS",
    depositSchemeRef: "DPS-90144281",
    prescribedInfoServedDate: null,
    startDate: "22 Dec 2026",
    fixedTermMonths: 12,
    endDate: "21 Dec 2027",
    breakClauseDate: null,
    daysToExpiry: 376,
    managementFeePercent: 14,
    tenantBalancePence: 0,
    checklist: makeChecklist(["referencing", "ast_signed"]),
    timeline: [
      {
        id: "tt-201",
        text: "Joint & several HMO AST signed by all 4 sharers",
        detail: "Awaiting cleared deposit balance before serving PI",
        when: "Yesterday",
      },
    ],
  },
  {
    id: "ten-03",
    reference: "TEN-3089",
    status: "active",
    tenure: "Company Let",
    serviceLevel: "Fully Managed",
    propertyId: "prop-09",
    propertyReference: "LET-2014",
    propertyAddress: "Flat 9, 44 Grosvenor Hill",
    postcode: "W1K 3QQ",
    branchId: "mayfair",
    branchName: "Head Office",
    assignedUser: { name: "Charlotte Davies", initials: "CD" },
    leadTenant: "Kestrel Advisory Partners LLP",
    coTenants: ["Marcus Lind (Permitted Occupier)"],
    guarantor: null,
    landlordName: "Grosvenor Estates Ltd",
    rentPence: 465000,
    depositPence: 536500,
    depositScheme: "MyDeposits",
    depositSchemeRef: "MYD-4410293",
    prescribedInfoServedDate: "14 Jun 2026",
    startDate: "15 Jun 2026",
    fixedTermMonths: 12,
    endDate: "14 Jun 2027",
    breakClauseDate: "15 Dec 2026",
    daysToExpiry: 186,
    managementFeePercent: 12,
    tenantBalancePence: 0,
    checklist: makeChecklist(ALL_CHECKLIST_KEYS),
    timeline: [
      {
        id: "tt-301",
        text: "December standing order cleared in full",
        detail: "£4,650 received on due date (Client Account)",
        when: "5d ago",
      },
    ],
  },
  {
    id: "ten-04",
    reference: "TEN-3074",
    status: "renewing",
    tenure: "AST",
    serviceLevel: "Fully Managed",
    propertyId: "prop-10",
    propertyReference: "LET-2019",
    propertyAddress: "18B Pan Peninsula Square",
    postcode: "E14 9HN",
    branchId: "canary-wharf",
    branchName: "City Centre",
    assignedUser: { name: "Priya Patel", initials: "PP" },
    leadTenant: "Ananya Subramanian",
    coTenants: [],
    guarantor: null,
    landlordName: "Daniel & Mei Chen",
    rentPence: 215000,
    depositPence: 248000,
    depositScheme: "DPS",
    depositSchemeRef: "DPS-77219044",
    prescribedInfoServedDate: "28 Jan 2026",
    startDate: "01 Feb 2026",
    fixedTermMonths: 12,
    endDate: "31 Jan 2027",
    breakClauseDate: null,
    daysToExpiry: 52,
    managementFeePercent: 10,
    tenantBalancePence: 0,
    checklist: makeChecklist(ALL_CHECKLIST_KEYS),
    timeline: [
      {
        id: "tt-401",
        text: "Renewal proposal issued at £2,250 pcm (+4.6%)",
        detail: "Landlord approved 12-month renewal, awaiting tenant sign-off",
        when: "2d ago",
      },
    ],
  },
  {
    id: "ten-05",
    reference: "TEN-3061",
    status: "active",
    tenure: "AST",
    serviceLevel: "Rent Collection",
    propertyId: "prop-09",
    propertyReference: "MAN-118",
    propertyAddress: "Flat 3, 21 Mount Row, Mayfair",
    postcode: "W1K 3RN",
    branchId: "mayfair",
    branchName: "Head Office",
    assignedUser: { name: "Charlotte Davies", initials: "CD" },
    leadTenant: "Sebastian Ward",
    coTenants: ["Isabelle Laurent"],
    guarantor: null,
    landlordName: "Mayfair Heritage Trust",
    rentPence: 395000,
    depositPence: 455700,
    depositScheme: "TDS",
    depositSchemeRef: "TDS-EW-761209",
    prescribedInfoServedDate: "01 Mar 2026",
    startDate: "01 Mar 2026",
    fixedTermMonths: 12,
    endDate: "28 Feb 2027",
    breakClauseDate: "01 Sep 2026",
    daysToExpiry: 80,
    managementFeePercent: 8,
    tenantBalancePence: 197500,
    checklist: makeChecklist(ALL_CHECKLIST_KEYS),
    timeline: [
      {
        id: "tt-501",
        text: "Arrears chase #2 sent (10 days overdue)",
        detail: "Part-payment of £1,975 received; £1,975 outstanding",
        when: "Yesterday",
      },
    ],
  },
  {
    id: "ten-06",
    reference: "TEN-3052",
    status: "notice_served",
    tenure: "Assured Periodic",
    serviceLevel: "Fully Managed",
    propertyId: "prop-11",
    propertyReference: "MAN-124",
    propertyAddress: "14B Earl's Court Square",
    postcode: "SW5 9DP",
    branchId: "kensington",
    branchName: "West End",
    assignedUser: { name: "Hannah Brooks", initials: "HB" },
    leadTenant: "Owen Griffiths",
    coTenants: ["Claire Griffiths"],
    guarantor: null,
    landlordName: "Kensington Residential LLP",
    rentPence: 340000,
    depositPence: 392300,
    depositScheme: "MyDeposits",
    depositSchemeRef: "MYD-3920188",
    prescribedInfoServedDate: "15 Jan 2025",
    startDate: "15 Jan 2025",
    fixedTermMonths: 12,
    endDate: "14 Jan 2027",
    breakClauseDate: null,
    daysToExpiry: 35,
    managementFeePercent: 12,
    tenantBalancePence: 85000,
    checklist: makeChecklist(ALL_CHECKLIST_KEYS),
    timeline: [
      {
        id: "tt-601",
        text: "Tenant 1-month notice accepted for 14 Jan 2027",
        detail: "Check-out clerk booked, £850 pro-rata arrears still open",
        when: "3d ago",
      },
    ],
  },
  {
    id: "ten-07",
    reference: "TEN-3048",
    status: "renewing",
    tenure: "AST",
    serviceLevel: "Fully Managed",
    propertyId: "prop-12",
    propertyReference: "MAN-131",
    propertyAddress: "Apt 904, Landmark Pinnacle",
    postcode: "E14 9GB",
    branchId: "canary-wharf",
    branchName: "City Centre",
    assignedUser: { name: "Priya Patel", initials: "PP" },
    leadTenant: "Wei-Lin Zhou",
    coTenants: [],
    guarantor: null,
    landlordName: "Docklands Capital Partners",
    rentPence: 285000,
    depositPence: 328800,
    depositScheme: "DPS",
    depositSchemeRef: "DPS-66518022",
    prescribedInfoServedDate: "18 Jan 2026",
    startDate: "20 Jan 2026",
    fixedTermMonths: 12,
    endDate: "19 Jan 2027",
    breakClauseDate: null,
    daysToExpiry: 40,
    managementFeePercent: 11,
    tenantBalancePence: 0,
    checklist: makeChecklist(ALL_CHECKLIST_KEYS),
    timeline: [
      {
        id: "tt-701",
        text: "Renewal addendum drafted for 12-month fixed term",
        detail: "Tenant accepted £2,950 pcm renewal rate (Priya Patel)",
        when: "Today",
      },
    ],
  },
  {
    id: "ten-08",
    reference: "TEN-3039",
    status: "active",
    tenure: "AST",
    serviceLevel: "Let Only",
    propertyId: "prop-09",
    propertyReference: "MAN-142",
    propertyAddress: "Flat 5, 17 Carlos Place",
    postcode: "W1K 2AP",
    branchId: "mayfair",
    branchName: "Head Office",
    assignedUser: { name: "Hannah Brooks", initials: "HB" },
    leadTenant: "Camille Beauregard",
    coTenants: [],
    guarantor: null,
    landlordName: "Lady Margaret Ashworth",
    rentPence: 510000,
    depositPence: 588400,
    depositScheme: "TDS",
    depositSchemeRef: "TDS-EW-710945",
    prescribedInfoServedDate: "01 Apr 2026",
    startDate: "01 Apr 2026",
    fixedTermMonths: 24,
    endDate: "31 Mar 2028",
    breakClauseDate: "01 Apr 2027",
    daysToExpiry: 477,
    managementFeePercent: 0,
    tenantBalancePence: 0,
    checklist: makeChecklist(ALL_CHECKLIST_KEYS),
    timeline: [
      {
        id: "tt-801",
        text: "Let Only handover completed to landlord",
        detail: "Landlord collects rent directly; annual fee settled",
        when: "02 Apr",
      },
    ],
  },
  {
    id: "ten-09",
    reference: "TEN-2998",
    status: "terminated",
    tenure: "AST",
    serviceLevel: "Fully Managed",
    propertyId: "prop-10",
    propertyReference: "LET-2019",
    propertyAddress: "18B Pan Peninsula Square",
    postcode: "E14 9HN",
    branchId: "canary-wharf",
    branchName: "City Centre",
    assignedUser: { name: "Tom Harrison", initials: "TH" },
    leadTenant: "David Kowalski",
    coTenants: [],
    guarantor: null,
    landlordName: "Daniel & Mei Chen",
    rentPence: 205000,
    depositPence: 236500,
    depositScheme: "DPS",
    depositSchemeRef: "DPS-54019910",
    prescribedInfoServedDate: "01 Dec 2025",
    startDate: "01 Dec 2025",
    fixedTermMonths: 12,
    endDate: "30 Nov 2026",
    breakClauseDate: null,
    daysToExpiry: null,
    managementFeePercent: 10,
    tenantBalancePence: 0,
    checklist: makeChecklist(ALL_CHECKLIST_KEYS),
    timeline: [
      {
        id: "tt-901",
        text: "Tenancy terminated & full deposit released",
        detail: "Ledger balance £0, check-out clean confirmed",
        when: "01 Dec",
      },
    ],
  },
]
