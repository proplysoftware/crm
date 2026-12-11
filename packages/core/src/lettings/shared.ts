import { Effect, Schema } from "effect"
import { NotFound, type StaffActor } from "@proply/contracts/appraisal"
import {
  LettingsError,
  Terms,
  type Link,
  type Member,
  type Resource,
} from "@proply/contracts/lettings"
import type { lettingsOffers, tenancyApplications, tenancies } from "@proply/db"
import {
  and,
  Database,
  eq,
  inArray,
  instructions,
  listings,
  properties,
  parties,
  isNull,
  holdingDeposits,
} from "@proply/db"
import { addLondonDays, addLondonMonths, londonDate } from "../appraisal/domain/dates"
import {
  decodeLettingsTerms,
  decodeMaterialInfo,
  requireNoHold,
  requireOpenInstruction,
  writeListingState,
} from "../appraisal/services/instruction-state"
import { Audit, now, Outbox, requireBranchAccess } from "../platform"
import { LETTINGS } from "./config"
import { annualRent, depositCaps } from "./tenancy"

export const invalid = (message: string) =>
  new LettingsError({ code: "INVALID", message, details: [], existingId: null })
export const conflict = (message: string, existingId: string | null = null) =>
  new LettingsError({ code: "CONFLICT", message, details: [], existingId })
export const blocked = (message: string, details: readonly string[] = []) =>
  new LettingsError({ code: "BLOCKED", message, details, existingId: null })
export const today = Effect.map(now, londonDate)
export const dayOf = (start: string, number: number) => addLondonDays(start, number - 1)
export const link = (kind: Resource, id: string): Link => ({ kind, id })
export const scope = (actor: StaffActor, branchId: string) => ({
  organisationId: actor.organisationId,
  branchId,
})
export const financialRole = (actor: StaffActor) =>
  actor.role === "admin" || actor.role === "manager" || actor.role === "accounts"
export const stringValue = (value: unknown) =>
  JSON.stringify(value, (_, v: unknown) => (typeof v === "bigint" ? String(v) : v))
export const record = Effect.fn("Lettings.record")(function* (
  actor: StaffActor,
  branchId: string,
  target: Link,
  topic: string,
  detail: string | null = null,
) {
  const { organisationId, userId } = actor
  yield* (yield* Audit).record({
    organisationId,
    actorUserId: userId,
    entityType: target.kind,
    entityId: target.id,
    action: topic,
    detail,
    restricted: false,
  })
  const outbox = yield* Outbox
  yield* outbox.enqueue({
    organisationId,
    branchId,
    entity: "lettings",
    entityId: target.id,
    topic: target.kind === "tenancy" ? "lettings.changed" : topic,
  })
  if (target.kind === "tenancy")
    yield* outbox.enqueue({
      organisationId,
      branchId,
      entity: "tenancy",
      entityId: target.id,
      topic,
    })
  return target
})

export type OfferRow = typeof lettingsOffers.$inferSelect
export type ApplicationRow = typeof tenancyApplications.$inferSelect
export type TenancyRow = typeof tenancies.$inferSelect
export type PropertyScope = Effect.Success<ReturnType<typeof market>>
export const market = Effect.fn("Lettings.market")(function* (
  actor: StaffActor,
  listingId: string,
  lock: boolean,
  allowClosed = false,
) {
  const db = yield* Database
  const q = db
    .select({ listing: listings, property: properties, instruction: instructions })
    .from(listings)
    .innerJoin(properties, eq(properties.id, listings.propertyId))
    .innerJoin(instructions, eq(instructions.id, listings.instructionId))
    .where(
      and(
        eq(listings.id, listingId),
        eq(listings.organisationId, actor.organisationId),
        eq(properties.organisationId, actor.organisationId),
        eq(instructions.organisationId, actor.organisationId),
        eq(instructions.kind, "lettings"),
        eq(listings.kind, "letting"),
        eq(instructions.propertyId, properties.id),
      ),
    )
  const [row] = yield* (lock ? q.for("update") : q).pipe(Effect.orDie)
  if (!row) return yield* new NotFound({ entity: "letting listing", id: listingId })
  const { listing, property, instruction } = row
  yield* requireBranchAccess(actor, instruction.branchId)
  yield* requireBranchAccess(actor, property.branchId)
  if (!allowClosed) {
    yield* requireOpenInstruction(instruction)
    yield* requireNoHold(instruction)
    if (
      instruction.status !== "active" ||
      property.archivedAt ||
      !["available", "under_offer", "let_agreed", "let_marketing"].includes(listing.status)
    )
      return yield* blocked("Choose a live letting instruction and listing.")
  }
  const fees = yield* decodeLettingsTerms(instruction)
  const info = yield* decodeMaterialInfo(listing)
  const serviceLevel = fees.proposedServiceLevel
  if (!serviceLevel) return yield* blocked("Agree a service level on the instruction.")
  return {
    ...row,
    fees,
    serviceLevel,
    frequency: info.rentFrequency ?? fees.rentFrequency,
    branchId: instruction.branchId,
  }
})

export const currentTerms = (row: OfferRow | ApplicationRow | TenancyRow | Terms) =>
  Schema.decodeUnknownEffect(Schema.toType(Terms))(row).pipe(
    Effect.mapError(() => invalid("Stored tenancy terms are invalid.")),
  )
export const termEnd = (terms: Terms) =>
  terms.termMonths === null
    ? null
    : addLondonDays(addLondonMonths(terms.startDate, terms.termMonths), -1)
export const corporate = (terms: Terms) => terms.tenancyType === "company_let"
export const checkTerms = Effect.fn("Lettings.checkTerms")(function* (
  source: PropertyScope,
  terms: Terms,
  deposit: bigint,
  creating = false,
) {
  const day = yield* today
  const { listing, instruction, frequency } = source
  if (!Schema.is(Terms)(terms) || deposit < 0n || terms.rentPence === 0n)
    return yield* invalid("Check the tenancy dates, amount and rent interval.")
  if (
    creating &&
    (terms.startDate < day ||
      !listing.onMarket ||
      (listing.marketFrom && listing.marketFrom > day) ||
      (listing.marketTo && listing.marketTo < day))
  )
    return yield* blocked("Select a marketed listing and a move-in date from today onwards.")
  if (
    terms.roomId !== null &&
    (!terms.isHmo ||
      !instruction.hmoLicensed ||
      !/^room_[1-9]\d*$/.test(terms.roomId) ||
      Number(terms.roomId.slice(5)) > (source.property.bedrooms ?? 0))
  )
    return yield* invalid("Select a numbered bedroom on a licensed HMO.")
  if (instruction.hmoLicensed !== terms.isHmo)
    return yield* invalid("The occupancy must match the HMO instruction.")
  if (instruction.companyLet !== corporate(terms))
    return yield* invalid("The tenant type must match the signed instruction.")
  const periodic = terms.tenancyType === "assured_periodic"
  if (periodic !== (terms.termMonths === null))
    return yield* invalid("Enter a term for a fixed let only.")
  if (terms.tenancyType === "assured_shorthold" && day >= LETTINGS.periodicFrom)
    return yield* invalid("Use an assured periodic tenancy for a new assured let in England.")
  if (
    periodic &&
    terms.rentFrequencyCount >
      (terms.rentFrequencyUnit === "monthly" ? 1 : LETTINGS.maxAssuredWeeks)
  )
    return yield* invalid("Use a monthly or up to four-weekly rent interval.")
  if (!corporate(terms)) {
    const price = listing.pricePence
    if (price === null || !Number.isSafeInteger(price))
      return yield* blocked("Set an exact advertised rent on the listing.")
    const quoted = annualRent({ ...interval(frequency), rentPence: BigInt(price) })
    const proposed = annualRent(terms)
    if (proposed.numerator * quoted.denominator > quoted.numerator * proposed.denominator)
      return yield* invalid("Rent exceeds the advertised rent.")
    if (deposit > depositCaps(terms).depositPence)
      return yield* invalid("The security deposit exceeds the permitted cap.")
  }
})
export const interval = (frequency: PropertyScope["frequency"]) => ({
  rentFrequencyUnit: frequency === "monthly" ? ("monthly" as const) : ("weekly" as const),
  rentFrequencyCount: frequency === "four_weekly" ? LETTINGS.maxAssuredWeeks : 1,
})
export const people = Effect.fn("Lettings.people")(function* (
  actor: StaffActor,
  ids: readonly string[],
) {
  const db = yield* Database
  const result = yield* db
    .select()
    .from(parties)
    .where(and(eq(parties.organisationId, actor.organisationId), inArray(parties.id, [...ids])))
    .pipe(Effect.orDie)
  if (result.length !== new Set(ids).size)
    return yield* new NotFound({ entity: "party", id: "roster" })
  return result
})
export const rosterData = Effect.fn("Lettings.roster")(function* (
  actor: StaffActor,
  members: readonly Member[],
) {
  const rows = yield* people(
    actor,
    members.map((m) => m.partyId),
  )
  return yield* Effect.forEach(members, (m) => {
    const person = rows.find((r) => r.id === m.partyId)
    if (!person || (person.kind !== "person" && person.kind !== "company"))
      return Effect.fail(invalid("Choose a person or a company."))
    return Effect.succeed({
      ...m,
      name: person.displayName,
      kind: person.kind as "person" | "company",
      email: person.email,
      phone: person.phone,
    })
  })
})
export type Person = Effect.Success<ReturnType<typeof rosterData>>[number]
export const sameSpace = (a: string | null, b: string | null) => !a || !b || a === b
export const ensureAvailable = Effect.fn("Lettings.available")(function* (
  source: PropertyScope,
  terms: Terms,
  applicationId: string | null = null,
  tenancyId: string | null = null,
) {
  const db = yield* Database
  const propertyId = source.property.id
  const apps = yield* db.query.tenancyApplications
    .findMany({ where: { propertyId, status: { in: ["pending", "in_progress"] } } })
    .pipe(Effect.orDie)
  if (apps.some((a) => a.id !== applicationId && sameSpace(terms.roomId, a.roomId)))
    return yield* conflict("Another application reserves this property or room.")
  const existing = yield* db.query.tenancies
    .findMany({ where: { propertyId, status: { in: ["open", "active", "ending"] } } })
    .pipe(Effect.orDie)
  const end = termEnd(terms)
  if (
    existing.some(
      (t) =>
        t.id !== tenancyId &&
        sameSpace(t.roomId, terms.roomId) &&
        (!end || t.startDate <= end) &&
        (t.status === "ending"
          ? !t.vacateDate || t.vacateDate >= terms.startDate
          : !t.endDate || t.endDate >= terms.startDate),
    )
  )
    return yield* conflict("An existing tenancy overlaps these dates.")
  const holds = yield* db
    .select()
    .from(holdingDeposits)
    .where(and(eq(holdingDeposits.propertyId, propertyId), isNull(holdingDeposits.disposedAt)))
    .pipe(Effect.orDie)
  if (holds.some((h) => h.applicationId !== applicationId && sameSpace(h.roomId, terms.roomId)))
    return yield* conflict("Settle the existing holding deposit first.")
})
export const changeListing = Effect.fn("Lettings.listing")(function* (
  actor: StaffActor,
  source: PropertyScope,
  roomId: string | null,
  status: "available" | "withdrawn" | "under_offer" | "let_agreed" | "let",
) {
  const { listing, branchId, property, instruction } = source
  if (!["available", "under_offer", "let_agreed", "let_marketing"].includes(listing.status)) return
  const state = roomId ? "available" : status
  const reopen = state === "available" && !property.archivedAt && instruction.status === "active"
  if (reopen) yield* requireNoHold(instruction)
  yield* writeListingState(
    listing,
    {
      status: state === "available" && !reopen ? "withdrawn" : state,
      onMarket: reopen || state === "under_offer",
      marketFrom: listing.marketFrom,
      marketTo: listing.marketTo,
    },
    actor.userId,
    branchId,
  )
})
export const versionCheck = (current: number, expected: number) =>
  current === expected
    ? Effect.void
    : Effect.fail(conflict("This record changed. Refresh it and try again."))
