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
import {
  branches,
  instructions,
  listings,
  organisations,
  parties,
  properties,
} from "./appraisal-schema"

const instant = (name: string) => timestamp(name, { withTimezone: true })
const money = (name: string) => bigint(name, { mode: "bigint" })
const party = (name: string) =>
  text(name)
    .notNull()
    .references(() => parties.id)

export const tenancies = pgTable(
  "tenancies",
  {
    id: text("id").primaryKey(),
    organisationId: text("organisation_id")
      .notNull()
      .references(() => organisations.id),
    branchId: text("branch_id")
      .notNull()
      .references(() => branches.id),
    propertyId: text("property_id")
      .notNull()
      .references(() => properties.id),
    instructionId: text("instruction_id")
      .notNull()
      .references(() => instructions.id),
    listingId: text("listing_id")
      .notNull()
      .references(() => listings.id),
    applicationId: text("application_id").unique(),
    roomId: text("room_id"),
    landlordPartyId: party("landlord_party_id"),
    leadTenantId: party("lead_tenant_id"),
    reference: text("reference").notNull(),
    status: text("status").notNull().default("open"),
    jurisdiction: text("jurisdiction").notNull().default("england"),
    tenancyType: text("tenancy_type").notNull(),
    isHmo: boolean("is_hmo").notNull().default(false),
    serviceLevel: text("service_level").notNull(),
    managementAuthority: text("management_authority").notNull().default("landlord_self_managed"),
    startDate: date("start_date").notNull(),
    originalTermStartDate: date("original_term_start_date").notNull(),
    termMonths: integer("term_months"),
    endDate: date("end_date"),
    lastRentIncreaseEffectiveDate: date("last_rent_increase_effective_date"),
    noticeServedDate: date("notice_served_date"),
    vacateDate: date("vacate_date"),
    breakClauseDate: date("break_clause_date"),
    renewalReminderDate: date("renewal_reminder_date"),
    nextInspectionDate: date("next_inspection_date"),
    rentPence: money("rent_pence").notNull(),
    rentFrequencyCount: integer("rent_frequency_count").notNull().default(1),
    rentFrequencyUnit: text("rent_frequency_unit").notNull(),
    firstRentDueDate: date("first_rent_due_date").notNull(),
    nextRentDueDate: date("next_rent_due_date"),
    tenantBankReference: text("tenant_bank_reference"),
    initialFeePence: money("initial_fee_pence").notNull().default(0n),
    managementFeeType: text("management_fee_type"),
    managementFeeValue: money("management_fee_value"),
    vatType: text("vat_type").notNull().default("exc_vat"),
    landlordStatementFrequency: text("landlord_statement_frequency").notNull().default("monthly"),
    nextStatementDueDate: date("next_statement_due_date"),
    nextPayLandlordDueDate: date("next_pay_landlord_due_date"),
    lettingMinimumBalancePence: money("letting_minimum_balance_pence").notNull().default(0n),
    landlordWalPence: money("landlord_wal_pence"),
    depositPence: money("deposit_pence").notNull(),
    depositHeldBy: text("deposit_held_by").notNull(),
    depositPayerPartyId: text("deposit_payer_party_id").references(() => parties.id),
    depositReceivedAt: instant("deposit_received_at"),
    depositProtectedAt: instant("deposit_protected_at"),
    prescribedInfoServedAt: instant("prescribed_info_served_at"),
    tdpScheme: text("tdp_scheme").notNull().default("none"),
    tdpReference: text("tdp_reference"),
    tdpDeadlineAt: date("tdp_deadline_at"),
    tdpStatutoryBreach: boolean("tdp_statutory_breach").notNull().default(false),
    section21Blocked: boolean("section21_blocked").notNull().default(false),
    activatedAt: instant("activated_at"),
    terminatedAt: instant("terminated_at"),
    cancelledAt: instant("cancelled_at"),
    archivedAt: instant("archived_at"),
    createdAt: instant("created_at").notNull().defaultNow(),
    updatedAt: instant("updated_at")
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
    version: integer("version").notNull().default(1),
  },
  (t) => [
    uniqueIndex("tenancy_reference").on(t.organisationId, t.reference),
    index("tenancy_branch_status").on(t.organisationId, t.branchId, t.status),
    index("tenancy_occupancy").on(t.propertyId, t.roomId, t.status, t.startDate),
    index("tenancy_rent_schedule").on(t.organisationId, t.status, t.nextRentDueDate),
    check(
      "tenancy_amounts",
      sql`${t.rentPence} >= 0 AND ${t.depositPence} >= 0 AND ${t.initialFeePence} >= 0 AND ${t.lettingMinimumBalancePence} >= 0 AND ${t.managementFeeValue} >= 0 AND ${t.landlordWalPence} >= 0`,
    ),
    check(
      "tenancy_interval",
      sql`${t.rentFrequencyCount} > 0 AND ${t.rentFrequencyUnit} IN ('weekly','monthly') AND ${t.firstRentDueDate} >= ${t.originalTermStartDate}`,
    ),
    check("tenancy_term", sql`${t.endDate} >= ${t.startDate} AND ${t.termMonths} > 0`),
    check(
      "tenancy_refs",
      sql`char_length(${t.tenantBankReference}) <= 40 AND char_length(${t.tdpReference}) <= 40`,
    ),
    check("tenancy_room", sql`${t.roomId} IS NULL OR ${t.isHmo}`),
  ],
)

export const tenancyParties = pgTable(
  "tenancy_parties",
  {
    tenancyId: text("tenancy_id")
      .notNull()
      .references(() => tenancies.id, { onDelete: "cascade" }),
    partyId: party("party_id"),
    role: text("role").notNull(),
    dateOfBirth: date("date_of_birth"),
    movedInDate: date("moved_in_date"),
    movedOutDate: date("moved_out_date"),
    shareBps: integer("share_bps"),
  },
  (t) => [
    primaryKey({ columns: [t.tenancyId, t.partyId] }),
    uniqueIndex("one_tenancy_lead")
      .on(t.tenancyId)
      .where(sql`${t.role} = 'lead_tenant' AND ${t.movedOutDate} IS NULL`),
    index("tenancy_party_directory").on(t.partyId, t.tenancyId),
    check(
      "tenancy_party_role",
      sql`${t.role} IN ('lead_tenant','tenant','guarantor','permitted_occupier')`,
    ),
  ],
)

export const tenancyTerms = pgTable(
  "tenancy_terms",
  {
    id: text("id").primaryKey(),
    tenancyId: text("tenancy_id")
      .notNull()
      .references(() => tenancies.id, { onDelete: "cascade" }),
    startDate: date("start_date").notNull(),
    endDate: date("end_date"),
    rentPence: money("rent_pence").notNull(),
    termMonths: integer("term_months"),
    createdAt: instant("created_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("tenancy_term_start").on(t.tenancyId, t.startDate)],
)
