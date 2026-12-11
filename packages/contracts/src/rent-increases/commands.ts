import { Schema } from "effect"

import {
  CalendarDate,
  Charges,
  ContactAddress,
  Decision,
  Defect,
  Determination,
  Identifier,
  Instant,
  Method,
  Proposal,
  Referral,
  RENT_LIMITS,
  Rent,
  RentReviewSource,
  Service,
  TenancyId,
  Text,
  Version,
} from "./models"

export const CommandKey = Schema.Struct({ idempotencyKey: Identifier })
export const ReviewTarget = Schema.Struct({
  caseId: Identifier,
  version: Version,
  ...CommandKey.fields,
})
export const RentReviewSetup = Schema.Struct({
  tenancyId: TenancyId,
  ...CommandKey.fields,
  jurisdiction: Schema.Literal("england"),
  statutoryRegime: Schema.Literal("england_rra_2025"),
  agentName: Text,
  agentAddress: ContactAddress,
  landlordAddress: ContactAddress,
  agentEmail: Text,
  agentPhone: Text,
  periodAnchor: CalendarDate,
  firstIncrease: Schema.NullOr(CalendarDate),
  lastIncrease: Schema.NullOr(CalendarDate),
  charges: Charges,
  allowedServiceMethods: RentReviewSource.fields.allowedServiceMethods,
  emailConsents: Schema.Array(Identifier).check(Schema.isMaxLength(RENT_LIMITS.parties)),
  doNotEmail: Schema.Array(Identifier).check(Schema.isMaxLength(RENT_LIMITS.parties)),
  paymentMethod: RentReviewSource.fields.paymentMethod,
  paymentReference: Text,
  feeBps: RentReviewSource.fields.feeBps,
  fixedFeePence: RentReviewSource.fields.fixedFeePence,
  vatBps: RentReviewSource.fields.vatBps,
  nrlWithholding: Schema.Boolean,
  reviewFeePence: RentReviewSource.fields.reviewFeePence,
  authorityReference: Text,
})
export type RentReviewSetup = typeof RentReviewSetup.Type
export const ReviewCreate = Schema.Struct({ tenancyId: TenancyId, ...CommandKey.fields })
export type ReviewCreate = typeof ReviewCreate.Type
export const Evidence = Schema.String.check(
  Schema.isMinLength(8),
  Schema.isMaxLength(Math.ceil(RENT_LIMITS.evidenceBytes / 3) * 4),
  Schema.isPattern(/^JVBERi0[A-Za-z0-9+/]*={0,2}$/),
)
export const ReviewAction = Schema.Union([
  Schema.Struct({ type: Schema.Literal("proposal"), proposal: Proposal }),
  Schema.Struct({ type: Schema.Literal("request-approval") }),
  Schema.Struct({
    type: Schema.Literal("landlord-decision"),
    decision: Decision,
    evidence: Evidence,
  }),
  Schema.Struct({ type: Schema.Literal("reopen") }),
  Schema.Struct({ type: Schema.Literal("sign"), signature: Text }),
  Schema.Struct({
    type: Schema.Literal("serve"),
    dispatchedAt: Instant,
    proof: Service.fields.proof,
    witness: Text,
    evidence: Evidence,
    formHash: Text,
  }),
  Schema.Struct({ type: Schema.Literal("tenant-accept"), evidence: Evidence }),
  Schema.Struct({
    type: Schema.Literal("negotiate-lower"),
    rentPence: Rent,
    effectiveDate: CalendarDate,
    evidence: Evidence,
    withdrawalReference: Schema.NullOr(Text),
  }),
  Schema.Struct({
    type: Schema.Literal("tribunal-referral"),
    referral: Referral,
    evidence: Evidence,
  }),
  Schema.Struct({
    type: Schema.Literal("tribunal-determination"),
    determination: Determination,
    evidence: Evidence,
  }),
  Schema.Struct({
    type: Schema.Literal("tribunal-withdraw"),
    withdrawalDate: CalendarDate,
    evidence: Evidence,
  }),
  Schema.Struct({ type: Schema.Literal("apply") }),
  Schema.Struct({ type: Schema.Literal("withdraw"), reason: Text, evidence: Evidence }),
  Schema.Struct({ type: Schema.Literal("invalidate"), defect: Defect, reason: Text }),
  Schema.Struct({
    type: Schema.Literal("clone-reserve"),
    method: Method,
    plannedDispatchAt: Instant,
  }),
  Schema.Struct({
    type: Schema.Literal("remediate-invalid-applied"),
    defect: Defect,
    reason: Text,
    evidence: Evidence,
  }),
])
export type ReviewAction = typeof ReviewAction.Type
export const ReviewCommand = Schema.Struct({ ...ReviewTarget.fields, action: ReviewAction })
export type ReviewCommand = typeof ReviewCommand.Type
export const ReviewFilter = Schema.Struct({
  tenancyId: Schema.optionalKey(TenancyId),
  branchId: Schema.optionalKey(Identifier),
  cursor: Schema.optionalKey(Identifier),
})
export type ReviewFilter = typeof ReviewFilter.Type
export const ReviewPreview = Schema.Struct({
  tenancyId: TenancyId,
  method: Method,
  dispatchedAt: Instant,
})
export type ReviewPreview = typeof ReviewPreview.Type
export const ReviewLink = Schema.Struct({
  caseId: Identifier,
  partyId: Identifier,
  revoke: Schema.Boolean,
})
export type ReviewLink = typeof ReviewLink.Type
export const ReviewToken = Schema.String.check(Schema.isPattern(/^tok_[a-z2-7]{52}$/))
export const PortalAction = Schema.Union([
  Schema.Struct({ type: Schema.Literal("landlord-decision"), decision: Decision }),
  Schema.Struct({ type: Schema.Literal("tenant-accept") }),
])
export type PortalAction = typeof PortalAction.Type
export const PortalCommand = Schema.Struct({
  token: ReviewToken,
  action: PortalAction,
  ...CommandKey.fields,
})
export type PortalCommand = typeof PortalCommand.Type

export class RentReviewError extends Schema.TaggedError<RentReviewError>()("RentReviewError", {
  code: Schema.Literals([
    "LET_ONLY_NO_SERVICE_AUTHORITY",
    "ACTIVE_RENT_INCREASE_CASE_EXISTS",
    "CONTRACTUAL_RENT_REVIEW_VOID_ENGLAND_RRA",
    "TWELVE_MONTH_INTERVAL_NOT_MET",
    "TWO_MONTH_NOTICE_PERIOD_SHORT",
    "EFFECTIVE_DATE_NOT_PERIOD_START",
    "EMAIL_SERVICE_NOT_CONSENTED",
    "AGREED_RENT_EXCEEDS_NOTICE_PROPOSAL",
    "TRIBUNAL_REFERRAL_OUT_OF_TIME",
    "TRIBUNAL_BACKDATING_PROHIBITED_RRA",
    "DEPOSIT_TOP_UP_PROHIBITED_ON_RENT_INCREASE",
    "TFA_PROHIBITED_RENT_REVIEW_FEE",
    "TENANCY_ENDING_OR_INACTIVE",
    "CANNOT_WITHDRAW_APPLIED_INCREASE",
    "TRIBUNAL_RENT_EXCEEDS_PROPOSED_CAP",
    "HARDSHIP_DEFERRAL_EXCEEDS_STATUTORY_MAX",
    "INVALID_TRANSITION",
    "INVALID_INPUT",
    "STALE_REVIEW",
    "REVIEW_TOO_EARLY",
    "SERVICE_PROOF_REQUIRED",
    "UNSUPPORTED_TENANCY",
    "MISSING_AUTHORITY",
    "LINK_INACTIVE",
    "INVALID_DOCUMENT",
    "CALENDAR_UNAVAILABLE",
    "IDEMPOTENCY_CONFLICT",
    "TENANCY_UNAVAILABLE",
    "BILLING_UNAVAILABLE",
    "NOT_FOUND",
    "FORBIDDEN",
    "INVALID_STORED_DATA",
  ]),
  status: Schema.Int,
  message: Schema.String,
  earliestValidEffectiveDate: Schema.NullOr(CalendarDate),
}) {}
