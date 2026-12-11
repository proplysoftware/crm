import {
  Building2Icon,
  FileCheck2Icon,
  HomeIcon,
  ReceiptPoundSterlingIcon,
  ShieldCheckIcon,
  WalletIcon,
} from "lucide-react"

import type { ShellNavGroup, ShellUser, ShellWorkspace } from "@proply/ui/components/app-shell"
import type {
  BillingCard,
  BillingInvoice,
  BillingInvoicePreview,
  BillingPlan,
  BillingUsage,
} from "@proply/ui/components/billing-overview"
import type { DashboardDay } from "@proply/ui/components/dashboard-header"
import type { FileFolder, FileTemplate } from "@proply/ui/components/drive"
import type { FolderFile, SubFolder } from "@proply/ui/components/folder-view"
import type { GoNoGoRequest } from "@proply/ui/components/go-no-go"
import type {
  MoneyAccount,
  MoneyBill,
  MoneyBudget,
  MoneyTransaction,
} from "@proply/ui/components/money"
import type { CarrierEvent, TrackerStep } from "@proply/ui/components/order-tracker"
import type { UploadTrayFile } from "@proply/ui/components/upload-tray"

export const RESIDENT_CONFIG = {
  monthlyRentGbp: 2450,
  depositProtectedGbp: 2826.92,
  depositWeeksCap: 5,
  section13DaysRemaining: 47,
  checkInHoursRemaining: 92,
  walThresholdGbp: 250,
  nrlWithholdingPercent: 20,
  managementFeePercent: 10,
  portfolioDailyGoalGbp: 468,
  referenceDateIso: "2026-10-22",
  goNoGoTimeoutSeconds: 45,
} as const

export type PortalPersona = "tenant" | "landlord"

export type ResidentNavId =
  | "tenant-home"
  | "tenant-rent"
  | "tenant-documents"
  | "landlord-overview"
  | "landlord-statements"
  | "landlord-compliance"

export const RESIDENT_WORKSPACES: ShellWorkspace[] = [
  {
    id: "tenant",
    name: "Flat 4, 18 Pembridge Gardens W2",
    subtitle: "Tenant Portal",
    initials: "T4",
    tone: "info",
  },
  {
    id: "landlord",
    name: "4 Managed Properties",
    subtitle: "Landlord Portal",
    initials: "LP",
    tone: "violet",
  },
]

export const TENANT_USER: ShellUser = {
  name: "Sophie Clarke",
  email: "sophie.clarke@example.co.uk",
  role: "Lead Tenant",
  initials: "SC",
}

export const LANDLORD_USER: ShellUser = {
  name: "Dr Alistair Vance",
  email: "alistair.vance@vanceholdings.co.uk",
  role: "Portfolio Landlord",
  initials: "AV",
}

export const TENANT_NAV_GROUPS: ShellNavGroup[] = [
  {
    id: "tenant-portal",
    label: "Tenant Portal",
    icon: HomeIcon,
    items: [
      { id: "tenant-home", label: "My Home & Repairs", icon: HomeIcon, count: 1 },
      { id: "tenant-rent", label: "Rent & Deposit", icon: WalletIcon },
      { id: "tenant-documents", label: "Check-In & Documents", icon: FileCheck2Icon, count: 7 },
    ],
  },
]

export const LANDLORD_NAV_GROUPS: ShellNavGroup[] = [
  {
    id: "landlord-portal",
    label: "Landlord Portal",
    icon: Building2Icon,
    items: [
      { id: "landlord-overview", label: "Portfolio Overview", icon: Building2Icon, count: 1 },
      {
        id: "landlord-statements",
        label: "Statements & Payouts",
        icon: ReceiptPoundSterlingIcon,
      },
      {
        id: "landlord-compliance",
        label: "Compliance Vault",
        icon: ShieldCheckIcon,
        count: 16,
      },
    ],
  },
]

export const RESIDENT_VIEW_TITLES: Record<ResidentNavId, string> = {
  "tenant-home": "My Home & Repairs",
  "tenant-rent": "Rent & Deposit",
  "tenant-documents": "Check-In & Documents",
  "landlord-overview": "Portfolio Overview",
  "landlord-statements": "Statements & Payouts",
  "landlord-compliance": "Compliance Vault",
}

export const TENANCY_SUMMARY = {
  property: "Flat 4, 18 Pembridge Gardens, Kensington W2 4DU",
  tenancyType: "Assured Periodic Tenancy (RRA)",
  serviceLevel: "Fully Managed",
  leadTenant: "Sophie Clarke",
  coTenant: "Daniel Osei",
  propertyManager: "Hannah Sterling",
  tdpScheme: "Custodial Deposit Protection",
  tdpReference: "CUST-8841290",
  prescribedInfoServed: "04 Oct 2026",
  nextRentDueDate: "01 Nov 2026",
  section13CurrentRentGbp: 2450,
  section13ProposedRentGbp: 2545,
  section13EffectiveDate: "08 Dec 2026",
} as const

export const REPAIR_TRACKER_STEPS: TrackerStep[] = [
  { label: "Reported", date: "21 Oct" },
  { label: "Triage", date: "21 Oct" },
  { label: "Assigned", date: "22 Oct" },
  { label: "Attending", date: "Today" },
  { label: "Resolved" },
]

export const INITIAL_REPAIR_EVENTS: CarrierEvent[] = [
  {
    id: "re-4",
    day: "Today",
    time: "09:10",
    title: "Engineer Priya Nair en route for confirmed attendance slot (13:00 to 14:30)",
    location: "Kensington High Street Key Desk",
  },
  {
    id: "re-3",
    day: "21 Oct",
    time: "16:25",
    title: "24h statutory entry notice acknowledged and attendance slot confirmed",
    location: "Flat 4, 18 Pembridge Gardens W2",
  },
  {
    id: "re-2",
    day: "21 Oct",
    time: "14:40",
    title: "Assigned to Thames Gas & Heating Ltd (Gas Safe #642198) under Direct WAL",
    location: "Kensington Managed Desk",
  },
  {
    id: "re-1",
    day: "21 Oct",
    time: "13:15",
    title: "Repair logged after self-help pressure check confirmed boiler lockout",
    location: "Tenant Portal",
  },
]

export interface FaultTreeOption {
  id: string
  category: string
  symptom: string
  selfHelpSteps: string[]
  priorityLabel: string
}

export const FAULT_TREE_OPTIONS: FaultTreeOption[] = [
  {
    id: "boiler-pressure",
    category: "Heating & Hot Water",
    symptom: "Boiler pressure below 1 bar or F.75 fault",
    selfHelpSteps: [
      "Check the pressure gauge on the front of the boiler reads between 1.0 and 1.5 bar.",
      "Ensure the fused spur switch beside the boiler is lit and the room thermostat calls for heat.",
      "Press reset once and wait 3 minutes before logging an emergency heating repair.",
    ],
    priorityLabel: "Emergency (24h SLA)",
  },
  {
    id: "tripped-rcd",
    category: "Electrics & Sockets",
    symptom: "Sockets or lights off in one room",
    selfHelpSteps: [
      "Open the consumer unit in the hallway cupboard and check for a tripped RCD switch.",
      "Unplug kettles, toasters, or hairdryers on that circuit before switching the breaker up.",
      "If it trips immediately again, leave it off and log an urgent electrical repair.",
    ],
    priorityLabel: "Urgent (3d SLA)",
  },
  {
    id: "radiator-cold",
    category: "Heating & Radiators",
    symptom: "Radiator warm at bottom but cold at top",
    selfHelpSteps: [
      "Turn the thermostatic radiator valve (TRV) anti-clockwise to setting 5.",
      "If trapped air is present, bleed only when heating is off and check boiler pressure after.",
    ],
    priorityLabel: "Routine (14d SLA)",
  },
  {
    id: "damp-condensation",
    category: "Damp & Ventilation",
    symptom: "Bathroom extractor weak or window condensation",
    selfHelpSteps: [
      "Check the bathroom fan isolation switch above the door is switched on.",
      "Photograph affected plaster or sealant closely so the property manager can assess HHSRS hazard priority.",
    ],
    priorityLabel: "Statutory Hazard Review",
  },
]

export const TENANT_REPAIR_UPLOAD_SEEDS: UploadTrayFile[] = [
  { name: "boiler-pressure-gauge.jpg", size: 1_240_000 },
]

export const TENANT_MONEY_ACCOUNTS: MoneyAccount[] = [
  { id: "rent-ledger", name: "Rent Account", kind: "checking", mask: "4821", balance: 0 },
  {
    id: "tdp-deposit",
    name: "Custodial TDP Deposit",
    kind: "savings",
    mask: "1290",
    balance: 2826.92,
  },
]

export const TENANT_MONEY_TRANSACTIONS: MoneyTransaction[] = [
  {
    id: "ttx-1",
    merchant: "Monthly Rent Cleared (Virtual IBAN)",
    category: "home",
    amount: -2450,
    accountId: "rent-ledger",
    date: "2026-10-01",
    time: "08:05 am",
  },
  {
    id: "ttx-2",
    merchant: "Custodial Deposit Protection Confirmed",
    category: "income",
    amount: 2826.92,
    accountId: "tdp-deposit",
    date: "2026-10-01",
    time: "09:30 am",
  },
  {
    id: "ttx-3",
    merchant: "Standing Order Credit Applied",
    category: "income",
    amount: 2450,
    accountId: "rent-ledger",
    date: "2026-10-01",
    time: "08:04 am",
  },
]

export const TENANT_MONEY_BILLS: MoneyBill[] = [
  {
    id: "tb-1",
    name: "November Rent Standing Order",
    amount: 2450,
    due: "2026-11-01",
    category: "home",
    autopay: true,
  },
  {
    id: "tb-2",
    name: "December Rent (Post Section 13 Review)",
    amount: 2545,
    due: "2026-12-08",
    category: "home",
    autopay: false,
  },
]

export const TENANT_MONEY_BUDGETS: MoneyBudget[] = [{ category: "home", limit: 2600 }]

export interface InventoryCheckItem {
  id: string
  area: string
  condition: string
  notes: string
}

export const CHECK_IN_INVENTORY_ITEMS: InventoryCheckItem[] = [
  {
    id: "inv-1",
    area: "Reception & Hallway",
    condition: "Clean to professional standard",
    notes: "Oak parquet freshly oiled; 1 minor scuff beside radiator noted in clerk photos.",
  },
  {
    id: "inv-2",
    area: "Kitchen & Appliances",
    condition: "Good working order",
    notes: "Induction hob, oven, dishwasher and Vaillant combi boiler photographed.",
  },
  {
    id: "inv-3",
    area: "Smoke & CO Alarm Proof",
    condition: "Tested & Compliant",
    notes: "Hallway smoke alarm and kitchen carbon monoxide detector tested on move-in day.",
  },
  {
    id: "inv-4",
    area: "Opening Meter Readings",
    condition: "Verified with Clerk",
    notes: "Electric 14,820 kWh, Gas 08,412 m3, Cold Water 319 m3.",
  },
]

export const TENANT_DRIVE_FOLDERS: FileFolder[] = [
  {
    id: "prescribed-info",
    name: "Prescribed Info & TDP",
    files: 3,
    sizeMb: 4,
    tone: "teal",
    editedMinutesAgo: 4320,
    members: ["HS", "SC"],
    shared: true,
    starred: true,
  },
  {
    id: "cp12-gas",
    name: "Gas Safety (CP12)",
    files: 2,
    sizeMb: 2,
    tone: "blue",
    editedMinutesAgo: 7200,
    members: ["HS", "SC"],
    shared: true,
    starred: true,
  },
  {
    id: "eicr-electrical",
    name: "Electrical Safety (EICR)",
    files: 2,
    sizeMb: 6,
    tone: "violet",
    editedMinutesAgo: 14400,
    members: ["HS"],
    shared: true,
  },
  {
    id: "epc-cert",
    name: "EPC Certificate (Band C)",
    files: 1,
    sizeMb: 1,
    tone: "lime",
    editedMinutesAgo: 20160,
    members: ["HS"],
    shared: true,
  },
  {
    id: "how-to-rent",
    name: "How to Rent Guide",
    files: 1,
    sizeMb: 3,
    tone: "orange",
    editedMinutesAgo: 20160,
    members: ["HS", "SC"],
    shared: true,
  },
  {
    id: "tenancy-notices",
    name: "Agreement & Form 4A Notice",
    files: 4,
    sizeMb: 9,
    tone: "rose",
    editedMinutesAgo: 1440,
    members: ["HS", "SC", "DO"],
    shared: true,
    starred: true,
  },
  {
    id: "inventory-check-in",
    name: "Check-In Inventory & Meters",
    files: 18,
    sizeMb: 42,
    tone: "yellow",
    editedMinutesAgo: 360,
    members: ["SC", "HS"],
    shared: true,
  },
]

export const TENANT_DRIVE_TEMPLATES: FileTemplate[] = [
  { id: "tpl-meter", name: "Meter reading log", kind: "sheet" },
  { id: "tpl-comment", name: "Check-in comment sheet", kind: "doc" },
  { id: "tpl-repair", name: "Repair access note", kind: "brief" },
]

export interface LandlordPropertySummary {
  id: string
  address: string
  postcode: string
  monthlyRentGbp: number
  tenancyStatus: "Occupied" | "Renewing"
  walLimitGbp: number
  complianceStatus: "All Valid" | "EICR Due 42d"
  openAction: string | null
}

export const LANDLORD_PROPERTIES: LandlordPropertySummary[] = [
  {
    id: "prop-1",
    address: "Flat 4, 18 Pembridge Gardens",
    postcode: "W2 4DU",
    monthlyRentGbp: 2450,
    tenancyStatus: "Occupied",
    walLimitGbp: 250,
    complianceStatus: "All Valid",
    openAction: "Section 13 Form 4A served",
  },
  {
    id: "prop-2",
    address: "14 Mount Street, Mayfair",
    postcode: "W1K 2RN",
    monthlyRentGbp: 4650,
    tenancyStatus: "Occupied",
    walLimitGbp: 250,
    complianceStatus: "All Valid",
    openAction: "Pending £640 boiler PCB quote",
  },
  {
    id: "prop-3",
    address: "Apt 2204, Landmark Pinnacle",
    postcode: "E14 9BA",
    monthlyRentGbp: 3100,
    tenancyStatus: "Occupied",
    walLimitGbp: 250,
    complianceStatus: "EICR Due 42d",
    openAction: "HIU quote approved (£485)",
  },
  {
    id: "prop-4",
    address: "8 Campden Hill Road, Kensington",
    postcode: "W8 7DU",
    monthlyRentGbp: 3850,
    tenancyStatus: "Occupied",
    walLimitGbp: 250,
    complianceStatus: "All Valid",
    openAction: "HMO licence valid to 2028",
  },
]

export function buildLandlordDashboardDays(count = 180): DashboardDay[] {
  const end = Date.UTC(2026, 9, 22)
  return Array.from({ length: count }, (_, i) => {
    const date = new Date(end - (count - 1 - i) * 86_400_000)
    const dayOfMonth = date.getUTCDate()
    const baseDailyRent = 468
    const collectionPulse = dayOfMonth === 1 ? 32 : dayOfMonth <= 5 ? 12 : 0
    const wave = Math.round(Math.sin(i / 11) * 14)
    const revenue = baseDailyRent + collectionPulse + wave
    return {
      label: date.toLocaleDateString("en-GB", {
        day: "numeric",
        month: "short",
        timeZone: "UTC",
      }),
      weekday: date.toLocaleDateString("en-GB", { weekday: "short", timeZone: "UTC" }),
      revenue,
      users: 4,
      orders: dayOfMonth % 7 === 0 ? 2 : 1,
    }
  })
}

export const LANDLORD_DASHBOARD_DAYS: DashboardDay[] = buildLandlordDashboardDays()

export const LANDLORD_WAL_QUOTE_REQUEST: GoNoGoRequest = {
  agent: "Kensington & Mayfair Management Desk",
  action: "Approve boiler PCB & expansion vessel quote (£640.00 inc VAT)",
  risk: "medium",
  preview: {
    type: "diff",
    file: "PO-4812 — 14 Mount Street W1K (Exceeds £250 WAL)",
    lines: [
      { kind: "-", text: "Direct Works Authorisation Limit (WAL): £250.00" },
      { kind: "+", text: "Vaillant ecoTEC Main PCB + Expansion Vessel: £435.00" },
      { kind: "+", text: "Gas Safe #642198 labour (2.5 hrs): £98.33" },
      { kind: "+", text: "UK Standard VAT (20%): £106.67" },
      { kind: "+", text: "Total deducted from Nov landlord statement: £640.00" },
    ],
  },
  reason:
    "24h statutory heating SLA active at 14 Mount Street W1K. Thames Gas & Heating Ltd confirmed OEM parts in stock for same-day fitting upon your sign-off.",
}

export const LANDLORD_BILLING_PLAN: BillingPlan = {
  name: "Fully Managed Portfolio (10% + VAT)",
  price: 14050,
  interval: "month",
  billed: "Gross monthly rent collected across 4 London properties",
  renewsOn: "01 Nov 2026",
  seatsUsed: 4,
  seats: 4,
  includes: [
    "ARLA Client Money Protected rent collection",
    "20% HMRC Non-Resident Landlord (NRL) automatic withholding",
    "24/7 reactive maintenance triage with £250 WAL gate",
    "Automated CP12, EICR, EPC & HMO renewal tracking",
  ],
}

export const LANDLORD_NEXT_STATEMENT: BillingInvoicePreview = {
  dueOn: "03 Nov 2026 (BACS Payout)",
  cycleDay: 22,
  cycleLength: 31,
  lines: [
    { label: "Gross Rent Collected (4 Properties)", amount: 14050.0 },
    { label: "Agency Management Fee (10%)", amount: -1405.0 },
    { label: "VAT on Management Fee (20%)", amount: -281.0 },
    { label: "HMRC NRL Tax Withholding (20% on Net)", amount: -2472.8 },
    { label: "Approved Works Reserve (PO-4823 HIU)", amount: -485.0 },
  ],
}

export const LANDLORD_PAYOUT_CARD: BillingCard = {
  holder: "VANCE HOLDINGS LTD",
  last4: "6409",
  expires: "20-45-18",
  kind: "BACS Payout Account",
}

export const LANDLORD_PORTFOLIO_USAGE: BillingUsage[] = [
  { label: "Occupied Properties", used: 4, limit: 4, unit: "units" },
  {
    label: "October Rent Collection",
    used: 14050,
    limit: 14050,
    format: (n) => `£${n.toLocaleString("en-GB")}`,
  },
  { label: "Statutory Compliance Certificates", used: 15, limit: 16, unit: "valid" },
  {
    label: "Minimum Maintenance Float Retained",
    used: 1000,
    limit: 1000,
    format: (n) => `£${n.toLocaleString("en-GB")}`,
  },
]

export const LANDLORD_STATEMENTS: BillingInvoice[] = [
  { id: "STMT-2026-10", date: "03 Oct 2026", amount: 9891.2, status: "paid" },
  { id: "STMT-2026-09", date: "03 Sep 2026", amount: 9646.2, status: "paid" },
  { id: "STMT-2026-08", date: "03 Aug 2026", amount: 9891.2, status: "paid" },
  { id: "STMT-2026-07", date: "03 Jul 2026", amount: 9411.2, status: "paid" },
]

export const LANDLORD_COMPLIANCE_ROOT_FILES: FolderFile[] = [
  {
    id: "lc-1",
    name: "Portfolio Compliance Register Oct 2026",
    kind: "sheet",
    size: "148 KB",
    editedBy: "HS",
    edited: "Today",
  },
  {
    id: "lc-2",
    name: "HMRC NRL Quarterly Return Q3 2026",
    kind: "pdf",
    size: "412 KB",
    editedBy: "AV",
    edited: "12 Oct",
  },
  {
    id: "lc-3",
    name: "Landlord Portfolio Buildings Insurance 2026-27",
    kind: "pdf",
    size: "1.9 MB",
    editedBy: "HS",
    edited: "01 Oct",
  },
]

export const LANDLORD_COMPLIANCE_FOLDERS: SubFolder[] = [
  {
    id: "f-pembridge",
    name: "18 Pembridge Gardens W2",
    files: [
      {
        id: "p1-cp12",
        name: "CP12 Gas Safety Certificate (Exp Nov 2026)",
        kind: "pdf",
        size: "620 KB",
        editedBy: "HS",
        edited: "Nov 2025",
      },
      {
        id: "p1-eicr",
        name: "EICR 5-Year Electrical Safety (Satisfactory)",
        kind: "pdf",
        size: "1.4 MB",
        editedBy: "HS",
        edited: "Mar 2024",
      },
      {
        id: "p1-epc",
        name: "EPC Rating Band C (74)",
        kind: "pdf",
        size: "380 KB",
        editedBy: "HS",
        edited: "Jan 2023",
      },
      {
        id: "p1-tdp",
        name: "Custodial TDP Certificate CUST-8841290",
        kind: "pdf",
        size: "290 KB",
        editedBy: "HS",
        edited: "04 Oct",
      },
    ],
  },
  {
    id: "f-mount",
    name: "14 Mount Street W1K",
    files: [
      {
        id: "p2-cp12",
        name: "CP12 Gas Safety Certificate (Exp Aug 2027)",
        kind: "pdf",
        size: "590 KB",
        editedBy: "HS",
        edited: "Aug 2026",
      },
      {
        id: "p2-eicr",
        name: "EICR 5-Year Electrical Safety (Satisfactory)",
        kind: "pdf",
        size: "1.3 MB",
        editedBy: "HS",
        edited: "Jun 2025",
      },
      {
        id: "p2-epc",
        name: "EPC Rating Band B (82)",
        kind: "pdf",
        size: "355 KB",
        editedBy: "HS",
        edited: "Feb 2024",
      },
    ],
  },
  {
    id: "f-landmark",
    name: "Landmark Pinnacle E14",
    files: [
      {
        id: "p3-eicr",
        name: "EICR Electrical Safety (Due Renewal in 42d)",
        kind: "pdf",
        size: "1.2 MB",
        editedBy: "HS",
        edited: "Dec 2021",
      },
      {
        id: "p3-epc",
        name: "EPC Rating Band B (86)",
        kind: "pdf",
        size: "340 KB",
        editedBy: "HS",
        edited: "Nov 2022",
      },
      {
        id: "p3-hiu",
        name: "Annual HIU Service Certificate",
        kind: "pdf",
        size: "480 KB",
        editedBy: "HS",
        edited: "Jan 2026",
      },
    ],
  },
  {
    id: "f-campden",
    name: "8 Campden Hill Road W8",
    files: [
      {
        id: "p4-hmo",
        name: "RBKC Additional HMO Licence (Exp 2028)",
        kind: "pdf",
        size: "1.1 MB",
        editedBy: "HS",
        edited: "Apr 2025",
      },
      {
        id: "p4-cp12",
        name: "CP12 Gas Safety Certificate (Exp Sep 2027)",
        kind: "pdf",
        size: "610 KB",
        editedBy: "HS",
        edited: "Sep 2026",
      },
      {
        id: "p4-eicr",
        name: "EICR 5-Year Electrical Safety (Satisfactory)",
        kind: "pdf",
        size: "1.5 MB",
        editedBy: "HS",
        edited: "Jul 2024",
      },
      {
        id: "p4-epc",
        name: "EPC Rating Band C (72)",
        kind: "pdf",
        size: "370 KB",
        editedBy: "HS",
        edited: "May 2023",
      },
    ],
  },
]

export function formatGbp(amount: number): string {
  return new Intl.NumberFormat("en-GB", {
    style: "currency",
    currency: "GBP",
  }).format(amount)
}
