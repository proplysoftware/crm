import { tenancies } from "./tenancy-schema"
import { sql } from "drizzle-orm"
import {
  bigint,
  boolean,
  check,
  date,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core"
import { branches, properties } from "./appraisal-schema"

const id = () => text("id").primaryKey()
const branch = () =>
  text("branch_id")
    .notNull()
    .references(() => branches.id)
const scope = () => ({ organisationId: text("organisation_id").notNull(), branchId: branch() })
const at = (column: string) => timestamp(column, { withTimezone: true })
const created = () => at("created_at").notNull().defaultNow()
const pence = (column: string) => bigint(column, { mode: "bigint" }).notNull()
const location = () => ({
  propertyId: text("property_id").references(() => properties.id),
  tenancyId: text("tenancy_id").references(() => tenancies.id),
})

export const accountingRequests = pgTable(
  "accounting_requests",
  {
    ...scope(),
    key: text("key").notNull(),
    digest: text("digest").notNull(),
    resultId: text("result_id").notNull(),
    createdAt: created(),
  },
  (t) => [primaryKey({ columns: [t.organisationId, t.branchId, t.key] })],
)

export const bankAccounts = pgTable(
  "bank_accounts",
  {
    id: id(),
    ...scope(),
    accountType: text("account_type").notNull(),
    currencyCode: text("currency_code").notNull().default("GBP"),
    latestFeedAt: at("latest_feed_at"),
    createdAt: created(),
  },
  (t) => [
    uniqueIndex().on(t.branchId, t.accountType),
    check(
      "bank_type",
      sql`${t.accountType} in ('client_account','office_account','deposit_account') and ${t.currencyCode}='GBP'`,
    ),
  ],
)

export const ledgerAccounts = pgTable("ledger_accounts", {
  systemKey: text("system_key").primaryKey(),
  category: text("category").notNull(),
})
export const journalEntries = pgTable(
  "journal_entries",
  {
    id: id(),
    ...scope(),
    ...location(),
    entryNumber: text("entry_number").notNull(),
    entryDate: date("entry_date").notNull(),
    sourceType: text("source_type").notNull(),
    sourceId: text("source_id").notNull(),
    description: text("description").notNull(),
    postedByUserId: text("posted_by_user_id"),
    postedAt: at("posted_at").notNull().defaultNow(),
    reversesEntryId: text("reverses_entry_id").unique(),
    currencyCode: text("currency_code").notNull().default("GBP"),
  },
  (t) => [
    uniqueIndex().on(t.organisationId, t.entryNumber),
    index().on(t.branchId, t.tenancyId),
    index().on(t.branchId, t.propertyId),
    index().on(t.sourceType, t.sourceId),
  ],
)

export const journalLines = pgTable(
  "journal_lines",
  {
    id: id(),
    journalEntryId: text("journal_entry_id")
      .notNull()
      .references(() => journalEntries.id),
    account: text("account")
      .notNull()
      .references(() => ledgerAccounts.systemKey),
    partyId: text("party_id"),
    bankAccountId: text("bank_account_id").references(() => bankAccounts.id),
    tag: text("tag"),
    debitPence: pence("debit_pence"),
    creditPence: pence("credit_pence"),
  },
  (t) => [
    index().on(t.journalEntryId),
    index().on(t.bankAccountId),
    check(
      "journal_line_side",
      sql`(${t.debitPence}>0 and ${t.creditPence}=0) or (${t.creditPence}>0 and ${t.debitPence}=0)`,
    ),
    check("journal_bank", sql`(${t.account}='client_bank') = (${t.bankAccountId} is not null)`),
  ],
)

export const billingAccounts = pgTable(
  "billing_accounts",
  {
    tenancyId: text("tenancy_id")
      .primaryKey()
      .references(() => tenancies.id),
    ...scope(),
    feeBps: integer("fee_bps").notNull().default(0),
    vatRegistered: boolean("vat_registered").notNull().default(false),
    autoBill: boolean("auto_bill").notNull().default(false),
    createdAt: created(),
  },
  (t) => [index().on(t.branchId), check("billing_terms", sql` ${t.feeBps} between 0 and 10000`)],
)

export const lettingInvoices = pgTable(
  "letting_invoices",
  {
    id: id(),
    ...scope(),
    ...location(),
    invoiceNumber: text("invoice_number").notNull(),
    kind: text("kind").notNull(),
    partyId: text("party_id"),
    contractorId: text("contractor_id"),
    linkedId: text("linked_id"),
    pairedDemandId: text("paired_demand_id"),
    supplierReference: text("supplier_reference"),
    description: text("description").notNull(),
    issueDate: date("issue_date").notNull(),
    periodStartDate: date("period_start_date"),
    periodEndDate: date("period_end_date"),
    dueDate: date("due_date").notNull(),
    status: text("status").notNull().default("unpaid"),
    totalPence: pence("total_pence"),
    vatPence: pence("vat_pence"),
    balancePence: pence("balance_pence"),
    excludeFromArrears: boolean("exclude_from_arrears").notNull().default(false),
    showInArrearsAfterDays: integer("show_in_arrears_after_days").notNull().default(0),
    journalEntryId: text("journal_entry_id")
      .notNull()
      .references(() => journalEntries.id),
    protectedAt: at("protected_at"),
    tdpReference: text("tdp_reference"),
    tdpScheme: text("tdp_scheme"),
    insured: boolean("insured"),
    informationServedAt: at("information_served_at"),
    createdAt: created(),
  },
  (t) => [
    uniqueIndex().on(t.organisationId, t.invoiceNumber),
    index().on(t.branchId, t.tenancyId, t.status, t.dueDate),
    uniqueIndex("one_period_demand")
      .on(t.tenancyId, t.periodStartDate)
      .where(sql`${t.kind}='rent_demand' and ${t.status}<>'cancelled'`),
    uniqueIndex().on(t.branchId, t.contractorId, t.supplierReference),
    check(
      "invoice_amount",
      sql`${t.totalPence}>0 and ${t.balancePence} between 0 and ${t.totalPence} and ${t.vatPence} between 0 and ${t.totalPence}`,
    ),
  ],
)

export const bankReconciliations = pgTable(
  "bank_reconciliations",
  {
    id: id(),
    ...scope(),
    bankAccountId: text("bank_account_id")
      .notNull()
      .references(() => bankAccounts.id),
    statementDate: date("statement_date").notNull(),
    openingPence: pence("opening_pence"),
    closingPence: pence("closing_pence"),
    paymentCount: integer("payment_count").notNull(),
    reconciledAt: at("reconciled_at").notNull(),
    reconciledBy: text("reconciled_by").notNull(),
  },
  (t) => [uniqueIndex().on(t.bankAccountId, t.statementDate)],
)

export const bankPayments = pgTable(
  "bank_payments",
  {
    id: id(),
    ...scope(),
    ...location(),
    bankAccountId: text("bank_account_id")
      .notNull()
      .references(() => bankAccounts.id),
    direction: text("direction").notNull(),
    kind: text("kind").notNull(),
    amountPence: pence("amount_pence"),
    unallocatedPence: pence("unallocated_pence").default(0n),
    reference: text("reference").notNull(),
    paymentDate: date("payment_date").notNull(),
    journalEntryId: text("journal_entry_id")
      .notNull()
      .references(() => journalEntries.id),
    originalReceiptId: text("original_receipt_id").unique(),
    reconciliationId: text("reconciliation_id").references(() => bankReconciliations.id),
    reconciledAt: at("reconciled_at"),
    createdAt: created(),
  },
  (t) => [
    index().on(t.journalEntryId),
    index().on(t.branchId, t.tenancyId),
    index().on(t.bankAccountId, t.reconciliationId),
    check(
      "payment_amount",
      sql`${t.amountPence}>0 and ${t.unallocatedPence} between 0 and ${t.amountPence} and ${t.direction} in ('in','out')`,
    ),
  ],
)

export const paymentAllocations = pgTable(
  "payment_allocations",
  {
    id: id(),
    bankPaymentId: text("bank_payment_id")
      .notNull()
      .references(() => bankPayments.id),
    invoiceId: text("invoice_id")
      .notNull()
      .references(() => lettingInvoices.id),
    amountPence: pence("amount_pence"),
    journalEntryId: text("journal_entry_id")
      .notNull()
      .references(() => journalEntries.id),
    allocatedAt: at("allocated_at").notNull().defaultNow(),
  },
  (t) => [
    index().on(t.bankPaymentId),
    index().on(t.invoiceId),
    check("allocation_positive", sql`${t.amountPence}>0`),
  ],
)

export const statementItems = pgTable(
  "accounting_statement_items",
  {
    id: id(),
    ...scope(),
    ...location(),
    kind: text("kind").notNull(),
    amountPence: pence("amount_pence"),
    vatPence: pence("vat_pence"),
    invoiceId: text("invoice_id").references(() => lettingInvoices.id),
    statementId: text("statement_id"),
    date: date("date").notNull(),
    createdAt: created(),
  },
  (t) => [index().on(t.branchId, t.propertyId, t.statementId)],
)

export const accountingAdjustments = pgTable(
  "accounting_adjustments",
  {
    id: id(),
    ...scope(),
    ...location(),
    invoiceId: text("invoice_id").references(() => lettingInvoices.id),
    kind: text("kind").notNull(),
    sourceId: text("source_id").notNull(),
    amountPence: pence("amount_pence"),
    journalEntryId: text("journal_entry_id").references(() => journalEntries.id),
    createdAt: created(),
  },
  (t) => [index().on(t.branchId, t.sourceId), index().on(t.invoiceId)],
)

export const accountingPolicies = pgTable("accounting_policies", {
  branchId: branch().primaryKey(),
  region: text("region").notNull().default("england_wales"),
  stageFromReceipt: boolean("stage_from_receipt").notNull().default(false),
  managerLimitPence: pence("manager_limit_pence").default(0n),
})

export const documents = pgTable(
  "documents",
  {
    id: id(),
    ...scope(),
    title: text("title").notNull(),
    storageKey: text("storage_key").notNull(),
    sha256: text("sha256").notNull(),
    category: text("category").notNull(),
    linkedEntityId: text("linked_entity_id").notNull(),
    createdBy: text("created_by").notNull(),
    createdAt: created(),
  },
  (t) => [index().on(t.branchId, t.linkedEntityId)],
)

export const esignEnvelopes = pgTable(
  "esign_envelopes",
  {
    id: id(),
    ...scope(),
    documentId: text("document_id")
      .notNull()
      .unique()
      .references(() => documents.id),
    routingMode: text("routing_mode").notNull(),
    status: text("status").notNull().default("created"),
    createdAt: created(),
    sentAt: at("sent_at"),
    expiresAt: at("expires_at"),
    completedAt: at("completed_at"),
    reason: text("reason"),
    signedKey: text("signed_key"),
    auditKey: text("audit_key"),
    postSignSha256: text("post_sign_sha256"),
    auditSha256: text("audit_sha256"),
    lastAttemptAt: at("last_attempt_at"),
    failure: text("failure"),
    triggeredAt: at("triggered_at"),
  },
  (t) => [index().on(t.branchId, t.status), index().on(t.status, t.expiresAt)],
)

export const esignSigners = pgTable(
  "esign_signers",
  {
    id: id(),
    envelopeId: text("envelope_id")
      .notNull()
      .references(() => esignEnvelopes.id),
    name: text("name").notNull(),
    email: text("email").notNull(),
    role: text("role").notNull(),
    signOrder: integer("sign_order").notNull(),
    status: text("status").notNull().default("pending"),
    tokenHash: text("token_hash").unique(),
    copyHash: text("copy_hash").unique(),
    copyExpiresAt: at("copy_expires_at"),
    notifiedAt: at("notified_at"),
    viewedAt: at("viewed_at"),
    viewedIp: text("viewed_ip"),
    viewedAgent: text("viewed_agent"),
    signedAt: at("signed_at"),
    signedIp: text("signed_ip"),
    signedAgent: text("signed_agent"),
    consentVersion: text("consent_version"),
    signatureKey: text("signature_key"),
    signatureHash: text("signature_hash"),
    preSignSha256: text("pre_sign_sha256"),
  },
  (t) => [index().on(t.envelopeId)],
)

export const complaints = pgTable(
  "complaints",
  {
    id: id(),
    ...scope(),
    reference: text("reference").notNull(),
    parentComplaintId: text("parent_complaint_id"),
    linkedEntityId: text("linked_entity_id"),
    contact: text("contact").notNull(),
    category: text("category").notNull(),
    summary: text("summary").notNull(),
    channel: text("channel").notNull(),
    receivedAt: at("received_at").notNull(),
    createdAt: created(),
    status: text("status").notNull().default("logged"),
    region: text("region").notNull(),
    fromReceipt: boolean("from_receipt").notNull(),
    ackDue: date("ack_due").notNull(),
    stageDue: date("stage_due").notNull(),
    finalDue: date("final_due").notNull(),
    referralDue: date("referral_due"),
    investigatorUserId: text("investigator_user_id"),
    reviewerUserId: text("reviewer_user_id"),
    acknowledgedAt: at("acknowledged_at"),
    finalViewpointAt: at("final_viewpoint_at"),
    scheme: text("scheme"),
    caseId: text("case_id"),
    closedAt: at("closed_at"),
  },
  (t) => [
    uniqueIndex().on(t.organisationId, t.reference),
    index().on(t.branchId, t.status),
    index().on(t.linkedEntityId),
  ],
)

export const complaintEvents = pgTable(
  "complaint_events",
  {
    id: id(),
    complaintId: text("complaint_id")
      .notNull()
      .references(() => complaints.id),
    action: text("action").notNull(),
    actorId: text("actor_id"),
    detail: text("detail").notNull(),
    documentId: text("document_id").references(() => documents.id),
    amountPence: pence("amount_pence").default(0n),
    journalEntryId: text("journal_entry_id").references(() => journalEntries.id),
    alertKey: text("alert_key").unique(),
    createdAt: created(),
  },
  (t) => [index().on(t.complaintId, t.createdAt)],
)

export const workflowRequests = pgTable(
  "accounting_workflow_requests",
  {
    id: id(),
    ...scope(),
    kind: text("kind").notNull(),
    linkedEntityId: text("linked_entity_id").notNull(),
    sourceId: text("source_id").notNull(),
    createdAt: created(),
    acknowledgedAt: at("acknowledged_at"),
    resultId: text("result_id"),
  },
  (t) => [uniqueIndex().on(t.kind, t.sourceId), index().on(t.acknowledgedAt)],
)

export const rentAbatements = pgTable(
  "accounting_rent_abatements",
  {
    ...scope(),
    tenancyId: text("tenancy_id")
      .notNull()
      .references(() => tenancies.id),
    decantId: text("decant_id").notNull(),
    startDate: date("start_date").notNull(),
    endDate: date("end_date"),
    percentBps: integer("percent_bps").notNull(),
    permanent: boolean("permanent").notNull().default(false),
  },
  (t) => [
    primaryKey({ columns: [t.organisationId, t.branchId, t.decantId] }),
    index().on(t.tenancyId),
    check(
      "abatement_window",
      sql`${t.percentBps} between 1 and 10000 and (${t.endDate} is null or ${t.endDate} >= ${t.startDate})`,
    ),
  ],
)

export const invoiceLinks = pgTable(
  "accounting_invoice_links",
  {
    id: id(),
    ...scope(),
    invoiceId: text("invoice_id")
      .notNull()
      .references(() => lettingInvoices.id),
    tokenHash: text("token_hash").notNull().unique(),
    storageKey: text("storage_key").notNull(),
    sha256: text("sha256").notNull(),
    createdAt: created(),
    expiresAt: at("expires_at").notNull(),
    revokedAt: at("revoked_at"),
  },
  (t) => [index().on(t.invoiceId)],
)
export const demandPricing = pgTable(
  "accounting_demand_pricing",
  {
    invoiceId: text("invoice_id")
      .primaryKey()
      .references(() => lettingInvoices.id),
    revisionId: text("revision_id").notNull(),
    effectivePence: pence("effective_pence"),
    feePence: pence("fee_pence"),
    vatPence: pence("vat_pence"),
  },
  (t) => [
    check(
      "demand_pricing_nonnegative",
      sql`${t.effectivePence}>=0 and ${t.feePence}>=0 and ${t.vatPence}>=0`,
    ),
  ],
)

export const privacyActions = pgTable(
  "accounting_privacy_actions",
  {
    id: id(),
    ...scope(),
    partyId: text("party_id").notNull(),
    userId: text("user_id").notNull(),
    basis: text("basis").notNull(),
    keys: text("keys").array().notNull(),
    createdAt: created(),
    attemptedAt: at("attempted_at"),
    completedAt: at("completed_at"),
  },
  (t) => [uniqueIndex().on(t.organisationId, t.partyId), index().on(t.completedAt, t.attemptedAt)],
)
