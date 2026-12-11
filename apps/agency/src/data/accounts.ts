import type { EmailAttachment, EmailRecipient } from "@proply/ui/components/draft-review"
import type { IncidentUpdate } from "@proply/ui/components/incident-banner"
import type { SheetColumn, SheetRow } from "@proply/ui/components/mini-sheet"
import type {
  MoneyAccount,
  MoneyBill,
  MoneyBudget,
  MoneyTransaction,
} from "@proply/ui/components/money"
import type { GaugeBand } from "@proply/ui/components/radial-gauge"
import type { Ticket } from "@proply/ui/components/smart-search"
import type { SplitPeriod } from "@proply/ui/components/split-card"
import type { TriageItem } from "@proply/ui/components/triage-desk"
import type { BranchId } from "./lettings-applicants"

export const ACCOUNTS_CONFIG = {
  pencePerPound: 100,
  bpsDivisor: 10000,
  tfaWaitingDays: 14,
  boeBaseRateBps: 475,
  tfaMarginBps: 300,
  daysPerYear: 365,
  ground8MonthsThreshold: 3,
  ground8WeeksThreshold: 13,
  rgiWindowWarningDays: 5,
  rgiWindowCriticalDays: 2,
  bankFeedCutoffHourLondon: 9,
  draftUndoWindowMs: 5000,
  rentCollectionTargetPct: 98,
  arrearsRecoveryTargetPct: 92,
} as const

export const ACCOUNTS_TODAY_ISO = "2026-12-11"
export const ACCOUNTS_CYCLE_LABEL = "December 2026"

const gbpFormatter = new Intl.NumberFormat("en-GB", {
  style: "currency",
  currency: "GBP",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})

const gbpWholeFormatter = new Intl.NumberFormat("en-GB", {
  style: "currency",
  currency: "GBP",
  maximumFractionDigits: 0,
})

export function formatGbpFromPence(pence: number): string {
  return gbpFormatter.format(pence / ACCOUNTS_CONFIG.pencePerPound)
}

export function formatGbp(pounds: number): string {
  return gbpFormatter.format(pounds)
}

export function formatGbpWhole(pounds: number): string {
  return gbpWholeFormatter.format(pounds)
}

export function computeTfaDailyInterestPence(unpaidRentPrincipalPence: number): number {
  if (unpaidRentPrincipalPence <= 0) return 0
  const capRateBps = ACCOUNTS_CONFIG.boeBaseRateBps + ACCOUNTS_CONFIG.tfaMarginBps
  return Math.floor(
    (unpaidRentPrincipalPence * capRateBps) /
      (ACCOUNTS_CONFIG.bpsDivisor * ACCOUNTS_CONFIG.daysPerYear),
  )
}

export type SegregatedAccountType = "client_account" | "deposit_account" | "office_account"

export interface SegregatedBankAccount {
  id: string
  type: SegregatedAccountType
  name: string
  legalEntity: string
  sortCode: string
  accountMask: string
  iban: string
  balancePence: number
  clearedPence: number
  unclearedPence: number
  cmpRingFenced: boolean
  lastFeedSync: string
  railSummary: string
}

export const SEGREGATED_BANK_ACCOUNTS: SegregatedBankAccount[] = [
  {
    id: "bank-client",
    type: "client_account",
    name: "Client Money Account",
    legalEntity: "Proply Residential Client Trust Ltd",
    sortCode: "20-45-18",
    accountMask: "4821",
    iban: "GB29 PRPL 2045 1844 1048 21",
    balancePence: 28465000,
    clearedPence: 28145000,
    unclearedPence: 320000,
    cmpRingFenced: true,
    lastFeedSync: "08:42 GMT",
    railSummary: "Open Banking AISP + Virtual IBAN routing",
  },
  {
    id: "bank-deposit",
    type: "deposit_account",
    name: "Custodial Deposit Holding",
    legalEntity: "Proply Client Deposits Ring-Fenced Account",
    sortCode: "20-45-18",
    accountMask: "7740",
    iban: "GB81 PRPL 2045 1844 1077 40",
    balancePence: 14289000,
    clearedPence: 14289000,
    unclearedPence: 0,
    cmpRingFenced: true,
    lastFeedSync: "08:42 GMT",
    railSummary: "TDS, DPS & MyDeposits segregated custody",
  },
  {
    id: "bank-office",
    type: "office_account",
    name: "Agency Office Account",
    legalEntity: "Proply Residential Lettings Ltd",
    sortCode: "20-45-18",
    accountMask: "9104",
    iban: "GB14 PRPL 2045 1844 1091 04",
    balancePence: 4682000,
    clearedPence: 4682000,
    unclearedPence: 0,
    cmpRingFenced: false,
    lastFeedSync: "08:42 GMT",
    railSummary: "Post-finalization commission sweeps only",
  },
]

export const MONEY_ACCOUNTS: MoneyAccount[] = [
  {
    id: "client-money",
    name: "Client Money Account",
    kind: "checking",
    mask: "4821",
    balance: 284650,
  },
  {
    id: "deposit-holding",
    name: "Custodial Deposit Holding",
    kind: "savings",
    mask: "7740",
    balance: 142890,
  },
  {
    id: "office-account",
    name: "Agency Office Account",
    kind: "checking",
    mask: "9104",
    balance: 46820,
  },
]

export const MONEY_TRANSACTIONS: MoneyTransaction[] = [
  {
    id: "ob-01",
    merchant: "James & Sophie Whitaker (VIBAN TEN-3101)",
    category: "income",
    amount: 5800,
    accountId: "client-money",
    date: "2026-12-11",
    time: "08:38 am",
  },
  {
    id: "ob-02",
    merchant: "Grosvenor Corporate Lets (Open Banking PISP)",
    category: "income",
    amount: 6500,
    accountId: "client-money",
    date: "2026-12-11",
    time: "08:19 am",
  },
  {
    id: "ob-03",
    merchant: "Thames Heating & Gas Ltd (CP12 + Boiler)",
    category: "home",
    amount: -360,
    accountId: "client-money",
    date: "2026-12-10",
    time: "4:12 pm",
  },
  {
    id: "ob-04",
    merchant: "Daniel & Mei Chen Portfolio Rent (VIBAN TEN-3095)",
    category: "income",
    amount: 3200,
    accountId: "client-money",
    date: "2026-12-10",
    time: "09:05 am",
  },
  {
    id: "ob-05",
    merchant: "TDS Custodial Deposit Registration (TEN-3101)",
    category: "home",
    amount: -6692,
    accountId: "deposit-holding",
    date: "2026-12-09",
    time: "2:44 pm",
  },
  {
    id: "ob-06",
    merchant: "Commission Sweep Batch BACS-2026-11-04",
    category: "income",
    amount: 14280,
    accountId: "office-account",
    date: "2026-12-08",
    time: "5:00 pm",
  },
  {
    id: "ob-07",
    merchant: "Alistair Pemberton Tenant Rent (VIBAN TEN-3044)",
    category: "income",
    amount: 4200,
    accountId: "client-money",
    date: "2026-12-07",
    time: "08:51 am",
  },
  {
    id: "ob-08",
    merchant: "Kensington Electrical Compliance Ltd (EICR)",
    category: "home",
    amount: -420,
    accountId: "client-money",
    date: "2026-12-06",
    time: "11:20 am",
  },
]

export const MONEY_BILLS: MoneyBill[] = [
  {
    id: "bill-bacs-1",
    name: "December Landlord BACS Run (Batch 01)",
    amount: 13228.08,
    due: "2026-12-14",
    category: "home",
    autopay: false,
  },
  {
    id: "bill-nrl-q4",
    name: "HMRC Non-Resident Landlord Q4 Return",
    amount: 8420.5,
    due: "2026-12-31",
    category: "home",
    autopay: false,
  },
  {
    id: "bill-dps-1",
    name: "DPS Deposit Remittance (104 Westferry Rd)",
    amount: 5076,
    due: "2026-12-15",
    category: "home",
    autopay: true,
  },
  {
    id: "bill-vat-q4",
    name: "HMRC Output VAT Settlement",
    amount: 13040,
    due: "2027-01-07",
    category: "home",
    autopay: false,
  },
]

export const MONEY_BUDGETS: MoneyBudget[] = [{ category: "home", limit: 35000 }]

export interface BankFeedEntry {
  id: string
  rail: "Open Banking AISP" | "Open Banking PISP" | "Virtual IBAN" | "BACS ARUDD"
  reference: string
  counterparty: string
  propertyAddress: string
  amountPence: number
  direction: "inbound" | "outbound" | "reversal"
  status: "cleared_matched" | "pending_suspense" | "bacs_returned"
  receivedAt: string
}

export const OPEN_BANKING_FEEDS: BankFeedEntry[] = [
  {
    id: "feed-01",
    rail: "Virtual IBAN",
    reference: "VIBAN-TEN-3101-DEC",
    counterparty: "James & Sophie Whitaker",
    propertyAddress: "62 Abingdon Road, W8 6AP",
    amountPence: 580000,
    direction: "inbound",
    status: "cleared_matched",
    receivedAt: "Today 08:38 GMT",
  },
  {
    id: "feed-02",
    rail: "Open Banking PISP",
    reference: "PISP-LET-2014-DEC",
    counterparty: "Grosvenor Corporate Lets",
    propertyAddress: "Flat 9, 44 Grosvenor Hill, W1K 3QQ",
    amountPence: 650000,
    direction: "inbound",
    status: "cleared_matched",
    receivedAt: "Today 08:19 GMT",
  },
  {
    id: "feed-03",
    rail: "Open Banking AISP",
    reference: "UNALLOC-RENT-1950",
    counterparty: "C REID PERSONAL ACCT",
    propertyAddress: "8 South Quay Plaza, E14 9SH (Possible match)",
    amountPence: 195000,
    direction: "inbound",
    status: "pending_suspense",
    receivedAt: "Today 08:11 GMT",
  },
  {
    id: "feed-04",
    rail: "BACS ARUDD",
    reference: "ARUDD-01-PAY-06",
    counterparty: "Kensington Heritage Trust",
    propertyAddress: "29 Kensington Park Road, W11 2EU",
    amountPence: 284000,
    direction: "reversal",
    status: "bacs_returned",
    receivedAt: "Yesterday 16:04 GMT",
  },
]

export const RENT_COLLECTION_BANDS: GaugeBand[] = [
  { to: 85, label: "Below floor", tone: "destructive" },
  { to: 94, label: "Watchlist", tone: "warning" },
  { to: 100, label: "On target", tone: "success" },
]

export const CMP_VARIANCE_BANDS: GaugeBand[] = [
  { to: 5, label: "£0.00 Balanced", tone: "success" },
  { to: 25, label: "Minor drift", tone: "warning" },
  { to: 100, label: "Unreconciled", tone: "destructive" },
]

export const CLIENT_MONEY_SPLIT_PERIODS: SplitPeriod[] = [
  {
    id: "dec",
    label: "Dec",
    previousTotal: 412400,
    parts: [
      { id: "landlords", label: "Landlords Payable", value: 239140 },
      { id: "deposits", label: "Custodial Deposits Held", value: 142890 },
      { id: "commission", label: "Agency Fees & Output VAT", value: 32540 },
      { id: "nrl", label: "HMRC NRL & Suspense Reserve", value: 19460 },
      { id: "contractors", label: "Approved Contractors Payable", value: 11480 },
    ],
  },
  {
    id: "nov",
    label: "Nov",
    previousTotal: 398200,
    parts: [
      { id: "landlords", label: "Landlords Payable", value: 218400 },
      { id: "deposits", label: "Custodial Deposits Held", value: 136200 },
      { id: "commission", label: "Agency Fees & Output VAT", value: 30100 },
      { id: "nrl", label: "HMRC NRL & Suspense Reserve", value: 17900 },
      { id: "contractors", label: "Approved Contractors Payable", value: 9800 },
    ],
  },
  {
    id: "q4",
    label: "Q4",
    previousTotal: 1195000,
    parts: [
      { id: "landlords", label: "Landlords Payable", value: 684200 },
      { id: "deposits", label: "Custodial Deposits Held", value: 415290 },
      { id: "commission", label: "Agency Fees & Output VAT", value: 92410 },
      { id: "nrl", label: "HMRC NRL & Suspense Reserve", value: 53860 },
      { id: "contractors", label: "Approved Contractors Payable", value: 31740 },
    ],
  },
]

export const TRIAL_BALANCE_COLUMNS: SheetColumn[] = [
  { key: "code", label: "Nominal", width: 84 },
  { key: "controlKey", label: "Control Key", width: 152 },
  { key: "accountName", label: "Ledger Account", width: 220 },
  { key: "ringFence", label: "CMP Class", width: 118 },
  {
    key: "debit",
    label: "Debit (GBP)",
    type: "number",
    width: 132,
    format: { style: "currency", currency: "GBP", minimumFractionDigits: 2 },
  },
  {
    key: "credit",
    label: "Credit (GBP)",
    type: "number",
    width: 132,
    format: { style: "currency", currency: "GBP", minimumFractionDigits: 2 },
  },
]

export const INITIAL_TRIAL_BALANCE_ROWS: SheetRow[] = [
  {
    id: "tb-1000",
    code: "1000",
    controlKey: "client_bank",
    accountName: "Client Money Control Bank",
    ringFence: "Client CMP",
    debit: 284650,
    credit: 0,
  },
  {
    id: "tb-1100",
    code: "1100",
    controlKey: "tenant_receivable",
    accountName: "Tenant Rent Receivable",
    ringFence: "Client CMP",
    debit: 16420,
    credit: 0,
  },
  {
    id: "tb-1200",
    code: "1200",
    controlKey: "deposit_bank",
    accountName: "Custodial Deposit Bank",
    ringFence: "Deposit Ring",
    debit: 142890,
    credit: 0,
  },
  {
    id: "tb-1300",
    code: "1300",
    controlKey: "office_bank",
    accountName: "Agency Office Account",
    ringFence: "Office Only",
    debit: 46820,
    credit: 0,
  },
  {
    id: "tb-2000",
    code: "2000",
    controlKey: "landlord_payable",
    accountName: "Landlords Payable Subledger",
    ringFence: "Client CMP",
    debit: 0,
    credit: 239140,
  },
  {
    id: "tb-2100",
    code: "2100",
    controlKey: "contractor_payable",
    accountName: "Approved Contractors Payable",
    ringFence: "Client CMP",
    debit: 0,
    credit: 11480,
  },
  {
    id: "tb-2200",
    code: "2200",
    controlKey: "deposit_held",
    accountName: "Ring-Fenced Tenant Deposits Held",
    ringFence: "Deposit Ring",
    debit: 0,
    credit: 142890,
  },
  {
    id: "tb-2300",
    code: "2300",
    controlKey: "suspense",
    accountName: "Suspense (HMRC NRL / BACS Return)",
    ringFence: "Client CMP",
    debit: 0,
    credit: 19460,
  },
  {
    id: "tb-2400",
    code: "2400",
    controlKey: "vat_control",
    accountName: "HMRC Output VAT Control (20%)",
    ringFence: "Office Only",
    debit: 0,
    credit: 13040,
  },
  {
    id: "tb-4000",
    code: "4000",
    controlKey: "agency_commission",
    accountName: "Earned Management & Letting Fees",
    ringFence: "Office Only",
    debit: 0,
    credit: 64770,
  },
]

export type ArrearsStage =
  | "stage_1_day3"
  | "stage_2_day7"
  | "stage_3_day14"
  | "stage_4_day21"
  | "stage_5_legal"
  | "payment_plan_active"
  | "on_hold_uc_apa"

export interface ArrearsCaseRecord {
  id: string
  tenancyRef: string
  branchId: BranchId
  tenantName: string
  tenantEmail: string
  propertyAddress: string
  postcode: string
  serviceLevel: "Fully Managed" | "Rent Collection"
  monthlyRentPence: number
  arrearsPrincipalPence: number
  ucPendingPence: number
  effectiveGround8Pence: number
  monthsInArrears: number
  daysOverdue: number
  stage: ArrearsStage
  guarantorName: string | null
  rgiPolicyBound: boolean
  rgiNotifyDaysLeft: number | null
  rgiReference: string | null
  tfaInterestEligible: boolean
  tfaAccruedInterestPence: number
  paymentPlanSummary: string | null
  ucApaHoldUntil: string | null
  ground8ThresholdMet: boolean
  lastChaseSent: string
}

export const INITIAL_ARREARS_CASES: ArrearsCaseRecord[] = [
  {
    id: "arr-01",
    tenancyRef: "TEN-3074",
    branchId: "canary-wharf",
    tenantName: "Marcus Holloway",
    tenantEmail: "m.holloway@example.co.uk",
    propertyAddress: "19B Docklands Quay",
    postcode: "E14 9TU",
    serviceLevel: "Fully Managed",
    monthlyRentPence: 210000,
    arrearsPrincipalPence: 210000,
    ucPendingPence: 0,
    effectiveGround8Pence: 210000,
    monthsInArrears: 1.0,
    daysOverdue: 16,
    stage: "stage_3_day14",
    guarantorName: "David Holloway",
    rgiPolicyBound: true,
    rgiNotifyDaysLeft: 4,
    rgiReference: null,
    tfaInterestEligible: true,
    tfaAccruedInterestPence: 88,
    paymentPlanSummary: null,
    ucApaHoldUntil: null,
    ground8ThresholdMet: false,
    lastChaseSent: "Day 14 Guarantor & RGI Warning (09 Dec)",
  },
  {
    id: "arr-02",
    tenancyRef: "TEN-3051",
    branchId: "kensington",
    tenantName: "Elena Petrova & Tomasz Kowalski",
    tenantEmail: "elena.petrova@example.co.uk",
    propertyAddress: "Flat 4, 71 Earls Court Road",
    postcode: "W8 6EF",
    serviceLevel: "Fully Managed",
    monthlyRentPence: 245000,
    arrearsPrincipalPence: 735000,
    ucPendingPence: 0,
    effectiveGround8Pence: 735000,
    monthsInArrears: 3.0,
    daysOverdue: 74,
    stage: "stage_5_legal",
    guarantorName: "Marek Kowalski",
    rgiPolicyBound: true,
    rgiNotifyDaysLeft: null,
    rgiReference: "RGI-CLM-8821",
    tfaInterestEligible: true,
    tfaAccruedInterestPence: 9360,
    paymentPlanSummary: null,
    ucApaHoldUntil: null,
    ground8ThresholdMet: true,
    lastChaseSent: "Stage 4 Final Demand + Landlord Legal Brief (04 Dec)",
  },
  {
    id: "arr-03",
    tenancyRef: "TEN-3068",
    branchId: "mayfair",
    tenantName: "Hannah Osei",
    tenantEmail: "hannah.osei@example.co.uk",
    propertyAddress: "Flat 12, 33 Westbourne Grove",
    postcode: "W2 4UA",
    serviceLevel: "Fully Managed",
    monthlyRentPence: 185000,
    arrearsPrincipalPence: 370000,
    ucPendingPence: 185000,
    effectiveGround8Pence: 185000,
    monthsInArrears: 2.0,
    daysOverdue: 41,
    stage: "on_hold_uc_apa",
    guarantorName: null,
    rgiPolicyBound: false,
    rgiNotifyDaysLeft: null,
    rgiReference: null,
    tfaInterestEligible: false,
    tfaAccruedInterestPence: 0,
    paymentPlanSummary: null,
    ucApaHoldUntil: "28 Dec 2026",
    ground8ThresholdMet: false,
    lastChaseSent: "Paused under RRA 2025 UC APA protection",
  },
  {
    id: "arr-04",
    tenancyRef: "TEN-3082",
    branchId: "canary-wharf",
    tenantName: "Callum Reid",
    tenantEmail: "callum.reid@example.co.uk",
    propertyAddress: "8 South Quay Plaza",
    postcode: "E14 9SH",
    serviceLevel: "Rent Collection",
    monthlyRentPence: 195000,
    arrearsPrincipalPence: 97500,
    ucPendingPence: 0,
    effectiveGround8Pence: 97500,
    monthsInArrears: 0.5,
    daysOverdue: 26,
    stage: "payment_plan_active",
    guarantorName: "Alistair Reid",
    rgiPolicyBound: true,
    rgiNotifyDaysLeft: null,
    rgiReference: "RGI-NOT-4410",
    tfaInterestEligible: false,
    tfaAccruedInterestPence: 0,
    paymentPlanSummary: "£1,950 + £325/mo (1 of 3 paid, next 01 Jan)",
    ucApaHoldUntil: null,
    ground8ThresholdMet: false,
    lastChaseSent: "Instalment 1 confirmed (02 Dec)",
  },
  {
    id: "arr-05",
    tenancyRef: "TEN-3102",
    branchId: "canary-wharf",
    tenantName: "Chloe Barker & HMO Sharers",
    tenantEmail: "chloe.barker@example.co.uk",
    propertyAddress: "104 Westferry Road",
    postcode: "E14 8QB",
    serviceLevel: "Fully Managed",
    monthlyRentPence: 440000,
    arrearsPrincipalPence: 110000,
    ucPendingPence: 0,
    effectiveGround8Pence: 110000,
    monthsInArrears: 0.25,
    daysOverdue: 8,
    stage: "stage_2_day7",
    guarantorName: "Richard Barker",
    rgiPolicyBound: true,
    rgiNotifyDaysLeft: 13,
    rgiReference: null,
    tfaInterestEligible: false,
    tfaAccruedInterestPence: 0,
    paymentPlanSummary: null,
    ucApaHoldUntil: null,
    ground8ThresholdMet: false,
    lastChaseSent: "Stage 1 Friendly Reminder (06 Dec)",
  },
  {
    id: "arr-06",
    tenancyRef: "TEN-3091",
    branchId: "kensington",
    tenantName: "Oliver & Grace Sutton",
    tenantEmail: "oliver.sutton@example.co.uk",
    propertyAddress: "Flat 7, 18 Holland Park Avenue",
    postcode: "W11 3QU",
    serviceLevel: "Rent Collection",
    monthlyRentPence: 265000,
    arrearsPrincipalPence: 265000,
    ucPendingPence: 0,
    effectiveGround8Pence: 265000,
    monthsInArrears: 1.0,
    daysOverdue: 4,
    stage: "stage_1_day3",
    guarantorName: null,
    rgiPolicyBound: false,
    rgiNotifyDaysLeft: null,
    rgiReference: null,
    tfaInterestEligible: false,
    tfaAccruedInterestPence: 0,
    paymentPlanSummary: null,
    ucApaHoldUntil: null,
    ground8ThresholdMet: false,
    lastChaseSent: "Pre-due reminder (02 Dec)",
  },
]

export const ARREARS_FEED_GATE_UPDATES: IncidentUpdate[] = [
  {
    id: "gate-1",
    stage: "monitoring",
    at: "08:05",
    message:
      "Morning Open Banking AISP statement import polling ARLA Client Money Account (ends 4821) ahead of 09:00 Europe/London chasing gate.",
  },
  {
    id: "gate-2",
    stage: "resolved",
    at: "08:42",
    message:
      "Zero-False-Chase Gate PASSED. 48 standing orders and Virtual IBAN credits auto-matched. 1 unallocated £1,950.00 receipt quarantined in 24h suspense hold to prevent false chasing.",
  },
]

export const ARREARS_TRIAGE_ITEMS: TriageItem[] = [
  {
    id: "triage-rgi-1",
    title: "19B Docklands Quay: RGI Notification SLA expires in 4 days",
    agent: "WF-11 Credit Control Engine",
    kind: "RGI & Guarantor",
    risk: 92,
    body: [
      { text: "Marcus Holloway (TEN-3074) is 16 days overdue on £2,100.00 rent. " },
      {
        text: "RGI insurer notification deadline is 15 Dec 2026 (4 days left)",
        risk: "high",
        note: "Missing the 20-day policy notification window voids Rent Guarantee Insurance cover.",
      },
      {
        text: ". Approve to dispatch formal Guarantor Demand to David Holloway, export RGI Claim Pack, and log ",
      },
      {
        text: "TFA 2019 statutory interest at 7.75% (BoE 4.75% + 3%, £0.44/day)",
        risk: "medium",
        note: "Day 15+ threshold cleared; strictly simple interest on rent principal only.",
      },
      { text: "." },
    ],
  },
  {
    id: "triage-sec8-2",
    title: "Flat 4, 71 Earls Court Rd: Section 8 Ground 8 threshold met (3.0m)",
    agent: "WF-11 Statutory Guard",
    kind: "Section 8 Form 3",
    risk: 88,
    body: [
      { text: "Elena Petrova & Tomasz Kowalski owe £7,350.00 (3.0 full months). " },
      {
        text: "Verified UC pending disregard is £0.00, so mandatory Ground 8 passes RRA 2025 checks",
        risk: "high",
        note: "Renters' Rights Act 2025 requires >= 3 months unpaid excluding verified UC housing waiting periods, with 4 weeks notice.",
      },
      { text: ". Approve to issue landlord legal instruction pack alongside Grounds 10 and 11." },
    ],
  },
  {
    id: "triage-uc-3",
    title: "Flat 12, 33 Westbourne Grove: Verify UC APA hold extension",
    agent: "WF-11 Hardship Monitor",
    kind: "UC APA Hold",
    risk: 64,
    body: [
      { text: "Hannah Osei has £3,700.00 balance, of which " },
      {
        text: "£1,850.00 is confirmed pending DWP Universal Credit housing element",
        risk: "medium",
        note: "Disregarded under RRA 2025 Ground 8 statutory protection; automated chasing remains suppressed.",
      },
      { text: ". Approve to maintain APA hold through 28 Dec 2026 and update landlord portal." },
    ],
  },
  {
    id: "triage-day7-4",
    title: "104 Westferry Rd (HMO): Day 7 Formal Notice on £1,100.00 shortfall",
    agent: "WF-11 Daily Sweep",
    kind: "Day 7 Notice",
    risk: 48,
    body: [
      { text: "3 of 4 HMO sharers paid on time; £1,100.00 remains unpaid at Day 8. " },
      {
        text: "Joint & several AST liability requires notice to all 4 tenants plus guarantor warning",
        risk: "medium",
        note: "Day 14 TFA interest is NOT yet active; zero admin fees permitted under TFA 2019.",
      },
      { text: ". Approve to dispatch Day 7 Formal Notice and open Negotiator call task." },
    ],
  },
]

export const ARREARS_DRAFT_RECIPIENTS: EmailRecipient[] = [
  { name: "Marcus Holloway (Tenant)", email: "m.holloway@example.co.uk", firstName: "Marcus" },
  { name: "David Holloway (Guarantor)", email: "d.holloway@example.co.uk", firstName: "David" },
  { name: "Elena Petrova (Tenant)", email: "elena.petrova@example.co.uk", firstName: "Elena" },
  {
    name: "RGI Claims Desk",
    email: "claims@rgi-underwriter.example.co.uk",
    firstName: "Claims Team",
  },
]

export type ArrearsNoticeTone = "Day 7 Notice" | "Day 14 Demand" | "Guarantor" | "RGI Alert"

export const ARREARS_DRAFT_BODIES: Record<ArrearsNoticeTone, string> = {
  "Day 7 Notice":
    "Dear {name},\n\nFollowing our Day 3 reminder and this morning's verified bank reconciliation (08:42 GMT), £2,100.00 of rent for 19B Docklands Quay (TEN-3074) remains overdue.\n\nPlease transfer the balance to our ring-fenced Client Money Account (Sort Code 20-45-18, Account ends 4821, Ref TEN-3074) within 48 hours, or contact our credit control desk today if you need to discuss a structured Payment Plan or pending Universal Credit housing element.\n\nNo administration or chasing fees are charged under the Tenant Fees Act 2019.",
  "Day 14 Demand":
    "Dear {name},\n\nRent of £2,100.00 for 19B Docklands Quay (TEN-3074) is now 16 days overdue. Under Schedule 1, Paragraph 4 of the Tenant Fees Act 2019 and Clause 4.3 of your signed AST, simple statutory default interest capped at Bank of England Base Rate + 3% (7.75% APR, £0.44/day) now accrues strictly on unpaid rent principal.\n\nPlease clear the balance immediately or propose a formal Payment Plan before Day 21 pre-action escalation. A formal demand has also been issued to your guarantor and your landlord has been briefed.",
  Guarantor:
    "Dear {name},\n\nWe are writing under your executed Deed of Guarantee for tenancy TEN-3074 (19B Docklands Quay, E14 9TU). Monthly rent of £2,100.00 due on 25 Nov 2026 remains unpaid after 16 days despite Stage 1 and Stage 2 tenant notices.\n\nPlease find attached the live Module 13 rent ledger statement. Kindly arrange settlement of £2,100.00 to Sort Code 20-45-18 (Account ends 4821, Ref TEN-3074) within 7 days to prevent further escalation and Rent Guarantee Insurance claim filing.",
  "RGI Alert":
    "Dear {name},\n\nFormal condition-precedent notification under Rent Guarantee Insurance policy for tenancy TEN-3074 (19B Docklands Quay, E14 9TU), submitted 4 days ahead of the 15 Dec 2026 SLA cutoff.\n\nUnpaid rent principal: £2,100.00 (16 days overdue). Attached pack includes signed AST, Deed of Guarantee, referencing pass certificates, TDS deposit protection proof, live rent ledger, and complete Stage 1 to Stage 3 delivery audit logs.",
}

export const ARREARS_DRAFT_ATTACHMENT: EmailAttachment = {
  name: "TEN-3074-Live-Rent-Ledger-and-Audit-Pack.pdf",
  size: "418 KB",
}

export const ARREARS_SEARCH_TICKETS: Ticket[] = [
  {
    id: "TEN-3074",
    title: "Day 16 Stage 3 RGI SLA (4d left) £2,100.00 overdue",
    customer: "Marcus Holloway (19B Docklands Quay)",
    status: "open",
    owner: "riley",
    priority: 4,
    channel: "email",
    updated: "16d overdue",
  },
  {
    id: "TEN-3051",
    title: "Section 8 Ground 8 Ready (3.0m) £7,350.00 overdue",
    customer: "Elena Petrova & T. Kowalski (71 Earls Court Rd)",
    status: "open",
    owner: "riley",
    priority: 4,
    channel: "phone",
    updated: "74d overdue",
  },
  {
    id: "TEN-3068",
    title: "UC APA Statutory Hold (£1,850 pending DWP disregard)",
    customer: "Hannah Osei (33 Westbourne Grove)",
    status: "pending",
    owner: "noor",
    priority: 3,
    channel: "chat",
    updated: "Hold until 28 Dec",
  },
  {
    id: "TEN-3082",
    title: "Active Payment Plan (£1,950 + £325/mo, 1/3 paid)",
    customer: "Callum Reid (8 South Quay Plaza)",
    status: "pending",
    owner: "sam",
    priority: 2,
    channel: "email",
    updated: "Next 01 Jan",
  },
  {
    id: "TEN-3102",
    title: "Day 8 Stage 2 HMO Shortfall (£1,100.00 + Guarantor warn)",
    customer: "Chloe Barker & Sharers (104 Westferry Rd)",
    status: "open",
    owner: "kai",
    priority: 3,
    channel: "phone",
    updated: "8d overdue",
  },
  {
    id: "TEN-3091",
    title: "Day 4 Stage 1 Friendly Reminder (£2,650.00 overdue)",
    customer: "Oliver & Grace Sutton (18 Holland Park Ave)",
    status: "open",
    owner: "noor",
    priority: 2,
    channel: "email",
    updated: "4d overdue",
  },
]

export const ARREARS_RECOVERY_BANDS: GaugeBand[] = [
  { to: 75, label: "High arrears", tone: "destructive" },
  { to: 89, label: "Recovering", tone: "warning" },
  { to: 100, label: "Healthy", tone: "success" },
]
