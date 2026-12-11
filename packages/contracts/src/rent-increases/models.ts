import { Schema } from "effect"

import { LettingsServiceLevel, LongText, Postcode, RentFrequency } from "../appraisal"

export const RENT_LIMITS = {
  parties: 12,
  comparables: 20,
  idLength: 128,
  textLength: 200,
  evidenceBytes: 4 * 1024 * 1024,
  maxPence: 1_000_000_000n,
  maxBps: 10_000,
} as const

export const CalendarDate = Schema.String.check(
  Schema.isPattern(/^[12]\d{3}-\d{2}-\d{2}$/),
  Schema.makeFilter((date) => {
    const parsed = new Date(date)
    return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date
  }),
)
export const Instant = Schema.String.check(
  Schema.isPattern(/^[12]\d{3}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{3})?Z$/),
  Schema.makeFilter(
    (value) => Schema.is(CalendarDate)(value.slice(0, 10)) && Number.isFinite(Date.parse(value)),
  ),
)
export const Identifier = Schema.NonEmptyString.check(
  Schema.isMaxLength(RENT_LIMITS.idLength),
  Schema.isPattern(/^[a-zA-Z0-9_-]+$/),
)
export const TenancyId = Identifier.pipe(Schema.brand("RentReviewTenancyId"))
export type TenancyId = typeof TenancyId.Type
export const Text = Schema.NonEmptyString.check(
  Schema.isTrimmed(),
  Schema.isMaxLength(RENT_LIMITS.textLength),
  Schema.isPattern(/^[^\p{Cc}]+$/u),
)
export const Amount = Schema.BigIntFromString.check(
  Schema.isBetweenBigInt({ minimum: 0n, maximum: RENT_LIMITS.maxPence }),
)
export const Rent = Amount.check(Schema.isGreaterThanBigInt(0n))
const bps = Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: RENT_LIMITS.maxBps }))
export const Version = Schema.Int.check(Schema.isGreaterThan(0))
export const Method = Schema.Literals([
  "hand_delivery",
  "first_class_post",
  "recorded_plus_first_class",
  "email_consented",
])
export type Method = typeof Method.Type
export const Recipient = Schema.Struct({
  id: Identifier,
  name: Text,
  email: Schema.NullOr(Text.check(Schema.isPattern(/^[^\s@]+@[^\s@]+\.[^\s@]+$/))),
  doNotEmail: Schema.Boolean,
  serviceByEmailConsent: Schema.Boolean,
})
export type Recipient = typeof Recipient.Type
const recipients = Schema.Array(Recipient).check(
  Schema.isMinLength(1),
  Schema.isMaxLength(RENT_LIMITS.parties),
  Schema.makeFilter((rows) => new Set(rows.map((r) => r.id)).size === rows.length),
)
export const ContactAddress = Schema.Struct({
  line1: Text,
  line2: Schema.NullOr(Text),
  town: Text,
  county: Schema.NullOr(Text),
  postcode: Postcode,
})
export type ContactAddress = typeof ContactAddress.Type
export const Charges = Schema.Struct({
  councilTax: Amount,
  water: Amount,
  fuel: Amount,
  communications: Amount,
  fixedServices: Amount,
})
export type Charges = typeof Charges.Type
export const RentReviewLifecycle = Schema.Struct({
  organisationId: Identifier,
  branchId: Identifier,
  tenancyId: TenancyId,
  version: Version,
  status: Schema.Literals([
    "active",
    "notice_served",
    "ending",
    "holdover_possession",
    "terminated",
  ]),
  vacateDate: Schema.NullOr(CalendarDate),
})
export type RentReviewLifecycle = typeof RentReviewLifecycle.Type

export const RentReviewSource = Schema.Struct({
  ...RentReviewLifecycle.fields,
  reference: Text,
  propertyId: Identifier,
  address: ContactAddress,
  jurisdiction: Schema.Literals(["england", "wales", "scotland"]),
  tenancyType: Schema.Literals([
    "assured_periodic",
    "assured_shorthold",
    "hmo",
    "company_let",
    "non_assured",
    "excluded",
    "social",
    "agricultural",
  ]),
  statutoryRegime: Schema.Literals([
    "england_rra_2025",
    "common_law_company_let",
    "wales_renting_homes_2016",
    "scotland_prt_2016",
    "other",
  ]),
  serviceLevel: LettingsServiceLevel,
  instructionId: Identifier,
  ownersVerified: Schema.Boolean,
  owners: recipients,
  tenants: recipients,
  landlordAddress: ContactAddress,
  agentName: Text,
  agentAddress: ContactAddress,
  agentEmail: Text,
  agentPhone: Text,
  originalTermStartDate: CalendarDate,
  periodAnchor: CalendarDate,
  frequency: RentFrequency,
  firstIncrease: Schema.NullOr(CalendarDate),
  lastIncrease: Schema.NullOr(CalendarDate),
  rentPence: Rent,
  depositPence: Amount,
  charges: Charges,
  allowedServiceMethods: Schema.Array(Method).check(Schema.isMaxLength(4)),
  paymentMethod: Schema.Literals([
    "standing_order",
    "direct_debit",
    "bank_transfer",
    "bacs",
    "card",
  ]),
  paymentReference: Text,
  feeBps: bps,
  fixedFeePence: Schema.NullOr(Amount),
  vatBps: bps,
  nrlWithholding: Schema.Boolean,
  reviewFeePence: Amount,
})
export type RentReviewSource = typeof RentReviewSource.Type

export const Comparable = Schema.Struct({
  address: Text,
  rentPence: Rent,
  observedOn: CalendarDate,
  source: Text,
})
export const Proposal = Schema.Struct({
  proposedRentPence: Rent,
  effectiveDate: CalendarDate,
  method: Method,
  plannedDispatchAt: Instant,
  mechanism: Schema.Literals(["section_13_form_4a", "contractual", "informal"]),
  comparables: Schema.Array(Comparable).check(Schema.isMaxLength(RENT_LIMITS.comparables)),
  notes: LongText,
  charges: Charges,
  instructionReference: Schema.NullOr(Text),
})
export type Proposal = typeof Proposal.Type
export const DatePreview = Schema.Struct({
  deemedServiceDate: CalendarDate,
  minNoticeDate: CalendarDate,
  minAnniversaryDate: CalendarDate,
  earliestValidEffectiveDate: CalendarDate,
})
export type DatePreview = typeof DatePreview.Type
export const Defect = Schema.Literals([
  "SHORT_NOTICE_PERIOD",
  "PERIOD_MISALIGNMENT",
  "TWELVE_MONTH_BREACH",
  "UNCONSENTED_EMAIL_SERVICE",
  "DEFECTIVE_PARTY_OR_ADDRESS",
  "WRONG_STATUTORY_FORM",
  "EMAIL_BOUNCE_DEFECT_RISK",
])
export const DeliveryProof = Schema.Struct({
  partyId: Identifier,
  receipt: Text,
  tracking: Schema.NullOr(Text),
})
export const Service = Schema.Struct({
  dispatchedAt: Instant,
  deemedServiceDate: CalendarDate,
  challengeDeadline: CalendarDate,
  proof: Schema.Array(DeliveryProof).check(
    Schema.isMinLength(1),
    Schema.isMaxLength(RENT_LIMITS.parties),
  ),
  witness: Text,
  formHash: Text,
  evidenceId: Identifier,
})
export const Referral = Schema.Struct({
  submittedDate: CalendarDate,
  partyId: Identifier,
  reference: Text,
  lateAcceptanceReference: Schema.NullOr(Text),
})
export const Determination = Schema.Struct({
  determinationDate: CalendarDate,
  marketRentPence: Rent,
  orderedRentPence: Rent,
  effectiveDate: CalendarDate,
  hardship: Schema.Boolean,
})
export const Decision = Schema.Union([
  Schema.Struct({ decision: Schema.Literal("approve") }),
  Schema.Struct({
    decision: Schema.Literal("revise"),
    rentPence: Rent,
    effectiveDate: CalendarDate,
    reason: Text,
  }),
  Schema.Struct({
    decision: Schema.Literal("decline"),
    reason: Text,
    deferUntil: Schema.NullOr(CalendarDate),
  }),
])
export type Decision = typeof Decision.Type
export const ReviewStatus = Schema.Literals([
  "ReviewDue",
  "DraftProposed",
  "AwaitingLandlordApproval",
  "NoticeReady",
  "NoticeServed",
  "TenantAgreed",
  "NegotiatedLower",
  "ChallengedAtTribunal",
  "TribunalDetermined",
  "ScheduledForEffectiveDate",
  "EffectiveAndApplied",
  "LandlordDeclined",
  "Invalidated",
  "WithdrawnByLandlord",
])
export type ReviewStatus = typeof ReviewStatus.Type
export const Outcome = Schema.Struct({
  rentPence: Amount,
  effectiveDate: CalendarDate,
  basis: Schema.Literals([
    "explicit_tenant_consent",
    "statutory_uncontested_deemed",
    "negotiated_lower",
    "tribunal",
    "tribunal_withdrawn",
  ]),
})
export type Outcome = typeof Outcome.Type
export const ReviewState = Schema.Struct({
  status: ReviewStatus,
  proposal: Schema.NullOr(Proposal),
  revisionCount: Schema.Int,
  reason: Schema.NullOr(Text),
  approvedBy: Schema.Array(Identifier),
  approvedAt: Schema.NullOr(Instant),
  signedBy: Schema.NullOr(Text),
  signedAt: Schema.NullOr(Instant),
  formHash: Schema.NullOr(Text),
  service: Schema.NullOr(Service),
  acceptances: Schema.Array(Identifier),
  referral: Schema.NullOr(Referral),
  determination: Schema.NullOr(Determination),
  outcome: Schema.NullOr(Outcome),
  defect: Schema.NullOr(Defect),
  deferredUntil: Schema.NullOr(CalendarDate),
})
export type ReviewState = typeof ReviewState.Type
export const Projection = Schema.Struct({
  rentPence: Amount,
  feePence: Amount,
  vatPence: Amount,
  withholdingPence: Amount,
  netPence: Schema.BigIntFromString,
})
export type Projection = typeof Projection.Type
export const RentChange = Schema.Struct({
  revisionId: Identifier,
  propertyId: Identifier,
  organisationId: Identifier,
  branchId: Identifier,
  tenancyId: TenancyId,
  caseId: Identifier,
  previousRentPence: Amount,
  newRentPence: Amount,
  effectiveDate: CalendarDate,
  lastIncrease: Schema.NullOr(CalendarDate),
  firstIncrease: Schema.NullOr(CalendarDate),
  mechanism: Schema.Literals([
    "section_13_form_4a",
    "negotiated_lower",
    "tribunal",
    "defect_remediation_rollback",
    "tribunal_hold_rollback",
  ]),
  reverses: Schema.NullOr(Identifier),
  countsTowardsTwelveMonthClock: Schema.Boolean,
  depositImpact: Schema.Literal("no_change_non_retroactive"),
  depositOverNewCapAdvisory: Schema.Boolean,
  billing: Schema.NullOr(
    Schema.Struct({
      before: Projection,
      after: Projection,
      paymentMethod: RentReviewSource.fields.paymentMethod,
      graceUntil: Schema.NullOr(CalendarDate),
      transition: Schema.Array(
        Schema.Struct({ from: CalendarDate, through: CalendarDate, rentPence: Amount }),
      ),
    }),
  ),
})
export type RentChange = typeof RentChange.Type
export const ReviewEvent = Schema.Literals([
  "review_due",
  "proposed",
  "approval_requested",
  "revision_requested",
  "landlord_declined",
  "owner_approved",
  "reopened",
  "notice_ready",
  "signed",
  "notice_served",
  "tenant_accepted",
  "tenant_agreed",
  "negotiated_lower",
  "tribunal_referred",
  "tribunal_determined",
  "hardship_deferred",
  "tribunal_withdrawn",
  "scheduled",
  "applied",
  "withdrawn",
  "invalidated",
  "remediated",
  "tribunal_hold_rollback",
  "payment_notice",
  "link_issued",
  "link_revoked",
  "follow_up",
])
export type ReviewEvent = typeof ReviewEvent.Type
export const ReviewDocumentKind = Schema.Literals([
  "market_review",
  "form_4a",
  "signed_form_4a",
  "certificate",
  "confirmation",
  "evidence",
  "tribunal_pack",
  "withdrawal",
  "correction",
  "payment_notice",
])
export type ReviewDocumentKind = typeof ReviewDocumentKind.Type
export const ReviewDocument = Schema.Struct({
  id: Identifier,
  kind: ReviewDocumentKind,
  hash: Text,
  createdAt: Instant,
  voided: Schema.Boolean,
})
export const ReviewSummary = Schema.Struct({
  caseId: Identifier,
  tenancyId: TenancyId,
  branchId: Identifier,
  reference: Text,
  address: Schema.String,
  status: ReviewStatus,
  currentRentPence: Amount,
  proposedRentPence: Schema.NullOr(Amount),
  effectiveDate: Schema.NullOr(CalendarDate),
  frequency: RentFrequency,
  version: Version,
  updatedAt: Instant,
})
export const ReviewDetail = Schema.Struct({
  ...ReviewSummary.fields,
  state: ReviewState,
  source: RentReviewSource,
  today: CalendarDate,
  documents: Schema.Array(ReviewDocument),
  projection: Schema.NullOr(Projection),
  history: Schema.Array(
    Schema.Struct({
      event: ReviewEvent,
      at: Instant,
      actor: Schema.NullOr(Identifier),
      note: Schema.NullOr(Text),
    }),
  ),
  revisions: Schema.Array(RentChange),
})
export type ReviewDetail = typeof ReviewDetail.Type
export const PortalReview = Schema.Struct({
  audience: Schema.Literals(["tenant", "landlord"]),
  recipient: Text,
  status: ReviewStatus,
  address: Schema.String,
  currentRentPence: Rent,
  proposedRentPence: Rent,
  frequency: RentFrequency,
  effectiveDate: CalendarDate,
  challengeDeadline: Schema.NullOr(CalendarDate),
  outcome: Schema.NullOr(Outcome),
  projection: Schema.NullOr(Projection),
  comparables: Proposal.fields.comparables,
  documents: Schema.Array(ReviewDocument),
  canRespond: Schema.Boolean,
  contact: Text,
  today: CalendarDate,
})
export type PortalReview = typeof PortalReview.Type
