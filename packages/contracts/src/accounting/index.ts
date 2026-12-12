import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { StaffSession } from "../appraisal"
import { AccountsView, Booking, Branch, Name, FinancialCommand } from "./money"
import { EnvelopeList, EnvelopeCommand, FileKind, SignedFile } from "./documents"
import { CasesView, ComplaintCommand } from "./complaints"
export * from "./money"
export class AccountingError extends Schema.TaggedError<AccountingError>()("AccountingError", {
  status: Schema.Literals([400, 403, 404, 409, 410, 412, 422, 503]),
  code: Schema.String,
  message: Schema.String,
}) {}
export * from "./documents"
export * from "./complaints"
const call = <
  const Tag extends string,
  Payload extends Schema.Struct.Fields,
  Success extends Schema.Top,
>(
  tag: Tag,
  payload: Payload,
  success: Success,
) => Rpc.make(tag, { payload, success, error: AccountingError })
export class AccountingRpcs extends RpcGroup.make(
  call("AccountsView", Branch, AccountsView),
  call("InvoiceFile", { ...Branch, invoiceId: Name }, SignedFile),
  call("AccountsPost", { command: FinancialCommand }, Booking),
  call("EnvelopeList", Branch, EnvelopeList),
  call("EnvelopePost", { command: EnvelopeCommand }, Booking),
  call("EnvelopeFile", { ...Branch, envelopeId: Name, kind: FileKind }, SignedFile),
  call("ComplaintsView", Branch, CasesView),
  call("ComplaintPost", { command: ComplaintCommand }, Booking),
  call("ComplaintPack", { ...Branch, complaintId: Name }, SignedFile),
).middleware(StaffSession) {}
