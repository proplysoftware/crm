import { sql } from "drizzle-orm"
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core"
import { listings, parties, properties } from "./appraisal-schema"

const ts = (name: string) => timestamp(name, { withTimezone: true })
const id = () => text("id").primaryKey()
const org = () => text("organisation_id").notNull()
const branch = () => text("branch_id").notNull()
const listing = () =>
  text("listing_id")
    .notNull()
    .references(() => listings.id)
const property = () =>
  text("property_id")
    .notNull()
    .references(() => properties.id)
const applicant = () =>
  text("applicant_party_id")
    .notNull()
    .references(() => parties.id)
const created = () => ts("created_at").notNull().defaultNow()

export const keySets = pgTable(
  "key_sets",
  {
    id: id(),
    organisationId: org(),
    branchId: branch(),
    propertyId: text("property_id").references(() => properties.id),
    blockId: text("block_id"),
    tag: text("tag").notNull(),
    status: text("status").notNull().default("checked_in"),
    lostAt: ts("lost_at"),
    reportedByUserId: text("reported_by_user_id"),
    lastHolderUserId: text("last_holder_user_id"),
    incidentViewingId: text("incident_viewing_id"),
    incidentNotes: text("incident_notes"),
    createdAt: created(),
  },
  (t) => [
    uniqueIndex().on(t.organisationId, t.branchId, t.tag),
    index().on(t.propertyId),
    check("key_target", sql`num_nonnulls(${t.propertyId}, ${t.blockId}) = 1`),
    check("key_status", sql`${t.status} in ('checked_in','checked_out','lost')`),
  ],
)

export const viewingLockboxes = pgTable("viewing_lockboxes", {
  listingId: text("listing_id")
    .primaryKey()
    .references(() => listings.id, { onDelete: "cascade" }),
  organisationId: org(),
  branchId: branch(),
  propertyId: property(),
  sealedCode: text("sealed_code").notNull(),
})

export const viewingDefaults = pgTable("viewing_defaults", {
  listingId: listing().primaryKey(),
  access: jsonb("access").notNull(),
})

export const requirements = pgTable(
  "requirements",
  {
    id: id(),
    organisationId: org(),
    branchId: branch(),
    applicantPartyId: applicant(),
    kind: text("kind").notNull(),
    qualification: jsonb("qualification").notNull(),
    active: boolean("active").notNull().default(true),
    createdAt: created(),
  },
  (t) => [index().on(t.organisationId, t.applicantPartyId, t.kind)],
)

export const viewingEnquiries = pgTable(
  "viewing_enquiries",
  {
    id: id(),
    organisationId: org(),
    branchId: branch(),
    listingId: listing(),
    applicantPartyId: applicant(),
    requirementId: text("requirement_id").references(() => requirements.id),
    source: text("source").notNull(),
    reference: text("reference"),
    createdAt: created(),
  },
  (t) => [
    uniqueIndex().on(t.organisationId, t.source, t.reference),
    index().on(t.listingId, t.createdAt),
    check("viewing_enquiry_source", sql`${t.source} in ('portal','enquiry')`),
  ],
)

export const propertyMatches = pgTable(
  "property_matches",
  {
    id: id(),
    organisationId: org(),
    listingId: listing(),
    requirementId: text("requirement_id")
      .notNull()
      .references(() => requirements.id),
    status: text("status").notNull(),
    createdAt: created(),
  },
  (t) => [uniqueIndex().on(t.listingId, t.requirementId)],
)

export const interestedApplicants = pgTable(
  "interested_applicants",
  {
    listingId: listing(),
    applicantPartyId: applicant(),
    createdAt: created(),
  },
  (t) => [primaryKey({ columns: [t.listingId, t.applicantPartyId] })],
)

export const diaryEvents = pgTable(
  "diary_events",
  {
    id: id(),
    organisationId: org(),
    branchId: branch(),
    propertyId: property(),
    assignedUserId: text("assigned_user_id").notNull(),
    kind: text("kind").notNull(),
    startAt: ts("start_at").notNull(),
    endAt: ts("end_at").notNull(),
    busy: boolean("busy").notNull(),
    status: text("status").notNull(),
    keySetId: text("key_set_id").references(() => keySets.id),
    accessBlockedReason: text("access_blocked_reason"),
  },
  (t) => [
    index().on(t.organisationId, t.assignedUserId, t.startAt),
    index().on(t.propertyId, t.startAt),
    index().on(t.keySetId, t.startAt),
    check("diary_slot", sql`${t.endAt} > ${t.startAt}`),
  ],
)

export const viewingSiteVisits = pgTable(
  "viewing_site_visits",
  {
    id: id().references(() => diaryEvents.id),
    listingId: listing(),
    viewingMode: text("viewing_mode").notNull(),
    maxCapacity: integer("max_capacity"),
    access: jsonb("access").notNull(),
    tenancyId: text("tenancy_id"),
    affectedOccupierPartyIds: text("affected_occupier_party_ids").array().notNull().default([]),
    occupantNoticeSentAt: ts("occupant_notice_sent_at"),
    occupantNoticeChannel: text("occupant_notice_channel"),
    noticeProof: text("notice_proof"),
    noticeWaiverPartyIds: text("notice_waiver_party_ids").array().notNull().default([]),
    occupantConfirmedAt: ts("occupant_confirmed_at"),
    occupantConfirmedBy: text("occupant_confirmed_by"),
    occupantAccessMode: text("occupant_access_mode"),
    occupantAccessRefused: boolean("occupant_access_refused").notNull().default(false),
    agentConfirmedAt: ts("agent_confirmed_at"),
    agentConfirmedBy: text("agent_confirmed_by"),
    rescheduleRequest: text("reschedule_request"),
    createdAt: created(),
  },
  (t) => [index().on(t.listingId), index().on(t.tenancyId)],
)

export const viewings = pgTable(
  "viewings",
  {
    id: id(),
    organisationId: org(),
    branchId: branch(),
    listingId: listing(),
    propertyId: property(),
    listingKind: text("listing_kind").notNull(),
    applicantPartyId: applicant(),
    requirementId: text("requirement_id").references(() => requirements.id),
    matchId: text("match_id").references(() => propertyMatches.id),
    source: text("source").notNull(),
    enquiryId: text("enquiry_id"),
    diaryEventId: text("diary_event_id")
      .notNull()
      .references(() => viewingSiteVisits.id),
    parentViewingId: text("parent_viewing_id"),
    startAt: ts("start_at").notNull(),
    endAt: ts("end_at").notNull(),
    provisional: boolean("provisional").notNull(),
    status: text("status").notNull(),
    listingStatusAtBooking: text("listing_status_at_booking").notNull(),
    guardOverriddenByUserId: text("guard_overridden_by_user_id"),
    guardOverrideReason: text("guard_override_reason"),
    notifyApplicant: boolean("notify_applicant").notNull(),
    notifyPropertyOwner: boolean("notify_property_owner").notNull(),
    applicantConfirmedAt: ts("applicant_confirmed_at"),
    applicantConfirmedBy: text("applicant_confirmed_by"),
    rescheduleRequest: text("reschedule_request"),
    attendedAt: ts("attended_at"),
    noShowAt: ts("no_show_at"),
    recordedByUserId: text("recorded_by_user_id"),
    cancelledAt: ts("cancelled_at"),
    cancelledBy: text("cancelled_by"),
    cancellationReason: text("cancellation_reason"),
    followUpDays: integer("follow_up_days"),
    followUpDueAt: ts("follow_up_due_at"),
    outcome: text("outcome").notNull().default("awaiting_follow_up"),
    convertedOfferId: text("converted_offer_id"),
    conversionFingerprint: text("conversion_fingerprint"),
    version: integer("version").notNull().default(1),
    createdAt: created(),
  },
  (t) => [
    index().on(t.organisationId, t.branchId, t.startAt),
    index().on(t.listingId, t.startAt),
    index().on(t.diaryEventId),
    index().on(t.applicantPartyId, t.noShowAt),
    index().on(t.organisationId, t.branchId, t.followUpDueAt),
    uniqueIndex().on(t.organisationId, t.enquiryId),
    uniqueIndex().on(t.organisationId, t.listingKind, t.convertedOfferId),
    check("viewing_slot", sql`${t.endAt} > ${t.startAt}`),
    check(
      "viewing_outcome",
      sql`${t.outcome} IN ('awaiting_follow_up','not_known','further_viewing','made_offer','not_interested','no_show','requested_more_info','under_consideration','consulting_with_partner','shortlisted','left_message')`,
    ),
    check(
      "viewing_status",
      sql`${t.status} IN ('provisional','awaiting_tenant_notice','awaiting_confirmation','confirmed','attended','no_show','cancelled')`,
    ),
    check(
      "viewing_converted",
      sql`${t.convertedOfferId} IS NULL OR (${t.status}='attended' AND ${t.outcome}='made_offer' AND ${t.conversionFingerprint} IS NOT NULL)`,
    ),
  ],
)

export const viewingFeedback = pgTable("viewing_feedback", {
  viewingId: text("viewing_id")
    .primaryKey()
    .references(() => viewings.id),
  feedback: jsonb("feedback").notNull(),
  ownerReport: jsonb("owner_report"),
  sharedWithOwnerAt: ts("shared_with_owner_at"),
  sharedByUserId: text("shared_by_user_id"),
  ownerViewedAt: ts("owner_viewed_at"),
  createdAt: created(),
})

export const viewingTokens = pgTable(
  "viewing_tokens",
  {
    digest: text("digest").primaryKey(),
    viewingId: text("viewing_id")
      .notNull()
      .references(() => viewings.id),
    diaryEventId: text("diary_event_id")
      .notNull()
      .references(() => diaryEvents.id),
    partyId: text("party_id")
      .notNull()
      .references(() => parties.id),
    role: text("role").notNull(),
    expiresAt: ts("expires_at").notNull(),
    revokedAt: ts("revoked_at"),
    createdAt: created(),
  },
  (t) => [index().on(t.viewingId, t.role), index().on(t.diaryEventId, t.role)],
)

export const keyCheckouts = pgTable(
  "key_checkouts",
  {
    id: id(),
    keySetId: text("key_set_id")
      .notNull()
      .references(() => keySets.id),
    diaryEventId: text("diary_event_id").references(() => diaryEvents.id),
    viewingId: text("viewing_id").references(() => viewings.id),
    holderUserId: text("holder_user_id"),
    workOrderId: text("work_order_id"),
    contractorId: text("contractor_id"),
    decantId: text("decant_id"),
    tenancyId: text("tenancy_id"),
    holderPartyId: text("holder_party_id"),
    expectedReturnAt: ts("expected_return_at").notNull(),
    checkedOutAt: ts("checked_out_at").notNull(),
    closedAt: ts("closed_at"),
    closedByUserId: text("closed_by_user_id"),
    lost: boolean("lost").notNull().default(false),
  },
  (t) => [
    check(
      "custody_source",
      sql`num_nonnulls(${t.viewingId},${t.workOrderId},${t.decantId},${t.tenancyId}) = 1 and (${t.viewingId} is null) = (${t.diaryEventId} is null) and (${t.viewingId} is null) = (${t.holderUserId} is null) and (${t.workOrderId} is null) = (${t.contractorId} is null) and (coalesce(${t.decantId},${t.tenancyId}) is null) = (${t.holderPartyId} is null)`,
    ),
    uniqueIndex()
      .on(t.keySetId)
      .where(sql`${t.closedAt} is null`),
    index().on(t.diaryEventId),
    index().on(t.tenancyId),
  ],
)
