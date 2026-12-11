import { Effect, Schema } from "effect"
import type { StaffActor } from "@proply/contracts/appraisal"
import { SalesError, SalesRequest, type SalesResult } from "@proply/contracts/sales"
import { getOffer, getSale, loadContext, note, record, task, saveSale } from "./context"
import { createOffer, withReplay, writer } from "./intake"
import { accept, addSolicitor, assign, negotiate, changeBuyerGroup } from "./offers"
import { fail, invalid, invalidSale } from "./domain"
import {
  complete,
  confirmKeyHandover,
  exchange,
  fallThrough,
  keyRequired,
  releaseKeys,
  renegotiate,
  reopen,
  updateMilestones,
} from "./lifecycle"
import { changeChain } from "./chain"
import { salesReceipt } from "./receipts"
import { requireRole } from "../platform"
import { queueDelivery } from "./delivery"
import { confirmDelivery, prepareMemorandum } from "./documents"

const run = Effect.fn("Sales.run")(function* (actor: StaffActor, request: SalesRequest) {
  const { command: c, expectedVersion, idempotencyKey: key } = request
  if (c["_tag"] === "addSolicitor") return yield* addSolicitor(actor, c)
  if (c["_tag"] === "createOffer") {
    const ctx = yield* loadContext(actor, c.listingId, true)
    return { scope: ctx.scope, result: yield* createOffer(ctx, c) }
  }
  const saleId = "saleId" in c ? c.saleId : undefined
  const offerId = "offerId" in c ? c.offerId : undefined
  const subject = saleId
    ? yield* getSale(actor, saleId)
    : offerId
      ? yield* getOffer(actor, offerId)
      : null
  if (!subject) return yield* invalid("Choose an offer or sale.")
  const ctx = yield* loadContext(actor, subject.listingId, true)
  const sale = saleId ? yield* getSale(actor, saleId) : undefined
  const offer = yield* getOffer(actor, sale?.offerId ?? subject.id)
  if (
    (offerId && offerId !== offer.id) ||
    offer.branchId !== ctx.scope.branchId ||
    offer.propertyId !== ctx.property.id ||
    (sale && sale.branchId !== ctx.scope.branchId)
  )
    return yield* invalid("This record does not match the sale listing.")
  if (expectedVersion !== undefined && expectedVersion !== (sale ?? offer).version)
    return yield* fail("VERSION_CONFLICT", "The case has changed. Reload it before continuing.")
  const scope = ctx.scope
  const result: SalesResult = sale
    ? { id: sale.id, offerId: offer.id, saleId: sale.id }
    : { id: offer.id, offerId: offer.id }
  switch (c["_tag"]) {
    case "acceptOffer":
      return { scope, result: yield* accept(ctx, offer, c, key) }
    case "resolveBuyerCheck":
    case "recordBuyerCheck":
    case "relayOfferToVendor":
    case "counterOffer":
    case "verifyOfferFinances":
    case "declineOffer":
    case "withdrawOffer":
      return { scope, result: yield* negotiate(ctx, offer, c) }
    case "assignSolicitors":
      yield* assign(ctx, offer, sale, c)
      break
    case "addNote":
      yield* note(ctx, subject.id, c.body)
      yield* record(ctx, sale ? "sale" : "offer", subject.id, "sales.note.added", c.body)
      break
    case "createTask": {
      const item = yield* task(
        ctx,
        subject.id,
        c.title,
        c.urgent ?? false,
        new Date(c.dueDate + "T12:00:00Z"),
      )
      yield* record(ctx, sale ? "sale" : "offer", subject.id, "sales.task.created", item.task.id)
      break
    }
    default: {
      if (!sale) return yield* invalid("Choose a property sale.")
      switch (c["_tag"]) {
        case "upsertChainMember":
        case "ingestChainUpdate":
        case "reorderChain":
        case "removeChainMember":
          yield* changeChain(ctx, sale, c)
          break
        case "issueMemorandumOfSale":
          yield* prepareMemorandum(ctx, sale, offer, !!c.allowUninstructedSolicitor)
          break
        case "queueDelivery":
          yield* queueDelivery(ctx, sale, offer, c)
          break
        case "confirmDelivery":
          yield* confirmDelivery(ctx, sale, c.deliveryId, c.reference)
          break
        case "updateMilestones":
          yield* updateMilestones(ctx, sale, offer, c)
          break
        case "renegotiatePrice":
          yield* renegotiate(ctx, sale, offer, c)
          break
        case "exchangeContracts":
          if (!key) return yield* keyRequired()
          yield* exchange(ctx, sale, offer, c)
          break
        case "completeSale":
          if (!key) return yield* keyRequired()
          yield* complete(ctx, sale, offer, c)
          break
        case "recordSalesReceipt":
        case "reverseSalesReceipt": {
          if (!key) return yield* keyRequired()
          const receipt = yield* salesReceipt(ctx, sale, c)
          return { scope, result: { ...result, id: receipt.id } }
        }
        case "setFurtherOffers":
          if (sale.status !== "in_progress" || sale.progression.exchangeRecorded)
            return yield* invalidSale()
          yield* saveSale({
            ...sale,
            progression: {
              ...sale.progression,
              acceptFurtherOffers: c.acceptFurtherOffers,
              signedInstructionRef: c.signedInstructionRef,
            },
          })
          yield* note(ctx, sale.id, c.signedInstructionRef, "signed_offer_instruction")
          yield* record(ctx, "sale", sale.id, "sales.further_offers_changed", JSON.stringify(c))
          break
        case "changeBuyerGroup":
          yield* changeBuyerGroup(ctx, sale, offer, c)
          break
        case "confirmKeyHandover":
          yield* confirmKeyHandover(ctx, sale, offer, c)
          break
        case "releaseKeys":
          yield* releaseKeys(ctx, sale, c.fundsReference)
          break
        case "markFallenThrough":
          yield* fallThrough(ctx, sale, offer, c, key)
          break
        case "reopenSale":
          yield* reopen(ctx, sale, offer, c)
          break
      }
    }
  }
  return { scope, result }
})
export const executeSales = Effect.fn("Sales.execute")(function* (
  actor: StaffActor,
  input: SalesRequest,
) {
  const request = yield* Schema.decodeUnknownEffect(SalesRequest, { onExcessProperty: "error" })(
    input,
  ).pipe(
    Effect.mapError(
      () =>
        new SalesError({
          status: 422,
          code: "INVALID_INPUT",
          message: "Check the required fields, amounts and dates.",
          warnings: [],
        }),
    ),
  )
  if (request.command["_tag"] === "recordSalesReceipt")
    yield* requireRole(actor, ["accounts", "admin", "manager"])
  else if (request.command["_tag"] === "reverseSalesReceipt")
    yield* requireRole(actor, ["admin", "manager"])
  else yield* writer(actor)
  const key = request.idempotencyKey ? "command:" + request.idempotencyKey : undefined
  return yield* withReplay(actor, key, JSON.stringify([actor.userId, request]), run(actor, request))
})
