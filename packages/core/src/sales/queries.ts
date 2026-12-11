import { Effect } from "effect"
import { NotFound, SalesTerms, type StaffActor } from "@proply/contracts/appraisal"
import {
  OfferDetail,
  OfferSummary,
  SaleDetail,
  SaleSummary,
  SalesCatalog,
  SALES,
  type SalesFilter,
  type SalesOffer,
  type Report,
} from "@proply/contracts/sales"
import {
  and,
  branches,
  Database,
  desc,
  eq,
  ilike,
  inArray,
  instructions,
  isNull,
  listings,
  or,
  parties,
  properties,
  propertySales,
  salesOffers,
  sql,
} from "@proply/db"
import { now, requireBranchAccess, requireRole } from "../platform"
import { londonDate } from "../appraisal/domain/dates"
import {
  address,
  buyerChecks,
  buyerIds,
  contacts,
  decodeSale,
  getOffer,
  getSale,
  loadContext,
  people,
  stored,
  type SalesContext,
} from "./context"
import { calculateFee, fail, intakeStates, progress, summaryOfChain } from "./domain"
import { salesInvoices } from "./receipts"
import { readChain } from "./chain"

const read = (actor: StaffActor) =>
  requireRole(actor, ["admin", "manager", "negotiator", "accounts"])
const scoped = Effect.fn("Sales.scope")(function* (actor: StaffActor, f: SalesFilter) {
  yield* read(actor)
  if (f.branchId) yield* requireBranchAccess(actor, f.branchId)
  return f.branchId ? [f.branchId] : [...actor.branchIds]
})
export const salesCatalog = Effect.fn("Sales.catalog")(function* (
  actor: StaffActor,
  f: SalesFilter,
) {
  const db = yield* Database
  const branchIds = yield* scoped(actor, f)
  const org = actor.organisationId
  const available = yield* db
    .select({
      listing: listings,
      property: properties,
      branchName: branches.name,
      instruction: instructions,
    })
    .from(listings)
    .innerJoin(properties, eq(properties.id, listings.propertyId))
    .innerJoin(instructions, eq(instructions.id, listings.instructionId))
    .innerJoin(branches, eq(branches.id, instructions.branchId))
    .where(
      and(
        eq(listings.organisationId, org),
        eq(instructions.organisationId, org),
        eq(branches.organisationId, org),
        eq(properties.organisationId, org),
        eq(instructions.status, "active"),
        isNull(instructions.revokedAt),
        eq(instructions.propertyId, properties.id),
        eq(instructions.kind, "sales"),
        eq(listings.kind, "sale"),
        inArray(instructions.branchId, branchIds),
        eq(instructions.branchId, properties.branchId),
        isNull(properties.archivedAt),
        inArray(listings.status, intakeStates),
        f.listingId ? eq(listings.id, f.listingId) : undefined,
      ),
    )
    .orderBy(properties.line1)
    .pipe(Effect.orDie)
  const options = yield* Effect.forEach(
    available,
    ({ listing, property, branchName, instruction }) =>
      Effect.gen(function* () {
        const terms = yield* stored(SalesTerms, "instructions", instruction.id, instruction.terms)
        return {
          id: listing.id,
          propertyId: property.id,
          branchId: property.branchId,
          branchName,
          address: address(property),
          pricePence: listing.pricePence,
          status: listing.status,
          auction: terms.agencyType === "auction",
        }
      }),
  )
  const buyers = branchIds.length
    ? yield* db
        .select({ id: parties.id, displayName: parties.displayName, kind: parties.kind })
        .from(parties)
        .where(
          and(
            eq(parties.organisationId, org),
            f.buyerPartyId ? eq(parties.id, f.buyerPartyId) : undefined,
            f.search
              ? f.search.includes("@")
                ? sql`lower(${parties.email})=${f.search.toLowerCase()}`
                : ilike(parties.displayName, "%" + f.search.replaceAll(/[\\%_]/g, "\\$&") + "%")
              : undefined,
          ),
        )
        .orderBy(parties.displayName)
        .limit(SALES.maxPageSize)
        .pipe(Effect.orDie)
    : []
  return yield* stored(SalesCatalog, "sales", org, {
    role: actor.role,
    today: londonDate(yield* now),
    listings: options,
    parties: buyers,
    solicitors: branchIds.length ? yield* contacts(org) : [],
  })
})
const conditions = (
  actor: StaffActor,
  branchIds: string[],
  table: typeof salesOffers | typeof propertySales,
  f: SalesFilter,
) => {
  const search = f.search ? "%" + f.search + "%" : undefined
  return and(
    eq(table.organisationId, actor.organisationId),
    inArray(table.branchId, branchIds),
    eq(properties.organisationId, table.organisationId),
    eq(properties.branchId, table.branchId),
    eq(parties.organisationId, table.organisationId),
    eq(listings.organisationId, table.organisationId),
    eq(branches.organisationId, table.organisationId),
    f.listingId ? eq(table.listingId, f.listingId) : undefined,
    f.buyerPartyId ? eq(table.buyerPartyId, f.buyerPartyId) : undefined,
    f.cursor
      ? sql`(${table.createdAt},${table.id}) < (select created_at,id from ${table} where id=${f.cursor} and organisation_id=${actor.organisationId} and branch_id=any(${sql.param(branchIds)}::text[]))`
      : undefined,
    search
      ? or(
          ilike(properties.line1, search),
          ilike(properties.postcode, search),
          ilike(parties.displayName, search),
          ilike(table.status, search),
          eq(table.id, f.search ?? ""),
        )
      : undefined,
  )
}
interface OwnerView {
  property: typeof properties.$inferSelect
  branchName: string
  buyerName: string
  listingStatus: string
}
const info = (row: OwnerView) => ({
  address: address(row.property),
  branchName: row.branchName,
  buyerName: row.buyerName,
  listingStatus: row.listingStatus,
})
const fields = {
  property: properties,
  branchName: branches.name,
  buyerName: parties.displayName,
  listingStatus: listings.status,
}
const page = <T extends { id: string }>(rows: readonly T[], limit: number) => ({
  items: rows.slice(0, limit),
  nextCursor: rows.length > limit ? (rows[limit - 1]?.id ?? null) : null,
})
export const listOffers = Effect.fn("Sales.listOffers")(function* (
  actor: StaffActor,
  f: SalesFilter,
) {
  const db = yield* Database
  const branchIds = yield* scoped(actor, f)
  const limit = f.limit ?? SALES.pageSize
  const rows = yield* db
    .select({ ...fields, offer: salesOffers, saleId: propertySales.id })
    .from(salesOffers)
    .innerJoin(properties, eq(properties.id, salesOffers.propertyId))
    .innerJoin(branches, eq(branches.id, salesOffers.branchId))
    .innerJoin(parties, eq(parties.id, salesOffers.buyerPartyId))
    .innerJoin(listings, eq(listings.id, salesOffers.listingId))
    .leftJoin(propertySales, eq(propertySales.offerId, salesOffers.id))
    .where(conditions(actor, branchIds, salesOffers, f))
    .orderBy(desc(salesOffers.createdAt), desc(salesOffers.id))
    .limit(limit + 1)
    .pipe(Effect.orDie)
  return page(
    yield* Effect.forEach(rows, (r) =>
      stored(OfferSummary, "sales_offers", r.offer.id, {
        ...r.offer,
        ...info(r),
        saleId: r.saleId,
        createdAt: r.offer.createdAt.toISOString(),
      }),
    ),
    limit,
  )
})
const summary = (sale: SaleDetail["sale"]) => ({
  ...sale,
  ...progress(sale),
  fee: calculateFee(sale.agreedPricePence, sale.progression.fee),
  targetCompletionDate: sale.progression.targetCompletionDate ?? null,
})
export const listProgression = Effect.fn("Sales.listSales")(function* (
  actor: StaffActor,
  f: SalesFilter,
) {
  const db = yield* Database
  const branchIds = yield* scoped(actor, f)
  const limit = f.limit ?? SALES.pageSize
  const rows = yield* db
    .select({ ...fields, sale: propertySales })
    .from(propertySales)
    .innerJoin(properties, eq(properties.id, propertySales.propertyId))
    .innerJoin(branches, eq(branches.id, propertySales.branchId))
    .innerJoin(parties, eq(parties.id, propertySales.buyerPartyId))
    .innerJoin(listings, eq(listings.id, propertySales.listingId))
    .where(conditions(actor, branchIds, propertySales, f))
    .orderBy(desc(propertySales.createdAt), desc(propertySales.id))
    .limit(limit + 1)
    .pipe(Effect.orDie)
  return page(
    yield* Effect.forEach(rows, (r) =>
      Effect.gen(function* () {
        const sale = yield* decodeSale(r.sale)
        return yield* stored(SaleSummary, "property_sales", sale.id, {
          ...summary(sale),
          ...info(r),
        })
      }),
    ),
    limit,
  )
})
export const salesReports = Effect.fn("Sales.reports")(function* (
  actor: StaffActor,
  f: SalesFilter,
) {
  const totals = new Map<string, Report>()
  let cursor: string | undefined
  do {
    const rows = yield* listProgression(actor, {
      ...f,
      limit: SALES.maxPageSize,
      ...(cursor ? { cursor } : {}),
    })
    for (const row of rows.items) {
      const period =
        (row.completedAt ?? row.fallenThroughDate ?? row.targetCompletionDate)?.slice(0, 7) ??
        "Unscheduled"
      const { branchName, branchId, currencyCode, status, completedCount: stage } = row
      const key = JSON.stringify([branchId, currencyCode, status, period, stage])
      const total = totals.get(key)
      const pricePence = (total?.pricePence ?? 0) + row.agreedPricePence
      const feePence = (total?.feePence ?? 0) + row.fee.netPence
      if (!Number.isSafeInteger(pricePence) || !Number.isSafeInteger(feePence))
        return yield* fail("REPORT_OVERFLOW", "Narrow the sales report.", 422)
      const weightedPence =
        status === "fallen_through"
          ? 0
          : status === "completed"
            ? pricePence
            : Number(
                (BigInt(pricePence) * BigInt(stage) + BigInt(SALES.steps / 2)) /
                  BigInt(SALES.steps),
              )
      totals.set(key, {
        branchName,
        branchId,
        period,
        currencyCode,
        status,
        stage,
        count: (total?.count ?? 0) + 1,
        pricePence,
        feePence,
        weightedPence,
      })
    }
    cursor = rows.nextCursor ?? undefined
  } while (cursor)
  return [...totals.values()].toSorted((a, b) => a.period.localeCompare(b.period))
})
const details = Effect.fn("Sales.details")(function* (ctx: SalesContext, offer: SalesOffer) {
  const db = yield* Database
  const { organisationId, branchId } = ctx.scope
  const buyers = yield* people(ctx, buyerIds(offer))
  const vendors = yield* people(ctx, ctx.instruction.ownerPartyIds)
  const buyerName = buyers.map((b) => b.displayName).join(", ")
  const common = {
    buyerName,
    branchName: ctx.branch.name,
    address: address(ctx.property),
    listingStatus: ctx.listing.status,
  }
  const sale = yield* db.query.propertySales
    .findFirst({ where: { organisationId, branchId, offerId: offer.id } })
    .pipe(Effect.orDie)
  const subjectIds = sale ? [offer.id, sale.id] : [offer.id]
  const docs = yield* db.query.salesDocuments
    .findMany({
      where: { organisationId, branchId, offerId: offer.id },
      columns: { pdf: false },
      orderBy: { createdAt: "desc" },
    })
    .pipe(Effect.orDie)
  const deliveries = docs.length
    ? yield* db.query.salesDeliveries
        .findMany({ where: { documentId: { in: docs.map((d) => d.id) } } })
        .pipe(Effect.orDie)
    : []
  const events = yield* db.query.auditEvents
    .findMany({
      where: { organisationId, entityId: { in: subjectIds }, restricted: false },
      orderBy: { createdAt: "desc" },
    })
    .pipe(Effect.orDie)
  const todo = yield* db.query.tasks
    .findMany({
      where: {
        organisationId,
        branchId,
        kind: "sales_follow_up",
        instructionId: ctx.instruction.id,
      },
      orderBy: { dueAt: "asc" },
    })
    .pipe(Effect.orDie)
  const tasks = todo
    .filter((t) => [...subjectIds, offer.listingId].some((id) => t.detail?.endsWith("\n" + id)))
    .map((t) => ({ ...t, dueAt: t.dueAt.toISOString() }))
  return {
    role: ctx.actor.role,
    today: ctx.today,
    buyers,
    vendors,
    offer,
    summary: { ...common, ...offer, saleId: sale?.id ?? null },
    solicitors: yield* contacts(organisationId),
    checks: yield* buyerChecks(ctx, offer),
    documents: docs.map((d) => ({
      ...d,
      createdAt: d.createdAt.toISOString(),
      deliveries: deliveries.filter((r) => r.documentId === d.id),
    })),
    activity: events.map((e) => ({
      id: e.id,
      createdAt: e.createdAt.toISOString(),
      actor: e.actorUserId,
      action: e.action,
      note: [
        "sales.note.added",
        "sales.offer.relayed",
        "sales.offer.declined",
        "sales.offer.withdrawn",
      ].includes(e.action)
        ? e.detail
        : null,
    })),
    tasks,
  }
})
export const salesOfferDetail = Effect.fn("Sales.offerDetail")(function* (
  actor: StaffActor,
  id: string,
) {
  yield* read(actor)
  const offer = yield* getOffer(actor, id)
  const ctx = yield* loadContext(actor, offer.listingId, false)
  const db = yield* Database
  const common = yield* details(ctx, offer)
  const rows = yield* db.query.salesOffers
    .findMany({
      where: { ...ctx.scope, threadRootOfferId: offer.threadRootOfferId },
      orderBy: { revisionNumber: "asc" },
    })
    .pipe(Effect.orDie)
  const thread = rows.map((r) => ({
    ...common.summary,
    ...r,
    createdAt: r.createdAt.toISOString(),
    saleId: common.summary.saleId && offer.id === r.id ? common.summary.saleId : null,
  }))
  return yield* stored(OfferDetail, "sales_offers", id, {
    ...common,
    thread,
    activeSaleId: ctx.active?.id ?? null,
    siblingLetting: !!ctx.sibling,
  })
})
export const salesDetail = Effect.fn("Sales.saleDetail")(function* (actor: StaffActor, id: string) {
  yield* read(actor)
  const sale = yield* getSale(actor, id)
  const offer = yield* getOffer(actor, sale.offerId)
  const ctx = yield* loadContext(actor, sale.listingId, false)
  const db = yield* Database
  const common = yield* details(ctx, offer)
  const chain = yield* readChain(ctx, sale)
  const adjustments = yield* db.query.salePriceAdjustments
    .findMany({ where: { saleId: id }, orderBy: { createdAt: "desc" } })
    .pipe(Effect.orDie)
  return yield* stored(SaleDetail, "property_sales", id, {
    ...common,
    sale,
    saleSummary: { ...common.summary, ...summary(sale) },
    invoices: yield* salesInvoices(ctx, sale),
    chain,
    chainSummary: summaryOfChain(chain),
    adjustments,
  })
})
export const salesDocument = Effect.fn("Sales.document")(function* (actor: StaffActor, id: string) {
  yield* read(actor)
  const db = yield* Database
  const row = yield* db.query.salesDocuments
    .findFirst({
      where: { id, organisationId: actor.organisationId, branchId: { in: [...actor.branchIds] } },
    })
    .pipe(Effect.orDie)
  if (!row) return yield* new NotFound({ entity: "document", id })
  return { pdf: row.pdf, name: row.name, sha256: row.sha256 }
})
