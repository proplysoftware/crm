import { Effect } from "effect"
import {
  Forbidden,
  NotFound,
  type StaffActor,
  MaterialInfoPartA,
} from "@proply/contracts/appraisal"
import {
  Access,
  type Booking,
  type Defaults,
  type Enquiry,
  type EnquiryConversion,
  type FollowOn,
  KeySummary,
  type RegisterKey,
  type Reschedule,
  type Update,
} from "@proply/contracts/viewing"
import {
  and,
  Database,
  diaryEvents,
  eq,
  gt,
  inArray,
  interestedApplicants,
  keySets,
  lt,
  ne,
  or,
  parties,
  propertyMatches,
  requirements,
  sql,
  staffMemberships,
  valuationAppointments,
  valuations,
  viewingEnquiries,
  viewingDefaults,
  viewingSiteVisits,
  viewings,
} from "@proply/db"
import {
  findDuplicateParty,
  normaliseEmail,
  normalisePhone,
  phoneKey,
} from "../appraisal/services/properties"
import { Audit, Ids, Outbox } from "../platform"
import {
  accessAllowed,
  blocked,
  conflict,
  followUp,
  initialStatus,
  invalid,
  isTerminal,
  slot,
} from "./domain"
import { keyEvent, lockedKey } from "./keys"
import { requests, revoke } from "./links"
import { getViewing } from "./queries"
import {
  bookingGuard,
  event,
  ensureOpen,
  keyScope,
  loadMarket,
  loadState,
  type Market,
  requireAccess,
  requirePending,
  resolveOccupancy,
  resolveTask,
  type Row,
  siblings,
  stored,
  syncDiary,
  transaction,
  updateRow,
} from "./state"
import { VIEWING_CONFIG as C } from "./viewing.config"

const applicant = Effect.fn("Viewing.applicant")(function* (
  m: Market,
  input: Pick<Booking, "applicant" | "applicantPartyId">,
) {
  const db = yield* Database,
    ids = yield* Ids
  if (input.applicantPartyId) {
    const p = yield* db.query.parties
      .findFirst({ where: { id: input.applicantPartyId, organisationId: m.organisationId } })
      .pipe(Effect.orDie)
    if (!p) return yield* new NotFound({ entity: "applicant", id: input.applicantPartyId })
    return p.id
  }
  const data = input.applicant
  if (!data?.displayName.trim()) return yield* invalid("Choose an applicant or enter their name.")
  const email = normaliseEmail(data.email ?? null),
    phone = normalisePhone(data.phone ?? null)
  if (
    (!email && !phone) ||
    (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) ||
    (phone && !phoneKey(phone))
  )
    return yield* invalid("Enter a valid email address or phone number for the applicant.")
  const lock = db.$client
  for (const value of [email, phone])
    if (value)
      yield* lock`select pg_advisory_xact_lock(hashtext(${m.organisationId}),hashtext(${value}))`.pipe(
        Effect.orDie,
      )
  const byEmail = email
    ? yield* findDuplicateParty(m.organisationId, { email, phone: null })
    : undefined
  const byPhone = phone
    ? yield* findDuplicateParty(m.organisationId, { email: null, phone })
    : undefined
  if (byEmail && byPhone && byEmail.id !== byPhone.id)
    return yield* conflict("CONTACT_MISMATCH", "The email and phone belong to different people.")
  const existing = byEmail ?? byPhone
  if (existing) return existing.id
  const id = yield* ids.make("party")
  yield* db
    .insert(parties)
    .values({
      id,
      organisationId: m.organisationId,
      kind: "person",
      displayName: data.displayName.trim(),
      email,
      phone,
    })
    .pipe(Effect.orDie)
  return id
})

const demand = Effect.fn("Viewing.demand")(function* (
  m: Market,
  input: Pick<Booking, "matchId" | "requirementId" | "qualification">,
  applicantPartyId: string,
) {
  const db = yield* Database,
    ids = yield* Ids
  const kind = m.kind === "sale" ? "buying" : "renting"
  const match = input.matchId
    ? yield* db.query.propertyMatches
        .findFirst({
          where: { id: input.matchId, listingId: m.listingId, organisationId: m.organisationId },
        })
        .pipe(Effect.orDie)
    : undefined
  if (
    input.matchId &&
    (!match ||
      match.status === "out_of_budget" ||
      (input.requirementId && match.requirementId !== input.requirementId))
  )
    return yield* invalid("Choose a match on this listing for the applicant.")
  let requirementId = input.requirementId ?? match?.requirementId ?? null
  if (requirementId) {
    const req = yield* db.query.requirements
      .findFirst({
        where: {
          id: requirementId,
          applicantPartyId,
          organisationId: m.organisationId,
          branchId: m.branchId,
          kind,
          active: true,
        },
      })
      .pipe(Effect.orDie)
    if (!req || input.qualification)
      return yield* invalid("The requirement must match this applicant, branch and listing kind.")
  } else if (input.qualification) {
    if (input.qualification.kind !== kind)
      return yield* invalid("The applicant requirements do not match the listing.")
    const frequency =
      kind === "renting"
        ? (yield* stored(MaterialInfoPartA, m.listing.materialInfo)).rentFrequency
        : null
    if (
      input.qualification.kind === "renting" &&
      input.qualification.maxRentPence !== undefined &&
      !frequency
    )
      return yield* invalid("Record the advertised rent period before matching a rent budget.")
    requirementId = yield* ids.make("requirement")
    yield* db
      .insert(requirements)
      .values({
        id: requirementId,
        applicantPartyId,
        organisationId: m.organisationId,
        branchId: m.branchId,
        kind,
        qualification: frequency
          ? { ...input.qualification, rentFrequency: frequency }
          : input.qualification,
      })
      .pipe(Effect.orDie)
  }
  if (match)
    yield* db
      .update(propertyMatches)
      .set({ status: match.status === "sent" || match.status === "viewed" ? "viewed" : "booked" })
      .where(eq(propertyMatches.id, match.id))
      .pipe(Effect.orDie)
  yield* db
    .insert(interestedApplicants)
    .values({ listingId: m.listingId, applicantPartyId })
    .onConflictDoNothing()
    .pipe(Effect.orDie)
  return { requirementId, matchId: match?.id ?? null }
})

type Window = { startAt: Date; endAt: Date }
export const checkClashes = Effect.fn("Viewing.clashes")(function* (
  actor: StaffActor,
  m: Market,
  a: Access,
  window: Window,
  userId: string,
  ack: boolean,
  exclude?: string,
) {
  const db = yield* Database
  const [member] = yield* db
    .select()
    .from(staffMemberships)
    .where(
      and(
        eq(staffMemberships.organisationId, m.organisationId),
        eq(staffMemberships.userId, userId),
      ),
    )
    .for("update")
    .pipe(Effect.orDie)
  if (!member?.branchIds.includes(m.branchId))
    return yield* invalid("Choose a negotiator at this branch.")
  const busy = a.viewingArrangements === "accompanied"
  const events = yield* db
    .select()
    .from(diaryEvents)
    .where(
      and(
        eq(diaryEvents.organisationId, m.organisationId),
        ne(diaryEvents.status, "cancelled"),
        exclude ? ne(diaryEvents.id, exclude) : undefined,
        lt(diaryEvents.startAt, window.endAt),
        gt(diaryEvents.endAt, window.startAt),
        or(
          eq(diaryEvents.propertyId, m.propertyId),
          busy ? eq(diaryEvents.assignedUserId, userId) : undefined,
          a.keySetId ? eq(diaryEvents.keySetId, a.keySetId) : undefined,
        ),
      ),
    )
    .pipe(Effect.orDie)
  const appointments = yield* db
    .select({
      a: valuationAppointments,
      propertyId: valuations.propertyId,
      branchId: valuations.branchId,
    })
    .from(valuationAppointments)
    .innerJoin(valuations, eq(valuations.id, valuationAppointments.valuationId))
    .where(
      and(
        eq(valuations.organisationId, m.organisationId),
        inArray(valuationAppointments.status, ["booked", "provisional"]),
        lt(valuationAppointments.startAt, window.endAt),
        gt(valuationAppointments.endAt, window.startAt),
        or(
          eq(valuations.propertyId, m.propertyId),
          busy ? sql`${userId} = ANY(${valuationAppointments.valuerUserIds})` : undefined,
        ),
      ),
    )
    .pipe(Effect.orDie)
  const issues = new Set<string>()
  const add = (code: string, id: string, branchId: string) =>
    issues.add(actor.branchIds.some((b) => b === branchId) ? code + ":" + id : code)
  for (const e of events) {
    if (e.propertyId === m.propertyId) add("property_overlap", e.id, e.branchId)
    if (busy && e.busy && e.assignedUserId === userId) add("negotiator_overlap", e.id, e.branchId)
    if (a.keySetId && e.keySetId === a.keySetId) add("key_set_conflict", e.id, e.branchId)
  }
  for (const { a: appointment, propertyId, branchId } of appointments) {
    if (propertyId === m.propertyId) add("property_overlap", appointment.id, branchId)
    if (busy && appointment.valuerUserIds.includes(userId))
      add("negotiator_overlap", appointment.id, branchId)
  }
  if (a.keySetId) {
    const checkout = yield* db.query.keyCheckouts
      .findFirst({ where: { keySetId: a.keySetId, closedAt: { isNull: true } } })
      .pipe(Effect.orDie)
    if (
      checkout &&
      (checkout.expectedReturnAt <= m.at || checkout.expectedReturnAt > window.startAt)
    )
      issues.add("key_set_conflict")
  }
  if (
    issues.size &&
    (!ack ||
      (m.branch.strictDiaryOverlapBlock &&
        [...issues].some((i) => i.startsWith("negotiator_overlap"))))
  )
    return yield* conflict("OVERLAP", "This time conflicts with another booking or key checkout.", [
      ...issues,
    ])
  return [...issues]
})

export const registerKey = (actor: StaffActor, input: typeof RegisterKey.Type) =>
  transaction(
    Effect.gen(function* () {
      yield* requireAccess(actor, "write:keys")
      const m = yield* loadMarket(actor.organisationId, input.listingId, actor)
      const db = yield* Database,
        ids = yield* Ids
      const tag = input.tag.trim()
      if (!tag) return yield* invalid("Enter a key tag.")
      const id = yield* ids.make("keySet")
      const [key] = yield* db
        .insert(keySets)
        .values({
          id,
          branchId: m.branchId,
          propertyId: m.propertyId,
          organisationId: m.organisationId,
          tag,
        })
        .onConflictDoNothing()
        .returning()
        .pipe(Effect.orDie)
      if (!key)
        return yield* conflict("DUPLICATE_KEY_TAG", "That tag is already in use at this branch.")
      yield* keyEvent(actor, keyScope(m, id), "key.registered", tag)
      return yield* stored(KeySummary, {
        ...key,
        holderUserId: null,
        expectedReturnAt: null,
        diaryEventId: null,
        viewingId: null,
        listingId: null,
      })
    }),
  )
export const setDefaults = (actor: StaffActor, input: typeof Defaults.Type) =>
  transaction(
    Effect.gen(function* () {
      yield* requireAccess(actor)
      const m = yield* loadMarket(actor.organisationId, input.listingId, actor)
      const db = yield* Database,
        audit = yield* Audit,
        outbox = yield* Outbox
      if (!accessAllowed(input.access, m.branch.allowUnaccompaniedViewings, true))
        return yield* invalid("Choose matching access arrangements.")
      if (
        input.access.keySetId &&
        (yield* lockedKey(actor, keyScope(m, input.access.keySetId))).status === "lost"
      )
        return yield* blocked("KEY_SET_LOST", "Select another set of keys.")
      yield* db
        .insert(viewingDefaults)
        .values(input)
        .onConflictDoUpdate({ target: viewingDefaults.listingId, set: { access: input.access } })
        .pipe(Effect.orDie)
      yield* audit.record({
        organisationId: m.organisationId,
        actorUserId: actor.userId,
        entityType: "listing",
        entityId: m.listingId,
        action: "listing.viewing_defaults_updated",
      })
      yield* outbox.enqueue({
        organisationId: m.organisationId,
        branchId: m.branchId,
        entity: "listing",
        entityId: m.listingId,
        topic: "listing.viewing_defaults_updated",
      })
      return input.access
    }),
  )

export const recordEnquiry = (actor: StaffActor, input: typeof Enquiry.Type) =>
  transaction(
    Effect.gen(function* () {
      yield* requireAccess(actor)
      const m = yield* loadMarket(actor.organisationId, input.listingId, actor)
      yield* ensureOpen(m)
      const applicantPartyId = yield* applicant(m, input)
      const { requirementId } = yield* demand(m, input, applicantPartyId)
      const db = yield* Database,
        ids = yield* Ids
      const id = yield* ids.make("viewingEnquiry")
      const [saved] = yield* db
        .insert(viewingEnquiries)
        .values({
          id,
          organisationId: m.organisationId,
          branchId: m.branchId,
          listingId: m.listingId,
          source: input.source,
          reference: input.reference?.trim() || null,
          applicantPartyId,
          requirementId,
        })
        .onConflictDoNothing()
        .returning()
        .pipe(Effect.orDie)
      if (!saved)
        return yield* conflict("ENQUIRY_EXISTS", "That enquiry reference is already registered.")
      const audit = yield* Audit,
        outbox = yield* Outbox
      yield* audit.record({
        organisationId: m.organisationId,
        actorUserId: actor.userId,
        entityType: "enquiry",
        entityId: id,
        action: "enquiry.received",
        detail: m.listingId,
      })
      yield* outbox.enqueue({
        organisationId: m.organisationId,
        branchId: m.branchId,
        entity: "listing",
        entityId: m.listingId,
        topic: "enquiry.received",
      })
      return { enquiryId: id }
    }),
  )
const bindEnquiry = Effect.fn("Viewing.bindEnquiry")(function* (m: Market, input: Booking) {
  if (!input.enquiryId) {
    if (input.source === "match" && !input.matchId)
      return yield* invalid("Choose an applicant match.")
    return input
  }
  const db = yield* Database
  const row = yield* db.query.viewingEnquiries
    .findFirst({
      where: {
        id: input.enquiryId,
        organisationId: m.organisationId,
        branchId: m.branchId,
        listingId: m.listingId,
      },
    })
    .pipe(Effect.orDie)
  if (!row) return yield* new NotFound({ entity: "enquiry", id: input.enquiryId })
  if (
    input.matchId ||
    input.applicant ||
    input.qualification ||
    (input.applicantPartyId && input.applicantPartyId !== row.applicantPartyId) ||
    (input.requirementId && input.requirementId !== row.requirementId) ||
    (input.source && input.source !== row.source)
  )
    return yield* invalid("Use the original enquiry, applicant and requirement.")
  if (
    yield* db.query.viewings
      .findFirst({ where: { enquiryId: row.id, organisationId: m.organisationId } })
      .pipe(Effect.orDie)
  )
    return yield* conflict("ENQUIRY_CONVERTED", "This enquiry has already been converted.")
  return {
    ...input,
    applicantPartyId: row.applicantPartyId,
    source: row.source === "portal" ? ("portal" as const) : ("enquiry" as const),
    ...(row.requirementId && { requirementId: row.requirementId }),
  }
})
const createBooking = Effect.fn("Viewing.create")(function* (
  actor: StaffActor,
  request: Booking,
  parent?: Row,
) {
  const db = yield* Database,
    ids = yield* Ids
  const m = yield* loadMarket(actor.organisationId, request.listingId, actor)
  const input: Booking = yield* bindEnquiry(m, request)
  const guard = yield* bookingGuard(actor, m, input)
  const times = yield* slot(input.startAt, input.endAt)
  const provisional = input.provisional ?? false
  if (times.startAt < m.at && !input.backdated && !input.siteVisitId)
    return yield* invalid("Choose a future time or explicitly record a past viewing.")
  const applicantPartyId = yield* applicant(m, input)
  const scope = { organisationId: m.organisationId, branchId: m.branchId, propertyId: m.propertyId }
  let diaryEventId = input.siteVisitId,
    access = input.access ?? m.access
  let warnings: readonly string[] = []
  if (diaryEventId) {
    const [shared] = yield* db
      .select({ s: viewingSiteVisits, d: diaryEvents })
      .from(viewingSiteVisits)
      .innerJoin(diaryEvents, eq(diaryEvents.id, viewingSiteVisits.id))
      .where(
        and(
          eq(viewingSiteVisits.id, diaryEventId),
          eq(viewingSiteVisits.listingId, m.listingId),
          eq(diaryEvents.organisationId, m.organisationId),
          eq(diaryEvents.branchId, m.branchId),
          ne(diaryEvents.status, "cancelled"),
        ),
      )
      .for("update")
      .pipe(Effect.orDie)
    if (!shared) return yield* invalid("Choose an active site visit for this listing.")
    const { s, d } = shared
    if (
      s.viewingMode === "individual" ||
      (input.viewingMode && input.viewingMode !== s.viewingMode) ||
      (input.assignedUserId && input.assignedUserId !== d.assignedUserId) ||
      input.access ||
      provisional ||
      s.occupantAccessRefused ||
      s.rescheduleRequest ||
      d.accessBlockedReason
    )
      return yield* invalid("Use the existing site visit's confirmed arrangements.")
    access = yield* stored(Access, s.access)
    const occupancy = yield* resolveOccupancy(actor, m, access, d, false)
    if (
      occupancy.tenancyId !== s.tenancyId ||
      JSON.stringify(occupancy.affectedOccupierPartyIds) !==
        JSON.stringify(s.affectedOccupierPartyIds)
    )
      return yield* blocked("OCCUPANCY_CHANGED", "Check the group access arrangements again.")
    const active = (yield* siblings(d.id)).filter((row) => row.status !== "cancelled")
    if (active.some((r) => r.provisional))
      return yield* invalid("Promote the site visit before adding attendees.")
    if (
      times.startAt < d.startAt ||
      times.endAt > d.endAt ||
      (s.viewingMode === "open_house" &&
        (+times.startAt !== +d.startAt || +times.endAt !== +d.endAt)) ||
      (m.at > d.endAt && !input.backdated)
    )
      return yield* invalid("Choose a slot inside the site visit.")
    if (
      active.some((r) => r.applicantPartyId === applicantPartyId) ||
      (s.maxCapacity !== null && active.length >= s.maxCapacity) ||
      (s.viewingMode === "block_slot" &&
        active.some((r) => r.startAt < times.endAt && r.endAt > times.startAt))
    )
      return yield* conflict(
        "SLOT_FULL",
        "The slot is full or this applicant is already registered.",
      )
  } else {
    const mode = input.viewingMode ?? "individual"
    const window =
      mode === "block_slot"
        ? yield* slot(input.siteStartAt ?? input.startAt, input.siteEndAt ?? input.endAt)
        : times
    if (times.startAt < window.startAt || times.endAt > window.endAt)
      return yield* invalid("The block must contain the applicant's slot.")
    const occupancy = yield* resolveOccupancy(actor, m, access, window, provisional)
    const assignedUserId = input.assignedUserId ?? actor.userId
    warnings = yield* checkClashes(
      actor,
      m,
      access,
      window,
      assignedUserId,
      !!input.acknowledgeOverlaps,
    )
    diaryEventId = yield* ids.make("siteVisit")
    yield* db
      .insert(diaryEvents)
      .values({
        ...scope,
        ...window,
        id: diaryEventId,
        kind: "viewing",
        assignedUserId,
        busy: access.viewingArrangements === "accompanied",
        status: "unconfirmed",
        keySetId: access.keySetId,
      })
      .pipe(Effect.orDie)
    yield* db
      .insert(viewingSiteVisits)
      .values({
        id: diaryEventId,
        listingId: m.listingId,
        viewingMode: mode,
        maxCapacity: input.maxCapacity ?? null,
        access,
        ...occupancy,
      })
      .pipe(Effect.orDie)
  }
  const source = yield* demand(m, input, applicantPartyId)
  const follow = yield* followUp(times.startAt, input)
  const id = yield* ids.make("viewing")
  const [v] = yield* db
    .insert(viewings)
    .values({
      ...times,
      ...scope,
      ...source,
      ...guard,
      ...follow,
      id,
      listingId: m.listingId,
      listingKind: m.kind,
      listingStatusAtBooking: m.listing.status,
      applicantPartyId,
      diaryEventId,
      parentViewingId: parent?.id ?? null,
      provisional,
      status: initialStatus(provisional, access),
      source: input.source ?? (input.matchId ? "match" : input.enquiryId ? "enquiry" : "direct"),
      enquiryId: input.enquiryId ?? null,
      notifyApplicant: input.notifyApplicant ?? true,
      notifyPropertyOwner: input.notifyPropertyOwner ?? true,
    })
    .onConflictDoNothing()
    .returning()
    .pipe(Effect.orDie)
  if (!v) return yield* conflict("ENQUIRY_CONVERTED", "This enquiry has already been converted.")
  if (input.siteVisitId) {
    const state = yield* loadState(actor, { viewingId: id })
    if (state.s.occupantNoticeSentAt) yield* updateRow(id, { status: "awaiting_confirmation" })
  }
  const state = yield* loadState(actor, { viewingId: id })
  yield* event(
    actor,
    state.v,
    "viewing.booked",
    JSON.stringify({
      provisional,
      ...guard,
      status: m.listing.status,
      warnings,
      backdated: input.backdated,
    }),
  )
  if (input.enquiryId) yield* event(actor, state.v, "enquiry.converted", input.enquiryId)
  yield* requests(state, !input.siteVisitId)
  if (parent?.status === "no_show") {
    yield* resolveTask(m, "viewing_no_show:" + parent.id, "Follow-on viewing booked")
    yield* event(actor, parent, "viewing.follow_on_booked", id)
  }
  if (parent?.status === "attended") {
    yield* updateRow(parent.id, { outcome: "further_viewing" })
    yield* event(actor, parent, "viewing.follow_on_booked", id)
    if (parent.outcome === "awaiting_follow_up") yield* event(actor, parent, "followup.completed")
  }
  return yield* getViewing(actor, { viewingId: id })
})
export const book = (actor: StaffActor, input: Booking) =>
  transaction(
    Effect.gen(function* () {
      yield* requireAccess(actor)
      return yield* createBooking(actor, input)
    }),
  )
export const convertEnquiry = (actor: StaffActor, input: typeof EnquiryConversion.Type) =>
  transaction(
    Effect.gen(function* () {
      yield* requireAccess(actor)
      const db = yield* Database
      const lead = yield* db.query.viewingEnquiries
        .findFirst({ where: { id: input.enquiryId, organisationId: actor.organisationId } })
        .pipe(Effect.orDie)
      if (!lead) return yield* new NotFound({ entity: "enquiry", id: input.enquiryId })
      return yield* createBooking(actor, { ...input, listingId: lead.listingId })
    }),
  )
export const bookFollowOn = (actor: StaffActor, input: typeof FollowOn.Type) =>
  transaction(
    Effect.gen(function* () {
      yield* requireAccess(actor)
      const { v } = yield* loadState(actor, input)
      if (!["no_show", "attended"].includes(v.status) || v.convertedOfferId)
        return yield* blocked(
          "CANNOT_REBOOK",
          "Choose an attended or missed viewing without a linked offer.",
        )
      const schedule = input
      return yield* createBooking(
        actor,
        {
          ...schedule,
          listingId: v.listingId,
          applicantPartyId: v.applicantPartyId,
          requirementId: v.requirementId ?? undefined,
          matchId: v.matchId ?? undefined,
        },
        v,
      )
    }),
  )

const move = Effect.fn("Viewing.move")(function* (
  actor: StaffActor,
  input: typeof Update.Type | typeof Reschedule.Type,
) {
  const { v, d, s, m, a } = yield* loadState(actor, input),
    db = yield* Database
  yield* requirePending(v)
  const rescheduling = "newStartAt" in input
  const access = input.access ?? a
  const provisional = input.provisional ?? v.provisional
  const guard = yield* bookingGuard(actor, m, input)
  const window = rescheduling ? yield* slot(input.newStartAt, input.newEndAt) : d
  if (window.startAt < m.at && (rescheduling || !input.backdated))
    return yield* invalid("The appointment must be in the future.")
  const checkout = yield* db.query.keyCheckouts
    .findFirst({ where: { diaryEventId: s.id, closedAt: { isNull: true } } })
    .pipe(Effect.orDie)
  if (checkout) return yield* blocked("RETURN_KEYS", "Return the keys before changing the visit.")
  const rows = yield* siblings(s.id)
  if (rows.some((row) => row.status === "attended" || row.status === "no_show"))
    return yield* blocked("VISIT_STARTED", "The site visit has already started.")
  const occupancy = yield* resolveOccupancy(actor, m, access, window, provisional)
  const warnings = yield* checkClashes(
    actor,
    m,
    access,
    window,
    d.assignedUserId,
    !!input.acknowledgeOverlaps,
    d.id,
  )
  if (s.rescheduleRequest || s.occupantAccessRefused) {
    if (!rescheduling || +d.startAt === +window.startAt)
      return yield* blocked(
        "NEW_TIME_REQUIRED",
        "Choose another visit time before resetting access.",
      )
    yield* resolveTask(m, "viewing_access:" + s.id, "Visit rescheduled")
  }
  const delta = window.startAt.getTime() - d.startAt.getTime()
  yield* db
    .update(diaryEvents)
    .set({
      startAt: window.startAt,
      endAt: window.endAt,
      status: "unconfirmed",
      busy: access.viewingArrangements === "accompanied",
      keySetId: access.keySetId,
      accessBlockedReason: null,
    })
    .where(eq(diaryEvents.id, d.id))
    .pipe(Effect.orDie)
  yield* db
    .update(viewingSiteVisits)
    .set({
      access,
      ...occupancy,
      agentConfirmedAt: null,
      agentConfirmedBy: null,
      occupantAccessRefused: false,
      occupantNoticeSentAt: null,
      occupantNoticeChannel: null,
      noticeProof: null,
      noticeWaiverPartyIds: [],
      occupantAccessMode: null,
      occupantConfirmedAt: null,
      occupantConfirmedBy: null,
      rescheduleRequest: null,
    })
    .where(eq(viewingSiteVisits.id, s.id))
    .pipe(Effect.orDie)
  let first = true
  for (const row of rows) {
    if (isTerminal(row.status)) continue
    if (row.rescheduleRequest || s.rescheduleRequest)
      yield* resolveTask(m, "viewing_access:" + row.id, "Visit rescheduled")
    const times =
      s.viewingMode === "block_slot"
        ? { startAt: new Date(+row.startAt + delta), endAt: new Date(+row.endAt + delta) }
        : { startAt: window.startAt, endAt: window.endAt }
    if (times.endAt > window.endAt)
      return yield* invalid("The new window must contain all booked slots.")
    const timing = yield* followUp(times.startAt, row.id === v.id ? input : {}, row.followUpDays)
    const saved = yield* updateRow(row.id, {
      ...timing,
      ...times,
      ...(guard.guardOverrideReason ? guard : {}),
      provisional,
      status: initialStatus(provisional, access),
      applicantConfirmedAt: null,
      applicantConfirmedBy: null,
      rescheduleRequest: null,
    })
    yield* revoke(row.id)
    yield* event(
      actor,
      saved,
      rescheduling ? "viewing.rescheduled" : "viewing.updated",
      JSON.stringify({
        previousStartAt: row.startAt,
        previousEndAt: row.endAt,
        ...times,
        previousAccess: a.accessMethod,
        access: access.accessMethod,
        rescheduleReason: rescheduling ? input.rescheduleReason : null,
        warnings,
        ...guard,
      }),
    )
    yield* requests(yield* loadState(actor, { viewingId: row.id }), first)
    first = false
  }
})
export const reschedule = (actor: StaffActor, input: typeof Reschedule.Type) =>
  transaction(
    Effect.gen(function* () {
      yield* requireAccess(actor)
      yield* move(actor, input)
      return yield* getViewing(actor, { viewingId: input.viewingId })
    }),
  )
export const updateViewing = (actor: StaffActor, input: typeof Update.Type) =>
  transaction(
    Effect.gen(function* () {
      yield* requireAccess(actor)
      if (input.provisional !== undefined || input.access !== undefined) {
        yield* move(actor, input)
      } else {
        const { v, m } = yield* loadState(actor, input)
        if (v.convertedOfferId || v.status === "cancelled")
          return yield* blocked("TERMINAL", "This viewing is closed.")
        const timing = yield* followUp(v.startAt, input, v.followUpDays)
        if (input.correctionReason) {
          const db = yield* Database,
            recordedAt = v.attendedAt ?? v.noShowAt
          if (!recordedAt || !["no_show", "attended"].includes(v.status))
            return yield* invalid("Only attendance decisions can be reopened.")
          if (
            !["manager", "admin"].includes(actor.role) &&
            (v.recordedByUserId !== actor.userId || +m.at - +recordedAt > C.correctionGraceMs)
          )
            return yield* new Forbidden({ reason: "Ask a manager to reopen this viewing." })
          if (
            yield* db.query.viewingFeedback
              .findFirst({ where: { viewingId: v.id } })
              .pipe(Effect.orDie)
          )
            return yield* blocked(
              "FEEDBACK_RECORDED",
              "Feedback has already been recorded for this visit.",
            )
          if (v.noShowAt) yield* resolveTask(m, "viewing_no_show:" + v.id, input.correctionReason)
          yield* updateRow(v.id, {
            ...timing,
            noShowAt: null,
            attendedAt: null,
            recordedByUserId: null,
            status: "confirmed",
            outcome: "awaiting_follow_up",
          })
          yield* revoke(v.id)
          yield* syncDiary(v.diaryEventId)
          yield* event(
            actor,
            v,
            "viewing.corrected",
            JSON.stringify({
              before: v.status,
              after: "confirmed",
              reason: input.correctionReason,
            }),
          )
        } else {
          yield* updateRow(v.id, timing)
          yield* event(actor, v, "viewing.updated", JSON.stringify(timing))
        }
      }
      return yield* getViewing(actor, { viewingId: input.viewingId })
    }),
  )
