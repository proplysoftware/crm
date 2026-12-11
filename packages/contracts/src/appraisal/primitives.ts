import { Schema } from "effect"

export const OrganisationId = Schema.NonEmptyString.pipe(Schema.brand("OrganisationId"))
export type OrganisationId = typeof OrganisationId.Type
export const BranchId = Schema.NonEmptyString.pipe(Schema.brand("BranchId"))
export type BranchId = typeof BranchId.Type
export const BrandId = Schema.NonEmptyString.pipe(Schema.brand("BrandId"))
export type BrandId = typeof BrandId.Type
export const UserId = Schema.NonEmptyString.pipe(Schema.brand("UserId"))
export type UserId = typeof UserId.Type
export const PropertyId = Schema.NonEmptyString.pipe(Schema.brand("PropertyId"))
export type PropertyId = typeof PropertyId.Type
export const PartyId = Schema.NonEmptyString.pipe(Schema.brand("PartyId"))
export type PartyId = typeof PartyId.Type
export const ValuationId = Schema.NonEmptyString.pipe(Schema.brand("ValuationId"))
export type ValuationId = typeof ValuationId.Type
export const ValuationLegId = Schema.NonEmptyString.pipe(Schema.brand("ValuationLegId"))
export type ValuationLegId = typeof ValuationLegId.Type
export const AppointmentId = Schema.NonEmptyString.pipe(Schema.brand("AppointmentId"))
export type AppointmentId = typeof AppointmentId.Type
export const ComparableId = Schema.NonEmptyString.pipe(Schema.brand("ComparableId"))
export type ComparableId = typeof ComparableId.Type
export const MarketTransactionId = Schema.NonEmptyString.pipe(Schema.brand("MarketTransactionId"))
export type MarketTransactionId = typeof MarketTransactionId.Type
export const PackId = Schema.NonEmptyString.pipe(Schema.brand("PackId"))
export type PackId = typeof PackId.Type
export const ReportVersionId = Schema.NonEmptyString.pipe(Schema.brand("ReportVersionId"))
export type ReportVersionId = typeof ReportVersionId.Type
export const InstructionId = Schema.NonEmptyString.pipe(Schema.brand("InstructionId"))
export type InstructionId = typeof InstructionId.Type
export const ListingId = Schema.NonEmptyString.pipe(Schema.brand("ListingId"))
export type ListingId = typeof ListingId.Type
export const VerificationId = Schema.NonEmptyString.pipe(Schema.brand("VerificationId"))
export type VerificationId = typeof VerificationId.Type
export const ComplianceHoldId = Schema.NonEmptyString.pipe(Schema.brand("ComplianceHoldId"))
export type ComplianceHoldId = typeof ComplianceHoldId.Type
export const TaskId = Schema.NonEmptyString.pipe(Schema.brand("TaskId"))
export type TaskId = typeof TaskId.Type
export const NoteId = Schema.NonEmptyString.pipe(Schema.brand("NoteId"))
export type NoteId = typeof NoteId.Type
export const MediaId = Schema.NonEmptyString.pipe(Schema.brand("MediaId"))
export type MediaId = typeof MediaId.Type
export const PublicToken = Schema.NonEmptyString.pipe(Schema.brand("PublicToken"))
export type PublicToken = typeof PublicToken.Type

export const Pence = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)).pipe(Schema.brand("Pence"))
export type Pence = typeof Pence.Type

export const BasisPoints = Schema.Int.pipe(Schema.brand("BasisPoints"))
export type BasisPoints = typeof BasisPoints.Type

export const Percent = Schema.Number.check(Schema.isBetween({ minimum: 0, maximum: 100 }))
export type Percent = typeof Percent.Type

export const IsoDate = Schema.String.check(Schema.isPattern(/^\d{4}-\d{2}-\d{2}$/)).pipe(
  Schema.brand("IsoDate"),
)
export type IsoDate = typeof IsoDate.Type

export const IsoDateTime = Schema.String.check(
  Schema.isPattern(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/),
).pipe(Schema.brand("IsoDateTime"))
export type IsoDateTime = typeof IsoDateTime.Type

export const Postcode = Schema.String.check(
  Schema.isPattern(/^[A-Z]{1,2}\d[A-Z\d]? ?\d[A-Z]{2}$/i),
).pipe(Schema.brand("Postcode"))
export type Postcode = typeof Postcode.Type

export const ShortText = Schema.String.check(Schema.isMaxLength(200))
export const LongText = Schema.String.check(Schema.isMaxLength(5000))

export const Page = <S extends Schema.Top>(item: S) =>
  Schema.Struct({
    items: Schema.Array(item),
    nextCursor: Schema.NullOr(Schema.String),
  })

export const PageRequest = {
  cursor: Schema.optionalKey(Schema.String),
  maxResults: Schema.optionalKey(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 100 }))),
}
