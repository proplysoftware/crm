import { Effect } from "effect"
import { NotFound, type StaffActor } from "@proply/contracts/appraisal"
import {
  Access,
  type ByListing,
  type ByViewing,
  type DeskFilters,
  type DiaryFilters,
  type FollowUpFilters,
  Lead,
  KeySummary,
  ListingChoice,
  OwnerViewingFeedbackReport,
  StaffViewingFeedback,
  Viewing,
} from "@proply/contracts/viewing"
import {
  and,
  asc,
  count,
  Database,
  desc,
  diaryEvents,
  eq,
  gte,
  ilike,
  inArray,
  instructions,
  isNull,
  keyCheckouts,
  keySets,
  listings,
  lt,
  lte,
  or,
  parties,
  properties,
  propertyMatches,
  propertyOwners,
  requirements,
  sql,
  tenancies,
  viewingDefaults,
  viewingEnquiries,
  viewingFeedback,
  viewingSiteVisits,
  viewings,
} from "@proply/db"
import { addLondonDays, effectivelyOnMarket, londonDate, londonDayStart } from "../appraisal/domain"
import { now, requireBranchAccess, toIsoOrNull } from "../platform"
import { invalid, shortNotice, summarize, unknownAccess, validDay } from "./domain"
import { addressOf, loadMarket, requireAccess, stored } from "./state"
import { VIEWING_CONFIG as C } from "./viewing.config"

export const desk = Effect.fn("Viewing.desk")(function* (
  actor: StaffActor,
  filters: typeof DeskFilters.Type,
) {
  yield* requireAccess(actor, "read:viewings")
  if (filters.branchId) yield* requireBranchAccess(actor, filters.branchId)
  const db = yield* Database,
    at = yield* now
  const branchIds = filters.branchId ? [filters.branchId] : actor.branchIds
  const search = filters.search?.trim()
  const rows = yield* db
    .select({
      l: listings,
      p: properties,
      branchId: instructions.branchId,
      access: viewingDefaults.access,
    })
    .from(listings)
    .innerJoin(instructions, eq(instructions.id, listings.instructionId))
    .innerJoin(properties, eq(properties.id, listings.propertyId))
    .leftJoin(viewingDefaults, eq(viewingDefaults.listingId, listings.id))
    .where(
      and(
        eq(listings.organisationId, actor.organisationId),
        eq(instructions.organisationId, actor.organisationId),
        eq(properties.organisationId, actor.organisationId),
        inArray(instructions.branchId, branchIds),
        inArray(properties.branchId, actor.branchIds),
        eq(instructions.propertyId, properties.id),
        filters.propertyId ? eq(properties.id, filters.propertyId) : undefined,
        search
          ? or(
              ilike(properties.line1, "%" + search + "%"),
              ilike(properties.postcode, "%" + search + "%"),
              eq(listings.id, search),
            )
          : undefined,
      ),
    )
    .orderBy(desc(listings.updatedAt), asc(listings.id))
    .limit(C.batch)
    .pipe(Effect.orDie)
  const choices = yield* Effect.forEach(rows, ({ l, p, branchId, access }) =>
    stored(ListingChoice, {
      ...l,
      address: addressOf(p),
      branchId,
      access: access ?? unknownAccess,
      effectivelyOnMarket: effectivelyOnMarket({
        ...l,
        archivedAt: p.archivedAt ?? l.archivedAt,
        today: londonDate(at),
      }),
    }),
  )
  const keys = yield* db
    .select({ key: keySets, active: keyCheckouts, listingId: viewings.listingId })
    .from(keySets)
    .leftJoin(
      keyCheckouts,
      and(eq(keyCheckouts.keySetId, keySets.id), isNull(keyCheckouts.closedAt)),
    )
    .leftJoin(
      viewings,
      and(
        eq(viewings.id, sql`coalesce(${keyCheckouts.viewingId},${keySets.incidentViewingId})`),
        eq(viewings.organisationId, actor.organisationId),
        eq(viewings.branchId, keySets.branchId),
      ),
    )
    .where(
      and(
        eq(keySets.organisationId, actor.organisationId),
        inArray(keySets.branchId, branchIds),
        inArray(
          keySets.propertyId,
          choices.map((l) => l.propertyId),
        ),
      ),
    )
    .orderBy(asc(keySets.tag))
    .pipe(Effect.orDie)
  return {
    listings: choices,
    keys: yield* Effect.forEach(keys, ({ key, active, listingId }) =>
      stored(KeySummary, {
        ...key,
        holderUserId: active?.holderUserId ?? null,
        expectedReturnAt: toIsoOrNull(active?.expectedReturnAt ?? null),
        diaryEventId: active?.diaryEventId ?? null,
        viewingId: active?.viewingId ?? null,
        listingId,
      }),
    ),
  }
})

type Query = {
  listingId?: string
  viewingId?: string
  follow?: typeof FollowUpFilters.Type
  diary?: typeof DiaryFilters.Type
}
const list = Effect.fn("Viewing.list")(function* (actor: StaffActor, query: Query) {
  const db = yield* Database,
    at = yield* now
  const { follow, diary } = query,
    today = londonDate(at)
  const from = diary?.fromDate ?? follow?.fromDate ?? addLondonDays(today, -C.pastDays),
    to = diary?.toDate ?? follow?.toDate ?? addLondonDays(today, C.futureDays)
  if (!validDay(from) || !validDay(to) || (!follow?.dashboard && from > to))
    return yield* invalid("Choose a valid date range.")
  if (follow?.branchId) yield* requireBranchAccess(actor, follow.branchId)
  if (diary?.branchId) yield* requireBranchAccess(actor, diary.branchId)
  if (diary && to >= addLondonDays(from, C.maxDiaryDays))
    return yield* invalid("Choose a shorter diary range.")
  const filters = diary
    ? and(
        gte(viewings.startAt, londonDayStart(from)),
        lt(viewings.startAt, londonDayStart(addLondonDays(to, 1))),
        diary.allUsers ? undefined : eq(diaryEvents.assignedUserId, actor.userId),
        diary.branchId ? eq(viewings.branchId, diary.branchId) : undefined,
      )
    : follow
      ? and(
          eq(viewings.outcome, "awaiting_follow_up"),
          or(
            eq(viewings.status, "attended"),
            and(eq(viewings.status, "confirmed"), lte(viewings.startAt, at)),
          ),
          follow.dashboard ? undefined : gte(viewings.followUpDueAt, londonDayStart(from)),
          lt(viewings.followUpDueAt, londonDayStart(addLondonDays(to, 1))),
          follow.allUsers ? undefined : eq(diaryEvents.assignedUserId, actor.userId),
          follow.branchId ? eq(viewings.branchId, follow.branchId) : undefined,
        )
      : undefined
  const rows = yield* db
    .select({
      v: viewings,
      s: viewingSiteVisits,
      d: diaryEvents,
      p: properties,
      applicant: parties,
      f: viewingFeedback,
      q: requirements.qualification,
      owners: instructions.ownerPartyIds,
    })
    .from(viewings)
    .innerJoin(diaryEvents, eq(diaryEvents.id, viewings.diaryEventId))
    .innerJoin(viewingSiteVisits, eq(viewingSiteVisits.id, viewings.diaryEventId))
    .innerJoin(properties, eq(properties.id, viewings.propertyId))
    .innerJoin(parties, eq(parties.id, viewings.applicantPartyId))
    .innerJoin(listings, eq(listings.id, viewings.listingId))
    .innerJoin(instructions, eq(instructions.id, listings.instructionId))
    .leftJoin(tenancies, eq(tenancies.id, viewingSiteVisits.tenancyId))
    .leftJoin(viewingFeedback, eq(viewingFeedback.viewingId, viewings.id))
    .leftJoin(requirements, eq(requirements.id, viewings.requirementId))
    .where(
      and(
        eq(viewings.organisationId, actor.organisationId),
        eq(parties.organisationId, actor.organisationId),
        eq(properties.organisationId, actor.organisationId),
        eq(instructions.organisationId, actor.organisationId),
        eq(listings.organisationId, actor.organisationId),
        inArray(viewings.branchId, actor.branchIds),
        inArray(properties.branchId, actor.branchIds),
        or(
          isNull(viewingSiteVisits.tenancyId),
          and(
            eq(tenancies.organisationId, actor.organisationId),
            inArray(tenancies.branchId, actor.branchIds),
            eq(tenancies.propertyId, viewings.propertyId),
          ),
        ),
        eq(instructions.branchId, viewings.branchId),
        query.viewingId ? eq(viewings.id, query.viewingId) : undefined,
        query.listingId ? eq(viewings.listingId, query.listingId) : undefined,
        filters,
      ),
    )
    .orderBy(
      follow ? asc(viewings.followUpDueAt) : diary ? asc(viewings.startAt) : desc(viewings.startAt),
      asc(viewings.id),
    )
    .pipe(Effect.orDie)
  if (rows.length === 0) return []
  const misses = yield* db
    .select({ id: viewings.applicantPartyId, total: count() })
    .from(viewings)
    .where(
      and(
        eq(viewings.organisationId, actor.organisationId),
        inArray(viewings.branchId, actor.branchIds),
        inArray(
          viewings.applicantPartyId,
          rows.map((r) => r.v.applicantPartyId),
        ),
        gte(viewings.noShowAt, new Date(at.getTime() - C.noShowHistoryMs)),
      ),
    )
    .groupBy(viewings.applicantPartyId)
    .pipe(Effect.orDie)
  const totals = new Map(misses.map((r) => [r.id, r.total]))
  const owners = yield* db
    .select()
    .from(propertyOwners)
    .where(
      inArray(
        propertyOwners.propertyId,
        rows.map((r) => r.p.id),
      ),
    )
    .pipe(Effect.orDie)
  const candidates = yield* db
    .select({ id: parties.id, displayName: parties.displayName })
    .from(parties)
    .where(
      and(
        eq(parties.organisationId, actor.organisationId),
        inArray(parties.id, [
          ...new Set(rows.flatMap(({ owners: ids, s }) => [...ids, ...s.affectedOccupierPartyIds])),
        ]),
      ),
    )
    .pipe(Effect.orDie)
  return yield* Effect.forEach(rows, ({ v, d, s, p, applicant, f, q, owners: ownerIds }) =>
    Effect.gen(function* () {
      const a = yield* stored(Access, s.access)
      const ownerPartyIds = owners
        .filter(
          (o) =>
            o.propertyId === p.id &&
            ownerIds.includes(o.partyId) &&
            ["owner", v.listingKind === "sale" ? "vendor" : "landlord"].includes(o.role),
        )
        .map((o) => o.partyId)
      return yield* stored(Viewing, {
        ownerPartyIds,
        noticeWaiverPartyIds: s.noticeWaiverPartyIds,
        recipients: candidates.filter(
          (person) =>
            ownerPartyIds.includes(person.id) || s.affectedOccupierPartyIds.includes(person.id),
        ),
        ...v,
        startAt: v.startAt.toISOString(),
        endAt: v.endAt.toISOString(),
        applicantName: applicant.displayName,
        applicantEmail: applicant.email,
        applicantPhone: applicant.phone,
        qualification: q,
        noShowCount: totals.get(v.applicantPartyId) ?? 0,
        address: addressOf(p),
        assignedUserId: d.assignedUserId,
        viewingMode: s.viewingMode,
        siteVisitId: s.viewingMode === "individual" ? null : s.id,
        siteStartAt: d.startAt.toISOString(),
        siteEndAt: d.endAt.toISOString(),
        maxCapacity: s.maxCapacity,
        followUpEnabled: v.followUpDays !== null,
        followUpDueAt: toIsoOrNull(v.followUpDueAt),
        access: a,
        accessBlockedReason: d.accessBlockedReason,
        tenancyId: s.tenancyId,
        affectedOccupierPartyIds: s.affectedOccupierPartyIds,
        occupantNoticeSentAt: toIsoOrNull(s.occupantNoticeSentAt),
        occupantNoticeChannel: s.occupantNoticeChannel,
        occupantAccessRefused: s.occupantAccessRefused,
        occupantAccessMode: s.occupantAccessMode,
        shortNotice:
          a.occupantType === "tenants" &&
          shortNotice(d.startAt, s.occupantNoticeSentAt ?? at, a.occupantNoticeRequiredHours),
        agentConfirmed: s.agentConfirmedAt !== null,
        occupantConfirmed: a.occupantType === "vacant" || s.occupantConfirmedAt !== null,
        applicantConfirmed: v.applicantConfirmedAt !== null,
        rescheduleRequest: s.rescheduleRequest ?? v.rescheduleRequest,
        attendedAt: toIsoOrNull(v.attendedAt),
        noShowAt: toIsoOrNull(v.noShowAt),
        feedback: f?.feedback ?? null,
        sharedWithOwnerAt: toIsoOrNull(f?.sharedWithOwnerAt ?? null),
        ownerViewedAt: toIsoOrNull(f?.ownerViewedAt ?? null),
      })
    }),
  )
})

export const getViewing = Effect.fn("Viewing.get")(function* (
  actor: StaffActor,
  input: typeof ByViewing.Type,
) {
  yield* requireAccess(actor, "read:viewings")
  const [v] = yield* list(actor, input)
  if (!v) return yield* new NotFound({ entity: "viewing", id: input.viewingId })
  return v
})
export const listForListing = Effect.fn("Viewing.listForListing")(function* (
  actor: StaffActor,
  input: typeof ByListing.Type,
) {
  yield* requireAccess(actor, "read:viewings")
  yield* loadMarket(actor.organisationId, input.listingId, actor, false)
  return yield* list(actor, input)
})
export const listDiary = Effect.fn("Viewing.diaryList")(function* (
  actor: StaffActor,
  input: typeof DiaryFilters.Type,
) {
  yield* requireAccess(actor, "read:diary")
  yield* requireAccess(actor, "read:viewings")
  return yield* list(actor, { diary: input })
})
export const listFollowUps = Effect.fn("Viewing.followUps")(function* (
  actor: StaffActor,
  input: typeof FollowUpFilters.Type,
) {
  yield* requireAccess(actor, "read:diary")
  yield* requireAccess(actor, "read:viewings")
  return yield* list(actor, { follow: input })
})
const openEnquiries = (db: Database["Service"], organisationId: string, listingId: string) =>
  db
    .select({ e: viewingEnquiries, displayName: parties.displayName })
    .from(viewingEnquiries)
    .innerJoin(
      parties,
      and(
        eq(parties.id, viewingEnquiries.applicantPartyId),
        eq(parties.organisationId, organisationId),
      ),
    )
    .leftJoin(
      viewings,
      and(eq(viewings.enquiryId, viewingEnquiries.id), eq(viewings.organisationId, organisationId)),
    )
    .where(
      and(
        eq(viewingEnquiries.organisationId, organisationId),
        eq(viewingEnquiries.listingId, listingId),
        isNull(viewings.id),
      ),
    )
    .orderBy(asc(viewingEnquiries.createdAt))
    .pipe(Effect.orDie)
export const listDemand = Effect.fn("Viewing.listDemand")(function* (
  actor: StaffActor,
  input: typeof ByListing.Type,
) {
  yield* requireAccess(actor, "read:viewings")
  const m = yield* loadMarket(actor.organisationId, input.listingId, actor, false)
  const db = yield* Database
  const enquiries = yield* openEnquiries(db, m.organisationId, m.listingId)
  const matches = yield* db
    .select({
      id: propertyMatches.id,
      displayName: parties.displayName,
      applicantPartyId: parties.id,
      requirementId: requirements.id,
    })
    .from(propertyMatches)
    .innerJoin(requirements, eq(propertyMatches.requirementId, requirements.id))
    .innerJoin(parties, eq(requirements.applicantPartyId, parties.id))
    .where(
      and(
        eq(propertyMatches.organisationId, m.organisationId),
        eq(propertyMatches.listingId, m.listingId),
        inArray(propertyMatches.status, ["suggested", "sent"]),
        eq(requirements.branchId, m.branchId),
        eq(requirements.kind, m.kind === "sale" ? "buying" : "renting"),
        eq(requirements.active, true),
        eq(requirements.organisationId, m.organisationId),
        eq(parties.organisationId, m.organisationId),
      ),
    )
    .orderBy(asc(propertyMatches.createdAt))
    .pipe(Effect.orDie)
  const leads = [
    ...enquiries
      .filter(({ e }) => e.branchId === m.branchId)
      .map(({ e, displayName }) => ({ ...e, displayName })),
    ...matches.map((r) => ({ ...r, source: "match", reference: null })),
  ]
  if (!leads.length) return []
  const misses = yield* db
    .select({ id: viewings.applicantPartyId, total: count() })
    .from(viewings)
    .where(
      and(
        eq(viewings.organisationId, m.organisationId),
        inArray(viewings.branchId, actor.branchIds),
        inArray(
          viewings.applicantPartyId,
          leads.map((l) => l.applicantPartyId),
        ),
        gte(viewings.noShowAt, new Date(+m.at - C.noShowHistoryMs)),
      ),
    )
    .groupBy(viewings.applicantPartyId)
    .pipe(Effect.orDie)
  const totals = new Map(misses.map((row) => [row.id, row.total]))
  return yield* Effect.forEach(leads, (lead) =>
    stored(Lead, { ...lead, noShowCount: totals.get(lead.applicantPartyId) ?? 0 }),
  )
})
export const rollup = Effect.fn("Viewing.summary")(function* (
  organisationId: string,
  listingId: string,
) {
  const db = yield* Database
  const rows = yield* db
    .select({ v: viewings, f: viewingFeedback })
    .from(viewings)
    .leftJoin(viewingFeedback, eq(viewingFeedback.viewingId, viewings.id))
    .where(and(eq(viewings.listingId, listingId), eq(viewings.organisationId, organisationId)))
    .pipe(Effect.orDie)
  const [sent] = yield* db
    .select({ total: count() })
    .from(propertyMatches)
    .where(
      and(
        eq(propertyMatches.organisationId, organisationId),
        eq(propertyMatches.listingId, listingId),
        inArray(propertyMatches.status, ["sent", "viewed"]),
      ),
    )
    .pipe(Effect.orDie)
  const signals = yield* Effect.forEach(rows, ({ v, f }) =>
    Effect.gen(function* () {
      const feedback = f ? yield* stored(StaffViewingFeedback, f.feedback) : null
      const ownerReport = f?.ownerReport
        ? yield* stored(OwnerViewingFeedbackReport, f.ownerReport)
        : null
      return { ...v, feedback, ownerReport }
    }),
  )
  const summary = summarize(listingId, signals, sent?.total ?? 0)
  const open = yield* openEnquiries(db, organisationId, listingId)
  return {
    ...summary,
    portalEnquiries: summary.portalEnquiries + open.filter((r) => r.e.source === "portal").length,
  }
})
export const listingSummary = Effect.fn("Viewing.getListingSummary")(function* (
  actor: StaffActor,
  input: typeof ByListing.Type,
) {
  yield* requireAccess(actor, "read:viewings")
  yield* loadMarket(actor.organisationId, input.listingId, actor, false)
  return yield* rollup(actor.organisationId, input.listingId)
})
