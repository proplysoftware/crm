import { occupancies } from "./occupancy"
import { Effect } from "effect"
import {
  SALES,
  type Command,
  type PropertySale,
  type SalesOffer,
  type Solicitors,
} from "@proply/contracts/sales"
import {
  Database,
  propertySales,
  saleChainMembers,
  solicitorContacts,
  eq,
  and,
  instructions,
  listings,
} from "@proply/db"
import { Audit, Ids, Outbox, requireBranchAccess } from "../platform"
import {
  writeListingState,
  requireNoHold,
  requireOpenInstruction,
} from "../appraisal/services/instruction-state"
import { verificationRecordManual, verificationResolve } from "../appraisal/services/verifications"
import { addLondonDays } from "../appraisal/domain/dates"
import {
  stored,
  buyerChecks,
  buyerIds,
  changeListing,
  decodeOffer,
  decodeSale,
  note,
  record,
  requireClear,
  saveOffer,
  saveSale,
  task,
  validateSolicitors,
  type SalesContext,
} from "./context"
import {
  calculateFee,
  cashCleared,
  checkWarnings,
  fail,
  feeFromInstruction,
  invalid,
  invalidOffer,
  invalidSale,
  openOffers,
  zeroFee,
} from "./domain"
import { checkIntake, insertOffer } from "./intake"
import { documentFor, feeDocument, money } from "./documents"
import { postFee } from "./accounting"
import { exchange, keyRequired } from "./lifecycle"
import { Tenure, type StaffActor } from "@proply/contracts/appraisal"

export const addSolicitor = Effect.fn("Sales.addSolicitor")(function* (
  actor: StaffActor,
  c: Command<"addSolicitor">,
) {
  const db = yield* Database
  const ids = yield* Ids
  const id = yield* ids.make("solicitor")
  const branchId = actor.branchIds[0]
  if (!branchId) return yield* invalid("Select a branch first.")
  if (!c.phone && !c.email) return yield* invalid("Supply a telephone number or email.")
  const firmKey = c.firmName
    .toLowerCase()
    .normalize("NFKC")
    .replaceAll(/[^\p{L}\p{N}]/gu, "")
  if (!firmKey) return yield* invalid("Enter a firm name.")
  const scope = { branchId, organisationId: actor.organisationId }
  yield* db
    .insert(solicitorContacts)
    .values({
      id,
      organisationId: actor.organisationId,
      firmKey,
      firmName: c.firmName,
      contactName: c.contactName,
      address: c.address,
      email: c.email,
      phone: c.phone,
    })
    .pipe(Effect.orDie)
  const audit = yield* Audit
  const outbox = yield* Outbox
  yield* audit.record({
    organisationId: actor.organisationId,
    actorUserId: actor.userId,
    entityType: "solicitor",
    entityId: id,
    action: "solicitor.created",
  })
  yield* outbox.enqueue({
    organisationId: actor.organisationId,
    branchId: null,
    topic: "solicitor.created",
    entity: "sales",
    entityId: id,
  })
  return { scope, result: { id } }
})
export const assign = Effect.fn("Sales.assign")(function* (
  ctx: SalesContext,
  offer: SalesOffer,
  sale: PropertySale | undefined,
  c: Command<"assignSolicitors">,
) {
  if (sale && sale.status !== "in_progress") return yield* invalidSale()
  if (!sale && !openOffers.includes(offer.status)) return yield* invalidOffer()
  const prior: Solicitors = sale?.progression ?? offer.terms
  const links = yield* validateSolicitors(ctx, {
    vendorSolicitorContactId:
      c.vendorSolicitorContactId === undefined
        ? prior.vendorSolicitorContactId
        : c.vendorSolicitorContactId,
    buyerSolicitorContactId:
      c.buyerSolicitorContactId === undefined
        ? prior.buyerSolicitorContactId
        : c.buyerSolicitorContactId,
    conflictWaiverReason: c.conflictWaiverReason ?? null,
  })
  if (sale) {
    const p = sale.progression
    yield* saveSale({
      ...sale,
      progression: { ...p, ...links, memorandumRevisionRequired: p.memorandumVersion > 0 },
    })
  } else yield* saveOffer({ ...offer, terms: { ...offer.terms, ...links } })
  if (links.conflictWaiverReason)
    yield* note(ctx, sale?.id ?? offer.id, links.conflictWaiverReason, "solicitor_conflict")
  yield* record(
    ctx,
    sale ? "sale" : "offer",
    sale?.id ?? offer.id,
    "sales.solicitors.assigned",
    JSON.stringify(links),
  )
})
type Negotiation = Command<
  | "relayOfferToVendor"
  | "counterOffer"
  | "verifyOfferFinances"
  | "recordBuyerCheck"
  | "resolveBuyerCheck"
  | "declineOffer"
  | "withdrawOffer"
>
export const negotiate = Effect.fn("Sales.negotiate")(function* (
  ctx: SalesContext,
  offer: SalesOffer,
  c: Negotiation,
) {
  const ids = yield* Ids
  const t = offer.terms
  const at = ctx.at.toISOString()
  const id = offer.id
  if (c["_tag"] === "recordBuyerCheck" || c["_tag"] === "resolveBuyerCheck") {
    if (
      !openOffers.includes(offer.status) &&
      !(
        offer.status === "accepted" &&
        ctx.active?.offerId === id &&
        ctx.active.status === "in_progress"
      )
    )
      return yield* invalidOffer()
    const checks = yield* buyerChecks(ctx, offer)
    const current = checks.find((v) => v.id === c.verificationId)
    if (!current) return yield* invalid("Choose a buyer on this offer.")
    if (c["_tag"] === "resolveBuyerCheck") yield* verificationResolve(ctx.actor, c)
    else {
      const refreshed =
        current.status === "expired"
          ? (yield* buyerChecks(ctx, offer, true)).find((v) => v.partyId === current.partyId)
          : current
      if (!refreshed) return yield* invalid("Select a valid buyer check.")
      yield* verificationRecordManual(ctx.actor, { ...c, verificationId: refreshed.id })
    }
    yield* record(ctx, "offer", id, "sales.offer.buyer_checked", c.verificationId)
    return { id, offerId: id }
  }
  const deferred =
    c["_tag"] === "verifyOfferFinances" &&
    offer.status === "accepted" &&
    ctx.active?.offerId === id &&
    ctx.active.status === "in_progress"
      ? yield* decodeSale(ctx.active)
      : null
  if (!openOffers.includes(offer.status) && !deferred) return yield* invalidOffer()
  switch (c["_tag"]) {
    case "relayOfferToVendor":
      if (!["pending", "revised"].includes(offer.status)) return yield* invalidOffer()
      yield* saveOffer({
        ...offer,
        status: "relayed_to_vendor",
        terms: {
          ...t,
          relayedToVendorAt: at,
          relayedByUserId: ctx.actor.userId,
          relayReference: c.reference,
        },
      })
      yield* record(ctx, "offer", id, "sales.offer.relayed", c.reference)
      break
    case "counterOffer": {
      yield* checkIntake(ctx)
      if (!t.relayedToVendorAt) return yield* invalidOffer()
      const child = yield* ids.make("salesOffer")
      yield* saveOffer({ ...offer, status: "countered" })
      yield* record(ctx, "offer", id, "sales.offer.countered", child)
      return yield* insertOffer(ctx, {
        ...offer,
        id: child,
        viewingId: null,
        createdAt: at,
        version: 1,
        parentOfferId: id,
        revisionNumber: offer.revisionNumber + 1,
        amountPence: c.counterAmountPence,
        status: "revised",
        terms: {
          ...t,
          proposedBy: c.proposedBy,
          conditions: c.conditions === undefined ? t.conditions : c.conditions,
          proposedCompletionDate:
            c.proposedCompletionDate === undefined
              ? t.proposedCompletionDate
              : c.proposedCompletionDate,
          relayedToVendorAt: null,
          relayedByUserId: null,
          relayReference: null,
          financiallyVerifiedAt: null,
          financiallyVerifiedByUserId: null,
          qualification: null,
        },
      })
    }
    case "verifyOfferFinances": {
      if (!t.relayedToVendorAt) return yield* invalidOffer()
      const checks = yield* buyerChecks(ctx, offer)
      if (
        checks.some(
          (v) => !["pending", "in_progress", "passed", "manual_override"].includes(v.status),
        )
      )
        return yield* fail(
          "BUYER_CHECK_BLOCKED",
          "Resolve the buyer checks before recording funds.",
          412,
        )
      if (
        (t.fundingType === "cash" || c.cashFromProceeds) &&
        (c.proofOfFundsVerifiedPence ?? 0) < (deferred?.agreedPricePence ?? offer.amountPence)
      )
        return yield* invalid("Verified cash must cover the offer.")
      if (t.fundingType === "chain_dependent" && !c.relatedSaleRef)
        return yield* invalid("Record the related sale.")
      if (c.aipExpiryDate && c.aipExpiryDate < ctx.today)
        return yield* invalid("The agreement in principle has expired.")
      const qualification = {
        evidenceRef: c.evidenceRef,
        proofOfFundsVerifiedPence: c.proofOfFundsVerifiedPence ?? null,
        aipExpiryDate: c.aipExpiryDate ?? null,
        relatedSaleRef: c.relatedSaleRef ?? null,
        cashFromProceeds: c.cashFromProceeds ?? false,
      }
      const verified: SalesOffer = {
        ...offer,
        status: deferred ? "accepted" : "financially_verified",
        terms: {
          ...t,
          financiallyVerifiedAt: at,
          financiallyVerifiedByUserId: ctx.actor.userId,
          qualification,
        },
      }
      yield* saveOffer(verified)
      if (deferred) {
        const cash = cashCleared(verified, deferred.agreedPricePence)
        yield* saveSale({
          ...deferred,
          progression: {
            ...deferred.progression,
            mortgageMilestoneStatus: cash ? "not_applicable_cash" : "required",
          },
        })
        yield* record(ctx, "sale", deferred.id, "sales.progression.funding_updated")
      }
      yield* record(ctx, "offer", id, "sales.offer.financially_verified")
      break
    }
    case "declineOffer":
    case "withdrawOffer": {
      const declined = c["_tag"] === "declineOffer"
      const reason = declined ? c.declineReason : c.withdrawalReason
      const status = declined ? "declined" : "withdrawn"
      yield* saveOffer({
        ...offer,
        status,
        terms: {
          ...t,
          decisionReason: reason,
          decidedAt: at,
          keepAsBackup: declined ? (c.keepAsBackup ?? t.keepAsBackup) : t.keepAsBackup,
        },
      })
      yield* record(ctx, "offer", id, "sales.offer." + status, reason)
      if (declined)
        yield* documentFor(ctx, {
          offerId: id,
          saleId: null,
          kind: "offer_declined",
          heading: "Offer decision",
          recipient: "buyer",
          version: offer.version,
          lines: [
            "The vendor has declined your offer of " +
              money(offer.amountPence, offer.currencyCode) +
              ".",
          ],
        })
    }
  }
  return { id, offerId: id }
})

export const changeBuyerGroup = Effect.fn("Sales.changeBuyerGroup")(function* (
  ctx: SalesContext,
  sale: PropertySale,
  offer: SalesOffer,
  c: Command<"changeBuyerGroup">,
) {
  if (sale.status !== "in_progress" || sale.progression.exchangeRecorded)
    return yield* invalidSale()
  const key = c.capacity === "joint" ? "jointBuyerIds" : "beneficialOwnerIds"
  const current = offer.terms[key]
  if (current.includes(c.partyId) !== (c.operation === "remove"))
    return yield* invalid("Select a different contact.")
  if (ctx.instruction.ownerPartyIds.includes(c.partyId))
    return yield* invalid("A vendor cannot join the buying group.")
  const ids =
    c.operation === "add" ? [...current, c.partyId] : current.filter((id) => id !== c.partyId)
  if (ids.length > SALES.maxParties) return yield* invalid("This group is full.")
  const updated = { ...offer, terms: { ...offer.terms, [key]: ids } }
  yield* buyerChecks(ctx, updated, true)
  yield* saveOffer(updated)
  const p = sale.progression
  yield* saveSale({
    ...sale,
    progression: { ...p, memorandumRevisionRequired: p.memorandumVersion > 0 },
  })
  yield* record(
    ctx,
    "sale",
    sale.id,
    "sales.buyers.changed",
    JSON.stringify({ prior: current, change: c }),
  )
})
const handleCompeting = Effect.fn("Sales.competing")(function* (
  ctx: SalesContext,
  offer: SalesOffer,
  saleId: string,
  decline: boolean,
) {
  const db = yield* Database
  const rows = yield* db.query.salesOffers
    .findMany({
      where: {
        ...ctx.scope,
        listingId: offer.listingId,
        status: { in: openOffers },
        id: { ne: offer.id },
      },
    })
    .pipe(Effect.orDie)
  for (const row of rows) {
    const other = yield* decodeOffer(row)
    const terms = { ...other.terms, competingPropertySaleId: saleId }
    yield* saveOffer(
      decline
        ? {
            ...other,
            status: "declined",
            terms: {
              ...terms,
              decidedAt: ctx.at.toISOString(),
              decisionReason: "competing_offer_accepted",
            },
          }
        : { ...other, terms },
    )
    yield* record(
      ctx,
      "offer",
      other.id,
      decline ? "sales.offer.declined" : "sales.offer.competing",
      saleId,
    )
  }
})
export const accept = Effect.fn("Sales.accept")(function* (
  ctx: SalesContext,
  offer: SalesOffer,
  c: Command<"acceptOffer">,
  key?: string,
) {
  const db = yield* Database
  const ids = yield* Ids
  const t = offer.terms
  yield* checkIntake(ctx)
  if (!openOffers.includes(offer.status)) return yield* invalidOffer()
  if (!t.relayedToVendorAt)
    return yield* fail(
      "WRITTEN_RELAY_REQUIRED",
      "Record written relay of this revision before acceptance.",
      412,
    )
  if (ctx.active) {
    const previous = yield* decodeSale(ctx.active)
    if (
      previous.id !== c.supersedeActiveSaleId ||
      previous.progression.exchangeRecorded ||
      !c.supersedeReason
    )
      return yield* fail(
        "ACTIVE_SALE_EXISTS",
        "Explicitly identify the existing sale before replacing it.",
      )
    if (
      offer.currencyCode !== previous.currencyCode ||
      offer.amountPence <= previous.agreedPricePence
    )
      return yield* invalid("The replacement must be a higher offer in the same currency.")
    yield* saveSale({
      ...previous,
      status: "fallen_through",
      fallenThroughDate: ctx.today,
      fallenThroughReason: c.supersedeReason,
    })
    yield* record(ctx, "sale", previous.id, "sales.fallen_through", c.supersedeReason)
    for (const recipient of ["buyer", "buyer solicitor", "vendor solicitor"])
      yield* task(ctx, previous.id, "Notify the displaced " + recipient + " in writing")
  } else if (c.supersedeActiveSaleId)
    return yield* fail("ACTIVE_SALE_CONFLICT", "The selected sale is no longer active.")
  const auction = t.saleMethod !== "private_treaty"
  if (
    !t.financiallyVerifiedAt ||
    (t.qualification?.aipExpiryDate && t.qualification.aipExpiryDate < ctx.today)
  ) {
    if (!c.overrideFinancialCheck || auction)
      return yield* fail(
        "FINANCIAL_CHECK_REQUIRED",
        "Verify the funding or confirm a financial check override.",
        412,
      )
  }
  if (
    (yield* buyerChecks(ctx, offer)).some(
      (v) => !["pending", "in_progress", "passed", "manual_override"].includes(v.status),
    )
  )
    return yield* fail("BUYER_CHECK_BLOCKED", "Resolve buyer checks first.", 412)
  const fee = feeFromInstruction(ctx.terms)
  if (!fee)
    return yield* fail(
      "INVALID_FEE_TERMS",
      "Confirm the instruction fee type and value before acceptance.",
      412,
    )
  if (fee.fixedFeePence > offer.amountPence)
    yield* checkWarnings(ctx.actor, c, ["FIXED_FEE_EXCEEDS_SALE_PRICE"], true)
  if (ctx.sibling) {
    if (!c.siblingLettingAction)
      return yield* fail(
        "LETTING_DECISION_REQUIRED",
        "Choose how to handle the active letting listing.",
        412,
      )
    if (c.siblingLettingAction !== "keep") {
      const [pair] = yield* db
        .select({ instruction: instructions, listing: listings })
        .from(listings)
        .innerJoin(instructions, eq(instructions.id, listings.instructionId))
        .where(
          and(
            eq(listings.id, ctx.sibling.id),
            eq(listings.organisationId, ctx.scope.organisationId),
            eq(listings.kind, "letting"),
            eq(listings.status, ctx.sibling.status),
            eq(listings.propertyId, ctx.property.id),
            eq(instructions.organisationId, ctx.scope.organisationId),
            eq(instructions.propertyId, ctx.property.id),
            eq(instructions.kind, "lettings"),
            eq(instructions.id, ctx.sibling.instructionId),
          ),
        )
        .for("update")
        .pipe(Effect.orDie)
      if (!pair) return yield* invalid("The letting instruction has changed. Reload the case.")
      const sibling = pair.instruction
      yield* requireBranchAccess(ctx.actor, sibling.branchId)
      yield* requireOpenInstruction(sibling)
      yield* requireNoHold(sibling)
      yield* writeListingState(
        pair.listing,
        {
          status: c.siblingLettingAction === "suspend" ? "suspended" : "withdrawn",
          onMarket: false,
          marketFrom: pair.listing.marketFrom,
          marketTo: pair.listing.marketTo,
        },
        ctx.actor.userId,
        sibling.branchId,
      )
    }
  }
  const instant = t.saleMethod === "unconditional_auction"
  const reservation = t.saleMethod === "modern_method_auction"
  if (auction) {
    yield* requireClear(ctx, offer)
    if (!key) return yield* keyRequired()
    if (!c.auctionLegalPackRef || !c.depositReference || (reservation && !c.reservationFeePence))
      return yield* invalid(
        "Record the legal pack, cleared deposit or reservation and applicable fee.",
      )
  }
  const id = yield* ids.make("propertySale")
  const accepted: SalesOffer = {
    ...offer,
    status: "accepted",
    terms: { ...t, decidedAt: ctx.at.toISOString() },
  }
  const target = auction
    ? addLondonDays(ctx.today, instant ? SALES.auctionDays : SALES.modernCompletionDays)
    : t.proposedCompletionDate
  const sale: PropertySale = {
    id,
    ...ctx.scope,
    offerId: offer.id,
    listingId: offer.listingId,
    propertyId: ctx.property.id,
    buyerPartyId: offer.buyerPartyId,
    agreedPricePence: offer.amountPence,
    currencyCode: offer.currencyCode,
    createdAt: ctx.at.toISOString(),
    version: 1,
    status: "in_progress",
    contractsExchangedAt: null,
    completedAt: null,
    fallenThroughDate: null,
    fallenThroughReason: null,
    progression: {
      acceptedDate: ctx.today,
      tenancies: yield* occupancies(ctx),
      tenure:
        ctx.material.tenure ??
        (yield* stored(Tenure, "properties", ctx.property.id, ctx.property.tenure)),
      fee,
      memorandumVersion: 0,
      memorandumSentAt: null,
      memorandumRevisionRequired: false,
      chargeId: null,
      reservationChargeId: null,
      credited: zeroFee,
      priorOwners: [],
      keysReleasedAt: null,
      fundsReference: null,
      exchangeRecorded: false,
      vendorSolicitorContactId: t.vendorSolicitorContactId,
      buyerSolicitorContactId: t.buyerSolicitorContactId,
      conflictWaiverReason: t.conflictWaiverReason,
      saleConditions: t.conditions,
      targetCompletionDate: target,
      mortgageMilestoneStatus: cashCleared(offer, offer.amountPence)
        ? "not_applicable_cash"
        : "required",
      vacantPossessionRequired: c.vacantPossessionRequired ?? true,
      ...(auction
        ? {
            draftContractIssuedAt: ctx.today,
            targetExchangeDate: instant ? ctx.today : addLondonDays(ctx.today, SALES.auctionDays),
          }
        : {}),
      ...(instant ? { surveyWaivedAt: ctx.today, localSearchesCompletedAt: ctx.today } : {}),
    },
  }
  yield* saveOffer(accepted)
  yield* db
    .insert(propertySales)
    .values({ ...sale, createdAt: ctx.at })
    .pipe(Effect.orDie)
  yield* db
    .insert(saleChainMembers)
    .values({
      id: yield* ids.make("chainMember"),
      saleId: id,
      position: 0,
      isSubjectAnchor: true,
      linkedPropertySaleId: id,
    })
    .pipe(Effect.orDie)
  if (t.conflictWaiverReason) yield* note(ctx, id, t.conflictWaiverReason, "solicitor_conflict")
  yield* handleCompeting(ctx, offer, id, c.declineCompetingOffers ?? true)
  yield* documentFor(ctx, {
    offerId: offer.id,
    saleId: id,
    heading: "Offer accepted",
    kind: "acceptance",
    recipient: "buyer",
    version: 1,
    lines: [
      "The vendor has accepted your offer of " + money(offer.amountPence, offer.currencyCode) + ".",
      instant ? "Contracts exchange at the fall of the hammer." : "Subject to contract.",
      t.conditions ?? "",
    ],
  })
  yield* record(ctx, "offer", offer.id, "sales.offer.accepted", JSON.stringify(c))
  yield* record(ctx, "sale", id, "sales.progression.created", offer.id)
  const audit = yield* Audit
  for (const entityId of [ctx.property.id, ...ctx.instruction.ownerPartyIds, ...buyerIds(offer)])
    yield* audit.record({
      organisationId: ctx.scope.organisationId,
      actorUserId: ctx.actor.userId,
      entityType: entityId === ctx.property.id ? "property" : "contact",
      entityId,
      action: "sales.offer.accepted",
      detail: id,
    })
  if (instant)
    yield* exchange(
      ctx,
      sale,
      accepted,
      {
        _tag: "exchangeContracts",
        saleId: id,
        contractsExchangedAt: ctx.today,
        targetCompletionDate: target ?? ctx.today,
      },
      true,
    )
  else {
    if (reservation && c.reservationFeePence) {
      const amount = calculateFee(offer.amountPence, {
        ...fee,
        feeType: "fixed",
        fixedFeePence: c.reservationFeePence,
        vatType: "inc_vat",
      })
      const reservationChargeId = yield* postFee(
        ctx,
        sale,
        "auction_reservation_fee",
        amount,
        ctx.today,
      )
      if (reservationChargeId)
        yield* feeDocument(ctx, sale, offer, "reservation", reservationChargeId, amount, ctx.today)
      yield* saveSale({ ...sale, progression: { ...sale.progression, reservationChargeId } })
      yield* task(
        ctx,
        id,
        "Confirm auction exchange by day 28",
        false,
        new Date(addLondonDays(ctx.today, SALES.auctionDays)),
      )
    }
    yield* changeListing(ctx, reservation ? "reserved" : "under_offer")
  }
  return { id, offerId: offer.id, saleId: id }
})
