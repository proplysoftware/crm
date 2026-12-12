import { Schema } from "effect"
import {
  CalendarDate,
  Projection,
  RentReviewSource,
  Identifier,
  Instant,
  Method,
  TenancyId,
} from "./models"
import { ReviewCommand, ReviewToken } from "./commands"

export const TenancyPath = Schema.Struct({ tenancyId: TenancyId })
export const ReviewPath = Schema.Struct({ caseId: Identifier })
export const OperationPath = Schema.Struct({ caseId: Identifier, operation: Identifier })
export const TokenPath = Schema.Struct({ token: ReviewToken })
export const DateRequest = Schema.Struct({ method: Method, dispatchedAt: Instant })

export const parseReviewWrite = (
  caseId: string,
  operation: string,
  idempotencyKey: string,
  body: unknown,
) => {
  const data = typeof body === "object" && body && "version" in body ? body : { version: undefined }
  const { version, ...payload } = data
  return Schema.decodeUnknownEffect(ReviewCommand)(
    { caseId, version, idempotencyKey, action: { ...payload, type: operation } },
    { onExcessProperty: "error" },
  )
}
export const RentForecast = Schema.Struct({
  items: Schema.Array(
    Schema.Struct({
      caseId: Identifier,
      tenancyId: TenancyId,
      branchId: Identifier,
      frequency: RentReviewSource.fields.frequency,
      effectiveDate: CalendarDate,
      ...Projection.fields,
    }),
  ),
  meta: Schema.Struct({ count: Schema.Int, nextCursor: Schema.NullOr(Identifier) }),
})
