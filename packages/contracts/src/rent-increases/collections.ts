import { Schema } from "effect"
import {
  CalendarDate,
  Identifier,
  Rent,
  RentReviewSource,
  TenancyId,
  Text,
  Version,
} from "./models"

const Routing = Schema.Struct({
  organisationId: Identifier,
  branchId: Identifier,
  sortCode: Schema.String.check(Schema.isPattern(/^\d{6}$/)),
  accountNumber: Schema.String.check(Schema.isPattern(/^\d{8}$/)),
  payee: Text,
})
export const RentAccounts = Schema.fromJsonString(Schema.Array(Routing))
export const CollectionEndpoint = Schema.String.check(
  Schema.makeFilter((value) => {
    if (!URL.canParse(value)) return false
    const target = new URL(value)
    return (
      target.protocol === "https:" &&
      !target.username &&
      !target.password &&
      !target.search &&
      !target.hash
    )
  }),
)
const MandateIdentity = Schema.Struct({
  requestId: Identifier,
  caseId: Identifier,
  organisationId: Identifier,
  branchId: Identifier,
  tenancyId: TenancyId,
  version: Version,
  action: Schema.Literals(["prepare", "activate", "cancel"]),
  amountPence: Rent,
  frequency: RentReviewSource.fields.frequency,
  currencyCode: Schema.Literal("GBP"),
  effectiveDate: CalendarDate,
})
export const MandateCommand = Schema.Struct({
  ...MandateIdentity.fields,
  earliestCollection: Schema.NullOr(CalendarDate),
  preparationId: Schema.NullOr(Identifier),
})
export type MandateCommand = typeof MandateCommand.Type
export const MandateReceipt = Schema.Struct({
  ...MandateIdentity.fields,
  receiptId: Identifier,
  collectionDate: Schema.NullOr(CalendarDate),
  noticeReference: Schema.NullOr(Identifier),
  status: Schema.Literals(["prepared", "active", "cancelled"]),
})
export type MandateReceipt = typeof MandateReceipt.Type
