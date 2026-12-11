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
import {
  branches,
  instructions,
  listings,
  organisations,
  parties,
  properties,
} from "./appraisal-schema"
import { tenancies } from "./tenancy-schema"

const instant = (name: string) => timestamp(name, { withTimezone: true })
const money = (name: string) => bigint(name, { mode: "bigint" })
const scope = () => ({
  id: text("id").primaryKey(),
  organisationId: text("organisation_id")
    .notNull()
    .references(() => organisations.id),
  branchId: text("branch_id")
    .notNull()
    .references(() => branches.id),
  createdAt: instant("created_at").notNull().defaultNow(),
})
const terms = () => ({
  ...scope(),
  listingId: text("listing_id")
    .notNull()
    .references(() => listings.id),
  instructionId: text("instruction_id")
    .notNull()
    .references(() => instructions.id),
  propertyId: text("property_id")
    .notNull()
    .references(() => properties.id),
  roomId: text("room_id"),
  isHmo: boolean("is_hmo").notNull(),
  tenancyType: text("tenancy_type").notNull(),
  startDate: date("start_date").notNull(),
  termMonths: integer("term_months"),
  rentPence: money("rent_pence").notNull(),
  rentFrequencyUnit: text("rent_frequency_unit").notNull(),
  rentFrequencyCount: integer("rent_frequency_count").notNull(),
  reference: text("reference").notNull(),
  status: text("status").notNull().default("pending"),
  reason: text("reason"),
  version: integer("version").notNull().default(1),
  updatedAt: instant("updated_at")
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
})
export const lettingsOffers = pgTable(
  "lettings_offers",
  {
    ...terms(),
    applicantPartyId: text("applicant_party_id")
      .notNull()
      .references(() => parties.id),
    viewingId: text("viewing_id"),
    pets: boolean("pets").notNull(),
    smokers: boolean("smokers").notNull(),
    conditions: text("conditions"),
  },
  (t) => [
    uniqueIndex("lettings_viewing_once").on(t.organisationId, t.viewingId),
    index("lettings_offers_queue").on(t.organisationId, t.branchId, t.status),
    index("lettings_offers_listing").on(t.listingId),
  ],
)
export const tenancyApplications = pgTable(
  "tenancy_applications",
  {
    ...terms(),
    offerId: text("offer_id")
      .unique()
      .references(() => lettingsOffers.id),
    leadTenantId: text("lead_tenant_id")
      .notNull()
      .references(() => parties.id),
    depositPence: money("deposit_pence").notNull(),
    convertedTenancyId: text("converted_tenancy_id")
      .unique()
      .references(() => tenancies.id),
  },
  (t) => [
    index("tenancy_application_queue").on(t.organisationId, t.branchId, t.status),
    index("tenancy_application_occupancy").on(t.propertyId, t.roomId, t.status),
    check(
      "application_link",
      sql`(${t.status} = 'accepted') = (${t.convertedTenancyId} IS NOT NULL)`,
    ),
  ],
)
export const applicationApplicants = pgTable(
  "tenancy_application_applicants",
  {
    applicationId: text("application_id")
      .notNull()
      .references(() => tenancyApplications.id, { onDelete: "cascade" }),
    partyId: text("party_id")
      .notNull()
      .references(() => parties.id),
    role: text("role").notNull(),
    dateOfBirth: date("date_of_birth"),
  },
  (t) => [
    primaryKey({ columns: [t.applicationId, t.partyId] }),
    uniqueIndex("application_one_lead")
      .on(t.applicationId)
      .where(sql`${t.role} = 'lead_tenant'`),
  ],
)
export const holdingDeposits = pgTable(
  "holding_deposits",
  {
    ...scope(),
    applicationId: text("application_id")
      .notNull()
      .unique()
      .references(() => tenancyApplications.id),
    propertyId: text("property_id")
      .notNull()
      .references(() => properties.id),
    roomId: text("room_id"),
    amountPence: money("amount_pence").notNull(),
    entryId: text("entry_id").notNull().unique(),
    paymentReference: text("payment_reference").notNull(),
    receivedOn: date("received_on").notNull(),
    agreementDeadlineAt: date("agreement_deadline_at").notNull(),
    extensionEvidence: text("extension_evidence"),
    status: text("status").notNull().default("received"),
    ground: text("ground"),
    decisionOn: date("decision_on"),
    noticeDue: date("notice_due"),
    noticeSentAt: instant("notice_sent_at"),
    refundDue: date("refund_due"),
    dispositionEvidence: text("disposition_evidence"),
    disposedAt: instant("disposed_at"),
    settlementId: text("settlement_id"),
  },
  (t) => [
    uniqueIndex("holding_deposit_reservation")
      .on(t.propertyId, sql`coalesce(${t.roomId},'')`)
      .where(sql`${t.disposedAt} IS NULL`),
    check("holding_amount", sql`${t.amountPence}>0`),
  ],
)

export const lettingChecks = pgTable(
  "letting_checks",
  {
    ...scope(),
    subjectId: text("subject_id").notNull(),
    partyId: text("party_id")
      .notNull()
      .references(() => parties.id),
    kind: text("kind").notNull(),
    result: text("result").notNull(),
    evidence: text("evidence").notNull(),
    method: text("method"),
    checkedOn: date("checked_on").notNull(),
    expiresOn: date("expires_on"),
    followUpOn: date("follow_up_on"),
    annualIncomePence: money("annual_income_pence"),
    officerId: text("officer_id").notNull(),
    current: boolean("current").notNull().default(true),
  },
  (t) => [
    uniqueIndex("current_letting_check")
      .on(t.subjectId, t.partyId, t.kind)
      .where(sql`${t.current}`),
  ],
)

export const lettingMoveIns = pgTable("letting_move_ins", {
  tenancyId: text("tenancy_id")
    .primaryKey()
    .references(() => tenancies.id, { onDelete: "cascade" }),
  agreementId: text("agreement_id").unique(),
  deedId: text("deed_id").unique(),
  representativeId: text("representative_id").references(() => parties.id),
  writtenTermsProof: text("written_terms_proof"),
  replacementProof: text("replacement_proof"),
  licenceCapacity: integer("licence_capacity"),
  depositInvoiceId: text("deposit_invoice_id"),
  rentInvoiceId: text("rent_invoice_id"),
  feeInvoiceId: text("fee_invoice_id"),
  depositProof: text("deposit_proof"),
  piProof: text("pi_proof"),
  piRecipients: text("pi_recipients").array(),
  inspection: jsonb("inspection"),
  keysReleasedAt: instant("keys_released_at"),
})

export const lettingRequests = pgTable(
  "letting_requests",
  {
    organisationId: text("organisation_id").notNull(),
    branchId: text("branch_id").notNull(),
    actorId: text("actor_id").notNull(),
    requestId: text("request_id").notNull(),
    digest: text("digest").notNull(),
    entityId: text("entity_id").notNull(),
    entityType: text("entity_type").notNull(),
    createdAt: instant("created_at").notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.organisationId, t.requestId] })],
)

export const lettingReminders = pgTable(
  "letting_reminders",
  {
    ...scope(),
    subjectId: text("subject_id").notNull(),
    kind: text("kind").notNull(),
    title: text("title").notNull(),
    dueOn: date("due_on").notNull(),
    urgent: boolean("urgent").notNull(),
    taskId: text("task_id"),
    closedAt: instant("closed_at"),
  },
  (t) => [
    index("letting_due")
      .on(t.dueOn)
      .where(sql`${t.closedAt} IS NULL AND ${t.taskId} IS NULL`),
    index("letting_reminders_subject").on(t.subjectId, t.kind),
  ],
)
