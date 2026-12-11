import { createHash } from "node:crypto"
import { Effect, Option, Schema } from "effect"
import { Database, and, eq, salesDeliveries, sql } from "@proply/db"
import { Email, type Command, type PropertySale, type SalesOffer } from "@proply/contracts/sales"
import { Memberships, Transaction, Audit, Outbox, now, toStaffActor } from "../platform"
import { OutboundMessaging } from "../integrations/messaging"
import { MINUTE_MS, SECOND_MS } from "../units"
import {
  buyerIds,
  contacts,
  getOffer,
  getSale,
  loadContext,
  people,
  record,
  requireClear,
  type SalesContext,
} from "./context"
import { fail, invalid } from "./domain"
import { writer } from "./intake"
import { confirmDelivery } from "./documents"
import { checkOccupancy } from "./occupancy"

const DELIVERY = {
  batch: 20,
  interval: MINUTE_MS,
  reviewAfter: 10 * MINUTE_MS,
  timeout: 30 * SECOND_MS,
} as const
const requested = "sales.memorandum.email_requested"
const available = (messaging: OutboundMessaging["Service"]) =>
  messaging.mode === "smtp" && messaging.isEmailEnabled
const envelope = Effect.fn("Sales.envelope")(function* (
  ctx: SalesContext,
  sale: PropertySale,
  offer: SalesOffer,
  deliveryId: string,
) {
  const db = yield* Database
  const p = sale.progression
  const delivery = yield* db.query.salesDeliveries
    .findFirst({ where: { id: deliveryId } })
    .pipe(Effect.orDie)
  if (!delivery || !Schema.is(Email)(delivery.email))
    return yield* invalid("Check the recipient email or record postal dispatch.")
  const doc = yield* db.query.salesDocuments
    .findFirst({
      where: {
        ...ctx.scope,
        id: delivery.documentId,
        offerId: offer.id,
        saleId: sale.id,
        kind: "memorandum",
        version: p.memorandumVersion,
      },
    })
    .pipe(Effect.orDie)
  if (
    !doc ||
    !["in_progress", "exchanged"].includes(sale.status) ||
    p.memorandumRevisionRequired ||
    p.memorandumSentAt
  )
    return yield* fail("STALE_MEMORANDUM", "Only the current unsent memorandum can be emailed.")
  yield* requireClear(ctx, offer)
  yield* checkOccupancy(ctx, p)
  const firmId =
    doc.recipient === "vendor_solicitor" ? p.vendorSolicitorContactId : p.buyerSolicitorContactId
  const recipients =
    doc.recipient === "vendor" || doc.recipient === "buyer"
      ? yield* people(
          ctx,
          doc.recipient === "vendor" ? ctx.instruction.ownerPartyIds : buyerIds(offer),
        )
      : yield* contacts(ctx.scope.organisationId, firmId ? [firmId] : [])
  if (!recipients.some((contact) => contact.email === delivery.email))
    return yield* fail(
      "RECIPIENT_CHANGED",
      "Check the current contact and prepare a new memorandum.",
    )
  if (createHash("sha256").update(Buffer.from(doc.pdf, "base64")).digest("hex") !== doc.sha256)
    return yield* fail("DOCUMENT_INTEGRITY", "Document verification failed.", 503)
  return { doc, delivery, email: delivery.email }
})

export const queueDelivery = Effect.fn("Sales.queueDelivery")(function* (
  ctx: SalesContext,
  sale: PropertySale,
  offer: SalesOffer,
  c: Command<"queueDelivery">,
) {
  const db = yield* Database
  if (!available(yield* OutboundMessaging))
    return yield* fail(
      "EMAIL_UNAVAILABLE",
      "Email is disabled. Send the pack manually and record dispatch.",
      412,
    )
  const { delivery, email } = yield* envelope(ctx, sale, offer, c.deliveryId)
  if (c.email !== email) return yield* invalid("Check the recipient address.")
  if (
    delivery.status !== "awaiting_dispatch" &&
    !(delivery.status === "review" && c.retryConfirmed)
  )
    return yield* fail("DELIVERY_NOT_PENDING", "Check previous dispatch attempts before sending.")
  yield* db
    .update(salesDeliveries)
    .set({ status: "queued", nextAttemptAt: ctx.at })
    .where(eq(salesDeliveries.id, c.deliveryId))
    .pipe(Effect.orDie)
  yield* record(ctx, "sale", sale.id, requested, c.deliveryId)
})

const send = Effect.fn("Sales.deliver")(function* (id: string) {
  const db = yield* Database
  const staff = yield* Memberships
  const provider = yield* OutboundMessaging
  const delivery = yield* db.query.salesDeliveries
    .findFirst({ where: { id, status: "sending" } })
    .pipe(Effect.orDie)
  if (!delivery || !available(provider)) return yield* invalid("The delivery cannot be started.")
  const doc = yield* db.query.salesDocuments
    .findFirst({
      where: { id: delivery.documentId },
      columns: { organisationId: true, saleId: true },
    })
    .pipe(Effect.orDie)
  if (!doc?.saleId) return yield* invalid("Missing memorandum.")
  const request = yield* db.query.auditEvents
    .findFirst({
      where: {
        organisationId: doc.organisationId,
        entityId: doc.saleId,
        action: requested,
        detail: id,
      },
      orderBy: { createdAt: "desc" },
    })
    .pipe(Effect.orDie)
  if (!request?.actorUserId) return yield* invalid("Missing dispatch authorisation.")
  const membership = yield* staff.forUser(request.actorUserId)
  if (Option.isNone(membership) || membership.value.organisationId !== doc.organisationId)
    return yield* invalid("The sender is no longer a member.")
  const actor = yield* toStaffActor(membership.value)
  yield* writer(actor)
  const subject = yield* getSale(actor, doc.saleId)
  const ctx = yield* loadContext(actor, subject.listingId, true)
  const sale = yield* getSale(actor, doc.saleId)
  const offer = yield* getOffer(actor, sale.offerId)
  const current = yield* envelope(ctx, sale, offer, id)
  if (current.delivery.status !== "sending") return yield* invalid("The dispatch has changed.")
  const receipt = yield* provider
    .sendEmail({
      to: current.email,
      subject: "Memorandum of sale v" + current.doc.version,
      text: "Please review the attached memorandum of sale and contact the branch with any corrections.",
      html: null,
      fromName: ctx.branch.name,
      replyTo: null,
      pdf: {
        base64: current.doc.pdf,
        name: current.doc.name,
        deliveryId: id,
      },
    })
    .pipe(Effect.timeout(DELIVERY.timeout))
  if (receipt.provider !== "smtp" || !receipt.messageId) return yield* invalid("No email receipt.")
  yield* confirmDelivery(ctx, sale, id, receipt.messageId, true)
})

const review = Effect.fn("Sales.reviewDelivery")(function* (id: string) {
  const db = yield* Database
  const tx = yield* Transaction
  yield* tx.run(
    Effect.gen(function* () {
      const [changed] = yield* db
        .update(salesDeliveries)
        .set({ status: "review" })
        .where(and(eq(salesDeliveries.id, id), eq(salesDeliveries.status, "sending")))
        .returning({ documentId: salesDeliveries.documentId })
        .pipe(Effect.orDie)
      if (!changed) return
      const doc = yield* db.query.salesDocuments
        .findFirst({
          where: { id: changed.documentId },
          columns: { organisationId: true, branchId: true, saleId: true },
        })
        .pipe(Effect.orDie)
      if (!doc?.saleId) return
      const action = "sales.memorandum.dispatch_review"
      yield* (yield* Audit).record({
        organisationId: doc.organisationId,
        actorUserId: null,
        entityId: doc.saleId,
        entityType: "sale",
        action,
        detail: id,
      })
      yield* (yield* Outbox).enqueue({
        organisationId: doc.organisationId,
        branchId: doc.branchId,
        entity: "sales",
        entityId: doc.saleId,
        topic: action,
      })
    }),
  )
})
export const dispatchSalesDelivery = Effect.fn("Sales.dispatchDelivery")(function* (id: string) {
  const db = yield* Database
  const tx = yield* Transaction
  const at = yield* now
  const [claimed] = yield* db
    .update(salesDeliveries)
    .set({
      status: "sending",
      attempts: sql`${salesDeliveries.attempts}+1`,
      nextAttemptAt: new Date(at.getTime() + DELIVERY.reviewAfter),
    })
    .where(and(eq(salesDeliveries.id, id), eq(salesDeliveries.status, "queued")))
    .returning({ id: salesDeliveries.id })
    .pipe(Effect.orDie)
  if (!claimed) return false
  return yield* tx.run(send(id)).pipe(
    Effect.as(true),
    Effect.catchCause(() =>
      review(id).pipe(
        Effect.andThen(Effect.logWarning("Sales memorandum needs dispatch review", id)),
        Effect.as(false),
      ),
    ),
  )
})
const drain = Effect.gen(function* () {
  const db = yield* Database
  const at = yield* now
  const due = yield* db.query.salesDeliveries
    .findMany({
      where: { status: { in: ["queued", "sending"] }, nextAttemptAt: { lte: at } },
      orderBy: { nextAttemptAt: "asc" },
      limit: DELIVERY.batch,
    })
    .pipe(Effect.orDie)
  for (const item of due) {
    if (item.status === "sending") yield* review(item.id)
    else yield* dispatchSalesDelivery(item.id)
  }
  return due.length
})
export const SALES_JOBS = [
  { name: "sales-memorandum-delivery", intervalMs: DELIVERY.interval, run: drain },
] as const
