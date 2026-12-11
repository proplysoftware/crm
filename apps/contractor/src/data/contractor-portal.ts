import {
  BellRingIcon,
  CalendarClockIcon,
  FileSpreadsheetIcon,
  KeyRoundIcon,
  ReceiptPoundSterlingIcon,
  ShieldCheckIcon,
  WrenchIcon,
} from "lucide-react"

import type { ShellNavGroup, ShellUser, ShellWorkspace } from "@proply/ui/components/app-shell"
import type { IncidentUpdate } from "@proply/ui/components/incident-banner"
import type { Issue, IssueLabel, IssuePerson } from "@proply/ui/components/issue-tracker"
import type {
  MoneyAccount,
  MoneyBill,
  MoneyBudget,
  MoneyTransaction,
} from "@proply/ui/components/money"
import type { Currency } from "@proply/ui/components/money-input"
import type {
  NotificationGroup,
  NotificationPrefs,
} from "@proply/ui/components/notification-matrix"
import type { GaugeBand } from "@proply/ui/components/radial-gauge"
import type { UploadTrayFile } from "@proply/ui/components/upload-tray"
import type { AgendaCalendar, AgendaEvent } from "@proply/ui/components/week-agenda"

export const CONTRACTOR_CONFIG = {
  directWalLimitGbp: 250,
  vatRatePercent: 20,
  complianceTargetScore: 95,
  complianceCurrentScore: 98,
  defaultQuoteAmountGbp: 640,
  minQuoteAmountGbp: 45,
  maxQuoteAmountGbp: 15000,
  paymentTermsLabel: "Net 14",
  referenceDateIso: "2026-10-22",
} as const

export const GBP_CURRENCIES: Currency[] = [
  { code: "GBP", locale: "en-GB", name: "British pound" },
  { code: "EUR", locale: "en-IE", name: "Euro" },
]

export const CONTRACTOR_PROFILE = {
  companyName: "Thames Gas & Heating Ltd",
  gasSafeNumber: "642198",
  niceicNumber: "D610482",
  vatNumber: "GB 394 8120 44",
  pliCover: "£5,000,000",
  pliExpiry: "14 Mar 2027",
  employersLiability: "£10,000,000",
  coveragePostcodes: ["W1", "W2", "W8", "SW1", "SW3", "E14"],
  outOfHoursEnabled: true,
  callOutFeeGbp: 95,
  hourlyRateGbp: 78,
} as const

export const CONTRACTOR_WORKSPACES: ShellWorkspace[] = [
  {
    id: "thames-gas",
    name: "Thames Gas & Heating Ltd",
    subtitle: "Gas Safe #642198",
    initials: "TG",
    tone: "teal",
  },
  {
    id: "thames-ooh",
    name: "Out-of-Hours Standby",
    subtitle: "24/7 Emergency Desk",
    initials: "24",
    tone: "orange",
  },
]

export const CONTRACTOR_USER: ShellUser = {
  name: "Callum Reid",
  email: "callum@thamesgasheating.co.uk",
  role: "Lead Heating Engineer",
  initials: "CR",
}

export type ContractorNavId =
  | "work-orders"
  | "schedule-keys"
  | "quotes-invoices"
  | "compliance-team"

export const CONTRACTOR_NAV_GROUPS: ShellNavGroup[] = [
  {
    id: "supplier-desk",
    label: "Supplier Desk",
    icon: WrenchIcon,
    items: [
      { id: "work-orders", label: "Work Orders", icon: WrenchIcon, count: 6 },
      { id: "schedule-keys", label: "Schedule & Keys", icon: CalendarClockIcon, count: 4 },
      {
        id: "quotes-invoices",
        label: "Quotes & Invoices",
        icon: ReceiptPoundSterlingIcon,
        count: 3,
      },
      { id: "compliance-team", label: "Compliance & Team", icon: ShieldCheckIcon },
    ],
  },
]

export const CONTRACTOR_PEOPLE: IssuePerson[] = [
  { id: "callum", name: "Callum Reid", tone: "teal" },
  { id: "priya", name: "Priya Nair", tone: "blue" },
  { id: "gareth", name: "Gareth Evans", tone: "amber" },
  { id: "hannah", name: "Hannah Brooks", tone: "violet" },
]

export const CONTRACTOR_LABELS: IssueLabel[] = [
  { id: "wal-direct", name: "Direct WAL £250", tone: "emerald" },
  { id: "quote-required", name: "Quote Required", tone: "amber" },
  { id: "cp12-statutory", name: "CP12 Statutory", tone: "sky" },
  { id: "office-keys", name: "Office Keys", tone: "violet" },
  { id: "entry-notice", name: "24h Notice Served", tone: "blue" },
  { id: "emergency-24h", name: "24h Emergency SLA", tone: "rose" },
]

export interface WorkOrderAuthorityItem {
  poRef: string
  propertyAddress: string
  postcode: string
  agencyBranch: string
  authorityMode: "direct_wal" | "quote_required"
  walLimitGbp: number
  estimatedGbp: number
  accessMethod: "tenant_present" | "office_keys" | "concierge_keys"
  keySetCode: string | null
  entryNoticeStatus: "confirmed" | "notice_24h_served" | "awaiting_slot"
  attendanceWindow: string
  summary: string
}

export const CONTRACTOR_WORK_ORDER_META: WorkOrderAuthorityItem[] = [
  {
    poRef: "PO-4812",
    propertyAddress: "14 Mount Street, Mayfair",
    postcode: "W1K 2RN",
    agencyBranch: "Mayfair Lettings",
    authorityMode: "direct_wal",
    walLimitGbp: 250,
    estimatedGbp: 640,
    accessMethod: "tenant_present",
    keySetCode: null,
    entryNoticeStatus: "confirmed",
    attendanceWindow: "Today 09:30 to 11:30",
    summary: "Boiler F.75 fault requires replacement PCB and expansion vessel beyond £250 WAL",
  },
  {
    poRef: "PO-4819",
    propertyAddress: "Flat 4, 18 Pembridge Gardens, Kensington",
    postcode: "W2 4DU",
    agencyBranch: "Kensington Managed",
    authorityMode: "direct_wal",
    walLimitGbp: 250,
    estimatedGbp: 120,
    accessMethod: "office_keys",
    keySetCode: "KEY-W2-018",
    entryNoticeStatus: "notice_24h_served",
    attendanceWindow: "Today 13:00 to 14:30",
    summary: "Annual Gas Safety Certificate CP12 and boiler flue combustion check",
  },
  {
    poRef: "PO-4823",
    propertyAddress: "Apt 2204, Landmark Pinnacle, Canary Wharf",
    postcode: "E14 9BA",
    agencyBranch: "Canary Wharf Desk",
    authorityMode: "quote_required",
    walLimitGbp: 250,
    estimatedGbp: 485,
    accessMethod: "concierge_keys",
    keySetCode: "KEY-E14-2204",
    entryNoticeStatus: "confirmed",
    attendanceWindow: "Fri 10:00 to 12:00",
    summary: "HIU primary pressure drop and actuator valve replacement",
  },
  {
    poRef: "PO-4807",
    propertyAddress: "8 Campden Hill Road, Kensington",
    postcode: "W8 7DU",
    agencyBranch: "Kensington Managed",
    authorityMode: "direct_wal",
    walLimitGbp: 250,
    estimatedGbp: 215,
    accessMethod: "tenant_present",
    keySetCode: null,
    entryNoticeStatus: "confirmed",
    attendanceWindow: "Thu 15:00 to 16:30",
    summary: "Unvented cylinder pressure relief discharge pipe leaking into tundish",
  },
]

export const CONTRACTOR_ISSUES: Issue[] = [
  {
    id: "PO-4812",
    title: "No heating or hot water (F.75 fault) at 14 Mount Street, Mayfair W1K",
    status: "in_progress",
    priority: 1,
    assignee: "callum",
    labels: ["wal-direct", "emergency-24h"],
    estimate: 3,
    due: "Oct 22",
    created: "Oct 22",
    description: [
      "Direct WAL instruction up to £250 inc VAT. Tenant confirmed attendance window today 09:30 to 11:30.",
      "Initial diagnostic indicates failed main PCB and lost expansion vessel charge. Repair exceeds £250 WAL and requires Quote Instead submission before ordering OEM parts.",
    ],
    subtasks: [
      { title: "Isolate gas supply and test pressure sensor", done: true },
      { title: "Photograph boiler data badge and fault code", done: true },
      { title: "Submit Quote Instead for landlord WAL approval", done: false },
    ],
    activity: [
      { who: "hannah", text: "dispatched PO-4812 under 24h emergency SLA", when: "08:10" },
      {
        who: "callum",
        text: "Attended site on time. PCB fault confirmed; parts and labour will total £640 inc VAT. Raising Quote Instead now.",
        when: "10:05",
        comment: true,
      },
    ],
  },
  {
    id: "PO-4819",
    title: "Annual CP12 Gas Safety inspection at Flat 4, 18 Pembridge Gardens W2",
    status: "in_progress",
    priority: 2,
    assignee: "priya",
    labels: ["wal-direct", "cp12-statutory", "office-keys", "entry-notice"],
    estimate: 2,
    due: "Oct 22",
    created: "Oct 19",
    description: [
      "Statutory 12-month Gas Safety check within 2-month MOT renewal window to preserve anniversary date.",
      "24h written entry notice served to sitting tenant Sophie Clarke. Collect office key set KEY-W2-018 from Kensington branch before 12:30.",
    ],
    subtasks: [
      { title: "Check out office key set KEY-W2-018", done: false },
      { title: "Complete flue analyser and tightness test", done: false },
      { title: "Upload signed CP12 PDF to Proply vault", done: false },
    ],
    activity: [
      { who: "hannah", text: "confirmed 24h entry notice served to tenant", when: "Oct 21" },
    ],
  },
  {
    id: "PO-4823",
    title: "HIU pressure drop & actuator replacement at Landmark Pinnacle E14",
    status: "todo",
    priority: 2,
    assignee: "gareth",
    labels: ["quote-required", "office-keys"],
    estimate: 4,
    due: "Oct 23",
    created: "Oct 21",
    description: [
      "Quote Required instruction above £250 WAL. Building concierge holds access fob KEY-E14-2204.",
      "Submit itemised parts and labour estimate before attendance.",
    ],
    subtasks: [
      { title: "Confirm OEM actuator lead time", done: true },
      { title: "Upload itemised quote for £485 inc VAT", done: false },
    ],
    activity: [
      {
        who: "gareth",
        text: "confirmed actuator availability with East London trade counter",
        when: "Oct 21",
        comment: true,
      },
    ],
  },
  {
    id: "PO-4807",
    title: "Unvented hot water cylinder PRV discharge dripping at 8 Campden Hill Rd W8",
    status: "todo",
    priority: 3,
    assignee: "callum",
    labels: ["wal-direct"],
    estimate: 2,
    due: "Oct 24",
    created: "Oct 20",
    description: [
      "G3 unvented qualified engineer required. Tenant present between 15:00 and 16:30.",
      "Direct WAL £250 covers pressure relief valve and air-gap recharge.",
    ],
  },
  {
    id: "PO-4802",
    title: "Communal booster pump fault alarm at Block B, Grosvenor Mews W1K",
    status: "backlog",
    priority: 3,
    assignee: "gareth",
    labels: ["quote-required", "office-keys"],
    estimate: 3,
    due: "Oct 27",
    created: "Oct 18",
    description: ["Communal plant room inspection billed to block cost code BLK-GM-02."],
  },
  {
    id: "PO-4794",
    title: "Smart thermostat install & TRV balancing at 31 Pavilion Road, Chelsea SW1X",
    status: "in_review",
    priority: 3,
    assignee: "priya",
    labels: ["wal-direct"],
    estimate: 2,
    due: "Oct 21",
    created: "Oct 16",
    description: [
      "Completion photos and benchmark commissioning sheet uploaded. Awaiting tenant resolution sign-off before Net 14 invoice settlement.",
    ],
  },
  {
    id: "PO-4781",
    title: "Emergency gas isolation valve replacement at 92 Kensington Park Rd W11",
    status: "done",
    priority: 1,
    assignee: "callum",
    labels: ["wal-direct", "emergency-24h"],
    estimate: 2,
    created: "Oct 14",
    description: [
      "Emergency attendance completed within 4 hours. Invoice INV-2026-0842 settled by BACS.",
    ],
  },
]

export const EMERGENCY_SLA_UPDATES: IncidentUpdate[] = [
  {
    id: "sla-1",
    stage: "investigating",
    at: "08:10",
    message:
      "Emergency PO-4812 raised for total loss of heating and hot water at 14 Mount Street W1K.",
  },
  {
    id: "sla-2",
    stage: "identified",
    at: "10:05",
    message:
      "Lead engineer on site diagnosed main PCB failure. Direct WAL £250 exceeded; Quote Instead ready for landlord sign-off.",
  },
]

export const CONTRACTOR_CALENDARS: AgendaCalendar[] = [
  { id: "confirmed", name: "Tenant Confirmed", tone: "success" },
  { id: "notice", name: "24h Entry Notice", tone: "info" },
  { id: "keys", name: "Office Key Checkout", tone: "warning" },
  { id: "ooh", name: "Out-of-Hours Standby", tone: "destructive" },
]

export const CONTRACTOR_AGENDA_NOW = new Date(2026, 9, 22, 10, 30)

export const CONTRACTOR_AGENDA_EVENTS: AgendaEvent[] = [
  {
    id: "ev-1",
    title: "PO-4812 Boiler F.75 Diagnostic",
    calendarId: "confirmed",
    start: new Date(2026, 9, 22, 9, 30),
    end: new Date(2026, 9, 22, 11, 30),
    location: "14 Mount Street, Mayfair W1K",
  },
  {
    id: "ev-2",
    title: "Collect KEY-W2-018 from Kensington Branch",
    calendarId: "keys",
    start: new Date(2026, 9, 22, 12, 15),
    end: new Date(2026, 9, 22, 12, 45),
    location: "Kensington High Street Office",
  },
  {
    id: "ev-3",
    title: "PO-4819 Annual CP12 & Boiler Service",
    calendarId: "notice",
    start: new Date(2026, 9, 22, 13, 0),
    end: new Date(2026, 9, 22, 14, 30),
    location: "Flat 4, 18 Pembridge Gardens W2",
  },
  {
    id: "ev-4",
    title: "PO-4807 Unvented Cylinder PRV Repair",
    calendarId: "confirmed",
    start: new Date(2026, 9, 22, 15, 0),
    end: new Date(2026, 9, 22, 16, 30),
    location: "8 Campden Hill Road, Kensington W8",
  },
  {
    id: "ev-5",
    title: "PO-4823 HIU Actuator Survey & Quote",
    calendarId: "keys",
    start: new Date(2026, 9, 23, 10, 0),
    end: new Date(2026, 9, 23, 12, 0),
    location: "Landmark Pinnacle, Canary Wharf E14",
  },
  {
    id: "ev-6",
    title: "Weekend Emergency Heating Standby",
    calendarId: "ooh",
    start: new Date(2026, 9, 24, 9, 0),
    end: new Date(2026, 9, 24, 13, 0),
    location: "West End & Docklands Cover",
  },
]

export interface KeyCustodyRecord {
  id: string
  keyCode: string
  poRef: string
  property: string
  branchOffice: string
  noticeStatus: "24h Written Notice Served" | "Tenant Confirmed Slot" | "Concierge Authority"
  slotWindow: string
  status: "ready_for_pickup" | "checked_out" | "returned"
  holder: string | null
}

export const INITIAL_KEY_RECORDS: KeyCustodyRecord[] = [
  {
    id: "key-1",
    keyCode: "KEY-W2-018",
    poRef: "PO-4819",
    property: "Flat 4, 18 Pembridge Gardens W2",
    branchOffice: "Kensington High Street",
    noticeStatus: "24h Written Notice Served",
    slotWindow: "Today 13:00 to 14:30",
    status: "ready_for_pickup",
    holder: null,
  },
  {
    id: "key-2",
    keyCode: "KEY-E14-2204",
    poRef: "PO-4823",
    property: "Apt 2204, Landmark Pinnacle E14",
    branchOffice: "Landmark Concierge Desk",
    noticeStatus: "Concierge Authority",
    slotWindow: "Fri 10:00 to 12:00",
    status: "ready_for_pickup",
    holder: null,
  },
  {
    id: "key-3",
    keyCode: "KEY-SW1X-031",
    poRef: "PO-4794",
    property: "31 Pavilion Road, Chelsea SW1X",
    branchOffice: "Mayfair Lettings",
    noticeStatus: "Tenant Confirmed Slot",
    slotWindow: "Completed Oct 21",
    status: "checked_out",
    holder: "Priya Nair",
  },
]

export interface QuoteInvoiceRecord {
  id: string
  poRef: string
  property: string
  kind: "quote" | "invoice"
  description: string
  netGbp: number
  vatGbp: number
  grossGbp: number
  status: "pending_wal" | "approved" | "awaiting_bacs" | "paid"
  submittedDate: string
  attachmentCount: number
}

export const INITIAL_QUOTES_INVOICES: QuoteInvoiceRecord[] = [
  {
    id: "QT-2026-041",
    poRef: "PO-4823",
    property: "Apt 2204, Landmark Pinnacle E14",
    kind: "quote",
    description: "HIU primary actuator valve, gasket kit and 2h engineer labour",
    netGbp: 404.17,
    vatGbp: 80.83,
    grossGbp: 485.0,
    status: "approved",
    submittedDate: "21 Oct 2026",
    attachmentCount: 2,
  },
  {
    id: "INV-2026-0851",
    poRef: "PO-4794",
    property: "31 Pavilion Road, Chelsea SW1X",
    kind: "invoice",
    description: "Smart thermostat supply, TRV balancing and commissioning certificate",
    netGbp: 204.17,
    vatGbp: 40.83,
    grossGbp: 245.0,
    status: "awaiting_bacs",
    submittedDate: "21 Oct 2026",
    attachmentCount: 3,
  },
  {
    id: "INV-2026-0842",
    poRef: "PO-4781",
    property: "92 Kensington Park Road W11",
    kind: "invoice",
    description: "Emergency gas isolation valve replacement and tightness certificate",
    netGbp: 195.83,
    vatGbp: 39.17,
    grossGbp: 235.0,
    status: "paid",
    submittedDate: "15 Oct 2026",
    attachmentCount: 4,
  },
]

export const CONTRACTOR_UPLOAD_SEEDS: UploadTrayFile[] = [
  { name: "CP12-Pembridge-Gardens-W2.pdf", size: 640_000 },
  { name: "PO-4812-Boiler-Fault-F75.jpg", size: 1_850_000 },
]

export const CONTRACTOR_MONEY_ACCOUNTS: MoneyAccount[] = [
  { id: "bacs-cleared", name: "BACS Cleared", kind: "checking", mask: "8841", balance: 14820.5 },
  {
    id: "vat-reserve",
    name: "VAT & Parts Reserve",
    kind: "savings",
    mask: "2094",
    balance: 6450.0,
  },
  {
    id: "trade-credit",
    name: "Trade Counter Account",
    kind: "credit",
    mask: "5512",
    balance: -912.4,
  },
]

export const CONTRACTOR_MONEY_TRANSACTIONS: MoneyTransaction[] = [
  {
    id: "tx-1",
    merchant: "Mayfair Lettings BACS Run #104",
    category: "income",
    amount: 1480.0,
    accountId: "bacs-cleared",
    date: "2026-10-22",
    time: "09:15 am",
  },
  {
    id: "tx-2",
    merchant: "Kensington Managed BACS Run #98",
    category: "income",
    amount: 945.0,
    accountId: "bacs-cleared",
    date: "2026-10-20",
    time: "11:40 am",
  },
  {
    id: "tx-3",
    merchant: "London Plumb & Heating Spares",
    category: "home",
    amount: -318.6,
    accountId: "trade-credit",
    date: "2026-10-20",
    time: "08:20 am",
  },
  {
    id: "tx-4",
    merchant: "Canary Wharf Managed BACS Run #41",
    category: "income",
    amount: 1210.0,
    accountId: "bacs-cleared",
    date: "2026-10-18",
    time: "02:05 pm",
  },
  {
    id: "tx-5",
    merchant: "Central London Congestion & Parking",
    category: "transport",
    amount: -74.5,
    accountId: "bacs-cleared",
    date: "2026-10-17",
    time: "05:45 pm",
  },
]

export const CONTRACTOR_MONEY_BILLS: MoneyBill[] = [
  {
    id: "cb-1",
    name: "Trade Counter Monthly Settlement",
    amount: 912.4,
    due: "2026-10-30",
    category: "home",
    autopay: true,
  },
  {
    id: "cb-2",
    name: "Fleet Van Insurance & Breakdown",
    amount: 284.0,
    due: "2026-11-01",
    category: "transport",
    autopay: true,
  },
]

export const CONTRACTOR_MONEY_BUDGETS: MoneyBudget[] = [
  { category: "home", limit: 2500 },
  { category: "transport", limit: 600 },
]

export const COMPLIANCE_GAUGE_BANDS: GaugeBand[] = [
  { to: 74, label: "Dispatch Blocked", tone: "destructive" },
  { to: 89, label: "Renewal Needed", tone: "warning" },
  { to: 100, label: "Verified Supplier", tone: "success" },
]

export interface SupplierCertification {
  id: string
  name: string
  registrationNumber: string
  coverOrScope: string
  expiryDate: string
  status: "valid" | "expiring_soon"
}

export const SUPPLIER_CERTIFICATIONS: SupplierCertification[] = [
  {
    id: "cert-gassafe",
    name: "Gas Safe Register",
    registrationNumber: "#642198",
    coverOrScope: "Domestic & Commercial Boilers, Unvented G3",
    expiryDate: "30 Nov 2027",
    status: "valid",
  },
  {
    id: "cert-pli",
    name: "Public Liability Insurance",
    registrationNumber: "PLI-UK-904821",
    coverOrScope: "£5,000,000 indemnity limit",
    expiryDate: "14 Mar 2027",
    status: "valid",
  },
  {
    id: "cert-el",
    name: "Employers Liability Insurance",
    registrationNumber: "ELI-UK-441092",
    coverOrScope: "£10,000,000 statutory cover",
    expiryDate: "14 Mar 2027",
    status: "valid",
  },
  {
    id: "cert-niceic",
    name: "NICEIC Approved Contractor",
    registrationNumber: "#D610482",
    coverOrScope: "EICR, Boiler Controls & Fused Spurs",
    expiryDate: "18 Dec 2026",
    status: "expiring_soon",
  },
]

export interface SupplierTeamMember {
  id: string
  name: string
  role: string
  accreditation: string
  oohStandby: boolean
}

export const SUPPLIER_TEAM: SupplierTeamMember[] = [
  {
    id: "tm-1",
    name: "Callum Reid",
    role: "Director & Lead Engineer",
    accreditation: "Gas Safe #642198 / G3 Unvented",
    oohStandby: true,
  },
  {
    id: "tm-2",
    name: "Priya Nair",
    role: "Senior Heating Engineer",
    accreditation: "Gas Safe #642198 / CCN1 & CPA1",
    oohStandby: true,
  },
  {
    id: "tm-3",
    name: "Gareth Evans",
    role: "HIU & Controls Specialist",
    accreditation: "NICEIC #D610482 / Part P",
    oohStandby: false,
  },
  {
    id: "tm-4",
    name: "Hannah Brooks",
    role: "Dispatch & Accounts Coordinator",
    accreditation: "Portal Billing & Key Control",
    oohStandby: false,
  },
]

export const CONTRACTOR_NOTIFICATION_GROUPS: NotificationGroup[] = [
  {
    id: "dispatch",
    label: "Work Order Dispatch & Access",
    icon: BellRingIcon,
    events: [
      {
        id: "emergency-ooh",
        label: "24h Emergency & Out-of-Hours Dispatch",
        description: "Immediate escalation for gas leaks, no heating, or water ingress.",
        locked: { email: "Mandatory SLA alert for emergency standby suppliers" },
      },
      {
        id: "new-po",
        label: "New Direct WAL Purchase Order Issued",
        description: "Receive PO number, tenant contact details, and WAL limit.",
      },
      {
        id: "tenant-slot",
        label: "Tenant Attendance Window Confirmed or Changed",
        description: "Instant update when a tenant confirms or reschedules access.",
      },
      {
        id: "key-reminder",
        label: "Office Key Checkout & Same-Day Return Reminder",
        description: "Reminder 60 minutes before branch key desk closing.",
      },
    ],
  },
  {
    id: "finance-compliance",
    label: "Quotes, Invoices & Compliance",
    icon: FileSpreadsheetIcon,
    events: [
      {
        id: "quote-decision",
        label: "Landlord Quote Approval or Revision Request",
        description: "Notifies engineer immediately when a Quote Instead is approved.",
      },
      {
        id: "bacs-remittance",
        label: "BACS Payment Run & Remittance Advice",
        description: "Sent when cleared Net 14 funds leave the client account.",
      },
      {
        id: "cert-expiry",
        label: "Insurance & Accreditation 60/30/14-Day Expiry Warnings",
        description: "Prevents automatic dispatch blocks on PLI, Gas Safe, or NICEIC.",
        locked: { email: "Required to prevent supplier dispatch suspension" },
      },
    ],
  },
]

export const CONTRACTOR_NOTIFICATION_DEFAULTS: NotificationPrefs = {
  "emergency-ooh": { email: true, push: true, inApp: true },
  "new-po": { email: true, push: true, inApp: true },
  "tenant-slot": { email: true, push: true, inApp: true },
  "key-reminder": { email: false, push: true, inApp: true },
  "quote-decision": { email: true, push: true, inApp: true },
  "bacs-remittance": { email: true, push: false, inApp: true },
  "cert-expiry": { email: true, push: true, inApp: true },
}

export const CONTRACTOR_VIEW_TITLES: Record<ContractorNavId, string> = {
  "work-orders": "Work Orders",
  "schedule-keys": "Schedule & Keys",
  "quotes-invoices": "Quotes & Invoices",
  "compliance-team": "Compliance & Team",
}

export function formatGbp(amount: number): string {
  return new Intl.NumberFormat("en-GB", {
    style: "currency",
    currency: "GBP",
  }).format(amount)
}

export const KEY_ICON = KeyRoundIcon
