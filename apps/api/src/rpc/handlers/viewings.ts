import type { RpcGroup } from "effect/rpc"
import type { ViewingRpcs, PublicViewingRpcs } from "@proply/contracts/viewing"
import * as V from "@proply/core/viewing"
import { raiseLocksmith } from "../../viewing-repairs"
import { withActor } from "../shared"

export const viewingHandlers = {
  ViewingDesk: (i) => withActor((a) => V.desk(a, i)),
  ViewingGet: (i) => withActor((a) => V.getViewing(a, i)),
  ViewingListForListing: (i) => withActor((a) => V.listForListing(a, i)),
  ViewingGetListingSummary: (i) => withActor((a) => V.listingSummary(a, i)),
  ViewingListDiary: (i) => withActor((a) => V.listDiary(a, i)),
  ViewingListFollowUps: (i) => withActor((a) => V.listFollowUps(a, i)),
  ViewingListDemand: (i) => withActor((a) => V.listDemand(a, i)),
  ViewingRecordEnquiry: (i) => withActor((a) => V.recordEnquiry(a, i)),
  ViewingBook: (i) => withActor((a) => V.book(a, i)),
  ViewingBookFollowOn: (i) => withActor((a) => V.bookFollowOn(a, i)),
  ViewingUpdate: (i) => withActor((a) => V.updateViewing(a, i)),
  ViewingReschedule: (i) => withActor((a) => V.reschedule(a, i)),
  ViewingCancel: (i) => withActor((a) => V.cancel(a, i)),
  ViewingConfirmParty: (i) => withActor((a) => V.confirmParty(a, i)),
  ViewingMarkAttended: (i) => withActor((a) => V.attendance(a, i, true)),
  ViewingMarkNoShow: (i) => withActor((a) => V.attendance(a, i, false)),
  ViewingRecordFeedback: (i) => withActor((a) => V.recordFeedback(a, i)),
  ViewingShareFeedbackWithOwner: (i) => withActor((a) => V.shareFeedback(a, i)),
  ViewingConvertToOffer: (i) => withActor((a) => V.convertToOffer(a, i)),
  ViewingSetDefaults: (i) => withActor((a) => V.setDefaults(a, i)),
  ViewingSetLockbox: (i) => withActor((a) => V.setLockbox(a, i)),
  ViewingRevealLockbox: (i) => withActor((a) => V.revealLockbox(a, i)),
  ViewingRegisterKey: (i) => withActor((a) => V.registerKey(a, i)),
  ViewingCheckout: (i) => withActor((a) => V.custody(a, i, "checkout")),
  ViewingCheckin: (i) => withActor((a) => V.custody(a, i, "checkin")),
  ViewingRaiseLocksmith: (i) => withActor((a) => raiseLocksmith(a, i)),
  ViewingMarkLost: (i) => withActor((a) => V.custody(a, i, "lost")),
  ViewingIssueLink: (i) => withActor((a) => V.issueLink(a, i)),
} satisfies RpcGroup.HandlersFrom<RpcGroup.Rpcs<typeof ViewingRpcs>>
export const publicViewingHandlers = {
  PublicViewingGet: ({ token }) => V.publicViewingGet(token),
  PublicViewingRespond: ({ token, response }) => V.publicViewingRespond(token, response),
} satisfies RpcGroup.HandlersFrom<RpcGroup.Rpcs<typeof PublicViewingRpcs>>
