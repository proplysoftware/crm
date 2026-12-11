import {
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

const instant = (name: string) => timestamp(name, { withTimezone: true })
const scope = () => ({
  tenancyId: text("tenancy_id")
    .notNull()
    .references(() => tenancies.id),
  organisationId: text("organisation_id").notNull(),
  branchId: text("branch_id").notNull(),
})

export const tenancyLifecycles = pgTable(
  "tenancy_lifecycles",
  {
    ...scope(),
    state: jsonb("state").notNull(),
    nextActionOn: date("next_action_on", { mode: "string" }),
    updatedAt: instant("updated_at").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.organisationId, t.tenancyId] }),
    index().on(t.nextActionOn, t.tenancyId),
  ],
)

export const tenancyLifecycleEvents = pgTable(
  "tenancy_lifecycle_events",
  {
    ...scope(),
    version: integer("version").notNull(),
    actor: text("actor").notNull(),
    idempotencyKey: text("idempotency_key").notNull(),
    fingerprint: text("fingerprint").notNull(),
    topic: text("topic").notNull(),
    command: jsonb("command").notNull(),
    createdAt: instant("created_at").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.organisationId, t.tenancyId, t.version] }),
    uniqueIndex("wf05_once").on(t.organisationId, t.tenancyId, t.idempotencyKey),
  ],
)

export const depositReviewLinks = pgTable(
  "deposit_review_links",
  {
    ...scope(),
    tokenHash: text("token_hash").primaryKey(),
    partyId: text("party_id").notNull(),
    expiresAt: instant("expires_at").notNull(),
    consumedAt: instant("consumed_at"),
  },
  (t) => [index().on(t.organisationId, t.tenancyId)],
)
