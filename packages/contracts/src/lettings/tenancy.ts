import { Schema } from "effect"
import { FeeType, LettingsServiceLevel, VatType } from "../appraisal"

export const LIMITS = {
  maxInterval: 120,
  maxTermMonths: 120,
  maxRef: 40,
  maxId: 128,
  maxPence: 9_223_372_036_854_775_807n,
  maxFeeBps: 5000n,
  maxRoster: 100,
  adultYears: 18,
} as const
export const Day = Schema.String.check(
  Schema.isPattern(/^[1-9]\d{3}-\d{2}-\d{2}$/),
  Schema.makeFilter(
    (value) =>
      Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value,
  ),
)
export const Id = Schema.NonEmptyString.check(
  Schema.isPattern(/^[a-zA-Z0-9_:-]+$/),
  Schema.isMaxLength(LIMITS.maxId),
)
export const Amount = Schema.BigIntFromString.check(
  Schema.isBetweenBigInt({ minimum: 0n, maximum: LIMITS.maxPence }),
)
export const Reference = Schema.NonEmptyString.check(
  Schema.isMaxLength(LIMITS.maxRef),
  Schema.isPattern(/\S/),
)
export const Months = Schema.NullOr(
  Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: LIMITS.maxTermMonths })),
)
export const RentInterval = Schema.Struct({
  rentPence: Amount,
  rentFrequencyUnit: Schema.Literals(["monthly", "weekly"]),
  rentFrequencyCount: Schema.Int.check(
    Schema.isBetween({ minimum: 1, maximum: LIMITS.maxInterval }),
  ),
})
export type RentInterval = typeof RentInterval.Type
export const TenancyType = Schema.Literals([
  "assured_periodic",
  "assured_shorthold",
  "company_let",
  "licence",
  "non_assured",
])
export const PartyRole = Schema.Literals([
  "lead_tenant",
  "tenant",
  "guarantor",
  "permitted_occupier",
])
export const DepositScheme = Schema.Literals([
  "none",
  "dps_custodial",
  "dps_insured",
  "tds_custodial",
  "tds_insured",
  "mydeposits_custodial",
  "mydeposits_insured",
  "deposit_replacement_scheme",
])
export const TenancyStatus = Schema.Literals([
  "open",
  "active",
  "ending",
  "terminated",
  "cancelled",
])
const optionalDate = Schema.NullOr(Day)
const instant = Schema.NullOr(Schema.String)
export const TenancyParty = Schema.Struct({
  partyId: Id,
  role: PartyRole,
  dateOfBirth: optionalDate,
  movedInDate: optionalDate,
  movedOutDate: optionalDate,
  shareBps: Schema.NullOr(Schema.Int),
})
export const TenancySnapshot = Schema.Struct({
  id: Id,
  organisationId: Id,
  branchId: Id,
  propertyId: Id,
  instructionId: Id,
  listingId: Id,
  landlordPartyId: Id,
  leadTenantId: Id,
  reference: Schema.String,
  status: TenancyStatus,
  jurisdiction: Schema.String,
  serviceLevel: LettingsServiceLevel,
  managementAuthority: Schema.Literals(["agency_managed", "landlord_self_managed"]),
  tenancyType: TenancyType,
  isHmo: Schema.Boolean,
  roomId: Schema.NullOr(Id),
  applicationId: Schema.NullOr(Id),
  startDate: Day,
  originalTermStartDate: Day,
  firstRentDueDate: Day,
  termMonths: Months,
  endDate: optionalDate,
  nextRentDueDate: optionalDate,
  nextStatementDueDate: optionalDate,
  nextPayLandlordDueDate: optionalDate,
  lastRentIncreaseEffectiveDate: optionalDate,
  nextInspectionDate: optionalDate,
  vacateDate: optionalDate,
  noticeServedDate: optionalDate,
  breakClauseDate: optionalDate,
  renewalReminderDate: optionalDate,
  ...RentInterval.fields,
  tenantBankReference: Schema.NullOr(Reference),
  depositPence: Amount,
  depositHeldBy: Schema.Literals(["agent", "landlord"]),
  depositPayerPartyId: Schema.NullOr(Id),
  tdpScheme: DepositScheme,
  tdpReference: Schema.NullOr(Reference),
  tdpDeadlineAt: optionalDate,
  tdpStatutoryBreach: Schema.Boolean,
  section21Blocked: Schema.Boolean,
  depositReceivedAt: instant,
  depositProtectedAt: instant,
  prescribedInfoServedAt: instant,
  initialFeePence: Amount,
  managementFeeType: Schema.NullOr(FeeType),
  managementFeeValue: Schema.NullOr(Amount),
  vatType: VatType,
  landlordStatementFrequency: Schema.Literals(["monthly", "quarterly", "on_receipt"]),
  lettingMinimumBalancePence: Amount,
  landlordWalPence: Schema.NullOr(Amount),
  activatedAt: instant,
  terminatedAt: instant,
  cancelledAt: instant,
  version: Schema.Int,
  parties: Schema.Array(TenancyParty),
})
export type TenancySnapshot = typeof TenancySnapshot.Type

export class LettingsError extends Schema.TaggedError<LettingsError>()("LettingsError", {
  code: Schema.Literals(["INVALID", "CONFLICT", "BLOCKED"]),
  message: Schema.String,
  details: Schema.Array(Schema.String),
  existingId: Schema.NullOr(Schema.String),
}) {}
