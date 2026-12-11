import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { StaffSession } from "../appraisal"
import {
  CalendarDate,
  DatePreview,
  Identifier,
  Instant,
  PortalReview,
  ReviewDetail,
  ReviewSummary,
  TenancyId,
  Text,
  Version,
} from "./models"
import {
  PortalCommand,
  RentReviewError,
  RentReviewSetup,
  ReviewAction,
  ReviewCommand,
  ReviewCreate,
  ReviewFilter,
  ReviewLink,
  ReviewPreview,
  ReviewToken,
} from "./commands"

export const ReviewResult = Schema.Struct({ caseId: Identifier, version: Version })
export type ReviewResult = typeof ReviewResult.Type
export const RentCandidate = Schema.Struct({
  tenancyId: TenancyId,
  reference: Text,
  branchId: Identifier,
  address: Schema.String,
  tenants: Schema.Array(Schema.Struct({ id: Identifier, name: Text })),
  configured: Schema.Boolean,
  anchor: CalendarDate,
  room: Schema.NullOr(Text),
  lastIncrease: Schema.NullOr(CalendarDate),
  nextReview: Schema.NullOr(CalendarDate),
})
export const ReviewWorkspace = Schema.Struct({
  ...ReviewDetail.fields,
  actions: Schema.Array(Schema.Union(ReviewAction.members.map((m) => m.fields.type))),
})
export type RentCandidate = typeof RentCandidate.Type
export const ReviewList = Schema.Struct({
  items: Schema.Array(ReviewSummary),
  nextCursor: Schema.NullOr(Identifier),
  nextCandidateCursor: Schema.NullOr(Identifier),
  canCreate: Schema.Boolean,
  available: Schema.Boolean,
  candidates: Schema.Array(RentCandidate),
  today: CalendarDate,
  manager: Schema.Boolean,
})
export const ReviewFile = Schema.Struct({ name: Text, base64: Schema.String, hash: Text })
export type ReviewFile = typeof ReviewFile.Type
const call = <const Tag extends string, P extends Schema.Struct.Fields, S extends Schema.Top>(
  tag: Tag,
  payload: P,
  success: S,
) => Rpc.make(tag, { payload, success, error: RentReviewError })
export class RentIncreaseRpcs extends RpcGroup.make(
  call("RentIncreaseList", ReviewFilter.fields, ReviewList),
  call("RentIncreaseGet", { caseId: Identifier }, ReviewWorkspace),
  call("RentIncreaseConfigure", RentReviewSetup.fields, Schema.Struct({ tenancyId: TenancyId })),
  call("RentIncreasePreviewDates", ReviewPreview.fields, DatePreview),
  call("RentIncreaseCreate", ReviewCreate.fields, ReviewResult),
  call("RentIncreaseChange", ReviewCommand.fields, ReviewResult),
  call(
    "RentIncreaseLink",
    ReviewLink.fields,
    Schema.NullOr(Schema.Struct({ token: ReviewToken, expiresAt: Instant })),
  ),
  call("RentIncreaseDocument", { caseId: Identifier, documentId: Identifier }, ReviewFile),
).middleware(StaffSession) {}
export class PublicRentIncreaseRpcs extends RpcGroup.make(
  call("PublicRentIncreaseGet", { token: ReviewToken }, PortalReview),
  call("PublicRentIncreaseRespond", PortalCommand.fields, ReviewResult),
  call("PublicRentIncreaseDocument", { token: ReviewToken, documentId: Identifier }, ReviewFile),
) {}
