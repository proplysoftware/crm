import { Schema as S } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { SignedInSession, StaffSession } from "../appraisal"
import { Action, CaseFilter, Change, Create, Policy, Instant, Ref } from "./inputs"
import {
  Attachment,
  CaseDocument,
  CasePage,
  DecantError,
  Detail,
  ExpenseRecord,
  LinkRequest,
  PublicView,
  Receipt,
  Reply,
  ResidentExpense,
  ResidentOffer,
  ResidentView,
} from "./models"

export const TenancyChoice = S.Struct({
  id: Ref,
  reference: Ref,
  branchId: Ref,
  address: Ref,
  postcode: Ref,
  serviceLevel: Ref,
})
export const IssuedLink = S.Struct({ url: S.String, expiresAt: Instant, queued: S.Boolean })
export const FileRequest = S.Struct({ id: Ref, documentId: Ref })
export type FileRequest = typeof FileRequest.Type
const file = S.Struct({ id: Ref })
const call = <const Tag extends string, I extends S.Top, O extends S.Top>(
  tag: Tag,
  payload: I,
  success: O,
) => Rpc.make(tag, { payload, success, error: DecantError })
const command = <const K extends keyof typeof Action.cases>(tag: K) =>
  call(`decant.${tag}`, S.Struct({ ...Change.fields, action: Action.cases[tag] }), Receipt)
const staff = RpcGroup.make(
  call("decant.listCases", CaseFilter, CasePage),
  call("decant.getCase", file, Detail),
  call(
    "decant.searchTenancies",
    S.Struct({ query: S.String.check(S.isMaxLength(140)), branchId: S.optionalKey(Ref) }),
    S.Array(TenancyChoice),
  ),
  call("decant.listExpenses", file, S.Array(ExpenseRecord)),
  call("decant.getInsurerClaim", file, S.NullOr(Policy)),
  call("decant.createCase", Create, Receipt),
  call("decant.execute", Change, Receipt),
  call("decant.issueLink", LinkRequest, IssuedLink),
  call("decant.attach", Attachment, file),
  call("decant.generateDocument", CaseDocument, file),
  call(
    "decant.download",
    FileRequest,
    S.Struct({ title: Ref, base64: S.String, mediaType: Attachment.fields.mediaType }),
  ),
  call(
    "decant.requestSignatures",
    S.Struct({ ...FileRequest.fields, expectedVersion: Change.fields.expectedVersion }),
    file,
  ),
  command("update"),
  command("recordMandate"),
  command("requestAuthorisation"),
  command("authoriseEmergencyOverride"),
  command("recordAuthorisation"),
  command("ratify"),
  command("cancelCase"),
  command("startSourcing"),
  command("recordSuitabilityOffer"),
  command("respondToOffer"),
  command("electSelfSource"),
  command("sendDecantAgreement"),
  command("recordAgreement"),
  command("confirmPlacement"),
  command("returnKeys"),
  command("requestExtension"),
  command("decideExtension"),
  command("transferAccommodation"),
  command("confirmTransfer"),
  command("completeInsituWorks"),
  command("markReadyForReturn"),
  command("startHabitabilitySignOff"),
  command("failHabitabilitySignOff"),
  command("completeReturn"),
  command("initiatePermanentRehousing"),
  command("escalateToPermanent"),
  command("completePermanentRehousing"),
  command("logExpense"),
  command("approveExpense"),
  command("rejectExpense"),
  command("reimburse"),
  command("upsertInsurerClaim"),
  command("settleInsurerClaim"),
  command("recordLiability"),
  command("recordInspection"),
  command("setComplaint"),
  command("startCostReconciliation"),
  command("closeCase"),
).middleware(StaffSession)
const resident = RpcGroup.make(
  call("residentPortal.getDecantCase", S.Struct({}), S.Array(ResidentView)),
  call("residentPortal.submitDecantReceipt", ResidentExpense, Receipt),
  call("residentPortal.replyToOffer", ResidentOffer, Receipt),
  call("residentPortal.attachReceipt", Attachment, file),
).middleware(SignedInSession)
const publicActions = RpcGroup.make(
  call("decant.publicView", S.Struct({ token: Ref }), PublicView),
  call("decant.publicReply", S.Struct({ token: Ref, reply: Reply }), Receipt),
)
export const DecantRpcs = staff.merge(resident, publicActions)
