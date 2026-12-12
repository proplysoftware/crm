import { sql } from "drizzle-orm"
import {
  pgTable,
  text,
  integer,
  boolean,
  date,
  timestamp,
  jsonb,
  bigint,
  check,
  index,
  primaryKey,
  uniqueIndex,
} from "drizzle-orm/pg-core"
import type {
  BankStatus,
  Cadence,
  HoldReason,
  OwnerTerms,
  Region,
  RunRail,
  RunStatus,
  StatementStatus,
} from "@proply/contracts/payouts"
import type { LettingsServiceLevel } from "@proply/contracts/appraisal"
import { branches, organisations, properties, instructions } from "./appraisal-schema"
const scope = () => ({
  organisationId: text("organisation_id")
    .notNull()
    .references(() => organisations.id),
  branchId: text("branch_id")
    .notNull()
    .references(() => branches.id),
})
const property = () =>
  text("property_id")
    .notNull()
    .references(() => properties.id)
const id = () => text("id").primaryKey()
const ts = (column: string) => timestamp(column, { withTimezone: true })
const created = () => ts("created_at").notNull().defaultNow()
const money = (column: string) => bigint(column, { mode: "bigint" }).notNull().default(0n)

export const payoutCommands = pgTable(
  "payout_commands",
  {
    ...scope(),
    key: text("key").notNull(),
    actorId: text("actor_id").notNull(),
    digest: text("digest").notNull(),
    result: jsonb("result").notNull(),
    createdAt: created(),
  },
  (t) => [primaryKey({ columns: [t.organisationId, t.branchId, t.key] }), index().on(t.createdAt)],
)

export const payoutLimits = pgTable(
  "payout_limits",
  {
    ...scope(),
    userId: text("user_id").notNull(),
    limit: money("limit_pence"),
  },
  (t) => [
    primaryKey({ columns: [t.branchId, t.userId] }),
    check("payout_limit_positive", sql`${t.limit}>=0`),
  ],
)

export const payoutSchedules = pgTable(
  "payout_schedules",
  {
    ...scope(),
    propertyId: property().primaryKey(),
    instructionId: text("instruction_id")
      .notNull()
      .references(() => instructions.id),
    service: text("service").$type<LettingsServiceLevel>().notNull(),
    cadence: text("cadence").$type<Cadence>().notNull(),
    region: text("region").$type<Region>().notNull(),
    firstDue: date("first_due").notNull(),
    due: date("due"),
    lastCutoff: date("last_cutoff"),
    emitZero: boolean("emit_zero").notNull(),
    minimumBalance: money("minimum_balance_pence"),
    threshold: money("threshold_pence"),
    retention: money("retention_pence"),
    createdBy: text("created_by").notNull(),
    createdAt: created(),
  },
  (t) => [
    index().on(t.organisationId, t.branchId, t.due),
    check(
      "payout_terms_valid",
      sql`${t.minimumBalance}>=0 AND ${t.threshold}>0 AND ${t.retention}>=0`,
    ),
  ],
)

export const payoutOwners = pgTable(
  "payout_owners",
  {
    ...scope(),
    propertyId: property().references(() => payoutSchedules.propertyId),
    partyId: text("party_id").notNull(),
    shareBps: integer("share_bps").notNull(),
    tax: text("tax").$type<OwnerTerms["tax"]>().notNull(),
    exemption: text("exemption"),
    exemptFrom: date("exempt_from"),
    heldFloat: money("held_float_pence"),
    heldRetention: money("held_retention_pence"),
    carry: money("carry_pence"),
    loss: money("loss_pence"),
  },
  (t) => [
    primaryKey({ columns: [t.propertyId, t.partyId] }),
    index().on(t.branchId, t.partyId),
    check(
      "payout_owner_share_valid",
      sql`${t.shareBps} BETWEEN 1 AND 10000 AND ${t.heldFloat}>=0 AND ${t.heldRetention}>=0 AND ${t.loss}>=0`,
    ),
  ],
)

export const payoutPayees = pgTable(
  "payout_payees",
  {
    ...scope(),
    partyId: text("party_id").notNull(),
    name: text("name").notNull(),
    email: text("email"),
    phone: text("phone"),
    portalUser: text("portal_user"),
    bankId: text("bank_id"),
  },
  (t) => [primaryKey({ columns: [t.branchId, t.partyId] }), index().on(t.portalUser)],
)

export const payoutBanks = pgTable(
  "payout_banks",
  {
    ...scope(),
    id: id(),
    partyId: text("party_id").notNull(),
    sealed: text("sealed").notNull(),
    lastFour: text("last_four").notNull(),
    status: text("status").$type<BankStatus>().notNull(),
    maker: text("maker").notNull(),
    checker: text("checker"),
    verifiedAt: ts("verified_at"),
    cooldownUntil: ts("cooldown_until").notNull(),
    proof: text("proof"),
    returnCode: text("return_code"),
    createdAt: created(),
  },
  (t) => [
    index().on(t.branchId, t.partyId),
    check(
      "payout_bank_dual_control",
      sql`${t.status}<>'verified' OR (${t.checker} IS NOT NULL AND ${t.checker}<>${t.maker} AND ${t.verifiedAt} IS NOT NULL AND ${t.proof} IS NOT NULL)`,
    ),
  ],
)

export const payoutDeductions = pgTable(
  "payout_deductions",
  {
    ...scope(),
    propertyId: property(),
    itemId: text("item_id").notNull(),
    fingerprint: text("fingerprint").notNull(),
    decision: text("decision").notNull(),
    allowable: boolean("allowable").notNull(),
    evidence: text("evidence").notNull(),
    reviewer: text("reviewer").notNull(),
  },
  (t) => [primaryKey({ columns: [t.propertyId, t.itemId] })],
)

export const payoutCycles = pgTable(
  "payout_cycles",
  {
    ...scope(),
    id: id(),
    propertyId: property(),
    cutoff: date("cutoff").notNull(),
    final: boolean("final").notNull(),
    sources: jsonb("sources").notNull(),
    lockedAt: ts("locked_at"),
    closedAt: ts("closed_at"),
    createdAt: created(),
  },
  (t) => [
    uniqueIndex("payout_open_cycle")
      .on(t.propertyId)
      .where(sql`${t.closedAt} IS NULL`),
    index().on(t.branchId, t.cutoff),
  ],
)

export const payoutRuns = pgTable(
  "payout_runs",
  {
    ...scope(),
    id: id(),
    rail: text("rail").$type<typeof RunRail.Type>().notNull(),
    status: text("status").$type<typeof RunStatus.Type>().notNull(),
    total: money("total_pence"),
    senior: boolean("senior").notNull(),
    maker: text("maker").notNull(),
    checker: text("checker"),
    approvedAt: ts("approved_at"),
    sha256: text("sha256"),
    submittedAt: ts("submitted_at"),
    confirmedAt: ts("confirmed_at"),
    bankReference: text("bank_reference"),
    cancelReason: text("cancel_reason"),
    createdAt: created(),
  },
  (t) => [
    index().on(t.branchId, t.createdAt),
    uniqueIndex().on(t.organisationId, t.bankReference),
    check(
      "payout_dual_control",
      sql`${t.total}>0 AND (${t.status} NOT IN ('exported','completed') OR (${t.checker} IS NOT NULL AND ${t.checker}<>${t.maker} AND ${t.sha256} IS NOT NULL))`,
    ),
  ],
)

export const payoutStatements = pgTable(
  "payout_statements",
  {
    ...scope(),
    id: id(),
    propertyId: property(),
    cycleId: text("cycle_id")
      .notNull()
      .references(() => payoutCycles.id),
    ownerId: text("owner_id").notNull(),
    number: text("number"),
    cutoff: date("cutoff").notNull(),
    status: text("status").$type<typeof StatementStatus.Type>().notNull(),
    snapshot: jsonb("snapshot").notNull(),
    revision: text("revision").notNull(),
    hold: text("hold").$type<HoldReason>(),
    payout: money("payout_pence"),
    topUp: bigint("top_up_pence", { mode: "bigint" }),
    carryProof: text("carry_proof"),
    taxEntryId: text("tax_entry_id"),
    sha256: text("sha256"),
    finalizedAt: ts("finalized_at"),
    runId: text("run_id").references(() => payoutRuns.id),
    sweepId: text("sweep_id").references(() => payoutRuns.id),
    paymentId: text("payment_id"),
    settledAt: ts("settled_at"),
    createdAt: created(),
  },
  (t) => [
    uniqueIndex().on(t.organisationId, t.number),
    uniqueIndex().on(t.cycleId, t.ownerId),
    index().on(t.branchId, t.ownerId),
    index().on(t.propertyId, t.status),
    check(
      "payout_statement_locked",
      sql`(${t.status} IN ('draft','held','deleted') AND ${t.number} IS NULL AND ${t.finalizedAt} IS NULL) OR (${t.status} IN ('finalized','settled_zero','paid','returned') AND ${t.number} IS NOT NULL AND ${t.finalizedAt} IS NOT NULL AND ${t.sha256} IS NOT NULL AND ${t.hold} IS NULL AND ${t.payout}>=0)`,
    ),
  ],
)

export const payoutItems = pgTable(
  "payout_items",
  {
    ...scope(),
    id: id(),
    propertyId: property(),
    runId: text("run_id")
      .notNull()
      .references(() => payoutRuns.id),
    statementId: text("statement_id")
      .notNull()
      .references(() => payoutStatements.id),
    kind: text("kind").$type<"landlord" | "contractor" | "fee">().notNull(),
    sourceId: text("source_id").notNull(),
    partyId: text("party_id"),
    bankId: text("bank_id").references(() => payoutBanks.id),
    amount: money("amount_pence"),
    reference: text("reference").notNull(),
    name: text("name").notNull(),
    replacementFor: text("replacement_for"),
    entryId: text("entry_id"),
    releasedAt: ts("released_at"),
  },
  (t) => [
    index().on(t.runId),
    uniqueIndex("payout_item_claim")
      .on(t.organisationId, t.kind, t.sourceId)
      .where(sql`${t.releasedAt} IS NULL`),
    uniqueIndex().on(t.organisationId, t.entryId),
    check("payout_item_positive", sql`${t.amount}>0`),
  ],
)

export const payoutReturns = pgTable(
  "payout_returns",
  {
    ...scope(),
    id: id(),
    itemId: text("item_id")
      .notNull()
      .unique()
      .references(() => payoutItems.id),
    entryId: text("entry_id").notNull(),
    restoreEntryId: text("restore_entry_id").notNull(),
    code: text("code").notNull(),
    reference: text("reference").notNull(),
    date: date("date").notNull(),
    createdAt: created(),
  },
  (t) => [uniqueIndex().on(t.organisationId, t.reference)],
)

export const payoutFiles = pgTable(
  "payout_files",
  {
    ...scope(),
    id: text("id").notNull(),
    kind: text("kind").$type<"statement" | "top_up" | "export" | "nrl6">().notNull(),
    name: text("name").notNull(),
    data: text("data").notNull(),
    sha256: text("sha256").notNull(),
    archivedAt: ts("archived_at"),
    createdAt: created(),
  },
  (t) => [primaryKey({ columns: [t.id, t.kind] }), index().on(t.archivedAt, t.createdAt)],
)
