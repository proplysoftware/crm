import { checkOccupancy, possessionAtRisk, occupancies } from "./occupancy"
import { Effect } from "effect"
import {
  SALES,
  type Command,
  type FeeTotal,
  type SalesOffer,
  type PropertySale,
} from "@proply/contracts/sales"
import { Database, propertyOwners, eq, salePriceAdjustments } from "@proply/db"
import { Ids, Outbox } from "../platform"
import { addLondonDays } from "../appraisal/domain/dates"
import {
  buyerIds,
  changeListing,
  note,
  record,
  requireClear,
  saveOffer,
  saveSale,
  task,
  type SalesContext,
} from "./context"
import {
  calculateFee,
  cashCleared,
  checkWarnings,
  countMilestones,
  dateWarnings,
  difference,
  fail,
  invalid,
  invalidSale,
  isLeasehold,
  manager,
  splitCredit,
  summaryOfChain,
  zeroFee,
} from "./domain"
import { readChain } from "./chain"
import { feeDocument } from "./documents"
import { postFee, updateDue } from "./accounting"

export const keyRequired = () =>
  fail("IDEMPOTENCY_KEY_REQUIRED", "Supply an idempotency key for this operation.", 422)
const remaining = (s: PropertySale) =>
  difference(calculateFee(s.agreedPricePence, s.progression.fee), s.progression.credited)
const applyDifference = Effect.fn("Sales.applyDifference")(function* (
  ctx: SalesContext,
  sale: PropertySale,
  offer: SalesOffer,
  delta: FeeTotal,
  date: string,
) {
  const credit = delta.grossPence < 0
  if (!delta.grossPence) return
  const amount = credit ? difference(zeroFee, delta) : delta
  const id = yield* postFee(ctx, sale, credit ? "sales_credit" : "sales_adjustment", amount, date)
  if (id) yield* feeDocument(ctx, sale, offer, credit ? "credit" : "adjustment", id, amount, date)
})
export const updateMilestones = Effect.fn("Sales.milestones")(function* (
  ctx: SalesContext,
  sale: PropertySale,
  offer: SalesOffer,
  c: Command<"updateMilestones">,
) {
  if (sale.status !== "in_progress") return yield* invalidSale()
  const prior = sale.progression
  const patch = c.changes
  if (!Object.keys(patch).length) return yield* invalid("Choose at least one field.")
  const next = { ...prior, ...patch, tenancies: yield* occupancies(ctx) }
  if (next.surveyCompletedAt && next.surveyWaivedAt)
    return yield* invalid("Record either a survey or a written waiver.")
  if (next.surveyWaivedAt && next.mortgageMilestoneStatus !== "not_applicable_cash")
    return yield* invalid("A lender valuation is required for a mortgage.")
  if (
    next.leaseholdEnquiriesClearedAt &&
    isLeasehold(next.tenure) &&
    (!next.lpe1ReceivedAt ||
      !next.groundRentEnquiriesClearedAt ||
      (next.ews1Required && !next.ews1ReceivedAt))
  ) {
    yield* checkWarnings(ctx.actor, c, ["LEASEHOLD_PACK_INCOMPLETE"], true)
  }
  if (
    next.memorandumVersion &&
    (
      [
        "saleConditions",
        "inclusions",
        "tenancies",
        "cp12Status",
        "epcStatus",
        "eicrStatus",
        "vacantPossessionRequired",
        "targetCompletionDate",
        "managingAgent",
      ] as const
    ).some((key) => JSON.stringify(next[key]) !== JSON.stringify(prior[key]))
  )
    next.memorandumRevisionRequired = true
  const updated = { ...sale, progression: next }
  yield* checkWarnings(
    ctx.actor,
    c,
    dateWarnings(updated, offer.terms.saleMethod !== "private_treaty"),
  )
  yield* saveSale(updated)
  yield* record(ctx, "sale", sale.id, "sales.progression.milestone_updated", JSON.stringify(c))
})
export const renegotiate = Effect.fn("Sales.price")(function* (
  ctx: SalesContext,
  sale: PropertySale,
  offer: SalesOffer,
  c: Command<"renegotiatePrice">,
) {
  if (!["in_progress", "exchanged"].includes(sale.status)) return yield* invalidSale()
  if (c.newAgreedPricePence === sale.agreedPricePence)
    return yield* invalid("Choose a different price.")
  const p = sale.progression
  if (p.fee.fixedFeePence > c.newAgreedPricePence)
    yield* checkWarnings(ctx.actor, c, ["FIXED_FEE_EXCEEDS_SALE_PRICE"], true)
  if (p.exchangeRecorded) {
    yield* manager(ctx.actor)
    if (!c.deedOfVariationRef) return yield* invalid("Record the deed of variation reference.")
    const delta = difference(
      calculateFee(c.newAgreedPricePence, p.fee),
      calculateFee(sale.agreedPricePence, p.fee),
    )
    yield* applyDifference(ctx, sale, offer, delta, p.targetCompletionDate ?? c.effectiveDate)
  }
  const db = yield* Database
  const ids = yield* Ids
  yield* db
    .insert(salePriceAdjustments)
    .values({
      id: yield* ids.make("changeLog"),
      saleId: sale.id,
      previousPricePence: sale.agreedPricePence,
      newPricePence: c.newAgreedPricePence,
      deltaPence: c.newAgreedPricePence - sale.agreedPricePence,
      reason: c.reason,
      effectiveDate: c.effectiveDate,
      deedOfVariationRef: c.deedOfVariationRef,
      approvedByUserId: ctx.actor.userId,
    })
    .pipe(Effect.orDie)
  yield* saveSale({
    ...sale,
    agreedPricePence: c.newAgreedPricePence,
    progression: {
      ...p,
      memorandumRevisionRequired: p.memorandumVersion > 0,
      mortgageMilestoneStatus: cashCleared(offer, c.newAgreedPricePence)
        ? "not_applicable_cash"
        : "required",
    },
  })
  yield* record(ctx, "sale", sale.id, "sales.progression.price_renegotiated", JSON.stringify(c))
})
export const exchange = Effect.fn("Sales.exchange")(function* (
  ctx: SalesContext,
  sale: PropertySale,
  offer: SalesOffer,
  c: Command<"exchangeContracts">,
  auction = false,
) {
  if (sale.status !== "in_progress") return yield* invalidSale()
  if (c.targetCompletionDate < c.contractsExchangedAt)
    return yield* invalid("Completion cannot precede exchange.")
  const p = sale.progression
  yield* requireClear(ctx, offer)
  if (!auction && (!p.memorandumSentAt || p.memorandumRevisionRequired))
    return yield* fail(
      "MEMORANDUM_REQUIRED",
      "Dispatch all four current memorandum packs before exchange.",
      412,
    )
  const chain = summaryOfChain(yield* readChain(ctx, sale))
  if (chain.immediateLinkBroken)
    return yield* fail(
      "CHAIN_BROKEN",
      "Replace or remove the broken adjacent link before exchange.",
    )
  const updated: PropertySale = {
    ...sale,
    status: "exchanged",
    contractsExchangedAt: c.contractsExchangedAt,
    progression: { ...p, targetCompletionDate: c.targetCompletionDate, exchangeRecorded: true },
  }
  const warnings = dateWarnings(updated, auction)
  if (countMilestones(p) < 4) warnings.push("EXCHANGE_WITH_INCOMPLETE_PREREQS")
  if (
    !chain.chainReadyForExchange ||
    (offer.terms.fundingType === "chain_dependent" && !chain.lowerCount)
  )
    warnings.push("CHAIN_NOT_READY")
  const occupancy = yield* checkOccupancy(ctx, p)
  if (
    p.vacantPossessionRequired &&
    possessionAtRisk(occupancy, ctx.today, c.targetCompletionDate)
  ) {
    if (auction)
      return yield* fail(
        "VACANT_POSSESSION_AT_RISK",
        "Confirm possession before exchanging at auction.",
        412,
      )
    warnings.push("VACANT_POSSESSION_AT_RISK")
  }
  if (
    offer.terms.saleMethod === "modern_method_auction" &&
    (c.contractsExchangedAt > addLondonDays(p.acceptedDate, SALES.auctionDays) ||
      c.targetCompletionDate > addLondonDays(p.acceptedDate, SALES.modernCompletionDays))
  )
    warnings.push("AUCTION_DEADLINE_EXCEEDED")
  if (!auction) yield* checkWarnings(ctx.actor, c, warnings, true)
  const total = calculateFee(sale.agreedPricePence, p.fee)
  let chargeId = p.chargeId
  if (!chargeId) {
    chargeId = yield* postFee(ctx, sale, "sales_commission", total, c.targetCompletionDate)
    if (chargeId)
      yield* feeDocument(ctx, sale, offer, "invoice", chargeId, total, c.targetCompletionDate)
  } else {
    yield* updateDue(ctx, sale, c.targetCompletionDate)
    yield* applyDifference(ctx, sale, offer, p.credited, c.targetCompletionDate)
  }
  const exchanged = {
    ...updated,
    progression: { ...updated.progression, chargeId, credited: zeroFee },
  }
  yield* saveSale(exchanged)
  yield* saveOffer({
    ...offer,
    status: "contracts_exchanged",
    terms: { ...offer.terms, exchangedAt: c.contractsExchangedAt, completedAt: null },
  })
  yield* changeListing(ctx, "exchanged")
  yield* record(
    ctx,
    "sale",
    sale.id,
    "sales.exchanged",
    JSON.stringify({ command: c, warnings, chargeId }),
  )
  return exchanged
})
const handover = Effect.fn("Sales.handover")(function* (
  ctx: SalesContext,
  sale: PropertySale,
  reference: string,
) {
  if (
    sale.status !== "completed" ||
    sale.progression.keysReleasedAt ||
    sale.progression.keyReleaseAuthorisedAt
  )
    return yield* invalidSale()
  yield* record(ctx, "sale", sale.id, "sales.keys.release_authorised", reference)
  yield* task(ctx, sale.id, "Release keys to the buyer and record the handover")
  return {
    ...sale,
    progression: {
      ...sale.progression,
      keyReleaseAuthorisedAt: ctx.at.toISOString(),
      fundsReference: reference,
    },
  }
})
export const releaseKeys = Effect.fn("Sales.releaseKeys")(function* (
  ctx: SalesContext,
  sale: PropertySale,
  reference: string,
) {
  yield* saveSale(yield* handover(ctx, sale, reference))
})
export const confirmKeyHandover = Effect.fn("Sales.confirmKeyHandover")(function* (
  ctx: SalesContext,
  sale: PropertySale,
  offer: SalesOffer,
  c: Command<"confirmKeyHandover">,
) {
  const p = sale.progression
  if (
    sale.status !== "completed" ||
    p.keysReleasedAt ||
    !p.keyReleaseAuthorisedAt ||
    !p.fundsReference
  )
    return yield* invalidSale()
  if (!buyerIds(offer).includes(c.recipientPartyId))
    return yield* invalid("Choose a buyer on this sale.")
  yield* saveSale({ ...sale, progression: { ...p, keysReleasedAt: ctx.at.toISOString() } })
  yield* record(ctx, "sale", sale.id, "sales.keys.handed_over", JSON.stringify(c))
})
const setOwners = Effect.fn("Sales.setOwners")(function* (
  ctx: SalesContext,
  sale: PropertySale,
  owners: PropertySale["progression"]["priorOwners"],
) {
  const db = yield* Database
  const outbox = yield* Outbox
  yield* db
    .delete(propertyOwners)
    .where(eq(propertyOwners.propertyId, sale.propertyId))
    .pipe(Effect.orDie)
  if (owners.length)
    yield* db
      .insert(propertyOwners)
      .values(owners.map((o) => ({ ...o, propertyId: sale.propertyId })))
      .pipe(Effect.orDie)
  yield* outbox.enqueue({
    ...ctx.scope,
    entity: "property",
    entityId: sale.propertyId,
    topic: "property.owners_changed",
  })
})
export const complete = Effect.fn("Sales.complete")(function* (
  ctx: SalesContext,
  source: PropertySale,
  offer: SalesOffer,
  c: Command<"completeSale">,
) {
  const db = yield* Database
  const actual = c.actualCompletionDate
  let sale = source
  if (source.status === "in_progress" && c.simultaneousExchangeAndCompletion) {
    sale = yield* exchange(ctx, source, offer, {
      ...c,
      _tag: "exchangeContracts",
      contractsExchangedAt: actual,
      targetCompletionDate: actual,
    })
  }
  if (sale.status !== "exchanged" || !sale.contractsExchangedAt) return yield* invalidSale()
  if (
    sale.progression.memorandumRevisionRequired ||
    (sale.progression.memorandumVersion > 0 && !sale.progression.memorandumSentAt)
  )
    return yield* fail(
      "AMENDED_MEMORANDUM_REQUIRED",
      "Reissue the amended memorandum before completion.",
      412,
    )
  if (actual < sale.contractsExchangedAt)
    yield* checkWarnings(ctx.actor, c, ["COMPLETION_BEFORE_EXCHANGE"], true)
  const occupied = yield* checkOccupancy(ctx, sale.progression)
  if (occupied.length) {
    if (sale.progression.vacantPossessionRequired && possessionAtRisk(occupied, ctx.today, actual))
      yield* checkWarnings(ctx.actor, c, ["VACANT_POSSESSION_AT_RISK"], true)
    yield* task(
      ctx,
      sale.id,
      sale.progression.vacantPossessionRequired
        ? "Confirm tenancy closure and deposit return"
        : "Confirm transfer of landlord, rent and deposit responsibilities with lettings",
    )
  }
  yield* updateDue(ctx, sale, actual)
  const priorOwners = yield* db
    .select({
      partyId: propertyOwners.partyId,
      role: propertyOwners.role,
      sharePercent: propertyOwners.sharePercent,
    })
    .from(propertyOwners)
    .where(eq(propertyOwners.propertyId, sale.propertyId))
    .pipe(Effect.orDie)
  const newOwners = buyerIds(offer).map((partyId) => ({
    partyId,
    role: "owner",
    sharePercent: offer.terms.jointBuyerIds.length ? null : 100,
  }))
  yield* setOwners(ctx, sale, newOwners)
  let updated: PropertySale = {
    ...sale,
    status: "completed",
    completedAt: actual,
    progression: { ...sale.progression, priorOwners },
  }
  if (c.fundsReference) updated = yield* handover(ctx, updated, c.fundsReference)
  else yield* task(ctx, sale.id, "Obtain confirmation of cleared funds before key release")
  if (isLeasehold(sale.progression.tenure))
    yield* task(
      ctx,
      sale.id,
      "Confirm notice of assignment and service charge apportionment",
      false,
    )
  yield* saveSale(updated)
  yield* saveOffer({
    ...offer,
    status: "contracts_exchanged",
    terms: { ...offer.terms, exchangedAt: sale.contractsExchangedAt, completedAt: actual },
  })
  yield* changeListing(ctx, "completed")
  yield* record(ctx, "sale", sale.id, "sales.completed", JSON.stringify(c))
})
export const fallThrough = Effect.fn("Sales.fallThrough")(function* (
  ctx: SalesContext,
  sale: PropertySale,
  offer: SalesOffer,
  c: Command<"markFallenThrough">,
  key?: string,
) {
  if (sale.status !== "in_progress" && sale.status !== "exchanged") return yield* invalidSale()
  const p = sale.progression
  let credited = p.credited
  if (p.exchangeRecorded) {
    yield* manager(ctx.actor)
    if (!key) return yield* keyRequired()
    if (
      !c.postExchangeBreachConfirmation ||
      !c.breachParty ||
      !c.solicitorNoticeRef ||
      !c.invoiceDisposition
    )
      return yield* invalid(
        "Confirm the breach, responsible party, solicitor notice and invoice treatment.",
      )
    const remainingFee = remaining(sale)
    if (c.invoiceDisposition !== "retain_invoice_payable") {
      const gross =
        c.invoiceDisposition === "issue_partial_credit_note"
          ? c.partialCreditPence
          : remainingFee.grossPence
      if (
        !gross ||
        gross > remainingFee.grossPence ||
        (c.invoiceDisposition === "issue_partial_credit_note" && gross === remainingFee.grossPence)
      )
        return yield* invalid("Enter a credit within the outstanding commission.")
      const credit = splitCredit(gross, remainingFee)
      yield* applyDifference(ctx, sale, offer, difference(zeroFee, credit), c.fallenThroughDate)
      credited = difference(credited, difference(zeroFee, credit))
    }
    yield* note(
      ctx,
      sale.id,
      `${c.breachParty} / ${c.solicitorNoticeRef} / ${c.invoiceDisposition}`,
      "post_exchange_breach",
    )
  }
  yield* saveSale({
    ...sale,
    status: "fallen_through",
    fallenThroughDate: c.fallenThroughDate,
    fallenThroughReason: c.fallenThroughReason,
    progression: { ...p, credited },
  })
  const status = {
    remarket_available: "available",
    withdraw: "withdrawn",
    hold_suspended: "suspended",
  }[c.postFallThroughListingAction]
  yield* changeListing(ctx, status, status === "available")
  yield* record(ctx, "sale", sale.id, "sales.fallen_through", JSON.stringify(c))
})
export const reopen = Effect.fn("Sales.reopen")(function* (
  ctx: SalesContext,
  sale: PropertySale,
  offer: SalesOffer,
  c: Command<"reopenSale">,
) {
  yield* manager(ctx.actor)
  if (sale.status !== "completed" && sale.status !== "fallen_through") return yield* invalidSale()
  if (ctx.active && ctx.active.id !== sale.id)
    return yield* fail("ACTIVE_SALE_CONFLICT", "Another sale now owns this listing.")
  const p = sale.progression
  if (c.preserveExchange && !sale.contractsExchangedAt)
    return yield* invalid("An exchange date is required to preserve exchange.")
  if (sale.status === "completed") {
    const db = yield* Database
    const owners = yield* db.query.propertyOwners
      .findMany({ where: { propertyId: sale.propertyId } })
      .pipe(Effect.orDie)
    const expected = buyerIds(offer)
    if (owners.length !== expected.length || owners.some((o) => !expected.includes(o.partyId)))
      return yield* fail("OWNERSHIP_CHANGED", "Ownership has changed since this completion.")
    yield* setOwners(ctx, sale, p.priorOwners)
    if (p.keysReleasedAt || p.keyReleaseAuthorisedAt)
      yield* task(ctx, sale.id, "Review key custody after reopening the completed sale")
  }
  if (p.chargeId) yield* task(ctx, sale.id, "Accounts review of sale charges, credits and receipts")
  if (c.preserveExchange && p.credited.grossPence)
    yield* applyDifference(ctx, sale, offer, p.credited, p.targetCompletionDate ?? ctx.today)
  const next: PropertySale = {
    ...sale,
    status: c.preserveExchange ? "exchanged" : "in_progress",
    completedAt: null,
    fallenThroughDate: null,
    fallenThroughReason: null,
    contractsExchangedAt: c.preserveExchange ? sale.contractsExchangedAt : null,
    progression: {
      ...p,
      keysReleasedAt: null,
      keyReleaseAuthorisedAt: null,
      fundsReference: null,
      credited: c.preserveExchange ? zeroFee : p.credited,
    },
  }
  yield* saveSale(next)
  yield* saveOffer({
    ...offer,
    status: c.preserveExchange ? "contracts_exchanged" : "accepted",
    terms: { ...offer.terms, completedAt: null, exchangedAt: next.contractsExchangedAt },
  })
  yield* changeListing(
    ctx,
    c.preserveExchange ? "exchanged" : p.memorandumSentAt ? "sold_stc" : "under_offer",
  )
  yield* record(
    ctx,
    "sale",
    sale.id,
    "sales.reopened",
    JSON.stringify({
      reason: c.reopenReason,
      before: {
        status: sale.status,
        completedAt: sale.completedAt,
        fallenThroughDate: sale.fallenThroughDate,
        contractsExchangedAt: sale.contractsExchangedAt,
        fallenThroughReason: sale.fallenThroughReason,
      },
      after: { status: next.status, contractsExchangedAt: next.contractsExchangedAt },
    }),
  )
})
