import { Schema } from "effect"
import { Id, SalesFilter, SalesRequest, type SalesCommand } from "./index"

export const SalesParams = Schema.Struct({
  offerId: Schema.optionalKey(Id),
  saleId: Schema.optionalKey(Id),
  memberId: Schema.optionalKey(Id),
  documentId: Schema.optionalKey(Id),
})
export const SalesSearch = Schema.Struct({
  ...SalesFilter.fields,
  limit: Schema.optionalKey(Schema.NumberFromString),
})
export const SalesRoutes = [
  ["POST", "/api/v1/sales/offers", "createOffer"],
  ["POST", "/api/v1/sales/offers/:offerId/relay", "relayOfferToVendor"],
  ["POST", "/api/v1/sales/offers/:offerId/counter", "counterOffer"],
  ["POST", "/api/v1/sales/offers/:offerId/verify-finances", "verifyOfferFinances"],
  ["POST", "/api/v1/sales/offers/:offerId/buyer-check", "recordBuyerCheck"],
  ["POST", "/api/v1/sales/offers/:offerId/buyer-check/resolve", "resolveBuyerCheck"],
  ["POST", "/api/v1/sales/offers/:offerId/accept", "acceptOffer"],
  ["POST", "/api/v1/sales/offers/:offerId/decline", "declineOffer"],
  ["POST", "/api/v1/sales/offers/:offerId/withdraw", "withdrawOffer"],
  ["PATCH", "/api/v1/sales/offers/:offerId/solicitors", "assignSolicitors"],
  ["POST", "/api/v1/solicitors", "addSolicitor"],
  ["PATCH", "/api/v1/sales/progression/:saleId/solicitors", "assignSolicitors"],
  ["POST", "/api/v1/sales/progression/:saleId/memorandum", "issueMemorandumOfSale"],
  ["POST", "/api/v1/sales/progression/:saleId/deliveries", "confirmDelivery"],
  ["POST", "/api/v1/sales/progression/:saleId/deliveries/email", "queueDelivery"],
  ["PATCH", "/api/v1/sales/progression/:saleId", "updateMilestones"],
  ["POST", "/api/v1/sales/progression/:saleId/renegotiate-price", "renegotiatePrice"],
  ["POST", "/api/v1/sales/progression/:saleId/chain", "upsertChainMember"],
  ["PATCH", "/api/v1/sales/progression/:saleId/chain/:memberId", "upsertChainMember"],
  ["DELETE", "/api/v1/sales/progression/:saleId/chain/:memberId", "removeChainMember"],
  ["PUT", "/api/v1/sales/progression/:saleId/chain/reorder", "reorderChain"],
  ["POST", "/api/v1/sales/progression/:saleId/chain/sync", "ingestChainUpdate"],
  ["POST", "/api/v1/sales/progression/:saleId/exchange", "exchangeContracts"],
  ["POST", "/api/v1/sales/progression/:saleId/complete", "completeSale"],
  ["POST", "/api/v1/sales/progression/:saleId/receipts", "recordSalesReceipt"],
  ["POST", "/api/v1/sales/progression/:saleId/receipts/reverse", "reverseSalesReceipt"],
  ["POST", "/api/v1/sales/progression/:saleId/release-keys", "releaseKeys"],
  ["POST", "/api/v1/sales/progression/:saleId/key-handover", "confirmKeyHandover"],
  ["POST", "/api/v1/sales/progression/:saleId/further-offers", "setFurtherOffers"],
  ["POST", "/api/v1/sales/progression/:saleId/buyers", "changeBuyerGroup"],
  ["POST", "/api/v1/sales/progression/:saleId/fall-through", "markFallenThrough"],
  ["POST", "/api/v1/sales/progression/:saleId/reopen", "reopenSale"],
  ["POST", "/api/v1/sales/progression/:saleId/notes", "addNote"],
  ["POST", "/api/v1/sales/progression/:saleId/tasks", "createTask"],
  ["POST", "/api/v1/sales/offers/:offerId/notes", "addNote"],
  ["POST", "/api/v1/sales/offers/:offerId/tasks", "createTask"],
] as const satisfies readonly (readonly [string, string, SalesCommand["_tag"]])[]
const httpFields = (tag: SalesCommand["_tag"], data: unknown) => {
  if (!data || typeof data !== "object" || Array.isArray(data)) return { invalid: true }
  if (tag === "updateMilestones" && !("changes" in data)) {
    const { acknowledgeWarnings, overrideNote, ...changes } = {
      acknowledgeWarnings: undefined,
      overrideNote: undefined,
      ...data,
    }
    return {
      changes,
      ...(acknowledgeWarnings !== undefined ? { acknowledgeWarnings } : {}),
      ...(overrideNote !== undefined ? { overrideNote } : {}),
    }
  }
  if (tag === "upsertChainMember" && !("member" in data)) {
    const { direction, ...member } = { direction: undefined, ...data }
    return { member, ...(direction ? { direction } : {}) }
  }
  return data
}
export const decodeSalesHttp = (
  tag: SalesCommand["_tag"],
  params: typeof SalesParams.Type,
  body: unknown,
  key?: string,
  version?: string,
) => {
  const operation =
    tag === "updateMilestones" &&
    body !== null &&
    typeof body === "object" &&
    "contractsExchangedAt" in body
      ? "exchangeContracts"
      : tag
  return Schema.decodeUnknownEffect(SalesRequest, { onExcessProperty: "error" })({
    command: { ...httpFields(operation, body), ...params, _tag: operation },
    ...(key ? { idempotencyKey: key } : {}),
    ...(version ? { expectedVersion: Number(version.replaceAll('"', "")) } : {}),
  })
}
