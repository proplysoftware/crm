import { sql } from "drizzle-orm"
import {
  boolean,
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
import { properties } from "./appraisal-schema"

const time = (key: string) => timestamp(key, { withTimezone: true })
export const decantCases = pgTable(
  "decant_cases",
  {
    id: text("id").primaryKey(),
    organisationId: text("organisation_id").notNull(),
    branchId: text("branch_id").notNull(),
    propertyId: text("property_id")
      .notNull()
      .references(() => properties.id),
    tenancyId: text("tenancy_id")
      .notNull()
      .references(() => tenancies.id),
    reference: text("reference").notNull(),
    searchText: text("search_text").notNull(),
    active: boolean("active").notNull(),
    marketingHold: boolean("marketing_hold").notNull(),
    version: integer("version").notNull(),
    state: jsonb("state").notNull(),
    nextCheckAt: time("next_check_at"),
    updatedAt: time("updated_at").notNull(),
  },
  (t) => [
    uniqueIndex("decant_one_active_per_tenancy")
      .on(t.organisationId, t.tenancyId)
      .where(sql`${t.active}`),
    uniqueIndex("decant_reference").on(t.organisationId, t.reference),
    index("decant_queue").on(t.organisationId, t.branchId, t.active, t.reference),
    index("decant_watch").on(t.nextCheckAt),
    index("decant_property_holds").on(t.propertyId, t.marketingHold),
  ],
)
const caseId = () =>
  text("case_id")
    .notNull()
    .references(() => decantCases.id)
export const decantChanges = pgTable(
  "decant_changes",
  {
    organisationId: text("organisation_id").notNull(),
    caseId: caseId(),
    version: integer("version").notNull(),
    actor: text("actor").notNull(),
    action: text("action").notNull(),
    body: jsonb("body").notNull(),
    digest: text("digest").notNull(),
    idempotencyKey: text("idempotency_key").notNull(),
    detail: text("detail"),
    createdAt: time("created_at").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.caseId, t.version] }),
    uniqueIndex("decant_request").on(t.organisationId, t.actor, t.idempotencyKey),
  ],
)

export const decantLinks = pgTable(
  "decant_links",
  {
    hash: text("hash").primaryKey(),
    caseId: caseId(),
    version: integer("version").notNull(),
    kind: text("kind").notNull(),
    expiresAt: time("expires_at").notNull(),
    usedAt: time("used_at"),
  },
  (t) => [index("decant_link_case").on(t.caseId, t.kind)],
)
export const decantHandoffs = pgTable(
  "decant_handoffs",
  {
    id: text("id").primaryKey(),
    caseId: caseId(),
    version: integer("version").notNull(),
    topic: text("topic").notNull(),
    payload: jsonb("payload").notNull(),
    attempts: integer("attempts").notNull().default(0),
    nextAttemptAt: time("next_attempt_at").notNull(),
    acknowledgedAt: time("acknowledged_at"),
  },
  (t) => [
    index("decant_handoff_due").on(t.acknowledgedAt, t.nextAttemptAt),
    uniqueIndex("decant_handoff_source").on(t.caseId, t.version, t.topic),
  ],
)
