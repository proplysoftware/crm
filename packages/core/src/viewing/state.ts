import { Effect, Schema } from "effect"
import {
  TaskId,
  Forbidden,
  NotFound,
  type StaffActor,
  type StaffPermission,
} from "@proply/contracts/appraisal"
import { Access, type Booking, ViewingError } from "@proply/contracts/viewing"
import {
  and,
  branches,
  Database,
  diaryEvents,
  eq,
  fileNotes,
  inArray,
  instructions,
  listings,
  parties,
  properties,
  propertyOwners,
  sql,
  tasks as taskRows,
  viewingSiteVisits,
  viewings,
} from "@proply/db"
import { addLondonDays, effectivelyOnMarket, londonDate } from "../appraisal/domain"
import { activeHoldCount, decodeListingKind } from "../appraisal/services/instruction-state"
import { listActiveOccupiers } from "../lettings"
import {
  Audit,
  Ids,
  now,
  Outbox,
  requireBranchAccess,
  Tasks,
  toStaffActor,
  Transaction,
} from "../platform"
import {
  accessAllowed,
  blocked,
  conflict,
  invalid,
  isTerminal,
  listingGuard,
  unknownAccess,
} from "./domain"
import { VIEWING_CONFIG as C } from "./viewing.config"
import { lockedKey } from "./keys"

export type Row = typeof viewings.$inferSelect
export type Visit = typeof viewingSiteVisits.$inferSelect
export type Diary = typeof diaryEvents.$inferSelect
export type Target = { viewingId: string; version?: number }
export const transaction = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.flatMap(Effect.service(Transaction), (tx) => tx.run(effect))
export const requireAccess = (
  actor: StaffActor,
  permission: StaffPermission = "write:viewings",
) => {
  const explicit = actor.permissions.some((p) => p.includes(":"))
  const allowed =
    actor.role === "admin" ||
    actor.role === "manager" ||
    actor.permissions.includes(permission) ||
    (permission === "read:viewings" && actor.permissions.includes("write:viewings")) ||
    (!explicit && actor.role === "negotiator")
  return allowed
    ? Effect.void
    : Effect.fail(new Forbidden({ reason: "Requires " + permission + "." }))
}
export const stored = <S extends Schema.Decoder<unknown>>(
  schema: S,
  value: unknown,
): Effect.Effect<S["Type"], ViewingError> =>
  Schema.decodeUnknownEffect(schema)(value).pipe(
    Effect.mapError(
      () =>
        new ViewingError({
          status: 500,
          code: "INVALID_STORED_DATA",
          message: "The stored viewing data is invalid.",
          details: [],
        }),
    ),
  )
export const loadMarket = Effect.fn("Viewing.market")(function* (
  organisationId: string,
  listingId: string,
  actor: StaffActor | null,
  lock = true,
) {
  const db = yield* Database,
    at = yield* now
  const query = db
    .select({
      listing: listings,
      instruction: instructions,
      property: properties,
      branch: branches,
      hold: sql<boolean>`coalesce((to_jsonb(${properties})->>'decant_hold')::boolean,false)`,
    })
    .from(listings)
    .innerJoin(instructions, eq(instructions.id, listings.instructionId))
    .innerJoin(properties, eq(properties.id, listings.propertyId))
    .innerJoin(branches, eq(branches.id, instructions.branchId))
    .where(
      and(
        eq(listings.id, listingId),
        eq(listings.organisationId, organisationId),
        eq(instructions.organisationId, organisationId),
        eq(properties.organisationId, organisationId),
        eq(branches.organisationId, organisationId),
        eq(instructions.propertyId, properties.id),
      ),
    )
  const [market] = yield* (
    lock ? query.for("update", { of: [properties, listings, instructions] }) : query
  ).pipe(Effect.orDie)
  if (!market) return yield* new NotFound({ entity: "listing", id: listingId })
  const { listing, branch, property, instruction } = market
  if (actor) {
    yield* requireBranchAccess(actor, branch.id)
    yield* requireBranchAccess(actor, property.branchId)
  }
  const kind = yield* decodeListingKind(listing)
  if (instruction.kind !== (kind === "sale" ? "sales" : "lettings"))
    return yield* invalid("The listing and instruction have different kinds.")
  const ownerRows = yield* db
    .select({ party: parties })
    .from(propertyOwners)
    .innerJoin(parties, eq(propertyOwners.partyId, parties.id))
    .where(
      and(
        eq(propertyOwners.propertyId, property.id),
        eq(parties.organisationId, organisationId),
        inArray(propertyOwners.role, ["owner", kind === "sale" ? "vendor" : "landlord"]),
        inArray(parties.id, instruction.ownerPartyIds),
      ),
    )
    .pipe(Effect.orDie)
  const defaults = yield* db.query.viewingDefaults
    .findFirst({ where: { listingId } })
    .pipe(Effect.orDie)
  const access = defaults ? yield* stored(Access, defaults.access) : unknownAccess
  return {
    ...market,
    kind,
    access,
    at,
    owners: ownerRows.map((r) => r.party),
    organisationId,
    listingId,
    branchId: branch.id,
    propertyId: property.id,
    address: addressOf(property),
    onMarket: effectivelyOnMarket({
      ...listing,
      archivedAt: property.archivedAt ?? listing.archivedAt,
      today: londonDate(at),
    }),
  }
})
export type Market = Effect.Success<ReturnType<typeof loadMarket>>
export const addressOf = (p: typeof properties.$inferSelect) =>
  [p.line1, p.line2, p.town, p.postcode].filter(Boolean).join(", ")
export const ensureOpen = Effect.fn("Viewing.open")(function* (market: Market) {
  const { property, listing, instruction, kind } = market
  if (market.hold) return yield* blocked("DECANT_HOLD", "Viewings are blocked during a decant.")
  if (
    property.archivedAt ||
    listing.archivedAt ||
    instruction.revokedAt ||
    ["completed", "revoked"].includes(instruction.status) ||
    listingGuard(kind, listing.status, market.onMarket) === "block"
  )
    return yield* blocked("LISTING_CLOSED", "This listing cannot accept viewings.")
  if ((yield* activeHoldCount(market.organisationId, instruction.id)) > 0)
    return yield* blocked("COMPLIANCE_HOLD", "The instruction is on hold.")
})
export const bookingGuard = Effect.fn("Viewing.guard")(function* (
  actor: StaffActor,
  m: Market,
  input: Pick<Booking, "overrideListingGuard" | "overrideReason" | "overrideNote">,
) {
  yield* ensureOpen(m)
  if (listingGuard(m.kind, m.listing.status, m.onMarket) === "allow")
    return { guardOverriddenByUserId: null, guardOverrideReason: null }
  if (!input.overrideListingGuard || !input.overrideReason)
    return yield* blocked(
      "LISTING_OVERRIDE_REQUIRED",
      "Record a reason to book this listing off market or under offer.",
    )
  if (
    !["admin", "manager", "negotiator"].includes(actor.role) ||
    (m.branch.managerViewingOverride &&
      ["sold_stc", "let_agreed"].includes(m.listing.status) &&
      actor.role === "negotiator")
  )
    return yield* new Forbidden({ reason: "Manager approval required." })
  return {
    guardOverriddenByUserId: actor.userId,
    guardOverrideReason: [input.overrideReason, input.overrideNote].filter(Boolean).join(" — "),
  }
})
export const keyScope = (m: Market, keySetId: string) => ({
  propertyId: m.propertyId,
  branchId: m.branchId,
  blockId: null,
  keySetId,
})
export const resolveOccupancy = Effect.fn("Viewing.occupancy")(function* (
  actor: StaffActor,
  m: Market,
  access: Access,
  window: Pick<Diary, "startAt" | "endAt">,
  provisional: boolean,
) {
  if (!accessAllowed(access, m.branch.allowUnaccompaniedViewings, provisional))
    return yield* invalid("Choose compatible occupancy, access and key arrangements.")
  if (access.keySetId) {
    const key = yield* lockedKey(actor, keyScope(m, access.keySetId))
    if (key.status === "lost")
      return yield* blocked(
        "KEY_SET_LOST",
        "This key set is lost. Choose a spare or another access method.",
      )
  }
  const start = londonDate(window.startAt),
    last = londonDate(new Date(+window.endAt - 1))
  const occupancyOn = (visitDate: string) =>
    listActiveOccupiers(actor, {
      organisationId: m.organisationId,
      branchId: m.branchId,
      propertyId: m.propertyId,
      visitDate,
    })
  const occupied = yield* occupancyOn(start)
  if (start !== last) {
    if (last >= addLondonDays(start, C.maxDiaryDays))
      return yield* invalid("Choose a shorter visit window.")
    for (let day = addLondonDays(start, 1); day <= last; day = addLondonDays(day, 1)) {
      const later = yield* occupancyOn(day)
      if (
        later.length !== occupied.length ||
        later.some(
          (row) =>
            !occupied.some(
              (o) =>
                o.tenancyId === row.tenancyId &&
                row.partyIds.length === o.partyIds.length &&
                row.partyIds.every((id) => o.partyIds.includes(id)),
            ),
        )
      )
        return yield* blocked(
          "OCCUPANCY_CHANGED",
          "Occupancy changes during this visit. Choose a different time.",
        )
    }
  }
  if (access.occupantType === "unknown" && provisional)
    return { tenancyId: null, affectedOccupierPartyIds: [] }
  if (occupied.length && access.occupantType !== "tenants")
    return yield* blocked(
      "TENANT_ACCESS_REQUIRED",
      "A tenancy covers this date. Use the tenant access process.",
    )
  if (access.occupantType === "tenants") {
    const tenancy = occupied[0]
    if (occupied.length !== 1 || !tenancy?.partyIds.length)
      return yield* blocked(
        "CHECK_OCCUPANCY",
        "Verify a single active tenancy and its adult occupiers before booking.",
      )
    return {
      tenancyId: tenancy.tenancyId,
      affectedOccupierPartyIds: [...tenancy.partyIds].toSorted(),
    }
  }
  return { tenancyId: null, affectedOccupierPartyIds: [] }
})
export const loadState = Effect.fn("Viewing.state")(function* (
  actor: StaffActor | null,
  target: Target,
) {
  const db = yield* Database
  const ref = yield* db.query.viewings
    .findFirst({
      where: { id: target.viewingId, ...(actor ? { organisationId: actor.organisationId } : {}) },
      columns: { organisationId: true, listingId: true },
    })
    .pipe(Effect.orDie)
  if (!ref) return yield* new NotFound({ entity: "viewing", id: target.viewingId })
  const m = yield* loadMarket(ref.organisationId, ref.listingId, actor)
  const [state] = yield* db
    .select({ v: viewings, d: diaryEvents, s: viewingSiteVisits })
    .from(viewings)
    .innerJoin(diaryEvents, eq(diaryEvents.id, viewings.diaryEventId))
    .innerJoin(viewingSiteVisits, eq(viewingSiteVisits.id, diaryEvents.id))
    .where(
      and(
        eq(viewings.id, target.viewingId),
        eq(viewings.organisationId, m.organisationId),
        eq(viewings.branchId, m.branchId),
        eq(viewings.propertyId, m.propertyId),
        eq(viewings.listingKind, m.kind),
        eq(viewingSiteVisits.listingId, m.listingId),
        eq(diaryEvents.organisationId, m.organisationId),
        eq(diaryEvents.branchId, m.branchId),
        eq(diaryEvents.propertyId, m.propertyId),
      ),
    )
    .for("update")
    .pipe(Effect.orDie)
  if (!state) return yield* new NotFound({ entity: "viewing", id: target.viewingId })
  if (actor && state.s.tenancyId) {
    const tenancy = yield* db.query.tenancies
      .findFirst({
        where: {
          id: state.s.tenancyId,
          organisationId: m.organisationId,
          propertyId: m.propertyId,
        },
        columns: { branchId: true },
      })
      .pipe(Effect.orDie)
    if (!tenancy) return yield* new NotFound({ entity: "viewing", id: target.viewingId })
    yield* requireBranchAccess(actor, tenancy.branchId)
  }
  if (target.version !== undefined && target.version !== state.v.version)
    return yield* conflict("STALE_VIEWING", "The viewing changed. Reload and try again.")
  return { ...state, m, a: yield* stored(Access, state.s.access) }
})
export type State = Effect.Success<ReturnType<typeof loadState>>
export const checkCurrentAccess = Effect.fn("Viewing.checkCurrentAccess")(function* (
  actor: StaffActor | null,
  state: State,
) {
  const { m, d, s, a } = state
  yield* ensureOpen(m)
  if (d.accessBlockedReason || s.occupantAccessRefused || s.rescheduleRequest)
    return yield* blocked(
      s.occupantAccessRefused ? "TENANT_ACCESS_REFUSED" : "ACCESS_BLOCKED",
      "Access is blocked. Arrange a new time or key set.",
    )
  if (!actor) {
    const db = yield* Database
    const member = yield* db.query.staffMemberships
      .findFirst({ where: { organisationId: m.organisationId, userId: d.assignedUserId } })
      .pipe(Effect.orDie)
    if (!member) return yield* blocked("CHECK_OCCUPANCY", "Contact the branch to verify access.")
    actor = yield* toStaffActor(member)
  }
  const current = yield* resolveOccupancy(actor, m, a, d, false)
  if (
    current.tenancyId !== s.tenancyId ||
    JSON.stringify(current.affectedOccupierPartyIds) !== JSON.stringify(s.affectedOccupierPartyIds)
  )
    return yield* blocked("OCCUPANCY_CHANGED", "Occupancy has changed. Verify access again.")
})
export const siblings = Effect.fn("Viewing.siblings")(function* (diaryEventId: string) {
  const db = yield* Database
  return yield* db.query.viewings
    .findMany({ where: { diaryEventId }, orderBy: { startAt: "asc" } })
    .pipe(Effect.orDie)
})
export const updateRow = Effect.fn("Viewing.updateRow")(function* (
  id: string,
  patch: Partial<typeof viewings.$inferInsert>,
) {
  const db = yield* Database
  const [row] = yield* db
    .update(viewings)
    .set({ ...patch, version: sql`${viewings.version}+1` })
    .where(eq(viewings.id, id))
    .returning()
    .pipe(Effect.orDie)
  if (!row) return yield* new NotFound({ entity: "viewing", id })
  return row
})
export const syncDiary = Effect.fn("Viewing.diary")(function* (id: string, keepOpen = false) {
  const db = yield* Database
  const rows = yield* siblings(id)
  const status =
    rows.every((v) => v.status === "cancelled") && !keepOpen
      ? "cancelled"
      : rows.some((v) => ["attended", "confirmed", "no_show"].includes(v.status))
        ? "confirmed"
        : "unconfirmed"
  yield* db.update(diaryEvents).set({ status }).where(eq(diaryEvents.id, id)).pipe(Effect.orDie)
})
export const event = Effect.fn("Viewing.event")(function* (
  actor: StaffActor | null,
  v: Row,
  topic: string,
  detail?: string,
) {
  const audit = yield* Audit,
    outbox = yield* Outbox
  const reference = { organisationId: v.organisationId, entityId: v.id }
  yield* audit.record({
    ...reference,
    actorUserId: actor?.userId ?? null,
    entityType: "viewing",
    action: topic,
    detail,
  })
  yield* outbox.enqueue({ ...reference, branchId: v.branchId, topic, entity: "viewing" })
})
export const note = Effect.fn("Viewing.note")(function* (
  actor: StaffActor | null,
  v: Row,
  entityType: string,
  entityId: string,
  kind: string,
  body: string,
) {
  const db = yield* Database,
    ids = yield* Ids
  yield* db
    .insert(fileNotes)
    .values({
      id: yield* ids.make("note"),
      organisationId: v.organisationId,
      authorUserId: actor?.userId ?? null,
      entityType,
      entityId,
      kind,
      body,
    })
    .pipe(Effect.orDie)
})
export const task = Effect.fn("Viewing.task")(function* (
  m: Market,
  assigneeUserId: string | null,
  kind: "viewing_follow_up" | "viewing_access" | "viewing_no_show" | "marketing_review",
  title: string,
  key: string,
  dueAt: Date,
  urgent = false,
) {
  const tasks = yield* Tasks
  yield* tasks.create({
    organisationId: m.organisationId,
    branchId: m.branchId,
    kind,
    title,
    detail: m.address,
    dueAt,
    urgent,
    assigneeUserId,
    valuationId: null,
    instructionId: m.instruction.id,
    legKind: m.instruction.kind === "sales" ? "sales" : "lettings",
    dedupeKey: kind + ":" + key,
  })
})
export const resolveTask = Effect.fn("Viewing.resolveTask")(function* (
  m: Market,
  key: string,
  reason: string,
) {
  const db = yield* Database,
    service = yield* Tasks
  const row = yield* db.query.tasks
    .findFirst({
      where: { organisationId: m.organisationId, branchId: m.branchId, dedupeKey: key },
    })
    .pipe(Effect.orDie)
  if (!row) return
  if (row.status === "open")
    yield* service.complete(m.organisationId, TaskId.make(row.id), reason).pipe(Effect.orDie)
  yield* db
    .update(taskRows)
    .set({ dedupeKey: null })
    .where(eq(taskRows.id, row.id))
    .pipe(Effect.orDie)
})
export const requirePending = (v: Row) =>
  isTerminal(v.status)
    ? Effect.fail(blocked("TERMINAL", "This appointment has already ended."))
    : Effect.void
