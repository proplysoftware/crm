import { Line } from "../accounting/money"
import { Schema as S } from "effect"
import {
  Action,
  Amount,
  Bps,
  Day,
  DecantTenancy,
  DecantType,
  Expense,
  Extension,
  Funding,
  FundingRequest,
  Instant,
  Intake,
  Offer,
  Policy,
  Ref,
  SignOff,
  Text,
  Vacate,
} from "./inputs"

export const DecantStatus = S.Literals([
  "Assessed",
  "AwaitingAuthorisation",
  "Authorised",
  "SourcingAccommodation",
  "PlacedInTemporary",
  "ExtensionRequested",
  "ReadyForReturn",
  "PostWorksHabitabilitySignOff",
  "ReturnedToProperty",
  "PermanentRehousing",
  "SurrenderAndNewTenancy",
  "CostReconciliation",
  "Closed",
  "Cancelled",
])
export type DecantStatus = typeof DecantStatus.Type
const opt = S.NullOr
export const SuitabilityOfferRecord = S.Struct({
  ...Offer.fields,
  id: Ref,
  criteriaFailed: S.Array(Text),
  status: S.Literals(["pending", "accepted", "reasonably_declined", "declined", "superseded"]),
})
export const Placement = S.Struct({
  id: Ref,
  unit: Text,
  nightlyRatePence: Amount,
  checkInDate: Day,
  checkoutDate: Day,
  bookingRef: Ref,
  offerId: opt(Ref),
  status: S.Literals(["active", "ending_transfer", "ended"]),
})
export type Placement = typeof Placement.Type
export const ExpenseRecord = S.Struct({
  ...Expense.fields,
  id: Ref,
  payer: opt(Funding),
  insurerPence: Amount,
  status: S.Literals(["pending", "approved", "rejected", "paid"]),
  paymentRef: opt(Ref),
})
export type ExpenseRecord = typeof ExpenseRecord.Type
export const DecantAbatement = S.Struct({
  organisationId: Ref,
  branchId: Ref,
  tenancyId: Ref,
  decantId: Ref,
  startDate: Day,
  endDate: opt(Day),
  percentBps: Bps,
  resumeAfter: opt(Instant),
  permanent: S.Boolean,
})
export type DecantAbatement = typeof DecantAbatement.Type

export const DecantPosting = S.Struct({
  branchId: Ref,
  propertyId: Ref,
  tenancyId: Ref,
  idempotencyKey: Ref,
  entryDate: Day,
  sourceType: S.Literals(["rent_abatement", "decant_expense", "decant_float", "decant_settlement"]),
  sourceId: Ref,
  description: Text,
  lines: S.Array(Line),
})
export type DecantPosting = typeof DecantPosting.Type
export const Posted = S.Struct({ id: Ref, request: DecantPosting })
export const Due = S.Struct({
  kind: S.Literals([
    "placement",
    "authorisation",
    "ratification",
    "agreement",
    "inspection",
    "extension",
    "escalation",
    "grace",
    "remedial",
    "refusal",
    "mandate",
    "policy",
    "transfer",
    "claim",
    "utilities",
  ]),
  dueAt: Instant,
  title: Text,
  alerted: S.Boolean,
})
export type Due = typeof Due.Type
export const Summary = S.Struct({
  id: Ref,
  reference: Ref,
  version: S.Int,
  status: DecantStatus,
  decantType: DecantType,
  branchId: Ref,
  propertyId: Ref,
  tenancyId: Ref,
  tenancyReference: Ref,
  address: Text,
  updatedAt: Instant,
  createdAt: Instant,
  nextDue: opt(Due),
  checkoutDate: opt(Day),
  approvedBudgetCapPence: Amount,
  committedSpendPence: Amount,
})
export type Summary = typeof Summary.Type
export const DecantCase = S.Struct({
  ...Summary.fields,
  tenancy: DecantTenancy,
  intake: Intake,
  mandate: opt(Ref),
  request: opt(FundingRequest),
  overrideUntil: opt(Instant),
  approvedAt: opt(Instant),
  offers: S.Array(SuitabilityOfferRecord),
  placements: S.Array(Placement),
  vacate: opt(Vacate),
  extension: opt(S.Struct({ ...Extension.fields, id: Ref })),
  retiredEnvelopes: S.optionalKey(S.Array(Ref)),
  envelopeId: opt(Ref),
  agreementRef: opt(Ref),
  interimConsent: opt(Ref),
  works: opt(S.Struct({ worksEvidence: Ref, completionPhotos: Ref })),
  returnDate: opt(Day),
  signOff: opt(SignOff),
  returnedAt: opt(Instant),
  liability: S.Literals(["tenant_fault_suspected", "tenant_fault_confirmed", "cleared"]),
  replacementTenancyId: opt(Ref),
  complaintOpen: S.Boolean,
  marketingHold: S.Boolean,
  abatement: opt(DecantAbatement),
  arrearsHeld: S.Boolean,
  creditPence: Amount,
  expenses: S.Array(ExpenseRecord),
  policy: opt(Policy),
  insurerDuePence: Amount,
  floatPence: Amount,
  settled: S.Boolean,
  postings: S.Array(Posted),
  tasks: S.Array(Due),
})
export type DecantCase = typeof DecantCase.Type
const ActionName = S.declare<keyof typeof Action.cases>(
  (v): v is keyof typeof Action.cases => typeof v === "string" && Object.hasOwn(Action.cases, v),
)
export const Timeline = S.Struct({
  version: S.Int,
  at: Instant,
  action: Ref,
  by: Ref,
  detail: opt(Text),
})
export const LinkKind = S.Literals(["authorisation", "extension", "consent", "offer"])
export type LinkKind = typeof LinkKind.Type
export const Detail = S.Struct({
  item: DecantCase,
  allowed: S.Array(ActionName),
  history: S.Array(Timeline),
  links: S.Array(LinkKind),
  files: S.Array(
    S.Struct({
      id: Ref,
      title: Text,
      category: Ref,
      createdAt: Instant,
      envelopeId: opt(Ref),
      status: opt(Ref),
    }),
  ),
})
export type Detail = typeof Detail.Type
export const Receipt = S.Struct({ id: Ref, version: S.Int })
export const CasePage = S.Struct({ items: S.Array(Summary), nextCursor: opt(Ref) })
export const LinkRequest = S.Struct({ id: Ref, expectedVersion: S.Int, kind: LinkKind })
export type LinkRequest = typeof LinkRequest.Type
export const PublicView = S.Struct({
  reference: Ref,
  kind: LinkKind,
  address: Text,
  status: DecantStatus,
  unit: opt(Text),
  checkInDate: opt(Day),
  checkoutDate: opt(Day),
  requestedCapPence: opt(Amount),
  rentAbatementBps: Bps,
  expiresAt: Instant,
})
export const Reply = S.Struct({ accept: S.Boolean, name: Ref, reason: opt(Text) })
export type Reply = typeof Reply.Type
export const ResidentView = S.Struct({
  id: Ref,
  reference: Ref,
  address: Text,
  status: DecantStatus,
  version: S.Int,
  agreementSigned: S.Boolean,
  canClaim: S.Boolean,
  unit: opt(Text),
  checkInDate: opt(Day),
  checkoutDate: opt(Day),
  returnDate: opt(Day),
  rentAbatementBps: Bps,
  offer: opt(S.Struct({ id: Ref, unit: Text, checkInDate: Day, checkoutDate: Day })),
})
export const ResidentExpense = S.Struct({
  ...Expense.fields,
  id: Ref,
  expectedVersion: S.Int,
  idempotencyKey: Ref,
})
export type ResidentExpense = typeof ResidentExpense.Type
export const ResidentOffer = S.Struct({
  id: Ref,
  expectedVersion: S.Int,
  idempotencyKey: Ref,
  offerId: Ref,
  accepted: S.Boolean,
  reason: opt(Text),
})
export type ResidentOffer = typeof ResidentOffer.Type
export class DecantError extends S.TaggedError<DecantError>()("DecantError", {
  code: S.Literals([
    "INVALID_INPUT",
    "INVALID_TRANSITION",
    "ACCESS_DENIED",
    "NOT_FOUND",
    "VERSION_CONFLICT",
    "IDEMPOTENCY_CONFLICT",
    "OPEN_CASE",
    "DOUBLE_CHARGE",
    "CAP_EXCEEDED",
    "HABITABILITY_SIGNOFF_INCOMPLETE",
    "EVIDENCE_REQUIRED",
    "DEPENDENCY_UNAVAILABLE",
    "LINK_INACTIVE",
    "GAP_NIGHTS",
    "LEDGER_BLOCKED",
  ]),
  message: S.String,
}) {}

export const attachmentLimit = 8 * 1024 * 1024
export const attachmentBase64Limit = 4 * Math.ceil(attachmentLimit / 3)
export const Attachment = S.Struct({
  id: Ref,
  name: Ref,
  mediaType: S.Literals(["application/pdf", "image/png", "image/jpeg"]),
  base64: S.NonEmptyString.check(
    S.isMaxLength(attachmentBase64Limit),
    S.isPattern(/^[A-Za-z0-9+/]+={0,2}$/),
  ),
})
export type Attachment = typeof Attachment.Type
export const CaseDocument = S.Struct({
  id: Ref,
  category: S.Literals(["decant_agreement", "mutual_surrender", "loss_adjuster_pack"]),
})
export type CaseDocument = typeof CaseDocument.Type
