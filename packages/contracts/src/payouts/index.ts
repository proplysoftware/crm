import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { Forbidden, LettingsServiceLevel, SignedInSession, StaffSession } from "../appraisal"

import { Day as BusinessDate, Amount as amount, Id as id } from "../lettings"
export { BusinessDate }
const evidence = Schema.NonEmptyString.check(Schema.isMaxLength(300), Schema.isPattern(/\S/))
const reference = Schema.NonEmptyString.check(Schema.isPattern(/^[A-Z0-9][A-Z0-9 ./_-]{0,63}$/))
const nullable = Schema.NullOr
const money = Schema.BigIntFromString
const positive = amount.check(Schema.makeFilter((n) => n > 0n))
const hash = Schema.String.check(Schema.isPattern(/^[a-f0-9]{64}$/))
const tax = Schema.Literals(["uk_resident", "overseas_withholding", "overseas_exempt"])
export const region = Schema.Literals(["england-and-wales", "scotland", "northern-ireland"])
export const cadence = Schema.Literals([
  "monthly_eom",
  "weekly",
  "twice_monthly",
  "quarterly",
  "quarter_days",
  "on_receipt",
  "move_in_only",
])
const rail = Schema.Literals(["bacs", "faster_payments"])
const hold = Schema.Literals([
  "aml_missing",
  "bank_change_cooldown",
  "negative_balance",
  "dispute_retention",
])
const bankStatus = Schema.Literals([
  "pending_verification",
  "verified",
  "rejected_by_bank",
  "superseded",
])
const ids = Schema.Array(id).check(
  Schema.isMinLength(1),
  Schema.makeFilter((values) => new Set(values).size === values.length),
)
const holiday = Schema.Struct({ events: Schema.Array(Schema.Struct({ date: BusinessDate })) })
export const HolidayFeed = Schema.Struct({
  "england-and-wales": holiday,
  scotland: holiday,
  "northern-ireland": holiday,
})
export type Region = typeof region.Type
export type Cadence = typeof cadence.Type
export type Rail = typeof rail.Type
export type HoldReason = typeof hold.Type
export type BankStatus = typeof bankStatus.Type
export const BankDetails = Schema.Struct({
  holder: Schema.String.check(Schema.isPattern(/^[\p{L}\p{N}][\p{L}\p{N} &'.,()/-]{0,69}$/u)),
  sortCode: Schema.String.check(Schema.isPattern(/^\d{6}$/)),
  accountNumber: Schema.String.check(Schema.isPattern(/^\d{8}$/)),
})
export const OwnerTerms = Schema.Struct({
  partyId: id,
  tax,
  exemption: nullable(evidence),
  exemptFrom: nullable(BusinessDate),
})
export type OwnerTerms = typeof OwnerTerms.Type
export const Breakdown = Schema.Struct({
  rent: money,
  other: money,
  opening: money,
  fee: money,
  vat: money,
  expenses: money,
  preTax: money,
  taxable: money,
  tax: money,
  loss: money,
  floatDelta: money,
  float: money,
  retentionDelta: money,
  retention: money,
  available: money,
  payout: money,
  carry: money,
  outcome: Schema.Literals([
    "PayoutEligible",
    "ZeroHold",
    "BelowThresholdCarryForward",
    "Deficit_TopUpRequired",
  ]),
})
export type Breakdown = typeof Breakdown.Type
const itemKind = Schema.Literals([
  "rent",
  "recharge",
  "fee",
  "contractor",
  "adjustment",
  "landlord_receipt",
])
const validTenancy = Schema.makeFilter<{
  readonly kind: string
  readonly tenancyId: string | null
}>(
  (item) =>
    item.tenancyId !== null ||
    item.kind === "contractor" ||
    item.kind === "fee" ||
    item.kind === "landlord_receipt",
)
export const SourceSnapshot = Schema.Struct({
  id,
  kind: itemKind,
  amount: money,
  date: BusinessDate,
  tenancyId: nullable(id),
}).check(validTenancy)
export const Snapshot = Schema.Struct({
  owner: Schema.String,
  address: Schema.String,
  shareBps: Schema.Int,
  breakdown: Breakdown,
  sources: Schema.Array(SourceSnapshot),
  final: Schema.Boolean,
})
export type Snapshot = typeof Snapshot.Type
export const StatementItem = Schema.Struct({
  id,
  kind: itemKind,
  tenancyId: nullable(id),
  propertyId: id,
  amountPence: Schema.BigInt,
  vatPence: Schema.BigInt,
  date: BusinessDate,
  paid: Schema.Boolean,
  contractorId: nullable(id),
  pairedDemandId: nullable(id),
  pairedDemandTotalPence: nullable(Schema.BigInt),
  pairedDemandClearedPence: nullable(Schema.BigInt),
}).check(validTenancy)
export type StatementItem = typeof StatementItem.Type
export const StatementItems = Schema.Array(StatementItem)
export const StoredItems = Schema.Array(
  Schema.Struct({
    ...StatementItem.fields,
    amountPence: money,
    vatPence: money,
    pairedDemandTotalPence: nullable(money),
    pairedDemandClearedPence: nullable(money),
  }).check(validTenancy),
)
export const SequenceRows = Schema.Array(Schema.Struct({ value: Schema.Int }))
const command = <const T extends string, F extends Schema.Struct.Fields>(tag: T, fields: F) =>
  Schema.TaggedStruct(tag, fields)
const property = { propertyId: id }
const statement = { statementId: id }
const run = { runId: id }
const versioned = { ...statement, revision: hash }
const schedule = {
  cadence,
  region,
  firstDue: BusinessDate,
  minimumBalance: amount,
  threshold: positive,
  emitZero: Schema.Boolean,
}
const bankVerification = {
  bankId: id,
  callbackPhone: Schema.NonEmptyString.check(Schema.isMaxLength(35)),
  match: Schema.Literals(["exact_match", "close_match", "no_match"]),
  evidence,
  document: nullable(evidence),
}

const releaseRequest = Schema.Struct({ id, requester: id, reason: evidence, until: Schema.String })
export const BankProof = Schema.Struct({
  ...bankVerification,
  release: Schema.optionalKey(releaseRequest),
  approval: Schema.optionalKey(Schema.Struct({ approver: id, reason: evidence })),
})
export type BankProof = typeof BankProof.Type
export const PayoutCommand = Schema.Union([
  command("configureSchedule", {
    ...property,
    ...schedule,
    instructionId: id,
    owners: Schema.Array(OwnerTerms),
    depositResolved: Schema.Boolean,
  }),
  command("changeSchedule", { ...property, ...schedule, retention: amount, reason: evidence }),
  command("issueTaxCertificate", {
    ...statement,
    yearEnd: BusinessDate,
    tax: positive,
    ownerAddress: evidence,
    agencyAddress: evidence,
    declaration: Schema.Literal(true),
  }),
  command("setApprovalLimit", { userId: id, limit: amount }),
  command("grantPortalAccess", { partyId: id, userId: nullable(id), evidence }),
  command("reviewDeduction", {
    ...property,
    itemId: id,
    decision: Schema.Literals(["disputed", "approved"]),
    allowable: Schema.Boolean,
    evidence,
  }),
  command("upsertBankAccount", { partyId: id, ...BankDetails.fields }),
  command("verifyBankAccountChange", bankVerification),
  command("requestEarlyRelease", { bankId: id, reason: evidence }),
  command("approveEarlyRelease", { bankId: id, requestId: id, reason: evidence }),
  command("generateStatement", { ...property, cutoff: BusinessDate, final: Schema.Boolean }),
  command("releaseStatementHold", statement),
  command("deleteDraftStatement", statement),
  command("finalizeStatement", versioned),
  command("requestLandlordTopUp", versioned),
  command("recordClearedTopUp", {
    ...versioned,
    amount: positive,
    paymentDate: BusinessDate,
    bankMovementId: reference.check(Schema.isTrimmed()),
  }),
  command("confirmDeficitCarryForward", { ...versioned, evidence }),
  command("createPaymentRun", { statementIds: ids, rail }),
  command("reissuePayout", { ...statement, paymentId: id, rail }),
  command("submitPaymentRun", run),
  command("rejectPaymentRun", { ...run, reason: evidence }),
  command("cancelPaymentRun", {
    ...run,
    reason: evidence,
    unsubmitted: Schema.optionalKey(Schema.Boolean),
  }),
  command("approveAndExportBacs", run),
  command("confirmPaymentRun", { ...run, sha256: hash, bankReference: reference }),
  command("recordBacsReturn", {
    paymentId: id,
    date: BusinessDate,
    code: Schema.String.check(Schema.isPattern(/^[A-Z0-9]{1,12}$/)),
    bankReference: reference,
  }),
  command("createFeeSweepRun", { statementIds: ids }),
  command("confirmFeeSweep", { ...run, sha256: hash, bankReference: reference }),
])
export type PayoutCommand = typeof PayoutCommand.Type
export type Command<T extends PayoutCommand["_tag"]> = Extract<PayoutCommand, { _tag: T }>
export const PayoutRequest = Schema.Struct({
  branchId: id,
  key: Schema.String.check(Schema.isUUID()),
  command: PayoutCommand,
})
export type PayoutRequest = typeof PayoutRequest.Type
export const PayoutResult = Schema.Struct({ id, related: Schema.Array(id) })
export type PayoutResult = typeof PayoutResult.Type
export const StatementStatus = Schema.Literals([
  "draft",
  "held",
  "finalized",
  "settled_zero",
  "paid",
  "returned",
  "deleted",
])
export const RunStatus = Schema.Literals([
  "draft",
  "awaiting_dual_approval",
  "exported",
  "completed",
  "cancelled",
])
export const RunRail = Schema.Literals(["bacs", "faster_payments", "fee_sweep"])
const statementFields = {
  id,
  number: nullable(Schema.String),
  cutoff: BusinessDate,
  status: StatementStatus,
  snapshot: Snapshot,
  sha256: nullable(hash),
  settledAt: nullable(Schema.String),
}
export const OwnerStatement = Schema.Struct({
  ...statementFields,
  taxCertificate: nullable(Schema.String),
})
export type OwnerStatement = typeof OwnerStatement.Type
export const StaffStatement = Schema.Struct({
  ...statementFields,
  propertyId: id,
  ownerId: id,
  hold: nullable(hold),
  revision: hash,
  runId: nullable(id),
  paymentId: nullable(id),
  reconciled: Schema.Boolean,
  sweepId: nullable(id),
  topUp: nullable(amount),
  topUpReference: nullable(id),
  carryApproved: Schema.Boolean,
})
const plan = Schema.Struct({
  propertyId: id,
  address: Schema.String,
  instructionId: id,
  service: LettingsServiceLevel,
  owners: Schema.Array(Schema.Struct({ id, name: Schema.String, share: nullable(Schema.Number) })),
  cadence: nullable(cadence),
  region,
  minimumBalance: amount,
  threshold: amount,
  retention: amount,
  due: nullable(BusinessDate),
  completed: Schema.Boolean,
  emitZero: Schema.Boolean,
})
const runView = Schema.Struct({
  id,
  status: RunStatus,
  rail: RunRail,
  maker: id,
  checker: nullable(id),
  senior: Schema.Boolean,
  automatic: Schema.Boolean,
  movementCount: Schema.Int,
  reconciledCount: Schema.Int,
  total: amount,
  sha256: nullable(hash),
  createdAt: Schema.String,
  items: Schema.Array(
    Schema.Struct({
      name: Schema.String,
      amount,
      reference: Schema.String,
      lastFour: nullable(Schema.String),
    }),
  ),
})
export const TaxReport = Schema.Struct({
  statementId: id,
  ownerId: id,
  yearEnd: BusinessDate,
  due: BusinessDate,
  tax: amount,
  issued: Schema.Boolean,
  quarters: Schema.Array(Schema.Struct({ end: BusinessDate, tax: amount })),
})
export type TaxReport = typeof TaxReport.Type
export const PayoutDesk = Schema.Struct({
  taxReports: Schema.Array(TaxReport),
  actorId: id,
  role: Schema.String,
  limit: amount,
  branchId: id,
  branches: Schema.Array(Schema.Struct({ id, name: Schema.String })),
  today: BusinessDate,
  attestedAt: nullable(Schema.String),
  bankingEnabled: Schema.Boolean,
  properties: Schema.Array(plan),
  statements: Schema.Array(StaffStatement),
  runs: Schema.Array(runView),
  payees: Schema.Array(
    Schema.Struct({
      id,
      name: Schema.String,
      bankId: nullable(id),
      status: nullable(bankStatus),
      lastFour: nullable(Schema.String),
      cooldownUntil: nullable(Schema.String),
      maker: nullable(id),
      earlyRelease: nullable(Schema.Struct({ request: nullable(releaseRequest) })),
      portalUser: nullable(id),
      portalCandidate: nullable(id),
      isOwner: Schema.Boolean,
    }),
  ),
  deductions: Schema.Array(
    Schema.Struct({
      propertyId: id,
      itemId: id,
      contractorId: id,
      amount,
      decision: nullable(Schema.String),
    }),
  ),
  staff: Schema.Array(Schema.Struct({ id, name: Schema.String, limit: amount })),
})
export type PayoutDesk = typeof PayoutDesk.Type
export const PayoutFile = Schema.Struct({
  name: Schema.String,
  base64: Schema.String,
  sha256: hash,
})
export type PayoutFile = typeof PayoutFile.Type
export const LedgerEvent = Schema.Struct({
  id,
  propertyId: Schema.optionalKey(id),
  partyId: Schema.optionalKey(id),
  amount: Schema.optionalKey(money),
  reason: Schema.optionalKey(Schema.String),
  related: Schema.optionalKey(Schema.Array(id)),
  sha256: Schema.optionalKey(hash),
  bankPaymentId: Schema.optionalKey(id),
  bankPaymentIds: Schema.optionalKey(Schema.Array(id)),
})
export type LedgerEvent = typeof LedgerEvent.Type
export class PayoutError extends Schema.TaggedError<PayoutError>()("PayoutError", {
  code: Schema.Literals([
    "INVALID_INPUT",
    "NOT_FOUND",
    "INVALID_TRANSITION",
    "INSUFFICIENT_CLEARED_FUNDS",
    "STALE_FEED",
    "HOLD",
    "VERSION_CONFLICT",
    "IDEMPOTENCY_CONFLICT",
    "APPROVAL_REQUIRED",
    "ACCOUNTING_UNAVAILABLE",
    "BANK_UNAVAILABLE",
    "RECONCILIATION_VARIANCE",
    "INTEGRITY_ERROR",
  ]),
  message: Schema.String,
}) {}
const error = Schema.Union([Forbidden, PayoutError])
export const PayoutRpcs = RpcGroup.make(
  Rpc.make("PayoutDesk", { payload: { branchId: nullable(id) }, success: PayoutDesk, error }),
  Rpc.make("PayoutAction", { payload: PayoutRequest.fields, success: PayoutResult, error }),
  Rpc.make("PayoutFile", {
    payload: { branchId: id, id, kind: Schema.Literals(["statement", "export", "top_up", "nrl6"]) },
    success: PayoutFile,
    error,
  }),
).middleware(StaffSession)
export const OwnerPayoutRpcs = RpcGroup.make(
  Rpc.make("MyTopUps", {
    payload: {},
    success: Schema.Array(
      Schema.Struct({
        ...statement,
        amount: positive,
        address: Schema.String,
        reference: Schema.String,
      }),
    ),
    error,
  }),
  Rpc.make("MyStatements", { payload: {}, success: Schema.Array(OwnerStatement), error }),
  Rpc.make("MyStatementPdf", {
    payload: {
      ...statement,
      kind: Schema.optionalKey(Schema.Literals(["statement", "nrl6", "top_up"])),
    },
    success: PayoutFile,
    error,
  }),
).middleware(SignedInSession)
