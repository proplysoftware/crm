import { Schema } from "effect"
import { Day, Amount } from "../lettings"
export { Day, Amount }

export const limits = {
  key: 256,
  label: 240,
  notes: 5000,
  signers: 24,
  body: 100000,
  pdf: 8 * 1024 * 1024,
  lines: 500,
  maxDelay: 2147483647,
} as const
export const Name = Schema.NonEmptyString.check(
  Schema.isMaxLength(limits.label),
  Schema.isTrimmed(),
  Schema.isPattern(/^[^\p{Cc}]+$/u),
)
export const Notes = Schema.NonEmptyString.check(
  Schema.isMaxLength(limits.notes),
  Schema.isTrimmed(),
)
export const Positive = Amount.check(Schema.isGreaterThanBigInt(0n))
export const Signed = Schema.BigIntFromString
export const Bank = Schema.Literals(["client_account", "deposit_account", "office_account"])
export type Bank = typeof Bank.Type
export const Account = Schema.Literals([
  "client_bank",
  "tenant_receivable",
  "landlord_payable",
  "contractor_payable",
  "deposit_held",
  "agency_commission",
  "vat_control",
  "suspense",
  "agency_expense",
  "bad_debt",
  "rgi_subrogation",
  "former_tenant_debt",
  "insurer_receivable",
  "tenant_reimbursement_payable",
  "office_float",
  "sales_receivable",
  "block_receivable",
  "late_interest",
])
export type Account = typeof Account.Type
const opt = Schema.optional
const nullable = Schema.NullOr
export const Line = Schema.Struct({
  account: Account,
  debitPence: Amount,
  creditPence: Amount,
  bank: opt(Bank),
  partyId: opt(Name),
  tag: opt(Name),
})
export type Line = typeof Line.Type
export const Key = Schema.NonEmptyString.check(Schema.isMaxLength(limits.key), Schema.isTrimmed())
export const Branch = { branchId: Name }
export const Request = { ...Branch, idempotencyKey: Key }
export const Journal = Schema.Struct({
  ...Request,
  propertyId: nullable(Name),
  tenancyId: nullable(Name),
  entryDate: Day,
  sourceType: Name,
  sourceId: Name,
  description: Notes,
  lines: Schema.Array(Line).check(Schema.isMinLength(2), Schema.isMaxLength(limits.lines)),
})
export type Journal = typeof Journal.Type
export const Vat = Schema.Literals(["standard", "reduced", "zero_rated", "exempt"])
export type Vat = typeof Vat.Type
export const ChargeKind = Schema.Literals([
  "rent_demand",
  "tenant_invoice",
  "landlord_invoice",
  "deposit_invoice",
  "contractor_invoice",
  "late_interest",
])
export const Charge = Schema.Struct({
  ...Request,
  tenancyId: Name,
  kind: ChargeKind,
  dueDate: Day,
  description: Name,
  amountPence: Positive,
  vat: Vat,
  inclusive: Schema.Boolean,
  contractorId: opt(Name),
  excludeFromArrears: opt(Schema.Boolean),
  showInArrearsAfterDays: opt(
    Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: limits.maxDelay })),
  ),
})
export type Charge = typeof Charge.Type
export const Split = Schema.Struct({ invoiceId: Name, amountPence: Positive })
export type Split = typeof Split.Type
const Splits = Schema.Array(Split).check(Schema.isMaxLength(limits.lines))
export const Receipt = Schema.Struct({
  ...Request,
  tenancyId: Name,
  kind: Schema.Literals(["rent_receipt", "deposit_receipt", "landlord_receipt"]),
  paymentDate: Day,
  reference: Name,
  amountPence: Positive,
  allocations: opt(Splits),
})
export type Receipt = typeof Receipt.Type
export const PropertyReceipt = Schema.Struct({
  ...Request,
  propertyId: Name,
  tenancyId: Schema.Null,
  kind: Schema.Literal("landlord_receipt"),
  reference: Name.check(Schema.isPattern(/^TOP-.+/)),
  amountPence: Positive,
  paymentDate: Day,
})
export const PostedReceipt = Schema.Union([Receipt, PropertyReceipt])
export const Allocate = Schema.Struct({
  ...Request,
  paymentId: Name,
  allocations: Splits.check(Schema.isMinLength(1)),
})
export const Reverse = Schema.Struct({ ...Request, paymentId: Name, reason: Notes })
export const Cancel = Schema.Struct({ ...Request, invoiceId: Name, reason: Notes })
export const Protect = Schema.Struct({
  ...Request,
  invoiceId: Name,
  scheme: Schema.Literals(["DPS", "TDS", "mydeposits"]),
  reference: Name,
  insured: Schema.Boolean,
  informationServed: Schema.Boolean,
})
export const Reconcile = Schema.Struct({
  ...Request,
  bank: Bank,
  statementDate: Day,
  closingPence: Signed,
  paymentIds: Schema.Array(Name),
  zeroMovement: Schema.Boolean,
})
export const Billing = Schema.Struct({
  ...Request,
  tenancyId: Name,
  feeBps: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 10000 })),
  autoBill: Schema.Boolean,
  vatRegistered: Schema.Boolean,
})
export const Refund = Schema.Struct({
  ...Request,
  paymentId: Name,
  amountPence: Positive,
  reason: Notes,
})
const batch = <S extends Schema.Top>(schema: S) =>
  Schema.Array(schema).check(Schema.isMinLength(1), Schema.isMaxLength(limits.lines))
export const DemandBatch = Schema.Struct({
  ...Request,
  periods: batch(Schema.Struct({ tenancyId: Name, dueDate: Day, version: Schema.Int })),
})
export const ReceiptBatch = Schema.Struct({
  ...Request,
  paymentDate: Day,
  reference: Name,
  balances: batch(Split),
})
export const SendInvoice = Schema.Struct({ ...Request, invoiceId: Name, email: Name })
export const PrivacyBasis = Schema.Literals(["erasure_request", "retention_expired"])
export const AnonymiseParty = Schema.Struct({
  ...Request,
  partyId: Name,
  confirmName: Name,
  basis: PrivacyBasis,
  reviewed: Schema.Literal(true),
})
export const FinancialCommand = Schema.Union([
  Schema.Struct({ action: Schema.Literal("anonymise"), input: AnonymiseParty }),
  Schema.Struct({ action: Schema.Literal("demands"), input: DemandBatch }),
  Schema.Struct({ action: Schema.Literal("receive_batch"), input: ReceiptBatch }),
  Schema.Struct({ action: Schema.Literal("email_invoice"), input: SendInvoice }),
  Schema.Struct({ action: Schema.Literal("charge"), input: Charge }),
  Schema.Struct({ action: Schema.Literal("receive"), input: Receipt }),
  Schema.Struct({ action: Schema.Literal("allocate"), input: Allocate }),
  Schema.Struct({ action: Schema.Literal("reverse"), input: Reverse }),
  Schema.Struct({ action: Schema.Literal("cancel"), input: Cancel }),
  Schema.Struct({ action: Schema.Literal("protect"), input: Protect }),
  Schema.Struct({ action: Schema.Literal("reconcile"), input: Reconcile }),
  Schema.Struct({ action: Schema.Literal("billing"), input: Billing }),
  Schema.Struct({ action: Schema.Literal("refund"), input: Refund }),
])
export type FinancialCommand = typeof FinancialCommand.Type
export const TenancySource = Schema.Struct({
  tenancyId: Name,
  propertyId: Name,
  tenantId: Name,
  landlordId: Name,
  reference: Name,
  retentionPence: Amount,
  rentPence: Amount,
  frequency: Schema.Literals(["weekly", "monthly"]),
  count: Schema.Int.check(Schema.isGreaterThan(0)),
  nextDue: nullable(Day),
  serviceLevel: Name,
  status: Name,
})
export type TenancySource = typeof TenancySource.Type
export const AccountsView = Schema.Struct({
  today: Day,
  connected: Schema.Boolean,
  horizon: Day,
  pendingPurges: Schema.Int,
  tenancies: Schema.Array(
    Schema.Struct({
      ...TenancySource.fields,
      version: Schema.Int,
      feeBps: Schema.Int,
      fixedFeePence: nullable(Amount),
      vatRegistered: Schema.Boolean,
      autoBill: Schema.Boolean,
      address: Schema.String,
    }),
  ),
  banks: Schema.Array(
    Schema.Struct({ bank: Bank, balance: Signed, closing: Signed, lastDate: nullable(Day) }),
  ),
  trial: Schema.Array(Schema.Struct({ account: Account, debit: Amount, credit: Amount })),
  invoices: Schema.Array(
    Schema.Struct({
      id: Name,
      invoiceNumber: Name,
      partyId: nullable(Name),
      email: nullable(Schema.String),
      kind: Name,
      tenancyId: nullable(Name),
      description: Schema.String,
      dueDate: Day,
      totalPence: Amount,
      vatPence: Amount,
      balancePence: Amount,
      status: Name,
      tdpReference: nullable(Name),
      tdpScheme: nullable(Name),
      insured: nullable(Schema.Boolean),
      informationServed: Schema.Boolean,
    }),
  ),
  payments: Schema.Array(
    Schema.Struct({
      id: Name,
      bank: Bank,
      reference: Schema.String,
      kind: Name,
      tenancyId: nullable(Name),
      paymentDate: Day,
      direction: Name,
      amountPence: Amount,
      unallocatedPence: Amount,
      reconciled: Schema.Boolean,
      statementDate: nullable(Day),
      reversed: Schema.Boolean,
      locked: Schema.Boolean,
      allocations: Schema.Array(Split),
    }),
  ),
  reconciliations: Schema.Array(
    Schema.Struct({ bank: Bank, date: Day, opening: Signed, closing: Signed, count: Schema.Int }),
  ),
})
export type AccountsView = typeof AccountsView.Type
export const Presence = Schema.Struct({ present: Schema.Boolean })
export const Totals = Schema.Struct({ value: Signed })
export const TrialRow = Schema.Struct({ account: Account, debit: Amount, credit: Amount })
export const Booking = Schema.Struct({ id: Name })
export const RentChange = Schema.Struct({
  revisionId: Name,
  organisationId: Name,
  branchId: Name,
  propertyId: Name,
  tenancyId: Name,
  caseId: Name,
  previousRentPence: Amount,
  newRentPence: Amount,
  effectiveDate: Day,
  previousFeePence: Amount,
  feePence: Amount,
  previousVatPence: Amount,
  vatPence: Amount,
  reverses: nullable(Name),
  transition: Schema.Array(Schema.Struct({ from: Day, through: Day, rentPence: Amount })),
})
export type RentChange = typeof RentChange.Type
export const Release = Schema.Struct({
  ...Request,
  tenancyId: Name,
  amountPence: Positive,
  recipient: Schema.Literals(["tenant", "landlord", "disputed", "arrears"]),
  invoiceId: opt(Name),
  fromDispute: opt(Schema.Boolean),
  reference: Name,
  scheme: Schema.Literals(["insured", "custodial"]),
})
export const Holding = Schema.Struct({
  ...Request,
  entryId: Name,
  tenancyId: nullable(Name),
  amountPence: Positive,
  target: Schema.Literals(["rent", "deposit", "refund", "retain"]),
  propertyId: opt(Name),
  reference: Name,
})
export const Debt = Schema.Struct({
  ...Request,
  invoiceId: Name,
  amountPence: Positive,
  reason: Notes,
  kind: Schema.Literals([
    "former_tenant_transfer",
    "bad_debt_write_off",
    "former_tenant_debt_recovery",
    "interest_waiver",
  ]),
})
export const SalesCharge = Schema.Struct({
  ...Request,
  organisationId: Name,
  propertyId: Name,
  propertySaleId: Name,
  partyId: Name,
  kind: Schema.Literals([
    "sales_commission",
    "auction_reservation_fee",
    "sales_adjustment",
    "sales_credit",
  ]),
  netPence: Amount,
  vatPence: Amount,
  currencyCode: Schema.Literal("GBP"),
  dueDate: Day,
  reference: Name,
  originalChargeId: opt(Name),
})
export const SalesDue = Schema.Struct({
  ...Request,
  organisationId: Name,
  propertySaleId: Name,
  chargeId: Name,
  dueDate: Day,
})
export const MaintenanceInvoice = Schema.Struct({
  ...Request,
  propertyId: nullable(Name),
  blockId: nullable(Name),
  tenancyId: nullable(Name),
  landlordId: nullable(Name),
  workOrderId: Name,
  contractorId: Name,
  supplierInvoiceNumber: Name,
  documentId: Name,
  entryDate: Day,
  netPence: Amount,
  vatPence: Amount,
  landlordPence: Amount,
  tenantPence: Amount,
  agencyPence: Amount,
  blockPence: Amount,
  costCodeId: nullable(Name),
  markupNetPence: Amount,
  markupVatPence: Amount,
})
export const MaintenanceDispute = Schema.Struct({
  ...Request,
  organisationId: Name,
  partyId: Name,
  tenancyId: Name,
  tenantInvoiceId: Name,
  reason: Notes,
})
export const MaintenanceAdjustment = Schema.Struct({
  ...Request,
  tenantInvoiceId: Name,
  action: Schema.Literals(["disputed", "upheld", "reduced", "waived"]),
  creditPence: Amount,
  reason: Notes,
})

export const RentAbatement = Schema.Struct({
  organisationId: Name,
  branchId: Name,
  tenancyId: Name,
  decantId: Name,
  startDate: Day,
  endDate: Schema.NullOr(Day),
  percentBps: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 10000 })),
  permanent: Schema.Boolean,
})
export type RentAbatement = typeof RentAbatement.Type

export const MaintenanceReversal = Schema.Struct({
  ...Request,
  invoiceId: Name,
  workOrderId: Name,
  reason: Notes,
})
export const RentGrace = Schema.Struct({
  organisationId: Name,
  branchId: Name,
  tenancyId: Name,
  dueDate: Day,
  days: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: limits.maxDelay })),
})
