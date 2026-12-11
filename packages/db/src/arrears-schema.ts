import { tenancies } from "./tenancy-schema"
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
  date,
} from "drizzle-orm/pg-core"
import { branches } from "./appraisal-schema"

const ts = (name: string) => timestamp(name, { withTimezone: true })
const scope = () => ({
  organisationId: text("organisation_id").notNull(),
  branchId: text("branch_id")
    .notNull()
    .references(() => branches.id),
})
const created = () => ts("created_at").notNull().defaultNow()

export const arrearsCases = pgTable(
  "arrears_cases",
  {
    id: text("id").primaryKey(),
    ...scope(),
    tenancyId: text("tenancy_id")
      .notNull()
      .references(() => tenancies.id),
    version: integer("version").notNull().default(0),
    state: jsonb("state").notNull(),
    policy: jsonb("policy").notNull(),
    reviewedAt: ts("reviewed_at"),
    createdAt: created(),
  },
  (t) => [
    uniqueIndex().on(t.organisationId, t.tenancyId),
    index().on(t.organisationId, t.branchId, t.id),
    index().on(t.reviewedAt),
  ],
)

const caseId = () =>
  text("case_id")
    .notNull()
    .references(() => arrearsCases.id, { onDelete: "cascade" })
export const arrearsCycles = pgTable(
  "arrears_cycles",
  {
    id: text("id").primaryKey(),
    caseId: caseId(),
    snapshot: jsonb("snapshot").notNull(),
    createdAt: created(),
  },
  (t) => [index().on(t.caseId)],
)
export const arrearsCommands = pgTable(
  "arrears_commands",
  {
    ...scope(),
    key: text("command_key").notNull(),
    digest: text("digest").notNull(),
    actorId: text("actor_id").notNull(),
    targetId: text("target_id").notNull(),
    createdAt: created(),
  },
  (t) => [primaryKey({ columns: [t.organisationId, t.key] })],
)

export const arrearsBankChecks = pgTable(
  "arrears_bank_checks",
  {
    ...scope(),
    bankAccountId: text("bank_account_id").notNull(),
    day: date("day").notNull(),
    confirmedAt: ts("confirmed_at"),
    actorId: text("actor_id"),
    evidence: text("evidence"),
    aborted: boolean("aborted").notNull().default(false),
  },
  (t) => [primaryKey({ columns: [t.organisationId, t.branchId, t.bankAccountId, t.day] })],
)

export const arrearsBaseRates = pgTable(
  "arrears_base_rates",
  {
    ...scope(),
    effectiveDate: date("effective_date").notNull(),
    verifiedThrough: date("verified_through").notNull(),
    baseRateBps: integer("base_rate_bps").notNull(),
    actorId: text("actor_id").notNull(),
    createdAt: created(),
  },
  (t) => [primaryKey({ columns: [t.organisationId, t.branchId, t.effectiveDate] })],
)

export const arrearsPostings = pgTable(
  "arrears_postings",
  {
    id: text("id").primaryKey(),
    caseId: caseId(),
    cycleId: text("cycle_id").notNull(),
    posting: jsonb("posting").notNull(),
    journalId: text("journal_id").notNull(),
    dedupeKey: text("dedupe_key").notNull().unique(),
    createdAt: created(),
  },
  (t) => [index().on(t.caseId, t.cycleId)],
)

export const arrearsDeliveries = pgTable(
  "arrears_deliveries",
  {
    id: text("id").primaryKey(),
    caseId: caseId(),
    dedupeKey: text("dedupe_key").notNull().unique(),
    partyId: text("party_id").notNull(),
    subject: text("subject").notNull(),
    body: text("body").notNull(),
    channel: text("channel").notNull(),
    status: text("status").notNull().default("pending"),
    purpose: text("purpose").notNull(),
    destination: text("destination"),
    fingerprint: text("fingerprint").notNull(),
    createdAt: created(),
    day: date("day").notNull(),
    deliveredAt: ts("delivered_at"),
    receipt: text("receipt"),
    attempts: integer("attempts").notNull().default(0),
    nextAttemptAt: ts("next_attempt_at").notNull().defaultNow(),
  },
  (t) => [index().on(t.caseId, t.status), index().on(t.status, t.nextAttemptAt)],
)

export const arrearsResidents = pgTable(
  "arrears_residents",
  {
    caseId: caseId(),
    partyId: text("party_id").notNull(),
    userId: text("user_id").notNull(),
    actorId: text("actor_id").notNull(),
    createdAt: created(),
  },
  (t) => [primaryKey({ columns: [t.caseId, t.partyId] }), index().on(t.userId)],
)
