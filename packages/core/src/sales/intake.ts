import { createHash } from "node:crypto"
import { Effect, Schema } from "effect"
import { Forbidden, type StaffActor } from "@proply/contracts/appraisal"
import {
  SalesError,
  SalesResult,
  SalesViewingInput,
  type Command,
  type SalesOffer,
} from "@proply/contracts/sales"
import { Database, parties, salesOffers, salesRequests, and, eq, sql as query } from "@proply/db"
import { Ids, Transaction, requireBranchAccess, requireRole } from "../platform"
import {
  buyerChecks,
  decodeSale,
  loadContext,
  people,
  record,
  stored,
  task,
  validateSolicitors,
  type SalesContext,
} from "./context"
import { fail, intakeStates, invalid } from "./domain"

export const writer = (actor: StaffActor) => requireRole(actor, ["negotiator", "manager", "admin"])
export const checkIntake = Effect.fn("Sales.checkIntake")(function* (ctx: SalesContext) {
  if (
    ["exchanged", "completed"].includes(ctx.listing.status) ||
    (ctx.active && ctx.active.status !== "in_progress")
  )
    return yield* fail("LISTING_EXCHANGED_OR_COMPLETED", "This listing has exchanged or completed.")
  if (ctx.active && (yield* decodeSale(ctx.active)).progression.acceptFurtherOffers === false)
    return yield* fail(
      "VENDOR_DECLINED_FURTHER_OFFERS",
      "The vendor has signed an instruction to decline further offers.",
    )
  if (!intakeStates.includes(ctx.listing.status))
    return yield* fail("LISTING_NOT_AVAILABLE", "This listing is no longer taking offers.")
})
export const insertOffer = Effect.fn("Sales.insertOffer")(function* (
  ctx: SalesContext,
  offer: SalesOffer,
) {
  const db = yield* Database
  yield* db
    .insert(salesOffers)
    .values({ ...offer, createdAt: ctx.at })
    .pipe(Effect.orDie)
  yield* buyerChecks(ctx, offer, true)
  if (offer.terms.receivedWhileUnderOffer)
    yield* task(ctx, offer.id, "Relay the competing offer to the vendor in writing")
  yield* record(ctx, "offer", offer.id, "sales.offer.created")
  return { id: offer.id, offerId: offer.id }
})
export const createOffer = Effect.fn("Sales.createOffer")(function* (
  ctx: SalesContext,
  input: Command<"createOffer">,
  viewingId: string | null = null,
) {
  yield* checkIntake(ctx)
  const db = yield* Database
  const ids = yield* Ids
  const id = yield* ids.make("salesOffer")
  const links = yield* validateSolicitors(ctx, {
    vendorSolicitorContactId: input.vendorSolicitorContactId ?? null,
    buyerSolicitorContactId: input.buyerSolicitorContactId ?? null,
    conflictWaiverReason: input.conflictWaiverReason ?? null,
  })
  let buyerPartyId: string
  if ("partyId" in input.buyer) buyerPartyId = input.buyer.partyId
  else {
    const email = input.buyer.email.toLowerCase()
    const { organisationId } = ctx.scope
    yield* db.$client`select pg_advisory_xact_lock(hashtext(${organisationId}),hashtext(${"sales-buyer:" + email}))`.pipe(
      Effect.orDie,
    )
    const [existing] = yield* db
      .select({ id: parties.id })
      .from(parties)
      .where(
        and(eq(parties.organisationId, organisationId), query`lower(${parties.email})=${email}`),
      )
      .limit(1)
      .pipe(Effect.orDie)
    if (existing)
      return yield* fail(
        "BUYER_EXISTS",
        "This email belongs to an existing contact. Choose that contact.",
      )
    buyerPartyId = yield* ids.make("party")
    yield* db
      .insert(parties)
      .values({
        id: buyerPartyId,
        organisationId,
        kind: "person",
        displayName: input.buyer.displayName,
        email,
        phone: input.buyer.phone,
      })
      .pipe(Effect.orDie)
    yield* record(ctx, "contact", buyerPartyId, "contact.created")
  }
  const jointBuyerIds = input.jointBuyerIds ?? []
  const owners = input.beneficialOwnerIds ?? []
  const buyers = yield* people(ctx, [buyerPartyId, ...jointBuyerIds])
  if (buyers.some((p) => ctx.instruction.ownerPartyIds.includes(p.id)))
    return yield* invalid("The buyer is already a vendor on this instruction.")
  const saleMethod =
    input.saleMethod ??
    (ctx.terms.agencyType === "auction" ? "unconditional_auction" : "private_treaty")
  if ((ctx.terms.agencyType === "auction") !== (saleMethod !== "private_treaty"))
    return yield* invalid("Choose a sale method that matches the instruction.")
  const underOffer = !!ctx.active || !["available", "instructed"].includes(ctx.listing.status)
  return yield* insertOffer(ctx, {
    id,
    ...ctx.scope,
    listingId: ctx.listing.id,
    propertyId: ctx.property.id,
    buyerPartyId,
    viewingId,
    amountPence: input.amountPence,
    currencyCode: input.currencyCode,
    status: "pending",
    parentOfferId: null,
    threadRootOfferId: id,
    revisionNumber: 1,
    version: 1,
    createdAt: ctx.at.toISOString(),
    terms: {
      ...links,
      assignedUserId: ctx.actor.userId,
      fundingType: input.fundingType,
      saleMethod,
      conditions: input.conditions ?? null,
      proposedCompletionDate: input.proposedCompletionDate ?? null,
      jointBuyerIds,
      beneficialOwnerIds: owners,
      proposedBy: "buyer",
      receivedWhileUnderOffer: underOffer,
      competingPropertySaleId: ctx.active?.id ?? null,
      relayedToVendorAt: null,
      relayedByUserId: null,
      relayReference: null,
      financiallyVerifiedAt: null,
      financiallyVerifiedByUserId: null,
      qualification: null,
      decidedAt: null,
      decisionReason: null,
      keepAsBackup: input.keepAsBackup ?? false,
      exchangedAt: null,
      completedAt: null,
    },
  })
})
interface Outcome {
  scope: SalesContext["scope"]
  result: SalesResult
}
export const withReplay = <E, R>(
  actor: StaffActor,
  key: string | undefined,
  payload: string,
  run: Effect.Effect<Outcome, E, R>,
) =>
  Effect.gen(function* () {
    const tx = yield* Transaction
    const db = yield* Database
    return yield* tx.run(
      Effect.gen(function* () {
        if (!key) return (yield* run).result
        const organisationId = actor.organisationId
        const sql = db.$client
        const fingerprint = createHash("sha256").update(payload).digest("hex")
        yield* sql`select pg_advisory_xact_lock(hashtext(${organisationId}),hashtext(${key}))`.pipe(
          Effect.orDie,
        )
        const prior = yield* db.query.salesRequests
          .findFirst({ where: { organisationId, key } })
          .pipe(Effect.orDie)
        if (prior) {
          yield* requireBranchAccess(actor, prior.branchId)
          if (prior.fingerprint !== fingerprint)
            return yield* fail(
              "IDEMPOTENCY_CONFLICT",
              "The request key has already been used with different details.",
            )
          return yield* stored(SalesResult, "sales_requests", key, prior.result)
        }
        const { scope, result } = yield* run
        yield* db
          .insert(salesRequests)
          .values({ ...scope, key, fingerprint, result })
          .pipe(Effect.orDie)
        return result
      }),
    )
  })

export const createSalesOfferFromViewing = Effect.fn("Sales.fromViewing")(function* (
  actor: StaffActor,
  input: SalesViewingInput,
) {
  yield* writer(actor)
  const data = yield* Schema.decodeUnknownEffect(SalesViewingInput, { onExcessProperty: "error" })(
    input,
  ).pipe(
    Effect.mapError(
      () =>
        new SalesError({
          code: "INVALID_VIEWING_OFFER",
          status: 422,
          message: "Check the viewing offer details.",
          warnings: [],
        }),
    ),
  )
  if (actor.organisationId !== data.organisationId)
    return yield* new Forbidden({ reason: "The viewing belongs to a different organisation." })
  yield* requireBranchAccess(actor, data.branchId)
  const result = yield* withReplay(
    actor,
    "viewing:" + data.viewingId,
    JSON.stringify({
      ...data,
      conditions: data.conditions ?? null,
      proposedCompletionDate: data.proposedCompletionDate ?? null,
    }),
    Effect.gen(function* () {
      const ctx = yield* loadContext(actor, data.listingId, true)
      if (ctx.property.id !== data.propertyId || ctx.scope.branchId !== data.branchId)
        return yield* invalid("The viewing and sales listing do not match.")
      const created = yield* createOffer(
        ctx,
        {
          _tag: "createOffer",
          listingId: data.listingId,
          buyer: { partyId: data.applicantPartyId },
          amountPence: data.amountPence,
          currencyCode: data.currencyCode,
          fundingType: data.fundingType,
          conditions: data.conditions ?? null,
          proposedCompletionDate: data.proposedCompletionDate ?? null,
        },
        data.viewingId,
      )
      return { scope: ctx.scope, result: created }
    }),
  )
  return { offerId: result.id }
})
