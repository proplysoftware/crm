import { sql } from "drizzle-orm"
import {
  bigint,
  boolean,
  bytea,
  check,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core"
import { tenancies } from "./tenancy-schema"
import { branches, organisations, properties } from "./appraisal-schema"

const org = () =>
  text("organisation_id")
    .notNull()
    .references(() => organisations.id)
const branch = () =>
  text("branch_id")
    .notNull()
    .references(() => branches.id)
const stamp = (name: string) => timestamp(name, { withTimezone: true })
const created = () => stamp("created_at").notNull().defaultNow()
const day = (name: string) => date(name, { mode: "string" })

export const complianceDefinitions = pgTable(
  "compliance_programme_defs",
  {
    id: text("id").primaryKey(),
    organisationId: org(),
    code: text("code").notNull(),
    settings: jsonb("settings").notNull(),
  },
  (t) => [uniqueIndex().on(t.organisationId, t.code)],
)

export const complianceBlocks = pgTable(
  "compliance_blocks",
  {
    id: text("id").primaryKey(),
    organisationId: org(),
    branchId: branch(),
    label: text("label").notNull(),
    costCode: text("cost_code").notNull(),
  },
  (t) => [uniqueIndex().on(t.branchId, t.label)],
)

export const complianceUnits = pgTable(
  "compliance_block_units",
  {
    propertyId: text("property_id")
      .primaryKey()
      .references(() => properties.id),
    blockId: text("block_id")
      .notNull()
      .references(() => complianceBlocks.id),
  },
  (t) => [index().on(t.blockId)],
)

export const complianceProgrammes = pgTable(
  "compliance_programmes",
  {
    id: text("id").primaryKey(),
    organisationId: org(),
    branchId: branch(),
    programmeDefId: text("programme_def_id")
      .notNull()
      .references(() => complianceDefinitions.id),
    propertyId: text("property_id").references(() => properties.id),
    blockId: text("block_id").references(() => complianceBlocks.id),
    serviceLevel: text("service_level").notNull(),
    walOverridePence: bigint("wal_override_pence", { mode: "number" }),
    preferredContractorId: text("preferred_contractor_id"),
    complianceState: text("compliance_state").notNull().default("missing"),
    alertBand: text("alert_band").notNull().default("none"),
    mostRecentEventId: text("most_recent_event_id").notNull(),
    mostRecentCompliantEventId: text("most_recent_compliant_event_id"),
    currentExpiryDate: day("current_expiry_date"),
    notApplicable: jsonb("not_applicable"),
    hseDefenceStatus: text("hse_defence_status").notNull().default("none"),
    paused: boolean("paused").notNull().default(false),
    lastSweepAt: stamp("last_sweep_at"),
    version: integer("version").notNull().default(1),
    createdAt: created(),
  },
  (t) => [
    check("compliance_target_xor", sql`num_nonnulls(${t.propertyId},${t.blockId}) = 1`),
    check("compliance_nonnegative_wal", sql`${t.walOverridePence} >= 0`),
    uniqueIndex().on(t.propertyId, t.programmeDefId),
    uniqueIndex().on(t.blockId, t.programmeDefId),
    index().on(t.organisationId, t.branchId, t.currentExpiryDate),
    index().on(t.lastSweepAt, t.id),
  ],
)

const programme = () =>
  text("programme_id")
    .notNull()
    .references(() => complianceProgrammes.id)

export const complianceEvents = pgTable(
  "compliance_events",
  {
    id: text("id").primaryKey(),
    programmeId: programme(),
    cycleNumber: integer("cycle_number").notNull(),
    status: text("status").notNull(),
    dueDate: day("due_date").notNull(),
    instructionDate: day("instruction_date").notNull(),
    data: jsonb("data").notNull(),
    createdAt: created(),
  },
  (t) => [
    uniqueIndex().on(t.programmeId, t.cycleNumber),
    uniqueIndex("compliance_one_open_cycle")
      .on(t.programmeId)
      .where(sql`${t.status} NOT IN ('complete', 'cancelled')`),
    check(
      "compliance_event_status",
      sql`${t.status} IN ('pending','instruction_requested','awaiting_approval','in_progress','awaiting_review','remedials_raised','completed_remedials_raised','complete','cancelled')`,
    ),
    check(
      "compliance_instruction_window",
      sql`${t.instructionDate} <= ${t.dueDate} AND ${t.cycleNumber} > 0`,
    ),
    index().on(t.status, t.instructionDate),
  ],
)

const event = () =>
  text("event_id")
    .notNull()
    .references(() => complianceEvents.id)

export const complianceDocuments = pgTable(
  "compliance_documents",
  {
    id: text("id").primaryKey(),
    eventId: event(),
    name: text("name").notNull(),
    mediaType: text("media_type").notNull(),
    digest: text("digest").notNull(),
    contents: bytea("contents").notNull(),
    createdAt: created(),
  },
  (t) => [uniqueIndex().on(t.eventId, t.digest)],
)

export const complianceDeliveries = pgTable(
  "compliance_tenant_service",
  {
    eventId: event(),
    documentId: text("document_id")
      .notNull()
      .references(() => complianceDocuments.id),
    tenancyId: text("tenancy_id")
      .notNull()
      .references(() => tenancies.id),
    partyId: text("party_id").notNull(),
    servedAt: stamp("served_at").notNull(),
    channel: text("channel").notNull(),
    proof: text("proof").notNull(),
    actorId: text("actor_id").notNull(),
  },
  (t) => [primaryKey({ columns: [t.eventId, t.documentId, t.tenancyId, t.partyId] })],
)

export const complianceAttempts = pgTable(
  "compliance_access_attempts",
  {
    eventId: event(),
    attemptNumber: integer("attempt_number").notNull(),
    attemptedAt: stamp("attempted_at").notNull(),
    channel: text("channel").notNull(),
    noticeHoursGiven: integer("notice_hours_given").notNull(),
    outcome: text("outcome").notNull(),
    formalNotice: boolean("formal_notice").notNull(),
    evidenceId: text("evidence_id")
      .notNull()
      .references(() => complianceDocuments.id),
    actorId: text("actor_id").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.eventId, t.attemptNumber] }),
    uniqueIndex().on(t.eventId, t.evidenceId),
    uniqueIndex().on(t.eventId, t.attemptedAt),
  ],
)

export const complianceWorkRequests = pgTable(
  "compliance_work_requests",
  {
    sourceId: text("source_id").primaryKey(),
    eventId: event(),
    organisationId: org(),
    branchId: branch(),
    kind: text("kind").notNull(),
    intake: jsonb("intake").notNull(),
    status: text("status").notNull(),
    issueId: text("issue_id"),
    workOrderId: text("work_order_id"),
    attempts: integer("attempts").notNull().default(0),
    nextAttemptAt: stamp("next_attempt_at").notNull().defaultNow(),
    lastError: text("last_error"),
    completedAt: stamp("completed_at"),
    completionDocumentId: text("completion_document_id"),
    createdAt: created(),
  },
  (t) => [uniqueIndex().on(t.eventId, t.kind), index().on(t.status, t.nextAttemptAt)],
)

export const complianceGrants = pgTable(
  "compliance_grants",
  {
    tokenHash: text("token_hash").primaryKey(),
    eventId: event(),
    purpose: text("purpose").notNull(),
    partyId: text("party_id").notNull(),
    tenancyId: text("tenancy_id").references(() => tenancies.id),
    documentId: text("document_id").references(() => complianceDocuments.id),
    expiresAt: stamp("expires_at").notNull(),
    revokedAt: stamp("revoked_at"),
    createdAt: created(),
  },
  (t) => [index().on(t.eventId, t.purpose)],
)

export const complianceReceipts = pgTable(
  "compliance_receipts",
  {
    organisationId: org(),
    requestId: text("request_id").notNull(),
    actorId: text("actor_id").notNull(),
    digest: text("digest").notNull(),
    programmeId: programme(),
    createdAt: created(),
  },
  (t) => [primaryKey({ columns: [t.organisationId, t.requestId] })],
)
