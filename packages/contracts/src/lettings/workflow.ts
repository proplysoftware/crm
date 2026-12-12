import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import {
  PartySummary,
  AgencyError,
  LettingsServiceLevel,
  StaffSession,
  ShortText,
  LongText,
} from "../appraisal"
import {
  Amount,
  Day,
  DepositScheme,
  Id,
  LettingsError,
  LIMITS,
  Months,
  PartyRole,
  Reference,
  RentInterval,
  TenancySnapshot,
  TenancyType,
} from "./tenancy"

const maybe = Schema.NullOr
const evidence = ShortText.check(Schema.isPattern(/\S/))
const reason = LongText.check(Schema.isPattern(/\S/))
const positive = Amount.check(Schema.isGreaterThanBigInt(0n))
const flag = Schema.Boolean
export const Resource = Schema.Literals(["offer", "application", "tenancy"])
export type Resource = typeof Resource.Type
export const Link = Schema.Struct({ kind: Resource, id: Id })
export type Link = typeof Link.Type
export const Terms = Schema.Struct({
  ...RentInterval.fields,
  tenancyType: TenancyType,
  termMonths: Months,
  startDate: Day,
  isHmo: flag,
  roomId: maybe(Id),
})
export type Terms = typeof Terms.Type
export const Member = Schema.Struct({ partyId: Id, role: PartyRole, dateOfBirth: maybe(Day) })
export type Member = typeof Member.Type
const roster = Schema.Array(Member).check(Schema.isBetweenLength(1, LIMITS.maxRoster))
const proposed = { ...Terms.fields, depositPence: Amount, members: roster }
const offerFields = { ...Terms.fields, pets: flag, smokers: flag, conditions: maybe(LongText) }
const checkFields = { partyId: Id, checkedOn: Day, evidence }
const rentCheck = {
  ...checkFields,
  method: Schema.Literals([
    "uk_irish_passport",
    "home_office_share_code",
    "idsp_digital",
    "landlord_checking_service",
  ]),
  outcome: Schema.Literals(["unlimited", "time_limited", "failed"]),
  expiresOn: maybe(Day),
}
export const RightToRentMethod = rentCheck.method
const edit = { id: Id, version: Schema.Int }
const application = { ...edit, kind: Schema.Literals(["application", "tenancy"]) }
const holdingAction = Schema.Literals(["refund", "apply_to_rent", "apply_to_deposit"])
const closure = Schema.Literals([
  "applicant_withdrew",
  "right_to_rent_failed",
  "false_or_misleading_info",
  "applicant_failed_reasonable_steps",
  "landlord_withdrew",
  "landlord_term_change",
  "unsuccessful",
])
const serviceOptions = {
  serviceLevel: LettingsServiceLevel,
  tenantBankReference: maybe(Reference),
  tdpScheme: DepositScheme,
  landlordStatementFrequency: TenancySnapshot.fields.landlordStatementFrequency,
}
const account = { paymentReference: Reference }
const activation = {
  agreementId: Id,
  deedId: maybe(Id),
  writtenTermsProof: maybe(evidence),
  representativeId: maybe(Id),
  replacementProof: maybe(evidence),
  licenceCapacity: maybe(Schema.Int.check(Schema.isGreaterThan(0))),
  holdingAction: maybe(holdingAction),
  consent: maybe(evidence),
  vatRegistered: flag,
}
export const Inspection = Schema.Struct({
  date: Day,
  alarmTestProof: evidence,
  keySetId: Id,
  managementKeyId: maybe(Id),
  recipientPartyId: Id,
  inventory: maybe(evidence),
  readings: Schema.Array(
    Schema.Struct({
      utility: Schema.Literals(["gas", "electric", "water"]),
      reading: Schema.String.check(Schema.isPattern(/^\d{1,12}(\.\d{1,4})?$/)),
      photo: evidence,
    }),
  ).check(Schema.isMaxLength(3)),
  landlordReceipt: maybe(evidence),
  overrideReason: maybe(reason),
})
export const LettingAction = Schema.Union([
  Schema.TaggedStruct("createOffer", { listingId: Id, applicantPartyId: Id, ...offerFields }),
  Schema.TaggedStruct("relayOffer", { ...edit, deliveryProof: maybe(evidence) }),
  Schema.TaggedStruct("counterOffer", { ...edit, ...offerFields }),
  Schema.TaggedStruct("closeOffer", {
    ...edit,
    reason,
    decision: Schema.Literals(["reject", "withdraw"]),
  }),
  Schema.TaggedStruct("acceptOffer", { ...edit, depositPence: Amount }),
  Schema.TaggedStruct("createApplication", { listingId: Id, ...proposed }),
  Schema.TaggedStruct("updateApplication", { ...edit, ...proposed }),
  Schema.TaggedStruct("startReferencing", {
    ...application,
    partyId: Id,
    contactProof: evidence,
    rerun: flag,
  }),
  Schema.TaggedStruct("recordReference", {
    ...application,
    ...checkFields,
    outcome: Schema.Literals(["passed", "failed", "conditional_guarantor_required"]),
    annualIncomePence: Amount,
  }),
  Schema.TaggedStruct("rightToRent", { ...application, ...rentCheck }),
  Schema.TaggedStruct("recordHoldingDeposit", {
    ...edit,
    ...account,
    amountPence: positive,
    receivedOn: Day,
  }),
  Schema.TaggedStruct("extendDeadline", { ...edit, deadline: Day, evidence }),
  Schema.TaggedStruct("closeApplication", {
    ...edit,
    reason,
    cause: closure,
    retain: flag,
    groundEvidence: maybe(evidence),
    reopenListing: flag,
  }),
  Schema.TaggedStruct("refundHolding", { ...edit, ...account }),
  Schema.TaggedStruct("serveRetentionNotice", { ...edit, evidence }),
  Schema.TaggedStruct("acceptApplication", { ...edit }),
  Schema.TaggedStruct("createTenancy", { listingId: Id, ...proposed, ...serviceOptions }),
  Schema.TaggedStruct("updateTenancy", { ...edit, ...proposed, ...serviceOptions }),
  Schema.TaggedStruct("inviteSignatures", {
    ...edit,
    category: Schema.Literals(["tenancy_agreement_ast", "guarantor_deed"]),
    pdf: Schema.NonEmptyString,
    representativeId: maybe(Id),
    writtenTermsProof: maybe(evidence),
  }),
  Schema.TaggedStruct("voidInvitation", { ...edit, envelopeId: Id, reason }),
  Schema.TaggedStruct("activate", { ...edit, ...activation }),
  Schema.TaggedStruct("cancel", { ...edit, reason, reopenListing: flag }),
  Schema.TaggedStruct("recordFunds", {
    ...edit,
    ...account,
    paidOn: Day,
    kind: Schema.Literals(["rent", "deposit"]),
    amountPence: positive,
    payerPartyId: Id,
  }),
  Schema.TaggedStruct("protectDeposit", { ...edit, tdpReference: Reference, evidence }),
  Schema.TaggedStruct("servePI", {
    ...edit,
    evidence,
    recipients: Schema.Array(Id).check(Schema.isMaxLength(LIMITS.maxRoster + 1)),
  }),
  Schema.TaggedStruct("checkIn", { ...edit, inspection: Inspection }),
])
export type LettingAction = typeof LettingAction.Type
export type Action<T extends LettingAction["_tag"]> = Extract<LettingAction, { _tag: T }>
export const LettingRequest = Schema.Struct({
  requestId: Schema.String.check(Schema.isUUID()),
  action: LettingAction,
})
export type LettingRequest = typeof LettingRequest.Type
export const Check = Schema.Struct({
  partyId: Id,
  kind: Schema.Literals(["reference", "right_to_rent"]),
  result: Schema.Literals([
    "in_progress",
    "passed",
    "failed",
    "conditional_guarantor_required",
    "unlimited",
    "time_limited",
  ]),
  checkedOn: Day,
  expiresOn: maybe(Day),
  followUpOn: maybe(Day),
  annualIncomePence: maybe(Amount),
})
export type Check = typeof Check.Type
export const Holding = Schema.Struct({
  amountPence: Amount,
  receivedOn: Day,
  agreementDeadlineAt: Day,
  status: Schema.Literals([
    "received",
    "refund_due",
    "notice_due",
    "refunded",
    "retained_for_default",
    "applied_to_rent",
    "applied_to_deposit",
  ]),
  ground: maybe(ShortText),
  refundDue: maybe(Day),
  noticeDue: maybe(Day),
})
const memberView = Schema.Struct({
  ...Member.fields,
  name: Schema.String,
  kind: Schema.Literals(["person", "company"]),
  rentSharePence: Amount,
  requiredIncomePence: Amount,
})
export type MemberView = typeof memberView.Type
export const Listed = Schema.Struct({
  id: Id,
  address: Schema.String,
  branchId: Id,
  pricePence: maybe(Amount),
  frequency: Schema.Literals(["weekly", "monthly", "four_weekly"]),
  serviceLevel: LettingsServiceLevel,
  companyLet: flag,
  hmoLicensed: flag,
  bedrooms: maybe(Schema.Int),
})
export type Listed = typeof Listed.Type
export const Summary = Schema.Struct({
  ...Link.fields,
  reference: Schema.String,
  status: Schema.String,
  branchId: Id,
  leadName: Schema.String,
  address: Schema.String,
  ...RentInterval.fields,
  startDate: Day,
  version: Schema.Int,
})
export type Summary = typeof Summary.Type
export const LettingDetail = Schema.Struct({
  ...Summary.fields,
  ...Terms.fields,
  listingId: Id,
  depositPence: Amount,
  serviceLevel: LettingsServiceLevel,
  holdingCap: maybe(Amount),
  depositCap: maybe(Amount),
  today: Day,
  reason: maybe(LongText),
  offer: maybe(Schema.Struct({ pets: flag, smokers: flag, conditions: maybe(LongText) })),
  members: Schema.Array(memberView),
  checks: Schema.Array(Check),
  blockers: Schema.Array(Schema.String),
  holding: maybe(Holding),
  next: maybe(Link),
  tenancy: maybe(TenancySnapshot),
  inspection: maybe(Inspection),
  writtenTermsProof: maybe(evidence),
  representativeId: maybe(Id),
  envelopes: Schema.Array(
    Schema.Struct({
      id: Id,
      title: Schema.String,
      category: Schema.String,
      status: Schema.String,
      sealed: flag,
    }),
  ),
  keys: Schema.Array(Schema.Struct({ keySetId: Id, tag: Schema.String, status: Schema.String })),
  charges: Schema.Array(
    Schema.Struct({
      id: Id,
      kind: Schema.String,
      status: Schema.String,
      dueDate: Day,
      totalPence: Amount,
      balancePence: Amount,
    }),
  ),
  previous: maybe(Link),
  propertyId: Id,
  instructionId: Id,
  reminders: Schema.Array(Schema.Struct({ title: Schema.String, dueOn: Day, urgent: flag })),
  history: Schema.Array(
    Schema.Struct({ action: Schema.String, at: Schema.String, actor: maybe(Schema.String) }),
  ),
})
export type LettingDetail = typeof LettingDetail.Type
export const LettingFilter = Schema.Struct({
  kind: Resource,
  branchId: maybe(Id),
  query: ShortText,
  status: maybe(ShortText),
  offset: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
})
export type LettingFilter = typeof LettingFilter.Type
export const LettingsFailure = Schema.Union([AgencyError, LettingsError])
export const ContactInput = Schema.Struct({
  requestId: LettingRequest.fields.requestId,
  listingId: Id,
  activeTenancyId: Schema.optional(Id),
  displayName: evidence,
  kind: PartySummary.fields.kind,
  email: maybe(ShortText.check(Schema.isPattern(/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/))),
  phone: maybe(ShortText),
})
export type ContactInput = typeof ContactInput.Type
export const LettingsRpcs = RpcGroup.make(
  Rpc.make("LettingsAddContact", {
    payload: ContactInput.fields,
    success: PartySummary,
    error: LettingsFailure,
  }),
  Rpc.make("LettingsListings", {
    payload: { query: ShortText },
    success: Schema.Array(Listed),
    error: LettingsFailure,
  }),
  Rpc.make("LettingsList", {
    payload: LettingFilter.fields,
    success: Schema.Struct({ items: Schema.Array(Summary), more: flag }),
    error: LettingsFailure,
  }),
  Rpc.make("LettingsGet", { payload: Link.fields, success: LettingDetail, error: LettingsFailure }),
  Rpc.make("LettingsAct", {
    payload: LettingRequest.fields,
    success: Link,
    error: LettingsFailure,
  }),
).middleware(StaffSession)
