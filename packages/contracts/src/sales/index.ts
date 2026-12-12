import { Schema as S } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import {
  StaffSession,
  Forbidden,
  NotFound,
  StaffRole,
  ProviderUnavailable,
  PreconditionFailed,
} from "../appraisal"
import * as M from "./models"
export * from "./models"

const { Id, Name, Text, SaleDate, Amount, OfferAmount, SALES } = M
const opt = S.optionalKey
const n = S.NullOr
const sale = { saleId: Id }
const offer = { offerId: Id }
const target = { offerId: opt(Id), saleId: opt(Id) }
const warn = { acknowledgeWarnings: opt(S.Boolean), overrideNote: opt(Text) }
const act = <const T extends string, F extends S.Struct.Fields>(name: T, fields: F) =>
  S.TaggedStruct(name, fields)
const assignment = {
  vendorSolicitorContactId: opt(n(Id)),
  buyerSolicitorContactId: opt(n(Id)),
  conflictWaiverReason: opt(n(Text)),
}
const chainIds = S.Array(Id).check(S.isMaxLength(SALES.maxLinks))
const buyer = S.Union([
  S.Struct({ partyId: Id }),
  S.Struct({ displayName: Name, email: M.Email, phone: opt(n(Name)) }),
])
export const SalesCommand = S.Union([
  act("createOffer", {
    ...M.Intake,
    ...assignment,
    buyer,
    jointBuyerIds: opt(M.PartyIds),
    beneficialOwnerIds: opt(M.PartyIds),
    saleMethod: opt(M.Method),
    keepAsBackup: opt(S.Boolean),
  }),
  act("relayOfferToVendor", { ...offer, reference: Text }),
  act("counterOffer", {
    ...offer,
    counterAmountPence: OfferAmount,
    proposedBy: S.Literals(["vendor", "buyer"]),
    conditions: opt(n(Text)),
    proposedCompletionDate: opt(n(SaleDate)),
  }),
  act("verifyOfferFinances", { ...offer, ...M.Qualification.fields }),
  act("resolveBuyerCheck", {
    ...offer,
    verificationId: Id,
    action: S.Literals(["retry", "approve_edd", "reject_edd", "manual_override", "decline"]),
    note: Text,
  }),
  act("recordBuyerCheck", {
    ...offer,
    verificationId: Id,
    evidenceNote: Text,
    identity: S.Literals(["passed", "refer", "failed"]),
    sanctions: S.Literals(["clear", "possible_match", "confirmed_match"]),
    pepFlag: S.Boolean,
  }),
  act("acceptOffer", {
    ...offer,
    ...warn,
    declineCompetingOffers: opt(S.Boolean),
    supersedeActiveSaleId: opt(Id),
    supersedeReason: opt(S.Literal("gazumped_higher_offer")),
    overrideFinancialCheck: opt(S.Boolean),
    siblingLettingAction: opt(S.Literals(["suspend", "withdraw", "keep"])),
    auctionLegalPackRef: opt(Text),
    depositReference: opt(Text),
    reservationFeePence: opt(Amount),
    vacantPossessionRequired: opt(S.Boolean),
  }),
  act("declineOffer", { ...offer, declineReason: Text, keepAsBackup: opt(S.Boolean) }),
  act("withdrawOffer", { ...offer, withdrawalReason: Text }),
  act("addSolicitor", { ...M.ContactInput.fields }),
  act("assignSolicitors", { ...target, ...assignment }),
  act("issueMemorandumOfSale", { ...sale, allowUninstructedSolicitor: opt(S.Boolean) }),
  act("updateMilestones", { ...sale, ...warn, changes: M.MilestonePatch }),
  act("renegotiatePrice", {
    ...sale,
    ...warn,
    newAgreedPricePence: Amount,
    reason: Text,
    effectiveDate: SaleDate,
    deedOfVariationRef: opt(Text),
  }),
  act("upsertChainMember", {
    ...sale,
    memberId: opt(Id),
    direction: opt(S.Literals(["upper", "lower"])),
    member: M.ChainDetails,
  }),
  act("ingestChainUpdate", {
    ...sale,
    externalChainId: Id,
    member: M.ChainDetails,
    delayReason: opt(Text),
  }),
  act("reorderChain", { ...sale, lowerChainIds: chainIds, upperChainIds: chainIds }),
  act("removeChainMember", { ...sale, memberId: Id }),
  act("exchangeContracts", {
    ...sale,
    ...warn,
    contractsExchangedAt: SaleDate,
    targetCompletionDate: SaleDate,
  }),
  act("completeSale", {
    ...sale,
    ...warn,
    actualCompletionDate: SaleDate,
    simultaneousExchangeAndCompletion: opt(S.Boolean),
    fundsReference: opt(Text),
  }),
  act("setFurtherOffers", { ...sale, acceptFurtherOffers: S.Boolean, signedInstructionRef: Text }),
  act("changeBuyerGroup", {
    ...sale,
    partyId: Id,
    capacity: S.Literals(["joint", "beneficial"]),
    operation: S.Literals(["add", "remove"]),
    reason: Text,
  }),
  act("confirmKeyHandover", { ...sale, recipientPartyId: Id, receipt: Text }),
  act("recordSalesReceipt", {
    ...sale,
    chargeId: Id,
    bankTransactionId: Id,
    amountPence: Amount,
    paymentDate: SaleDate,
    reference: Name,
  }),
  act("reverseSalesReceipt", { ...sale, paymentId: Id, reason: Text }),
  act("releaseKeys", { ...sale, fundsReference: Text }),
  act("markFallenThrough", {
    ...sale,
    fallenThroughDate: SaleDate,
    fallenThroughReason: Text,
    postFallThroughListingAction: S.Literals(["remarket_available", "withdraw", "hold_suspended"]),
    postExchangeBreachConfirmation: opt(S.Boolean),
    breachParty: opt(S.Literals(["buyer_default", "vendor_default", "mutual_rescission"])),
    solicitorNoticeRef: opt(Text),
    invoiceDisposition: opt(
      S.Literals(["retain_invoice_payable", "issue_full_credit_note", "issue_partial_credit_note"]),
    ),
    partialCreditPence: opt(Amount),
  }),
  act("reopenSale", {
    ...sale,
    reopenReason: Text.check(S.isMinLength(SALES.reasonLength)),
    preserveExchange: opt(S.Boolean),
  }),
  act("addNote", { ...target, body: Text }),
  act("createTask", { ...target, title: Name, dueDate: SaleDate, urgent: opt(S.Boolean) }),
  act("confirmDelivery", { ...sale, deliveryId: Id, reference: Text }),
  act("queueDelivery", {
    ...sale,
    deliveryId: Id,
    email: M.Email,
    permissionConfirmed: S.Literal(true),
    retryConfirmed: opt(S.Boolean),
  }),
])
export type SalesCommand = typeof SalesCommand.Type
export type Command<T extends SalesCommand["_tag"]> = Extract<SalesCommand, { _tag: T }>
export const SalesRequest = S.Struct({
  command: SalesCommand,
  idempotencyKey: opt(Id),
  expectedVersion: opt(S.Int),
})
export type SalesRequest = typeof SalesRequest.Type
export const SalesResult = S.Struct({ id: Id, offerId: opt(Id), saleId: opt(Id) })
export type SalesResult = typeof SalesResult.Type
export class SalesError extends S.TaggedError<SalesError>()("SalesError", {
  status: S.Literals([409, 412, 422, 503]),
  code: S.String,
  message: S.String,
  warnings: S.Array(S.String),
}) {}
export const SalesFailure = S.Union([
  SalesError,
  Forbidden,
  NotFound,
  ProviderUnavailable,
  PreconditionFailed,
])
export const SalesFilter = S.Struct({
  search: opt(Name),
  branchId: opt(Id),
  listingId: opt(Id),
  buyerPartyId: opt(Id),
  cursor: opt(Id),
  limit: opt(S.Int.check(S.isBetween({ minimum: 1, maximum: SALES.maxPageSize }))),
})
export type SalesFilter = typeof SalesFilter.Type
export const SalesCatalog = S.Struct({
  role: StaffRole,
  today: SaleDate,
  listings: S.Array(M.ListingOption),
  parties: S.Array(M.Party),
  solicitors: S.Array(M.Solicitor),
})
export type SalesCatalog = typeof SalesCatalog.Type
const page = <T extends S.Top>(item: T) => S.Struct({ items: S.Array(item), nextCursor: n(Id) })
const rpc = <const T extends string, F extends S.Struct.Fields, A extends S.Top>(
  name: T,
  payload: F,
  success: A,
) => Rpc.make(name, { payload, success, error: SalesFailure })
export const SalesRpcs = RpcGroup.make(
  rpc("SalesCatalog", SalesFilter.fields, SalesCatalog),
  rpc("SalesListOffers", SalesFilter.fields, page(M.OfferSummary)),
  rpc("SalesGetOffer", offer, M.OfferDetail),
  rpc("SalesListProgression", SalesFilter.fields, page(M.SaleSummary)),
  rpc("SalesGetProgression", sale, M.SaleDetail),
  rpc("SalesReports", SalesFilter.fields, S.Array(M.Report)),
  rpc("SalesDocument", { documentId: Id }, M.SalesFile),
  rpc("SalesExecute", SalesRequest.fields, SalesResult),
).middleware(StaffSession)
