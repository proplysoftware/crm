import { Schema as S } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { Forbidden, NotFound, StaffSession, Unauthenticated } from "../appraisal"
import * as M from "./models"

export * from "./models"

const error = S.Union([M.ViewingError, Forbidden, NotFound, Unauthenticated])
const staff = <const T extends string, P extends S.Struct.Fields, A extends S.Top>(
  tag: T,
  input: S.Struct<P>,
  success: A,
) => Rpc.make(tag, { payload: input.fields, success, error })

export class ViewingRpcs extends RpcGroup.make(
  staff("ViewingDesk", M.DeskFilters, M.Desk),
  staff("ViewingGet", M.ByViewing, M.Viewing),
  staff("ViewingListForListing", M.ByListing, S.Array(M.Viewing)),
  staff("ViewingGetListingSummary", M.ByListing, M.Summary),
  staff("ViewingListDiary", M.DiaryFilters, S.Array(M.Viewing)),
  staff("ViewingListFollowUps", M.FollowUpFilters, S.Array(M.Viewing)),
  staff("ViewingRecordEnquiry", M.Enquiry, S.Struct({ enquiryId: S.NonEmptyString })),
  staff("ViewingListDemand", M.ByListing, S.Array(M.Lead)),
  staff("ViewingBook", M.Booking, M.Viewing),
  staff("ViewingBookFollowOn", M.FollowOn, M.Viewing),
  staff("ViewingUpdate", M.Update, M.Viewing),
  staff("ViewingReschedule", M.Reschedule, M.Viewing),
  staff("ViewingCancel", M.Cancel, M.Viewing),
  staff("ViewingConfirmParty", M.Confirm, M.Viewing),
  staff("ViewingMarkAttended", M.Attendance, M.Viewing),
  staff("ViewingMarkNoShow", M.Attendance, M.Viewing),
  staff("ViewingRecordFeedback", M.RecordFeedback, M.Viewing),
  staff("ViewingShareFeedbackWithOwner", M.ShareFeedback, M.Viewing),
  staff("ViewingConvertToOffer", M.Convert, M.Conversion),
  staff("ViewingSetDefaults", M.Defaults, M.Access),
  staff("ViewingSetLockbox", M.SetLockbox, S.Boolean),
  staff("ViewingRevealLockbox", M.RevealLockbox, M.LockboxCode),
  staff("ViewingRegisterKey", M.RegisterKey, M.KeySummary),
  staff("ViewingCheckout", M.Custody, M.Viewing),
  staff("ViewingCheckin", M.Custody, M.Viewing),
  staff("ViewingRaiseLocksmith", M.Locksmith, M.RepairReceipt),
  staff("ViewingMarkLost", M.Custody, M.Viewing),
  staff("ViewingIssueLink", M.IssueLink, M.LinkResult),
).middleware(StaffSession) {}

export class PublicViewingRpcs extends RpcGroup.make(
  Rpc.make("PublicViewingGet", {
    payload: { token: S.NonEmptyString },
    success: M.PublicViewing,
    error,
  }),
  Rpc.make("PublicViewingRespond", {
    payload: { token: S.NonEmptyString, response: M.PublicAction },
    success: S.Boolean,
    error,
  }),
) {}
