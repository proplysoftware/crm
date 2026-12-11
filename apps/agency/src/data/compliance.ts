import type { StatusTone } from "@proply/ui/components/status-dot"
import type { BranchId } from "./lettings-applicants"

export type ComplianceCertificateType =
  | "gas_safety"
  | "eicr"
  | "epc"
  | "deposit_protection"
  | "right_to_rent"
  | "smoke_co"
  | "hmo_licence"
  | "landlord_insurance"

export type ComplianceStatus =
  | "expired"
  | "remedial_required"
  | "expiring_soon"
  | "valid"
  | "missing"

export interface ComplianceTimelineEntry {
  id: string
  text: string
  detail: string
  when: string
}

export interface ComplianceRecord {
  id: string
  certificateType: ComplianceCertificateType
  status: ComplianceStatus
  propertyId: string
  propertyReference: string
  propertyAddress: string
  postcode: string
  branchId: BranchId
  branchName: string
  landlordOrTenant: string
  certificateRef: string | null
  assessorName: string | null
  lastCheckDate: string | null
  expiryDate: string | null
  daysRemaining: number | null
  servedToTenantDate: string | null
  notes: string
  timeline: ComplianceTimelineEntry[]
}

export const COMPLIANCE_CONFIG = {
  expiringSoonDays: 30,
  standardAnnualDays: 365,
  eicrRenewalDays: 1825,
  epcRenewalDays: 3650,
  percentMultiplier: 100,
  missingSortDays: 9999,
} as const

export const CERTIFICATE_TYPE_META: Record<
  ComplianceCertificateType,
  { label: string; shortLabel: string; renewalPeriodLabel: string; renewalDays: number }
> = {
  gas_safety: {
    label: "Gas Safety (CP12)",
    shortLabel: "CP12",
    renewalPeriodLabel: "12 months",
    renewalDays: COMPLIANCE_CONFIG.standardAnnualDays,
  },
  eicr: {
    label: "Electrical EICR",
    shortLabel: "EICR",
    renewalPeriodLabel: "5 years",
    renewalDays: COMPLIANCE_CONFIG.eicrRenewalDays,
  },
  epc: {
    label: "EPC",
    shortLabel: "EPC",
    renewalPeriodLabel: "10 years",
    renewalDays: COMPLIANCE_CONFIG.epcRenewalDays,
  },
  deposit_protection: {
    label: "Deposit Protection & PI",
    shortLabel: "Deposit & PI",
    renewalPeriodLabel: "Per tenancy",
    renewalDays: COMPLIANCE_CONFIG.standardAnnualDays,
  },
  right_to_rent: {
    label: "Right to Rent",
    shortLabel: "Right to Rent",
    renewalPeriodLabel: "Per visa / tenancy",
    renewalDays: COMPLIANCE_CONFIG.standardAnnualDays,
  },
  smoke_co: {
    label: "Smoke & CO Alarms",
    shortLabel: "Smoke & CO",
    renewalPeriodLabel: "12 months",
    renewalDays: COMPLIANCE_CONFIG.standardAnnualDays,
  },
  hmo_licence: {
    label: "HMO / Selective Licence",
    shortLabel: "HMO Licence",
    renewalPeriodLabel: "5 years",
    renewalDays: COMPLIANCE_CONFIG.eicrRenewalDays,
  },
  landlord_insurance: {
    label: "Landlord Insurance",
    shortLabel: "Insurance",
    renewalPeriodLabel: "12 months",
    renewalDays: COMPLIANCE_CONFIG.standardAnnualDays,
  },
}

export const COMPLIANCE_STATUS_META: Record<
  ComplianceStatus,
  { label: string; tone: StatusTone; priority: number }
> = {
  expired: { label: "Expired", tone: "destructive", priority: 0 },
  remedial_required: { label: "Remedial Required", tone: "orange", priority: 1 },
  missing: { label: "Missing", tone: "destructive", priority: 2 },
  expiring_soon: { label: "Expiring Soon", tone: "warning", priority: 3 },
  valid: { label: "Valid", tone: "success", priority: 4 },
}

export const ALL_CERTIFICATE_TYPES: ComplianceCertificateType[] = [
  "gas_safety",
  "eicr",
  "epc",
  "deposit_protection",
  "right_to_rent",
  "smoke_co",
  "hmo_licence",
  "landlord_insurance",
]

export function compareComplianceUrgency(a: ComplianceRecord, b: ComplianceRecord): number {
  const priorityDiff =
    COMPLIANCE_STATUS_META[a.status].priority - COMPLIANCE_STATUS_META[b.status].priority
  if (priorityDiff !== 0) {
    return priorityDiff
  }
  const daysA = a.daysRemaining ?? COMPLIANCE_CONFIG.missingSortDays
  const daysB = b.daysRemaining ?? COMPLIANCE_CONFIG.missingSortDays
  return daysA - daysB
}

export function sortComplianceByUrgency(items: readonly ComplianceRecord[]): ComplianceRecord[] {
  const sorted: ComplianceRecord[] = []
  for (const item of items) {
    let insertAt = sorted.length
    for (let index = 0; index < sorted.length; index += 1) {
      const existing = sorted[index]
      if (existing && compareComplianceUrgency(item, existing) < 0) {
        insertAt = index
        break
      }
    }
    sorted.splice(insertAt, 0, item)
  }
  return sorted
}

export function formatDaysRemaining(record: ComplianceRecord): string {
  if (record.status === "missing" || record.daysRemaining === null) {
    return "Not on file"
  }
  if (record.daysRemaining < 0) {
    const overdue = Math.abs(record.daysRemaining)
    return `${overdue}d overdue`
  }
  if (record.daysRemaining === 0) {
    return "Due today"
  }
  return `${record.daysRemaining}d left`
}

export const INITIAL_COMPLIANCE_RECORDS: ComplianceRecord[] = [
  {
    id: "cmp-01",
    certificateType: "gas_safety",
    status: "expired",
    propertyId: "prop-09",
    propertyReference: "LET-2014",
    propertyAddress: "Flat 9, 44 Grosvenor Hill",
    postcode: "W1K 3QQ",
    branchId: "mayfair",
    branchName: "Head Office",
    landlordOrTenant: "Grosvenor Estates Ltd",
    certificateRef: "CP12-GS-584921",
    assessorName: "Thames Valley Heating (Gas Safe #612489)",
    lastCheckDate: "04 Dec 2025",
    expiryDate: "04 Dec 2026",
    daysRemaining: -6,
    servedToTenantDate: "05 Dec 2025",
    notes: "Renewal inspection scheduled alongside boiler F28 visit today.",
    timeline: [
      {
        id: "ct-101",
        text: "CP12 overdue alert raised (6 days past expiry)",
        detail: "Gas Safe engineer booked for 10 Dec 2026 by Charlotte Davies",
        when: "Today",
      },
    ],
  },
  {
    id: "cmp-02",
    certificateType: "eicr",
    status: "remedial_required",
    propertyId: "prop-12",
    propertyReference: "LET-2027",
    propertyAddress: "104 Westferry Road",
    postcode: "E14 8QB",
    branchId: "canary-wharf",
    branchName: "City Centre",
    landlordOrTenant: "Thames Residential Holdings",
    certificateRef: "EICR-NIC-904118",
    assessorName: "East London Electrical (NICEIC #608914)",
    lastCheckDate: "02 Dec 2026",
    expiryDate: "30 Dec 2026",
    daysRemaining: 20,
    servedToTenantDate: "03 Dec 2026",
    notes: "C2 observation on kitchen ring RCD protection. 28-day statutory remedial deadline.",
    timeline: [
      {
        id: "ct-201",
        text: "Unsatisfactory EICR received — 1x C2 remedial required",
        detail: "Quote £785 awaiting landlord approval under WO-5203",
        when: "2d ago",
      },
    ],
  },
  {
    id: "cmp-03",
    certificateType: "right_to_rent",
    status: "expired",
    propertyId: "prop-10",
    propertyReference: "LET-2019",
    propertyAddress: "18B Pan Peninsula Square",
    postcode: "E14 9HN",
    branchId: "canary-wharf",
    branchName: "City Centre",
    landlordOrTenant: "Ananya Subramanian (Tenant)",
    certificateRef: "HO-RTR-7749102",
    assessorName: "Priya Patel (Home Office Share Code)",
    lastCheckDate: "08 Dec 2025",
    expiryDate: "08 Dec 2026",
    daysRemaining: -2,
    servedToTenantDate: null,
    notes: "Time-limited Skilled Worker visa follow-up share code check overdue by 2 days.",
    timeline: [
      {
        id: "ct-301",
        text: "Follow-up Right to Rent share code requested from tenant",
        detail: "Automated reminder sent by Priya Patel",
        when: "Yesterday",
      },
    ],
  },
  {
    id: "cmp-04",
    certificateType: "epc",
    status: "missing",
    propertyId: "prop-05",
    propertyReference: "PRP-1060",
    propertyAddress: "92 Chiswick Mall",
    postcode: "W4 2PR",
    branchId: "kensington",
    branchName: "West End",
    landlordOrTenant: "Edward Whitmore",
    certificateRef: null,
    assessorName: null,
    lastCheckDate: null,
    expiryDate: null,
    daysRemaining: null,
    servedToTenantDate: null,
    notes: "Required prior to marketing launch; EPC assessor booked with photography visit.",
    timeline: [
      {
        id: "ct-401",
        text: "EPC flagged missing on pre-market valuation file",
        detail: "Must be commissioned before portal launch (Charlotte Davies)",
        when: "2d ago",
      },
    ],
  },
  {
    id: "cmp-05",
    certificateType: "deposit_protection",
    status: "expiring_soon",
    propertyId: "prop-12",
    propertyReference: "LET-2027",
    propertyAddress: "104 Westferry Road",
    postcode: "E14 8QB",
    branchId: "canary-wharf",
    branchName: "City Centre",
    landlordOrTenant: "Chloe Barker & Group (4)",
    certificateRef: "DPS-90144281",
    assessorName: "DPS Custodial Scheme",
    lastCheckDate: "06 Dec 2026",
    expiryDate: "28 Dec 2026",
    daysRemaining: 18,
    servedToTenantDate: null,
    notes:
      "30-day statutory deadline to serve Prescribed Information & scheme leaflet to all 4 sharers.",
    timeline: [
      {
        id: "ct-501",
        text: "Deposit lodged with DPS — Prescribed Info pending signature",
        detail: "Tom Harrison following up with lead tenant",
        when: "Yesterday",
      },
    ],
  },
  {
    id: "cmp-06",
    certificateType: "gas_safety",
    status: "expiring_soon",
    propertyId: "prop-11",
    propertyReference: "LET-2023",
    propertyAddress: "62 Abingdon Road",
    postcode: "W8 6AP",
    branchId: "kensington",
    branchName: "West End",
    landlordOrTenant: "Fiona McAllister",
    certificateRef: "CP12-GS-501288",
    assessorName: "Kensington Heating (Gas Safe #598120)",
    lastCheckDate: "24 Dec 2025",
    expiryDate: "24 Dec 2026",
    daysRemaining: 14,
    servedToTenantDate: "24 Dec 2025",
    notes: "Must be renewed before James & Sophie Whitaker check in on 01 Jan 2027.",
    timeline: [
      {
        id: "ct-601",
        text: "Renewal reminder issued to landlord (14 days remaining)",
        detail: "Oliver Bennett requested keys access confirmation",
        when: "2d ago",
      },
    ],
  },
  {
    id: "cmp-07",
    certificateType: "landlord_insurance",
    status: "expiring_soon",
    propertyId: "prop-09",
    propertyReference: "LET-2014",
    propertyAddress: "Flat 9, 44 Grosvenor Hill",
    postcode: "W1K 3QQ",
    branchId: "mayfair",
    branchName: "Head Office",
    landlordOrTenant: "Grosvenor Estates Ltd",
    certificateRef: "POL-HIS-881209",
    assessorName: "Hiscox UK Property Owners",
    lastCheckDate: "01 Jan 2026",
    expiryDate: "01 Jan 2027",
    daysRemaining: 22,
    servedToTenantDate: null,
    notes: "Annual buildings & public liability policy renewal schedule requested from broker.",
    timeline: [
      {
        id: "ct-701",
        text: "Policy renewal schedule requested 22 days before expiry",
        detail: "Hannah Brooks emailed Grosvenor Estates Ltd",
        when: "3d ago",
      },
    ],
  },
  {
    id: "cmp-08",
    certificateType: "smoke_co",
    status: "remedial_required",
    propertyId: "prop-11",
    propertyReference: "LET-2023",
    propertyAddress: "62 Abingdon Road",
    postcode: "W8 6AP",
    branchId: "kensington",
    branchName: "West End",
    landlordOrTenant: "Fiona McAllister",
    certificateRef: "ALM-2026-1142",
    assessorName: "London Inventory Clerks",
    lastCheckDate: "05 Dec 2026",
    expiryDate: "31 Dec 2026",
    daysRemaining: 21,
    servedToTenantDate: null,
    notes:
      "CO alarm missing in utility room housing gas boiler. Required under 2022 amended regulations.",
    timeline: [
      {
        id: "ct-801",
        text: "Pre-check-in audit flagged missing CO detector in boiler cupboard",
        detail: "Must be fitted and tested on day 1 of tenancy",
        when: "4d ago",
      },
    ],
  },
  {
    id: "cmp-09",
    certificateType: "hmo_licence",
    status: "valid",
    propertyId: "prop-12",
    propertyReference: "LET-2027",
    propertyAddress: "104 Westferry Road",
    postcode: "E14 8QB",
    branchId: "canary-wharf",
    branchName: "City Centre",
    landlordOrTenant: "Thames Residential Holdings",
    certificateRef: "TH-HMO-2024-08912",
    assessorName: "London Borough of Tower Hamlets",
    lastCheckDate: "15 Mar 2024",
    expiryDate: "14 Mar 2029",
    daysRemaining: 825,
    servedToTenantDate: "06 Dec 2026",
    notes:
      "Mandatory 5-person HMO licence in good standing. Fire risk assessment reviewed annually.",
    timeline: [
      {
        id: "ct-901",
        text: "Copy of HMO licence displayed in communal hallway",
        detail: "Verified during quarterly inspection by Tom Harrison",
        when: "1w ago",
      },
    ],
  },
  {
    id: "cmp-10",
    certificateType: "eicr",
    status: "valid",
    propertyId: "prop-10",
    propertyReference: "LET-2019",
    propertyAddress: "18B Pan Peninsula Square",
    postcode: "E14 9HN",
    branchId: "canary-wharf",
    branchName: "City Centre",
    landlordOrTenant: "Daniel & Mei Chen",
    certificateRef: "EICR-NAP-442910",
    assessorName: "Docklands Electrical (NAPIT #49210)",
    lastCheckDate: "18 Aug 2024",
    expiryDate: "17 Aug 2029",
    daysRemaining: 981,
    servedToTenantDate: "01 Feb 2026",
    notes: "Satisfactory 5-year EICR with no C1/C2/C3 codes.",
    timeline: [
      {
        id: "ct-1001",
        text: "EICR served to incoming tenant with move-in pack",
        detail: "Signed receipt stored on tenancy record",
        when: "01 Feb",
      },
    ],
  },
  {
    id: "cmp-11",
    certificateType: "epc",
    status: "valid",
    propertyId: "prop-01",
    propertyReference: "PRP-1042",
    propertyAddress: "14 Mount Street, Mayfair",
    postcode: "W1K 2TH",
    branchId: "mayfair",
    branchName: "Head Office",
    landlordOrTenant: "Alistair & Claire Pemberton",
    certificateRef: "EPC-8841-9023-1140-2910",
    assessorName: "Elmhurst Energy DEA #EES/021984",
    lastCheckDate: "02 Nov 2026",
    expiryDate: "01 Nov 2036",
    daysRemaining: 3614,
    servedToTenantDate: null,
    notes: "Band B (Current 82 / Potential 88). Valid for sales & MEES lettings compliance.",
    timeline: [
      {
        id: "ct-1101",
        text: "EPC lodged on Gov.uk register (Band B)",
        detail: "Attached to sales brochure & portal feed",
        when: "10 Nov",
      },
    ],
  },
  {
    id: "cmp-12",
    certificateType: "epc",
    status: "valid",
    propertyId: "prop-02",
    propertyReference: "PRP-1048",
    propertyAddress: "28 Kensington Park Road",
    postcode: "W11 3BU",
    branchId: "kensington",
    branchName: "West End",
    landlordOrTenant: "Dr. Hannah Lindqvist",
    certificateRef: "EPC-7720-4418-9902-5114",
    assessorName: "Stroma Certification #STRO031882",
    lastCheckDate: "28 Sep 2026",
    expiryDate: "27 Sep 2036",
    daysRemaining: 3579,
    servedToTenantDate: null,
    notes: "Band C (Current 74 / Potential 84).",
    timeline: [
      {
        id: "ct-1201",
        text: "EPC verified against national register",
        detail: "Band C confirmed for memorandum of sale pack",
        when: "01 Oct",
      },
    ],
  },
  {
    id: "cmp-13",
    certificateType: "epc",
    status: "valid",
    propertyId: "prop-03",
    propertyReference: "PRP-1051",
    propertyAddress: "Apt 412, Wardian East Tower",
    postcode: "E14 9TP",
    branchId: "canary-wharf",
    branchName: "City Centre",
    landlordOrTenant: "Kenji Takahashi",
    certificateRef: "EPC-6619-2091-4470-8832",
    assessorName: "Quidos Accredited #QUID204119",
    lastCheckDate: "12 May 2022",
    expiryDate: "11 May 2032",
    daysRemaining: 1979,
    servedToTenantDate: null,
    notes: "Band B (Current 86 / Potential 86). Modern high-efficiency tower specification.",
    timeline: [
      {
        id: "ct-1301",
        text: "Developer SAP EPC confirmed valid until 2032",
        detail: "Verified by Priya Patel",
        when: "25 Nov",
      },
    ],
  },
  {
    id: "cmp-14",
    certificateType: "epc",
    status: "valid",
    propertyId: "prop-06",
    propertyReference: "PRP-1063",
    propertyAddress: "35 Narrow Street, Limehouse",
    postcode: "E14 8DP",
    branchId: "canary-wharf",
    branchName: "City Centre",
    landlordOrTenant: "Sonia Patel",
    certificateRef: "EPC-5120-8839-3301-4490",
    assessorName: "Elmhurst Energy DEA #EES/018442",
    lastCheckDate: "22 Nov 2026",
    expiryDate: "21 Nov 2036",
    daysRemaining: 3634,
    servedToTenantDate: null,
    notes: "Band C (Current 78 / Potential 85). Uploaded to property particulars.",
    timeline: [
      {
        id: "ct-1401",
        text: "Fresh EPC issued prior to market launch",
        detail: "Band C, verified by Priya Patel",
        when: "29 Nov",
      },
    ],
  },
]
