import { Effect, type Schema } from "effect"
import { NotFound, SalesTerms, type StaffActor } from "@proply/contracts/appraisal"
import {
  SalesError,
  PropertySale,
  SalesOffer,
  Solicitor,
  type Solicitors,
} from "@proply/contracts/sales"
import {
  Database,
  eq,
  and,
  inArray,
  listings,
  instructions,
  properties,
  branches,
  propertySales,
  salesOffers,
  solicitorContacts,
  verifications,
  parties,
  fileNotes,
} from "@proply/db"
import { Audit, Ids, Outbox, Tasks, decodeStored, now, requireBranchAccess } from "../platform"
import { londonDate } from "../appraisal/domain/dates"
import {
  activeHoldCount,
  decodeMaterialInfo,
  writeListingState,
} from "../appraisal/services/instruction-state"
import { fail, invalid, liveStates } from "./domain"

export const stored = <S extends Schema.Decoder<unknown>>(
  schema: S,
  table: string,
  id: string,
  value: unknown,
) =>
  decodeStored(schema, { table, rowId: id })(value).pipe(
    Effect.mapError(() => newInvalidData(table, id)),
  )
const newInvalidData = (table: string, id: string) =>
  new SalesError({
    status: 503,
    code: "INVALID_STORED_DATA",
    message: `Invalid data in ${table} for ${id}.`,
    warnings: [],
  })
export const decodeOffer = (row: typeof salesOffers.$inferSelect) =>
  stored(SalesOffer, "sales_offers", row.id, { ...row, createdAt: row.createdAt.toISOString() })
export const decodeSale = (row: typeof propertySales.$inferSelect) =>
  stored(PropertySale, "property_sales", row.id, { ...row, createdAt: row.createdAt.toISOString() })
export const getOffer = Effect.fn("Sales.offer")(function* (actor: StaffActor, id: string) {
  const db = yield* Database
  const row = yield* db.query.salesOffers
    .findFirst({ where: { id, organisationId: actor.organisationId } })
    .pipe(Effect.orDie)
  if (!row) return yield* new NotFound({ entity: "offer", id })
  yield* requireBranchAccess(actor, row.branchId)
  return yield* decodeOffer(row)
})
export const getSale = Effect.fn("Sales.sale")(function* (actor: StaffActor, id: string) {
  const db = yield* Database
  const row = yield* db.query.propertySales
    .findFirst({ where: { id, organisationId: actor.organisationId } })
    .pipe(Effect.orDie)
  if (!row) return yield* new NotFound({ entity: "sale", id })
  yield* requireBranchAccess(actor, row.branchId)
  return yield* decodeSale(row)
})
export const address = (p: typeof properties.$inferSelect) =>
  [p.line1, p.line2, p.town, p.postcode].filter(Boolean).join(", ")
export const loadContext = Effect.fn("Sales.context")(function* (
  actor: StaffActor,
  listingId: string,
  lock: boolean,
) {
  const db = yield* Database
  const organisationId = actor.organisationId
  const query = db
    .select({
      listing: listings,
      instruction: instructions,
      property: properties,
      branch: branches,
    })
    .from(listings)
    .innerJoin(instructions, eq(listings.instructionId, instructions.id))
    .innerJoin(properties, eq(listings.propertyId, properties.id))
    .innerJoin(branches, eq(instructions.branchId, branches.id))
    .where(
      and(
        eq(listings.id, listingId),
        eq(listings.organisationId, organisationId),
        eq(instructions.organisationId, organisationId),
        eq(properties.organisationId, organisationId),
        eq(branches.organisationId, organisationId),
        eq(instructions.propertyId, properties.id),
        eq(properties.branchId, branches.id),
        eq(listings.kind, "sale"),
        eq(instructions.kind, "sales"),
      ),
    )
  const [row] = yield* (
    lock ? query.for("update", { of: [properties, listings, instructions] }) : query
  ).pipe(Effect.orDie)
  if (!row) return yield* new NotFound({ entity: "sale listing", id: listingId })
  const { listing, instruction, property, branch } = row
  const branchId = branch.id
  yield* requireBranchAccess(actor, branchId)
  if (lock) {
    if (property.archivedAt || instruction.revokedAt || instruction.status !== "active")
      return yield* fail("INACTIVE_INSTRUCTION", "This sales instruction is not active.")
    if ((yield* activeHoldCount(organisationId, instruction.id)) > 0)
      return yield* fail("COMPLIANCE_HOLD_ACTIVE", "This instruction is on hold.", 412)
  }
  const terms = yield* stored(SalesTerms, "instructions", instruction.id, instruction.terms)
  const material = yield* decodeMaterialInfo(listing)
  const at = yield* now
  const sibling = yield* db.query.listings
    .findFirst({
      where: {
        propertyId: property.id,
        organisationId,
        kind: "letting",
        status: { in: ["available", "under_offer", "instructed"] },
      },
    })
    .pipe(Effect.orDie)
  const active = yield* db.query.propertySales
    .findFirst({ where: { organisationId, listingId, status: { in: liveStates } } })
    .pipe(Effect.orDie)
  return {
    actor,
    scope: { organisationId, branchId },
    listing,
    instruction,
    property,
    branch,
    terms,
    material,
    at,
    today: londonDate(at),
    sibling,
    active,
  }
})
export type SalesContext = Effect.Success<ReturnType<typeof loadContext>>
export const record = Effect.fn("Sales.record")(function* (
  ctx: SalesContext,
  entityType: string,
  entityId: string,
  action: string,
  detail?: string,
) {
  const audit = yield* Audit
  const outbox = yield* Outbox
  yield* audit.record({
    organisationId: ctx.scope.organisationId,
    actorUserId: ctx.actor.userId,
    entityType,
    entityId,
    action,
    detail,
  })
  yield* outbox.enqueue({ ...ctx.scope, topic: action, entity: "sales", entityId })
})
export const changeListing = Effect.fn("Sales.changeListing")(function* (
  ctx: SalesContext,
  status: string,
  onMarket = false,
) {
  const { listing, scope, actor, today } = ctx
  yield* writeListingState(
    listing,
    {
      status,
      onMarket,
      marketFrom: onMarket ? today : listing.marketFrom,
      marketTo: onMarket ? null : listing.marketTo,
    },
    actor.userId,
    scope.branchId,
  )
  const outbox = yield* Outbox
  yield* outbox.enqueue({
    ...scope,
    entity: "listing",
    entityId: listing.id,
    topic: "listing.syndication_requested",
  })
  yield* task(
    ctx,
    listing.id,
    "Confirm portal listing status as " + status.replaceAll("_", " "),
    false,
  )
  if (["sold_stc", "completed", "available", "withdrawn", "suspended"].includes(status)) {
    const board =
      status === "completed"
        ? "Sold"
        : status === "sold_stc"
          ? "Sold STC"
          : status === "available"
            ? "For sale"
            : "Remove"
    yield* task(ctx, listing.id, `Board instruction: ${board}`, false)
  }
})
export const task = Effect.fn("Sales.task")(function* (
  ctx: SalesContext,
  id: string,
  title: string,
  urgent = true,
  due = ctx.at,
) {
  const queue = yield* Tasks
  return yield* queue.create({
    ...ctx.scope,
    kind: "sales_follow_up",
    title,
    detail: `${address(ctx.property)}\n${id}`,
    urgent,
    dueAt: due,
    assigneeUserId: ctx.actor.userId,
    valuationId: null,
    instructionId: ctx.instruction.id,
    legKind: "sales",
    dedupeKey: null,
  })
})
export const note = Effect.fn("Sales.note")(function* (
  ctx: SalesContext,
  id: string,
  body: string,
  kind = "sales_note",
) {
  const db = yield* Database
  const ids = yield* Ids
  yield* db
    .insert(fileNotes)
    .values({
      id: yield* ids.make("note"),
      organisationId: ctx.scope.organisationId,
      authorUserId: ctx.actor.userId,
      entityType: "sales",
      entityId: id,
      kind,
      body,
    })
    .pipe(Effect.orDie)
})
export const saveOffer = Effect.fn("Sales.saveOffer")(function* (offer: SalesOffer) {
  const db = yield* Database
  yield* db
    .update(salesOffers)
    .set({ status: offer.status, terms: offer.terms, version: offer.version + 1 })
    .where(eq(salesOffers.id, offer.id))
    .pipe(Effect.orDie)
})
export const saveSale = Effect.fn("Sales.saveSale")(function* (sale: PropertySale) {
  const db = yield* Database
  const {
    status,
    progression,
    agreedPricePence,
    contractsExchangedAt,
    completedAt,
    fallenThroughDate,
    fallenThroughReason,
  } = sale
  yield* db
    .update(propertySales)
    .set({
      status,
      progression,
      agreedPricePence,
      contractsExchangedAt,
      completedAt,
      fallenThroughDate,
      fallenThroughReason,
      version: sale.version + 1,
    })
    .where(eq(propertySales.id, sale.id))
    .pipe(Effect.orDie)
})
export const people = Effect.fn("Sales.people")(function* (
  ctx: SalesContext,
  ids: readonly string[],
) {
  if (!ids.length) return []
  const db = yield* Database
  const rows = yield* db
    .select()
    .from(parties)
    .where(and(eq(parties.organisationId, ctx.scope.organisationId), inArray(parties.id, [...ids])))
    .pipe(Effect.orDie)
  if (rows.length !== ids.length)
    return yield* invalid("Choose distinct contacts from this organisation.")
  return rows
})
export const buyerIds = (offer: SalesOffer) => [offer.buyerPartyId, ...offer.terms.jointBuyerIds]
export const buyerChecks = Effect.fn("Sales.buyerChecks")(function* (
  ctx: SalesContext,
  offer: SalesOffer,
  initiate = false,
) {
  const db = yield* Database
  const ids = yield* Ids
  const subjects = yield* people(ctx, [...buyerIds(offer), ...offer.terms.beneficialOwnerIds])
  const required = subjects.filter((p) => p.kind === "person")
  if (offer.terms.beneficialOwnerIds.some((id) => !required.some((p) => p.id === id)))
    return yield* invalid("Beneficial owners must be individuals.")
  if (subjects.length > required.length && !offer.terms.beneficialOwnerIds.length)
    return yield* invalid("Identify the beneficial owners of the corporate buyer.")
  const checks = []
  for (const person of required) {
    const where = {
      organisationId: ctx.scope.organisationId,
      partyId: person.id,
      instructionId: ctx.instruction.id,
      use: "buyer_aml",
    }
    let row = yield* db.query.verifications
      .findFirst({ where, orderBy: { createdAt: "desc" } })
      .pipe(Effect.orDie)
    if (
      initiate &&
      (!row || row.status === "expired" || (row.expiresOn && row.expiresOn < ctx.today))
    ) {
      const id = yield* ids.make("verification")
      ;[row] = yield* db
        .insert(verifications)
        .values({
          ...where,
          id,
          subjectRole: offer.terms.beneficialOwnerIds.includes(person.id)
            ? "beneficial_owner"
            : "buyer",
          provider: "manual",
        })
        .returning()
        .pipe(Effect.orDie)
      yield* record(ctx, "verification", id, "sales.verification.started")
    }
    if (!row) return yield* fail("BUYER_AML_REQUIRED", "Start the buyer checks.", 412)
    checks.push({
      id: row.id,
      partyId: person.id,
      name: person.displayName,
      status: row.expiresOn && row.expiresOn < ctx.today ? "expired" : row.status,
      expiresOn: row.expiresOn,
    })
  }
  return checks
})
export const requireClear = Effect.fn("Sales.requireClear")(function* (
  ctx: SalesContext,
  offer: SalesOffer,
) {
  const checks = yield* buyerChecks(ctx, offer)
  if (!checks.length || checks.some((c) => !["passed", "manual_override"].includes(c.status)))
    return yield* fail(
      "BUYER_AML_REQUIRED",
      "Complete all buyer and beneficial owner checks first.",
      412,
    )
  return checks
})
export const contacts = Effect.fn("Sales.contacts")(function* (
  org: string,
  ids?: readonly string[],
) {
  const db = yield* Database
  const rows = yield* db
    .select()
    .from(solicitorContacts)
    .where(
      and(
        eq(solicitorContacts.organisationId, org),
        ids ? inArray(solicitorContacts.id, [...ids]) : undefined,
      ),
    )
    .orderBy(solicitorContacts.firmName)
    .pipe(Effect.orDie)
  return yield* Effect.forEach(rows, (row) => stored(Solicitor, "solicitor_contacts", row.id, row))
})
export const validateSolicitors = Effect.fn("Sales.validateSolicitors")(function* (
  ctx: SalesContext,
  links: Solicitors,
) {
  const ids = [links.vendorSolicitorContactId, links.buyerSolicitorContactId].filter(
    (id) => id !== null,
  )
  const rows = yield* contacts(ctx.scope.organisationId, ids)
  if (rows.length !== new Set(ids).size)
    return yield* invalid("Choose solicitors from the directory.")
  const conflict = ids.length === 2 && new Set(rows.map((r) => r.firmKey)).size === 1
  if (conflict && !links.conflictWaiverReason)
    return yield* fail(
      "SAME_SOLICITOR_CONFLICT_WARNING",
      "Both parties use the same firm. Record the conflict waiver.",
      412,
      ["SAME_SOLICITOR_CONFLICT_WARNING"],
    )
  return { ...links, conflictWaiverReason: conflict ? links.conflictWaiverReason : null }
})
