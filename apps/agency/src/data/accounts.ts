import type {
  BillingCard,
  BillingInvoice,
  BillingInvoicePreview,
  BillingPlan,
  BillingUsage,
} from "@proply/ui/components/billing-overview"
import type { GoNoGoRequest } from "@proply/ui/components/go-no-go"
import type { IncidentUpdate } from "@proply/ui/components/incident-banner"
import type { SheetColumn, SheetRow } from "@proply/ui/components/mini-sheet"
import type {
  MoneyAccount,
  MoneyBill,
  MoneyBudget,
  MoneyTransaction,
} from "@proply/ui/components/money"
import type { PaymentCard } from "@proply/ui/components/payment-failed"
import type { GaugeBand } from "@proply/ui/components/radial-gauge"
import type { SplitPeriod } from "@proply/ui/components/split-card"
import type { BranchId } from "./lettings-applicants"

export const ACCOUNTS_CONFIG = {
  pencePerPound: 100,
  vatRateBps: 2000,
  nrlTaxRateBps: 2000,
  becCooldownHours: 48,
  defaultFloatPence: 20000,
  maxFloatOverridePounds: 5000,
  minPayoutThresholdPence: 2500,
  dualSignOffThresholdPence: 500000,
  defaultGoNoGoTimeoutSec: 90,
  draftUndoWindowMs: 5000,
  bacsReturnGraceSeconds: 2 * 86400 + 14 * 3600 + 22 * 60,
  bacsReturnGraceTotalSeconds: 5 * 86400,
  rentCollectionTargetPct: 98,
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

export type LandlordPayoutStatus =
  | "pending_review"
  | "finalized_locked"
  | "approved_bacs"
  | "on_hold_bec_lock"
  | "on_hold_deficit"
  | "bacs_returned"

export type PayoutServiceLevel = "Fully Managed" | "Rent Collection" | "Let Only"

export interface LandlordPayoutRecord {
  id: string
  statementNumber: string | null
  branchId: BranchId
  landlordName: string
  ownershipSummary: string
  propertyAddress: string
  postcode: string
  serviceLevel: PayoutServiceLevel
  cadence: "Monthly EOM" | "On Receipt" | "Quarterly"
  clearedRentPence: number
  managementFeeRateBps: number
  agencyFeesNetPence: number
  agencyFeesVatPence: number
  contractorDeductionsPence: number
  isNonResidentLandlord: boolean
  nrlExempt: boolean
  nrlOwnerShareBps: number
  nrlTaxWithheldPence: number
  minimumFloatPence: number
  currentlyHeldFloatPence: number
  floatTopUpDeltaPence: number
  netAvailableToPayPence: number
  bankSortCode: string
  bankAccountMask: string
  becLockHoursRemaining: number | null
  bacsReturnCode: string | null
  status: LandlordPayoutStatus
}

export function recalculatePayoutWithFloat(
  record: LandlordPayoutRecord,
  newTargetFloatPence: number,
): LandlordPayoutRecord {
  const preTaxNetPence =
    record.clearedRentPence -
    record.agencyFeesNetPence -
    record.agencyFeesVatPence -
    record.contractorDeductionsPence
  const floatDeltaPence = newTargetFloatPence - record.currentlyHeldFloatPence
  const netAvailableToPayPence = preTaxNetPence - record.nrlTaxWithheldPence - floatDeltaPence
  return {
    ...record,
    minimumFloatPence: newTargetFloatPence,
    floatTopUpDeltaPence: floatDeltaPence,
    netAvailableToPayPence,
  }
}

export const INITIAL_LANDLORD_PAYOUTS: LandlordPayoutRecord[] = [
  {
    id: "pay-01",
    statementNumber: "STMT-2026-12-0041",
    branchId: "kensington",
    landlordName: "Fiona McAllister",
    ownershipSummary: "Sole Owner (100% UK Resident)",
    propertyAddress: "62 Abingdon Road",
    postcode: "W8 6AP",
    serviceLevel: "Fully Managed",
    cadence: "Monthly EOM",
    clearedRentPence: 580000,
    managementFeeRateBps: 1200,
    agencyFeesNetPence: 69600,
    agencyFeesVatPence: 13920,
    contractorDeductionsPence: 24000,
    isNonResidentLandlord: false,
    nrlExempt: true,
    nrlOwnerShareBps: 0,
    nrlTaxWithheldPence: 0,
    minimumFloatPence: 20000,
    currentlyHeldFloatPence: 20000,
    floatTopUpDeltaPence: 0,
    netAvailableToPayPence: 472480,
    bankSortCode: "40-11-18",
    bankAccountMask: "6192",
    becLockHoursRemaining: null,
    bacsReturnCode: null,
    status: "pending_review",
  },
  {
    id: "pay-02",
    statementNumber: "STMT-2026-12-0042",
    branchId: "canary-wharf",
    landlordName: "Daniel & Mei Chen",
    ownershipSummary: "Joint 70% UK / 30% Non-Exempt NRL",
    propertyAddress: "18B Pan Peninsula Square",
    postcode: "E14 9HN",
    serviceLevel: "Fully Managed",
    cadence: "Monthly EOM",
    clearedRentPence: 320000,
    managementFeeRateBps: 1000,
    agencyFeesNetPence: 32000,
    agencyFeesVatPence: 6400,
    contractorDeductionsPence: 30000,
    isNonResidentLandlord: true,
    nrlExempt: false,
    nrlOwnerShareBps: 3000,
    nrlTaxWithheldPence: 15096,
    minimumFloatPence: 20000,
    currentlyHeldFloatPence: 20000,
    floatTopUpDeltaPence: 0,
    netAvailableToPayPence: 236504,
    bankSortCode: "20-32-53",
    bankAccountMask: "3047",
    becLockHoursRemaining: null,
    bacsReturnCode: null,
    status: "pending_review",
  },
  {
    id: "pay-03",
    statementNumber: null,
    branchId: "mayfair",
    landlordName: "Grosvenor Estates Ltd",
    ownershipSummary: "UK Corporate (UBO AML Verified)",
    propertyAddress: "Flat 9, 44 Grosvenor Hill",
    postcode: "W1K 3QQ",
    serviceLevel: "Fully Managed",
    cadence: "Monthly EOM",
    clearedRentPence: 650000,
    managementFeeRateBps: 1000,
    agencyFeesNetPence: 65000,
    agencyFeesVatPence: 13000,
    contractorDeductionsPence: 42000,
    isNonResidentLandlord: false,
    nrlExempt: true,
    nrlOwnerShareBps: 0,
    nrlTaxWithheldPence: 0,
    minimumFloatPence: 50000,
    currentlyHeldFloatPence: 50000,
    floatTopUpDeltaPence: 0,
    netAvailableToPayPence: 530000,
    bankSortCode: "60-00-01",
    bankAccountMask: "8820",
    becLockHoursRemaining: 34,
    bacsReturnCode: null,
    status: "on_hold_bec_lock",
  },
  {
    id: "pay-04",
    statementNumber: "STMT-2026-12-0039",
    branchId: "canary-wharf",
    landlordName: "Thames Residential Holdings",
    ownershipSummary: "HMO 4-Room Consolidated",
    propertyAddress: "104 Westferry Road",
    postcode: "E14 8QB",
    serviceLevel: "Fully Managed",
    cadence: "Monthly EOM",
    clearedRentPence: 440000,
    managementFeeRateBps: 1400,
    agencyFeesNetPence: 61600,
    agencyFeesVatPence: 12320,
    contractorDeductionsPence: 36000,
    isNonResidentLandlord: false,
    nrlExempt: true,
    nrlOwnerShareBps: 0,
    nrlTaxWithheldPence: 0,
    minimumFloatPence: 20000,
    currentlyHeldFloatPence: 0,
    floatTopUpDeltaPence: 20000,
    netAvailableToPayPence: 310080,
    bankSortCode: "30-94-71",
    bankAccountMask: "1945",
    becLockHoursRemaining: null,
    bacsReturnCode: null,
    status: "finalized_locked",
  },
  {
    id: "pay-05",
    statementNumber: "STMT-2026-12-0040",
    branchId: "mayfair",
    landlordName: "Alistair Pemberton",
    ownershipSummary: "Sole Owner (Non-Exempt Overseas NRL 20%)",
    propertyAddress: "14 Cheyne Walk",
    postcode: "SW3 5RA",
    serviceLevel: "Rent Collection",
    cadence: "Monthly EOM",
    clearedRentPence: 420000,
    managementFeeRateBps: 800,
    agencyFeesNetPence: 33600,
    agencyFeesVatPence: 6720,
    contractorDeductionsPence: 0,
    isNonResidentLandlord: true,
    nrlExempt: false,
    nrlOwnerShareBps: 10000,
    nrlTaxWithheldPence: 75936,
    minimumFloatPence: 0,
    currentlyHeldFloatPence: 0,
    floatTopUpDeltaPence: 0,
    netAvailableToPayPence: 303744,
    bankSortCode: "16-00-15",
    bankAccountMask: "5510",
    becLockHoursRemaining: null,
    bacsReturnCode: null,
    status: "finalized_locked",
  },
  {
    id: "pay-06",
    statementNumber: "STMT-2026-11-0118",
    branchId: "kensington",
    landlordName: "Kensington Heritage Trust",
    ownershipSummary: "UK Trust (BACS Return Recovery)",
    propertyAddress: "29 Kensington Park Road",
    postcode: "W11 2EU",
    serviceLevel: "Fully Managed",
    cadence: "Monthly EOM",
    clearedRentPence: 360000,
    managementFeeRateBps: 1200,
    agencyFeesNetPence: 43200,
    agencyFeesVatPence: 8640,
    contractorDeductionsPence: 24160,
    isNonResidentLandlord: false,
    nrlExempt: true,
    nrlOwnerShareBps: 0,
    nrlTaxWithheldPence: 0,
    minimumFloatPence: 20000,
    currentlyHeldFloatPence: 20000,
    floatTopUpDeltaPence: 0,
    netAvailableToPayPence: 284000,
    bankSortCode: "20-45-99",
    bankAccountMask: "0419",
    becLockHoursRemaining: null,
    bacsReturnCode: "ARUDD-01",
    status: "bacs_returned",
  },
  {
    id: "pay-07",
    statementNumber: null,
    branchId: "canary-wharf",
    landlordName: "Priya & Rajesh Kapoor",
    ownershipSummary: "Joint 50/50 UK Resident (Deficit Hold)",
    propertyAddress: "88 Canary Riverside",
    postcode: "E14 8RP",
    serviceLevel: "Fully Managed",
    cadence: "Monthly EOM",
    clearedRentPence: 290000,
    managementFeeRateBps: 1000,
    agencyFeesNetPence: 29000,
    agencyFeesVatPence: 5800,
    contractorDeductionsPence: 385000,
    isNonResidentLandlord: false,
    nrlExempt: true,
    nrlOwnerShareBps: 0,
    nrlTaxWithheldPence: 0,
    minimumFloatPence: 20000,
    currentlyHeldFloatPence: 20000,
    floatTopUpDeltaPence: 0,
    netAvailableToPayPence: -129800,
    bankSortCode: "40-05-15",
    bankAccountMask: "7783",
    becLockHoursRemaining: null,
    bacsReturnCode: null,
    status: "on_hold_deficit",
  },
]

export const PAYOUT_BEC_INCIDENT_UPDATES: IncidentUpdate[] = [
  {
    id: "bec-1",
    stage: "investigating",
    at: "18:20",
    message:
      "Grosvenor Estates Ltd payout bank sort code updated to 60-00-01 (ends 8820). Automatic 48-hour BEC fraud lock applied to £5,300.00 payout.",
  },
  {
    id: "bec-2",
    stage: "identified",
    at: "08:42",
    message:
      "Morning Open Banking AISP feed reconciled at £0.00 variance. Out-of-band callback to pre-registered director mobile scheduled before dual sign-off release.",
  },
  {
    id: "bec-3",
    stage: "monitoring",
    at: "09:15",
    message:
      "34 hours remaining on mandatory BEC cooldown. Grosvenor Estates Ltd excluded from BACS Batch BACS-2026-12-01; all other verified statements unblocked.",
  },
]

export const BACS_BATCH_APPROVAL_REQUEST: GoNoGoRequest = {
  agent: "Maker: Tom Harrison (Accounts Clerk)",
  action:
    "export UK BACS Standard 18 batch BACS-2026-12-01 (£6,138.24 across 2 finalized landlords)",
  risk: "high",
  reason:
    "Maker-Checker control enforced: independent Checker sign-off required before bank file SHA-256 lock and office commission sweep.",
  preview: {
    type: "diff",
    file: "BACS-2026-12-01.std18 (ARLA CMP Cash Ceiling Verified: £0.00 variance)",
    lines: [
      {
        kind: "+",
        text: "STMT-2026-12-0039  Thames Residential Holdings   £3,100.80  (30-94-71 / 1945)",
      },
      {
        kind: "+",
        text: "STMT-2026-12-0040  Alistair Pemberton            £3,037.44  (16-00-15 / 5510)",
      },
      {
        kind: " ",
        text: "HMRC NRL Reserve   hmrc_nrl_payable (20%)          £759.36  (Ring-fenced)",
      },
      {
        kind: " ",
        text: "Float Retention    104 Westferry Rd top-up         £200.00  (Client CMP)",
      },
      {
        kind: " ",
        text: "Office Fee Sweep   agency_fee_transfer           £1,142.40  (Inc. £190.40 VAT)",
      },
      {
        kind: "-",
        text: "HOLD BEC-48H       Grosvenor Estates Ltd         £5,300.00  (Excluded from run)",
      },
    ],
  },
}

export const BACS_RETURN_CARDS: PaymentCard[] = [
  {
    id: "bacs-old",
    brand: "card",
    last4: "0419",
    expiry: "Closed",
    note: "Quarantined (ARUDD-01)",
  },
  {
    id: "bacs-verified",
    brand: "card",
    last4: "6408",
    expiry: "Verified",
    note: "CoP Matched + Dual Approved",
  },
]

export const BACS_RETURN_DECLINES: Record<string, string> = {
  "bacs-old": "Returned 10 Dec (ARUDD-01): Receiving bank reported account closed or transferred.",
}

export const BACS_RETURN_REASONS: string[] = [
  "Original finalized statement STMT-2026-11-0118 remains immutable and locked in Module 13.",
  "£2,840.00 inbound return posted to bacs_return_suspense and credited back to landlord_payable.",
  "Replacement Faster Payment queues under Confirmation of Payee (CoP) verified sort code 20-45-18.",
]

export const DISBURSEMENT_CYCLE_PLAN: BillingPlan = {
  name: "Monthly EOM Cycle",
  price: 13228.08,
  interval: "month",
  billed: "ARLA CMP Protected",
  renewsOn: "31 Dec 2026",
  seatsUsed: 4,
  seats: 7,
  includes: [
    "Strict cleared-funds cutoff verified via Open Banking AISP",
    "Automatic 20% HMRC NRL withholding on non-exempt overseas owners",
    "Per-property minimum float retention and CMP cash-ceiling lock",
  ],
}

export const DISBURSEMENT_CYCLE_NEXT: BillingInvoicePreview = {
  dueOn: "14 Dec 2026 (BACS Value Date)",
  cycleDay: 11,
  cycleLength: 31,
  lines: [
    { label: "Finalized landlord BACS payouts", amount: 6138.24 },
    { label: "Pending review landlord statements", amount: 7089.84 },
    { label: "HMRC NRL tax withholding reserve (20%)", amount: 910.32 },
    { label: "Earned agency commission & VAT sweep", amount: 2761.6 },
  ],
}

export const DISBURSEMENT_BANK_CARD: BillingCard = {
  holder: "PROPLY CLIENT MONEY TRUST",
  last4: "4821",
  expires: "20-45-18",
  kind: "UK BACS / FPS",
}

export const DISBURSEMENT_CYCLE_USAGE: BillingUsage[] = [
  {
    label: "Cleared rent allocated to December statements",
    used: 27700,
    limit: 30600,
    unit: "GBP",
    format: formatGbpWhole,
  },
  {
    label: "HMRC Q4 NRL tax reserve accrued",
    used: 8420,
    limit: 9200,
    unit: "GBP",
    format: formatGbpWhole,
  },
  {
    label: "Minimum property floats fully funded",
    used: 5,
    limit: 6,
    unit: "properties",
  },
]

export const DISBURSEMENT_STATEMENTS: BillingInvoice[] = [
  { id: "STMT-2026-12-0039", date: "11 Dec 2026", amount: 3100.8, status: "paid" },
  { id: "STMT-2026-12-0040", date: "11 Dec 2026", amount: 3037.44, status: "paid" },
  { id: "STMT-2026-12-0041", date: "11 Dec 2026", amount: 4724.8, status: "open" },
  { id: "STMT-2026-12-0042", date: "11 Dec 2026", amount: 2365.04, status: "open" },
  { id: "STMT-2026-11-0118", date: "28 Nov 2026", amount: 2840, status: "failed" },
]
