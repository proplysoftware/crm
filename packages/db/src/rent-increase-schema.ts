import { sql } from "drizzle-orm"
import {
  bigint,
  boolean,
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

const ts = (name: string) => timestamp(name, { withTimezone: true })
const createdAt = () => ts("created_at").notNull().defaultNow()
const scope = () => ({
  organisationId: text("organisation_id").notNull(),
  branchId: text("branch_id").notNull(),
  tenancyId: text("tenancy_id").notNull(),
})
export const rentIncreaseSettings = pgTable(
  "rent_increase_settings",
  {
    ...scope(),
    settings: jsonb("settings").notNull(),
    nextReview: date("next_review"),
    updatedBy: text("updated_by").notNull(),
    lifecycleVersion: integer("lifecycle_version").notNull().default(0),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.organisationId, t.tenancyId] }), index().on(t.nextReview)],
)

export const rentIncreaseCases = pgTable(
  "rent_increase_cases",
  {
    id: text("id").primaryKey(),
    ...scope(),
    version: integer("version").notNull(),
    status: text("status").notNull(),
    source: jsonb("source").notNull(),
    state: jsonb("state").notNull(),
    effectiveDate: date("effective_date"),
    currentRentPence: bigint("current_rent_pence", { mode: "bigint" }).notNull(),
    proposedRentPence: bigint("proposed_rent_pence", { mode: "bigint" }),
    createdAt: createdAt(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("rent_increase_one_open")
      .on(t.tenancyId)
      .where(
        sql`${t.status} NOT IN ('LandlordDeclined','WithdrawnByLandlord','Invalidated','EffectiveAndApplied')`,
      ),
    index().on(t.organisationId, t.branchId, t.id),
    index().on(t.tenancyId),
    index().on(t.status, t.effectiveDate),
    check(
      "rent_increase_positive_rent",
      sql`${t.currentRentPence} > 0 AND ${t.proposedRentPence} > 0`,
    ),
    check(
      "rent_increase_consistent_state",
      sql`${t.status} = ${t.state}->>'status' AND ${t.version} > 0`,
    ),
  ],
)
const caseId = () =>
  text("case_id")
    .notNull()
    .references(() => rentIncreaseCases.id)
export const rentIncreaseHistory = pgTable(
  "rent_increase_history",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
    caseId: caseId(),
    event: text("event").notNull(),
    actor: text("actor"),
    note: text("note"),
    payload: jsonb("payload").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.caseId, t.id)],
)

export const rentIncreaseDocuments = pgTable(
  "rent_increase_documents",
  {
    id: text("id").primaryKey(),
    caseId: caseId(),
    kind: text("kind").notNull(),
    hash: text("hash").notNull(),
    base64: text("base64").notNull(),
    voided: boolean("voided").notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.caseId)],
)

export const rentIncreaseLinks = pgTable(
  "rent_increase_links",
  {
    tokenHash: text("token_hash").primaryKey(),
    caseId: caseId(),
    partyId: text("party_id").notNull(),
    audience: text("audience").notNull(),
    expiresAt: ts("expires_at").notNull(),
    respondedAt: ts("responded_at"),
    revokedAt: ts("revoked_at"),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("rent_increase_active_link")
      .on(t.caseId, t.partyId)
      .where(sql`${t.revokedAt} IS NULL`),
  ],
)

export const rentIncreaseCommands = pgTable(
  "rent_increase_commands",
  {
    scope: text("scope").notNull(),
    key: text("key").notNull(),
    digest: text("digest").notNull(),
    result: jsonb("result").notNull(),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.scope, t.key] })],
)

export const rentIncreaseRevisions = pgTable(
  "rent_increase_revisions",
  {
    id: text("id").primaryKey(),
    caseId: caseId(),
    ...scope(),
    version: integer("version").notNull(),
    change: jsonb("change").notNull(),
    effectiveDate: date("effective_date").notNull(),
    reverses: text("reverses").unique(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex().on(t.caseId, t.version), index().on(t.tenancyId, t.effectiveDate)],
)

export const rentIncreaseRequests = pgTable(
  "rent_increase_requests",
  {
    id: text("id").primaryKey(),
    caseId: caseId(),
    version: integer("version").notNull(),
    kind: text("kind").notNull(),
    due: date("due").notNull(),
    payload: jsonb("payload").notNull(),
    attempts: integer("attempts").notNull().default(0),
    retryAt: ts("retry_at"),
    acknowledgedAt: ts("acknowledged_at"),
    cancelledAt: ts("cancelled_at"),
    createdAt: createdAt(),
  },
  (t) => [
    index()
      .on(t.due, t.retryAt)
      .where(sql`${t.acknowledgedAt} IS NULL AND ${t.cancelledAt} IS NULL`),
    index().on(t.caseId),
  ],
)
