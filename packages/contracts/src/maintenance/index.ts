import { Schema as S } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { StaffSession, SignedInSession } from "../appraisal"
import {
  Access,
  Allocation,
  Audience,
  Contact,
  Details,
  DocumentRef,
  Draft,
  Fault,
  GrantKind,
  Instruction,
  Issue,
  IssueStatus,
  Lines,
  Message,
  Priority,
  Quote,
  RepairError,
  REPAIR_LIMITS,
  Supplier,
  SupplierData,
  Target,
  TargetTerms,
  Trade,
  Upload,
  WorkOrder,
  date,
  id,
  instant,
  label,
  money,
  text,
} from "./model"

export * from "./model"
const n = S.NullOr
const cmd = <const T extends string, F extends S.Struct.Fields>(tag: T, fields: F) =>
  S.TaggedStruct(tag, fields)
const order = { orderId: id }
const evidence = { file: Upload }
const decision = { quoteId: id, decision: S.Literals(["approve", "reject", "alternative"]) }
export const RepairAction = S.Union([
  cmd("authority", { wal: money, evidence: n(Upload) }),
  cmd("warrantyDeclined", { reason: text }),
  cmd("requestQuotes", {
    contractorIds: S.Array(id).check(S.isMinLength(1), S.isMaxLength(REPAIR_LIMITS.tenderSize)),
    trade: Trade,
    deadline: instant,
    allocation: Allocation,
    override: n(text),
  }),
  cmd("submitQuote", { quoteId: id, lines: Lines }),
  cmd("requestApproval", { quoteId: id }),
  cmd("decide", decision),
  cmd("instruct", {
    ...Instruction.fields,
    allocation: Allocation,
    dependsOn: n(id),
    estimate: n(instant),
    emergencyReason: n(text),
    override: n(text),
  }),
  cmd("quoteInstead", { ...order, lines: Lines, reason: text, deadline: instant }),
  cmd("handBack", { ...order, reason: text }),
  cmd("book", {
    ...order,
    startsAt: instant,
    endsAt: instant,
    access: Access,
    keySetId: n(id),
    reason: n(text),
    override: n(text),
    dependencyReason: n(text),
  }),
  cmd("confirmVisit", { ...order, visitId: id }),
  cmd("cancelVisit", { ...order, reason: text }),
  cmd("keys", { ...order, outcome: S.Literals(["returned", "lost"]), reason: text }),
  cmd("attend", order),
  cmd("noAccess", { ...order, notes: text, ...evidence }),
  cmd("furtherWorks", { ...order, ...Details }),
  cmd("complete", { ...order, notes: text, ...evidence }),
  cmd("signOff", {
    ...order,
    result: S.Literals(["confirmed_resolved", "still_unresolved", "follow_up_needed"]),
    rating: n(S.Int.check(S.isBetween({ minimum: 1, maximum: 5 }))),
  }),
  cmd("review", { ...order, decision: S.Literals(["verify", "recall"]), reason: text }),
  cmd("invoice", { ...order, number: label, lines: Lines, ...evidence }),
  cmd("approveInvoice", order),
  cmd("returnInvoice", { ...order, reason: text }),
  cmd("dispute", { ...order, reason: text }),
  cmd("resolve", {
    ...order,
    action: S.Literals(["upheld", "reduced", "waived"]),
    creditPence: money,
    reason: text,
  }),
  cmd("message", { audience: Audience, contractorId: n(id), body: text }),
  cmd("hazardEvidence", {
    step: S.Literals(["inspection", "findings", "remediation"]),
    ...evidence,
  }),
  cmd("merge", { duplicateId: id, duplicateVersion: S.Int, title: label }),
  cmd("close", { reason: text, disengagement: n(Upload) }),
  cmd("refreshAuthority", {}),
])
export type RepairAction = typeof RepairAction.Type
export const StaffCommand = S.Union([
  cmd("target", {
    propertyId: n(id),
    blockName: n(label),
    existingId: n(id),
    version: S.Int,
    terms: TargetTerms,
  }),
  cmd("supplier", { existingId: n(id), version: S.Int, supplier: SupplierData }),
  cmd("limit", { userId: id, pence: money }),
  cmd("party", { name: label, email: label }),
  cmd("create", {
    targetId: id,
    ...Details,
    allowKeys: S.Boolean,
    accessNotes: n(text),
    file: n(Upload),
  }),
  cmd("revoke", { grantId: id }),
  cmd("change", { issueId: id, version: S.Int, action: RepairAction }),
])
export type StaffCommand = typeof StaffCommand.Type
export const LinkRequest = S.Struct({
  branchId: id,
  targetId: id,
  issueId: n(id),
  kind: GrantKind,
  partyId: id,
  subjectId: n(id),
})
export type LinkRequest = typeof LinkRequest.Type
export const PortalCommand = S.Union([
  cmd("draft", { draft: Draft, file: n(Upload) }),
  cmd("commit", { draftId: id, acknowledged: S.Boolean }),
  cmd("deflect", { draftId: id }),
  cmd("change", { issueId: id, version: S.Int, action: RepairAction }),
])
export type PortalCommand = typeof PortalCommand.Type
export const Receipt = S.Struct({ id, reference: n(id), workOrderId: n(id) })
export type Receipt = typeof Receipt.Type
export const AccessLink = S.Struct({
  id,
  kind: GrantKind,
  partyId: id,
  subjectId: n(id),
  issueId: n(id),
  targetId: id,
  expiresAt: instant,
})
export const Summary = S.Struct({
  id,
  reference: id,
  title: label,
  location: label,
  priority: Priority,
  status: IssueStatus,
  dueAt: instant,
})
export const Desk = S.Struct({
  branchId: id,
  branches: S.Array(Contact),
  role: id,
  limit: money,
  properties: S.Array(Contact),
  parties: S.Array(Contact),
  staff: S.Array(Contact),
  targets: S.Array(Target),
  suppliers: S.Array(Supplier),
  links: S.Array(AccessLink),
  issues: S.Array(Summary),
  next: n(id),
  issue: n(Issue),
  status: n(IssueStatus),
  wal: n(money),
  preferredId: n(id),
})
export type Desk = typeof Desk.Type
export const PortalOrder = S.Struct({
  id,
  reference: id,
  trade: Trade,
  status: WorkOrder.fields.status,
  startsAt: n(instant),
  endsAt: n(instant),
  visitId: n(id),
  completionNotes: n(text),
  authorisedLimitPence: S.optionalKey(money),
  tenantPence: S.optionalKey(money),
  dispute: S.optionalKey(S.String),
  accessNotes: S.optionalKey(text),
  access: S.optionalKey(Access),
  invoiceNumber: S.optionalKey(label),
})
export const PortalView = S.Struct({
  kind: GrantKind,
  location: label,
  faults: S.Array(S.Struct({ id: Fault, label, advice: n(text) })),
  drafts: S.Array(S.Struct({ id, fault: Fault, description: text, emergency: S.Boolean })),
  issue: n(
    S.Struct({
      id,
      reference: id,
      version: S.Int,
      title: label,
      description: n(text),
      status: IssueStatus,
      priority: Priority,
      messages: S.Array(Message),
      orders: S.Array(PortalOrder),
      files: S.Array(DocumentRef),
      quotes: S.Array(
        S.Struct({
          id,
          deadline: instant,
          trade: Trade,
          status: Quote.fields.status,
          price: n(money),
          lines: S.Array(S.String),
        }),
      ),
    }),
  ),
})
export type PortalView = typeof PortalView.Type
export const StaffRequest = S.Struct({
  branchId: id,
  key: S.String.check(S.isUUID()),
  command: StaffCommand,
})
export type StaffRequest = typeof StaffRequest.Type
export const PortalRequest = S.Struct({ key: S.String.check(S.isUUID()), command: PortalCommand })
export type PortalRequest = typeof PortalRequest.Type
export const PostInvoice = S.Struct({
  branchId: id,
  propertyId: n(id),
  blockId: n(id),
  tenancyId: n(id),
  landlordId: n(id),
  workOrderId: id,
  contractorId: id,
  supplierInvoiceNumber: label,
  documentId: id,
  idempotencyKey: id,
  entryDate: date,
  costCodeId: n(id),
  ...S.Struct({
    netPence: S.BigIntFromString,
    vatPence: S.BigIntFromString,
    landlordPence: S.BigIntFromString,
    tenantPence: S.BigIntFromString,
    agencyPence: S.BigIntFromString,
    blockPence: S.BigIntFromString,
    markupNetPence: S.BigIntFromString,
    markupVatPence: S.BigIntFromString,
  }).fields,
})
export const AdjustRecharge = S.Struct({
  branchId: id,
  tenantInvoiceId: id,
  action: S.Literals(["disputed", "upheld", "reduced", "waived"]),
  creditPence: S.BigIntFromString,
  reason: text,
  idempotencyKey: id,
})
export const Posting = S.Union([PostInvoice, AdjustRecharge])
export type Posting = typeof Posting.Type
const call = <const T extends string, F extends S.Struct.Fields, A extends S.Top>(
  tag: T,
  payload: F,
  success: A,
) => Rpc.make(tag, { payload, success, error: RepairError })
export const DeskQuery = S.Struct({ branchId: n(id), issueId: n(id), cursor: n(id) })
export const MaintenanceRpcs = RpcGroup.make(
  call("RepairDesk", DeskQuery.fields, Desk),
  call("RepairCommand", StaffRequest.fields, Receipt),
  call("RepairLink", LinkRequest.fields, S.Struct({ token: id, path: label })),
  call("RepairDocument", { issueId: id, documentId: id }, Upload),
).middleware(StaffSession)
export const RepairLinkRpcs = RpcGroup.make(
  call("OpenRepair", { token: id }, PortalView),
  call("UpdateRepair", { token: id, ...PortalRequest.fields }, Receipt),
  call("LinkDocument", { token: id, documentId: id }, Upload),
)
export const RepairAccountRpcs = RpcGroup.make(
  call("SaveRepairLink", { token: id }, AccessLink),
  call("MyRepairLinks", {}, S.Array(AccessLink)),
  call("MyRepair", { grantId: id }, PortalView),
  call("UpdateMyRepair", { grantId: id, ...PortalRequest.fields }, Receipt),
  call("MyRepairDocument", { grantId: id, documentId: id }, Upload),
).middleware(SignedInSession)
