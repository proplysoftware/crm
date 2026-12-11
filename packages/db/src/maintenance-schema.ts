import { sql } from "drizzle-orm"
import {
  bigint,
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
import { branches, organisations, properties } from "./appraisal-schema"

import { complianceBlocks } from "./compliance-schema"
import { keySets } from "./viewing-schema"
import { tenancies } from "./tenancy-schema"

const id = () => text("id").primaryKey()
const org = () =>
  text("organisation_id")
    .notNull()
    .references(() => organisations.id)
const scope = () => ({
  organisationId: org(),
  branchId: text("branch_id")
    .notNull()
    .references(() => branches.id),
})
const time = (name: string) => timestamp(name, { withTimezone: true })
const created = () => time("created_at").notNull().defaultNow()
const target = () => ({
  propertyId: text("property_id").references(() => properties.id),
  blockId: text("block_id").references(() => complianceBlocks.id),
})
const state = () => jsonb("state").notNull()

export const maintenanceTargets = pgTable(
  "maintenance_targets",
  {
    id: id(),
    ...scope(),
    ...target(),
    label: text("label").notNull(),
    state: state(),
    version: integer("version").notNull().default(1),
  },
  (t) => [
    check("maintenance_target_xor", sql`num_nonnulls(${t.propertyId}, ${t.blockId}) = 1`),
    uniqueIndex().on(t.propertyId),
    uniqueIndex().on(t.blockId),
    index().on(t.organisationId, t.branchId),
  ],
)

export const maintenanceSuppliers = pgTable(
  "maintenance_suppliers",
  {
    id: id(),
    ...scope(),
    state: state(),
    version: integer("version").notNull().default(1),
  },
  (t) => [index().on(t.organisationId, t.branchId)],
)

export const maintenanceRenewals = pgTable(
  "maintenance_renewals",
  {
    id: id(),
    ...scope(),
    contractorId: text("contractor_id")
      .notNull()
      .references(() => maintenanceSuppliers.id),
    kind: text("kind").notNull(),
    credentialHash: text("credential_hash").notNull(),
    tokenHash: text("token_hash").notNull().unique(),
    expiresAt: time("expires_at").notNull(),
    createdAt: created(),
    submittedAt: time("submitted_at"),
    state: jsonb("state"),
    content: text("content"),
    reviewedAt: time("reviewed_at"),
    reviewedBy: text("reviewed_by"),
    decision: text("decision"),
    reason: text("reason"),
  },
  (t) => [
    index().on(t.organisationId, t.branchId, t.reviewedAt),
    uniqueIndex("maintenance_pending_credential")
      .on(t.contractorId, t.kind)
      .where(sql`${t.submittedAt} IS NOT NULL AND ${t.reviewedAt} IS NULL`),
    check(
      "maintenance_renewal_evidence",
      sql`num_nonnulls(${t.submittedAt},${t.state},${t.content}) IN (0, 3)`,
    ),
    check(
      "maintenance_renewal_decision",
      sql`num_nonnulls(${t.reviewedAt},${t.reviewedBy},${t.decision},${t.reason}) IN (0, 4)`,
    ),
  ],
)

export const maintenanceLimits = pgTable(
  "maintenance_limits",
  {
    ...scope(),
    userId: text("user_id").notNull(),
    pence: bigint("pence", { mode: "number" }).notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.organisationId, t.branchId, t.userId] }),
    check("maintenance_nonnegative_limit", sql`${t.pence} >= 0`),
  ],
)

export const maintenanceIssues = pgTable(
  "maintenance_issues",
  {
    id: id(),
    ...scope(),
    ...target(),
    tenancyId: text("tenancy_id").references(() => tenancies.id),
    reference: text("reference").notNull(),
    source: text("source").notNull(),
    sourceId: text("source_id").notNull(),
    requestHash: text("request_hash").notNull(),
    originalOrderId: text("original_order_id"),
    status: text("status").notNull(),
    version: integer("version").notNull(),
    state: state(),
    createdAt: created(),
    updatedAt: time("updated_at").notNull().defaultNow(),
    nextCheckAt: time("next_check_at"),
  },
  (t) => [
    check(
      "maintenance_issue_xor",
      sql`num_nonnulls(${t.propertyId}, ${t.blockId}) = 1 AND (${t.blockId} IS NULL OR ${t.tenancyId} IS NULL)`,
    ),
    uniqueIndex().on(t.organisationId, t.source, t.sourceId),
    uniqueIndex().on(t.organisationId, t.reference),
    index().on(t.organisationId, t.branchId, t.updatedAt),
    index().on(t.propertyId),
    index().on(t.blockId),
    index().on(t.nextCheckAt),
  ],
)

export const maintenanceDrafts = pgTable(
  "maintenance_drafts",
  {
    id: id(),
    ...scope(),
    targetId: text("target_id")
      .notNull()
      .references(() => maintenanceTargets.id),
    targetVersion: integer("target_version").notNull(),
    partyId: text("party_id").notNull(),
    state: state(),
    outcome: text("outcome"),
    createdAt: created(),
  },
  (t) => [index().on(t.createdAt)],
)

export const maintenanceGrants = pgTable(
  "maintenance_grants",
  {
    id: id(),
    ...scope(),
    tokenHash: text("token_hash").notNull().unique(),
    kind: text("kind").notNull(),
    partyId: text("party_id").notNull(),
    subjectId: text("subject_id"),
    issueId: text("issue_id").references(() => maintenanceIssues.id),
    targetId: text("target_id")
      .notNull()
      .references(() => maintenanceTargets.id),
    targetVersion: integer("target_version").notNull(),
    expiresAt: time("expires_at").notNull(),
    revokedAt: time("revoked_at"),
    usedAt: time("used_at"),
    userId: text("user_id"),
    createdAt: created(),
  },
  (t) => [index().on(t.issueId), index().on(t.targetId), index().on(t.userId)],
)

export const maintenanceDocuments = pgTable(
  "maintenance_documents",
  {
    id: id(),
    ...scope(),
    issueId: text("issue_id").references(() => maintenanceIssues.id),
    draftId: text("draft_id").references(() => maintenanceDrafts.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    mediaType: text("media_type").notNull(),
    content: text("content").notNull(),
    sha256: text("sha256").notNull(),
    createdAt: created(),
  },
  (t) => [
    check("maintenance_document_owner", sql`num_nonnulls(${t.issueId},${t.draftId})=1`),
    index().on(t.issueId),
    index().on(t.draftId),
  ],
)

export const maintenanceAppointments = pgTable(
  "maintenance_appointments",
  {
    id: id(),
    ...scope(),
    issueId: text("issue_id")
      .notNull()
      .references(() => maintenanceIssues.id),
    workOrderId: text("work_order_id").notNull(),
    contractorId: text("contractor_id")
      .notNull()
      .references(() => maintenanceSuppliers.id),
    startsAt: time("starts_at").notNull(),
    endsAt: time("ends_at").notNull(),
    status: text("status").notNull(),
    access: text("access").notNull(),
    keySetId: text("key_set_id").references(() => keySets.id),
    custody: text("custody"),
    createdAt: created(),
  },
  (t) => [
    check("maintenance_appointment_window", sql`${t.endsAt} > ${t.startsAt}`),
    index().on(t.organisationId, t.branchId, t.startsAt),
    index().on(t.workOrderId),
  ],
)

export const maintenanceRequests = pgTable(
  "maintenance_requests",
  {
    organisationId: org(),
    actorId: text("actor_id").notNull(),
    key: text("key").notNull(),
    requestHash: text("request_hash").notNull(),
    result: jsonb("result").notNull(),
    createdAt: created(),
  },
  (t) => [primaryKey({ columns: [t.organisationId, t.actorId, t.key] })],
)

export const maintenancePostings = pgTable(
  "maintenance_postings",
  {
    id: id(),
    ...scope(),
    issueId: text("issue_id")
      .notNull()
      .references(() => maintenanceIssues.id),
    workOrderId: text("work_order_id").notNull(),
    tenancyId: text("tenancy_id").references(() => tenancies.id),
    contractorId: text("contractor_id")
      .notNull()
      .references(() => maintenanceSuppliers.id),
    invoiceNumber: text("invoice_number"),
    actorId: text("actor_id").notNull(),
    state: state(),
    tenantPence: bigint("tenant_pence", { mode: "bigint" }).notNull(),
    createdAt: created(),
    postedAt: time("posted_at"),
    accountingId: text("accounting_id"),
    tenantInvoiceId: text("tenant_invoice_id"),
    reversedBy: text("reversed_by"),
  },
  (t) => [
    uniqueIndex().on(t.organisationId, t.contractorId, t.invoiceNumber),
    uniqueIndex("maintenance_active_invoice")
      .on(t.workOrderId)
      .where(sql`${t.invoiceNumber} IS NOT NULL AND ${t.reversedBy} IS NULL`),
    index().on(t.organisationId, t.branchId, t.tenancyId, t.postedAt),
    check("maintenance_posting_ack", sql`(${t.accountingId} IS NULL) = (${t.postedAt} IS NULL)`),
  ],
)
