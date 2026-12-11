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
import { listings, parties, properties } from "./appraisal-schema"

const id = () => text("id").primaryKey()
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
const pence = (name: string) => bigint(name, { mode: "number" }).notNull()
const scope = () => ({
  organisationId: text("organisation_id").notNull(),
  branchId: text("branch_id").notNull(),
})
const subject = () => ({
  ...scope(),
  listingId: text("listing_id")
    .notNull()
    .references(() => listings.id),
  propertyId: text("property_id")
    .notNull()
    .references(() => properties.id),
  buyerPartyId: text("buyer_party_id")
    .notNull()
    .references(() => parties.id),
  currencyCode: text("currency_code").notNull(),
  status: text("status").notNull(),
  version: integer("version").notNull().default(1),
  createdAt: createdAt(),
})
export const solicitorContacts = pgTable(
  "solicitor_contacts",
  {
    id: id(),
    organisationId: text("organisation_id").notNull(),
    firmKey: text("firm_key").notNull(),
    firmName: text("firm_name").notNull(),
    contactName: text("contact_name").notNull(),
    address: text("address").notNull(),
    phone: text("phone"),
    email: text("email"),
    createdAt: createdAt(),
  },
  (t) => [
    index().on(t.organisationId, t.firmKey),
    check("solicitor_reachable", sql`${t.phone} is not null or ${t.email} is not null`),
  ],
)

export const salesOffers = pgTable(
  "sales_offers",
  {
    id: id(),
    ...subject(),
    amountPence: pence("amount_pence"),
    viewingId: text("viewing_id"),
    parentOfferId: text("parent_offer_id"),
    threadRootOfferId: text("thread_root_offer_id").notNull(),
    revisionNumber: integer("revision_number").notNull(),
    terms: jsonb("terms").notNull(),
  },
  (t) => [
    index().on(t.organisationId, t.branchId, t.createdAt),
    index().on(t.listingId, t.status),
    uniqueIndex("sales_viewing_once").on(t.organisationId, t.viewingId),
    uniqueIndex("sales_thread_revision").on(t.threadRootOfferId, t.revisionNumber),
    uniqueIndex("sales_single_child").on(t.parentOfferId),
    check("sales_offer_positive", sql`${t.amountPence} >= 100`),
    check(
      "sales_offer_status",
      sql`${t.status} in ('pending','relayed_to_vendor','countered','revised','financially_verified','accepted','declined','withdrawn','contracts_exchanged')`,
    ),
  ],
)

export const propertySales = pgTable(
  "property_sales",
  {
    id: id(),
    ...subject(),
    offerId: text("offer_id")
      .notNull()
      .unique()
      .references(() => salesOffers.id),
    agreedPricePence: pence("agreed_price_pence"),
    progression: jsonb("progression").notNull(),
    contractsExchangedAt: date("contracts_exchanged_at"),
    completedAt: date("completed_at"),
    fallenThroughDate: date("fallen_through_date"),
    fallenThroughReason: text("fallen_through_reason"),
  },
  (t) => [
    index().on(t.organisationId, t.branchId, t.createdAt),
    uniqueIndex("one_live_sale_per_listing")
      .on(t.listingId)
      .where(sql`${t.status} in ('in_progress','exchanged','completed')`),
    check("sale_price_positive", sql`${t.agreedPricePence} > 0`),
    check(
      "sale_status_dates",
      sql`
    ${t.status} in ('in_progress','exchanged','completed','fallen_through')
    and (${t.status} = 'completed') = (${t.completedAt} is not null)
    and (${t.status} = 'fallen_through') = (${t.fallenThroughDate} is not null)
    and (${t.status} = 'fallen_through') = (${t.fallenThroughReason} is not null)
    and (${t.status} = 'fallen_through' or (${t.status} = 'in_progress') = (${t.contractsExchangedAt} is null))`,
    ),
  ],
)

const saleId = () =>
  text("property_sale_id")
    .notNull()
    .references(() => propertySales.id)
export const saleChainMembers = pgTable(
  "sale_chain_members",
  {
    id: id(),
    saleId: saleId(),
    position: integer("position").notNull(),
    isSubjectAnchor: boolean("is_subject_anchor").notNull(),
    linkedPropertySaleId: text("linked_property_sale_id").references(() => propertySales.id),
    externalChainId: text("external_chain_id"),
    details: jsonb("details"),
  },
  (t) => [
    uniqueIndex("sale_chain_position").on(t.saleId, t.position),
    uniqueIndex("sale_chain_external").on(t.saleId, t.externalChainId),
    uniqueIndex("sale_chain_anchor")
      .on(t.saleId)
      .where(sql`${t.isSubjectAnchor}`),
    check(
      "sale_anchor_link",
      sql`
    (${t.isSubjectAnchor} and ${t.position}=0 and ${t.linkedPropertySaleId} is not null and ${t.linkedPropertySaleId}=${t.saleId} and ${t.details} is null)
    or (not ${t.isSubjectAnchor} and ${t.position}<>0 and ${t.linkedPropertySaleId} is null and ${t.details} is not null)`,
    ),
  ],
)
export const salePriceAdjustments = pgTable(
  "sale_price_adjustments",
  {
    id: id(),
    saleId: saleId(),
    previousPricePence: pence("previous_price_pence"),
    newPricePence: pence("new_price_pence"),
    deltaPence: pence("delta_pence"),
    reason: text("reason").notNull(),
    effectiveDate: date("effective_date").notNull(),
    deedOfVariationRef: text("deed_of_variation_ref"),
    approvedByUserId: text("approved_by_user_id").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    index().on(t.saleId),
    check(
      "sale_adjustment_delta",
      sql`${t.deltaPence}=${t.newPricePence}-${t.previousPricePence} and ${t.deltaPence} <> 0`,
    ),
  ],
)
export const salesRequests = pgTable(
  "sales_requests",
  {
    ...scope(),
    key: text("request_key").notNull(),
    fingerprint: text("fingerprint").notNull(),
    result: jsonb("result").notNull(),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.organisationId, t.key] })],
)

export const salesDocuments = pgTable(
  "sales_documents",
  {
    id: id(),
    ...scope(),
    offerId: text("offer_id")
      .notNull()
      .references(() => salesOffers.id),
    saleId: text("property_sale_id").references(() => propertySales.id),
    kind: text("kind").notNull(),
    version: integer("version").notNull(),
    recipient: text("recipient").notNull(),
    name: text("name").notNull(),
    pdf: text("pdf").notNull(),
    sha256: text("sha256").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    index().on(t.offerId),
    uniqueIndex("sale_document_version").on(t.saleId, t.kind, t.version, t.recipient),
  ],
)
export const salesDeliveries = pgTable(
  "sales_deliveries",
  {
    id: id(),
    documentId: text("document_id")
      .notNull()
      .references(() => salesDocuments.id),
    email: text("email"),
    status: text("status").notNull(),
    reference: text("reference"),
    attempts: integer("attempts").notNull().default(0),
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }).notNull().defaultNow(),
    deliveredAt: timestamp("delivered_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.status, t.nextAttemptAt), index().on(t.documentId)],
)
