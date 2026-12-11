import {
  bigint,
  boolean,
  date,
  doublePrecision,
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
const pence = (name: string) => bigint(name, { mode: "number" })
const createdAt = () => ts("created_at").notNull().defaultNow()
const updatedAt = () =>
  ts("updated_at")
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date())

export const organisations = pgTable("organisations", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  eurGbpRate: doublePrecision("eur_gbp_rate"),
  eurGbpRateSetAt: ts("eur_gbp_rate_set_at"),
  createdAt: createdAt(),
})

export const branches = pgTable("branches", {
  id: text("id").primaryKey(),
  organisationId: text("organisation_id").notNull(),
  name: text("name").notNull(),
  phone: text("phone"),
  email: text("email"),
  autoSendPreValuationPack: boolean("auto_send_pre_valuation_pack").notNull().default(true),
  proposalApproval: text("proposal_approval").notNull().default("on_risk"),
  allowSelfApproval: boolean("allow_self_approval").notNull().default(false),
  strictDiaryOverlapBlock: boolean("strict_diary_overlap_block").notNull().default(false),
  allowUnaccompaniedViewings: boolean("allow_unaccompanied_viewings").notNull().default(false),
  managerViewingOverride: boolean("manager_viewing_override").notNull().default(false),
  loneWorkerChecksEnabled: boolean("lone_worker_checks_enabled").notNull().default(true),
  manualAmlFourEyes: boolean("manual_aml_four_eyes").notNull().default(false),
  minimumSalesFeePercent: doublePrecision("minimum_sales_fee_percent"),
  minimumLettingsFeePercent: doublePrecision("minimum_lettings_fee_percent"),
  senderName: text("sender_name"),
  replyToEmail: text("reply_to_email"),
  createdAt: createdAt(),
})

export const brands = pgTable("brands", {
  id: text("id").primaryKey(),
  organisationId: text("organisation_id").notNull(),
  name: text("name").notNull(),
  logoUrl: text("logo_url"),
  createdAt: createdAt(),
})

export const staffMemberships = pgTable(
  "staff_memberships",
  {
    userId: text("user_id").notNull(),
    organisationId: text("organisation_id").notNull(),
    role: text("role").notNull(),
    branchIds: text("branch_ids").array().notNull().default([]),
    permissions: text("permissions").array().notNull().default([]),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.organisationId] }), index().on(t.userId)],
)

export const referenceSequences = pgTable(
  "reference_sequences",
  {
    organisationId: text("organisation_id").notNull(),
    name: text("name").notNull(),
    value: integer("value").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.organisationId, t.name] })],
)

export const valuerProfiles = pgTable("valuer_profiles", {
  userId: text("user_id").primaryKey(),
  organisationId: text("organisation_id").notNull(),
  displayName: text("display_name").notNull(),
  photoUrl: text("photo_url"),
  bio: text("bio"),
  qualifications: text("qualifications").array().notNull().default([]),
  languages: text("languages").array().notNull().default([]),
  yearsInArea: integer("years_in_area"),
  areasCovered: text("areas_covered").array().notNull().default([]),
  updatedAt: updatedAt(),
})

export const testimonials = pgTable("testimonials", {
  id: text("id").primaryKey(),
  organisationId: text("organisation_id").notNull(),
  text: text("text").notNull(),
  attribution: text("attribution").notNull(),
  givenOn: date("given_on", { mode: "string" }).notNull(),
  consentRecorded: boolean("consent_recorded").notNull(),
  staffUserId: text("staff_user_id"),
  createdAt: createdAt(),
})

export const packTemplates = pgTable(
  "pack_templates",
  {
    id: text("id").primaryKey(),
    organisationId: text("organisation_id").notNull(),
    brandId: text("brand_id").notNull(),
    valuationType: text("valuation_type").notNull(),
    blockOrder: text("block_order").array().notNull(),
    disabledBlocks: text("disabled_blocks").array().notNull().default([]),
    introCopy: text("intro_copy").notNull(),
    marketingCopy: text("marketing_copy").notNull(),
    managementCopy: text("management_copy").notNull(),
    nextStepsCopy: text("next_steps_copy").notNull(),
    showIndicativeRange: boolean("show_indicative_range").notNull().default(false),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex().on(t.brandId, t.valuationType)],
)

export const parties = pgTable(
  "parties",
  {
    id: text("id").primaryKey(),
    organisationId: text("organisation_id").notNull(),
    kind: text("kind").notNull(),
    displayName: text("display_name").notNull(),
    email: text("email"),
    phone: text("phone"),
    marketingConsent: boolean("marketing_consent").notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index().on(t.organisationId, t.email), index().on(t.organisationId, t.phone)],
)

export const properties = pgTable(
  "properties",
  {
    id: text("id").primaryKey(),
    organisationId: text("organisation_id").notNull(),
    branchId: text("branch_id").notNull(),
    line1: text("line1").notNull(),
    line2: text("line2"),
    town: text("town").notNull(),
    county: text("county"),
    postcode: text("postcode").notNull(),
    uprn: text("uprn"),
    latitude: doublePrecision("latitude"),
    longitude: doublePrecision("longitude"),
    propertyType: text("property_type"),
    bedrooms: integer("bedrooms"),
    tenure: text("tenure").notNull().default("unknown"),
    decantHold: boolean("decant_hold").notNull().default(false),
    epcCommissionedAt: ts("epc_commissioned_at"),
    meesExemption: jsonb("mees_exemption"),
    archivedAt: ts("archived_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index().on(t.organisationId, t.postcode), index().on(t.organisationId, t.uprn)],
)

export const propertyOwners = pgTable(
  "property_owners",
  {
    propertyId: text("property_id").notNull(),
    partyId: text("party_id").notNull(),
    sharePercent: doublePrecision("share_percent"),
    role: text("role").notNull().default("owner"),
  },
  (t) => [primaryKey({ columns: [t.propertyId, t.partyId] })],
)

export const propertyIntelligence = pgTable(
  "property_intelligence",
  {
    propertyId: text("property_id").notNull(),
    capability: text("capability").notNull(),
    value: jsonb("value"),
    provider: text("provider").notNull(),
    fetchedAt: ts("fetched_at").notNull(),
    expiresAt: ts("expires_at"),
    attribution: text("attribution"),
    manual: boolean("manual").notNull().default(false),
  },
  (t) => [primaryKey({ columns: [t.propertyId, t.capability] })],
)

export const propertyMedia = pgTable("property_media", {
  id: text("id").primaryKey(),
  organisationId: text("organisation_id").notNull(),
  propertyId: text("property_id").notNull(),
  kind: text("kind").notNull(),
  visibility: text("visibility").notNull().default("internal"),
  storageKey: text("storage_key"),
  fileName: text("file_name").notNull(),
  capturedDuringValuationId: text("captured_during_valuation_id"),
  createdAt: createdAt(),
})

export const propertyChangeLog = pgTable("property_change_log", {
  id: text("id").primaryKey(),
  organisationId: text("organisation_id").notNull(),
  propertyId: text("property_id").notNull(),
  listingId: text("listing_id"),
  userId: text("user_id"),
  field: text("field").notNull(),
  oldValue: text("old_value"),
  newValue: text("new_value"),
  changedAt: createdAt(),
})

export const marketTransactions = pgTable(
  "market_transactions",
  {
    id: text("id").primaryKey(),
    organisationId: text("organisation_id"),
    source: text("source").notNull(),
    providerName: text("provider_name"),
    sourceRecordId: text("source_record_id").notNull(),
    kind: text("kind").notNull(),
    address: text("address").notNull(),
    postcode: text("postcode").notNull(),
    outwardCode: text("outward_code").notNull(),
    latitude: doublePrecision("latitude"),
    longitude: doublePrecision("longitude"),
    propertyType: text("property_type"),
    tenure: text("tenure"),
    newBuild: boolean("new_build"),
    bedrooms: integer("bedrooms"),
    floorAreaSqFt: integer("floor_area_sq_ft"),
    amountPence: pence("amount_pence").notNull(),
    rentFrequency: text("rent_frequency"),
    transactedOn: date("transacted_on", { mode: "string" }).notNull(),
    attribution: text("attribution"),
    importedAt: createdAt(),
  },
  (t) => [
    uniqueIndex().on(t.source, t.sourceRecordId),
    index().on(t.outwardCode, t.transactedOn),
    index().on(t.organisationId),
  ],
)

export const marketCapabilityStatus = pgTable("market_capability_status", {
  capability: text("capability").primaryKey(),
  provider: text("provider"),
  lastSuccessAt: ts("last_success_at"),
  lastError: text("last_error"),
  consecutiveFailures: integer("consecutive_failures").notNull().default(0),
  disabledUntil: ts("disabled_until"),
})

export const marketImportRuns = pgTable("market_import_runs", {
  id: text("id").primaryKey(),
  source: text("source").notNull(),
  fileKey: text("file_key").notNull().unique(),
  rowsApplied: integer("rows_applied").notNull().default(0),
  completedAt: ts("completed_at"),
  createdAt: createdAt(),
})

export const valuations = pgTable(
  "valuations",
  {
    id: text("id").primaryKey(),
    organisationId: text("organisation_id").notNull(),
    reference: text("reference").notNull(),
    branchId: text("branch_id").notNull(),
    brandId: text("brand_id").notNull(),
    propertyId: text("property_id").notNull(),
    valuationType: text("valuation_type").notNull(),
    appointmentStatus: text("appointment_status").notNull(),
    overallOutcome: text("overall_outcome").notNull().default("open"),
    leadSource: text("lead_source").notNull(),
    moveReason: text("move_reason"),
    desiredMoveTimeframe: text("desired_move_timeframe"),
    yearsOwned: integer("years_owned"),
    noShowCount: integer("no_show_count").notNull().default(0),
    version: integer("version").notNull().default(1),
    createdByUserId: text("created_by_user_id").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex().on(t.organisationId, t.reference),
    index().on(t.organisationId, t.branchId, t.appointmentStatus),
    index().on(t.propertyId),
  ],
)

export const valuationOwners = pgTable(
  "valuation_owners",
  {
    valuationId: text("valuation_id").notNull(),
    partyId: text("party_id").notNull(),
  },
  (t) => [primaryKey({ columns: [t.valuationId, t.partyId] })],
)

export const valuationAppointments = pgTable(
  "valuation_appointments",
  {
    id: text("id").primaryKey(),
    valuationId: text("valuation_id").notNull(),
    startAt: ts("start_at").notNull(),
    endAt: ts("end_at").notNull(),
    valuerUserIds: text("valuer_user_ids").array().notNull(),
    status: text("status").notNull(),
    noShowReason: text("no_show_reason"),
    cancellationReason: text("cancellation_reason"),
    arrivedAt: ts("arrived_at"),
    departedAt: ts("departed_at"),
    recordedByUserId: text("recorded_by_user_id"),
    loneWorkerAlertedAt: ts("lone_worker_alerted_at"),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.valuationId), index().on(t.status, t.endAt)],
)

export const valuationLegs = pgTable(
  "valuation_legs",
  {
    id: text("id").primaryKey(),
    valuationId: text("valuation_id").notNull(),
    kind: text("kind").notNull(),
    valuerUserId: text("valuer_user_id"),
    legStatus: text("leg_status").notNull().default("pending"),
    terms: jsonb("terms").notNull(),
    introMessage: text("intro_message"),
    noComparablesReason: text("no_comparables_reason"),
    deferredUntil: date("deferred_until", { mode: "string" }),
    deferralReason: text("deferral_reason"),
    cancellationReason: text("cancellation_reason"),
    lostDetail: jsonb("lost_detail"),
    competitorListing: jsonb("competitor_listing"),
    convertedInstructionId: text("converted_instruction_id"),
    estimatedAnnualRentPence: pence("estimated_annual_rent_pence"),
    estimatedGrossYieldBps: integer("estimated_gross_yield_bps"),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex().on(t.valuationId, t.kind)],
)

export const comparableEvidence = pgTable(
  "comparable_evidence",
  {
    id: text("id").primaryKey(),
    valuationId: text("valuation_id").notNull(),
    legKind: text("leg_kind").notNull(),
    marketTransactionId: text("market_transaction_id"),
    kind: text("kind").notNull(),
    source: text("source").notNull(),
    providerName: text("provider_name"),
    address: text("address").notNull(),
    postcode: text("postcode").notNull(),
    propertyType: text("property_type"),
    bedrooms: integer("bedrooms"),
    floorAreaSqFt: integer("floor_area_sq_ft"),
    amountPence: pence("amount_pence").notNull(),
    rentFrequency: text("rent_frequency"),
    transactedOn: date("transacted_on", { mode: "string" }).notNull(),
    distanceMetres: integer("distance_metres"),
    adjustmentPence: pence("adjustment_pence").notNull().default(0),
    adjustmentReason: text("adjustment_reason"),
    attribution: text("attribution"),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.valuationId, t.legKind)],
)

export const preValuationPacks = pgTable(
  "pre_valuation_packs",
  {
    id: text("id").primaryKey(),
    organisationId: text("organisation_id").notNull(),
    valuationId: text("valuation_id").notNull(),
    version: integer("version").notNull(),
    status: text("status").notNull(),
    token: text("token").notNull().unique(),
    channels: text("channels").array().notNull().default([]),
    sentAt: ts("sent_at"),
    firstViewedAt: ts("first_viewed_at"),
    lastViewedAt: ts("last_viewed_at"),
    viewCount: integer("view_count").notNull().default(0),
    sectionsViewed: text("sections_viewed").array().notNull().default([]),
    questionnaire: jsonb("questionnaire"),
    questionnaireCompletedAt: ts("questionnaire_completed_at"),
    uploadedDocumentNames: text("uploaded_document_names").array().notNull().default([]),
    rebookRequestedAt: ts("rebook_requested_at"),
    rebookPreferredTimes: text("rebook_preferred_times"),
    reminderSentAt: ts("reminder_sent_at"),
    expiresAt: ts("expires_at"),
    revokedReason: text("revoked_reason"),
    supersededById: text("superseded_by_id"),
    snapshot: jsonb("snapshot").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.valuationId)],
)

export const valuationVisits = pgTable("valuation_visits", {
  valuationId: text("valuation_id").primaryKey(),
  version: integer("version").notNull().default(1),
  data: jsonb("data").notNull(),
  updatedAt: updatedAt(),
})

export const valuationReportVersions = pgTable(
  "valuation_report_versions",
  {
    id: text("id").primaryKey(),
    organisationId: text("organisation_id").notNull(),
    valuationId: text("valuation_id").notNull(),
    versionNumber: integer("version_number").notNull(),
    mode: text("mode").notNull(),
    status: text("status").notNull(),
    token: text("token").unique(),
    content: jsonb("content").notNull(),
    riskCodes: text("risk_codes").array().notNull().default([]),
    authorUserId: text("author_user_id").notNull(),
    approverUserId: text("approver_user_id"),
    approvedAt: ts("approved_at"),
    returnComment: text("return_comment"),
    publishedAt: ts("published_at"),
    proposalOpenedAt: ts("proposal_opened_at"),
    lastViewedAt: ts("last_viewed_at"),
    viewCount: integer("view_count").notNull().default(0),
    supersededById: text("superseded_by_id"),
    revokedReason: text("revoked_reason"),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex().on(t.valuationId, t.versionNumber)],
)

export const reportViewEvents = pgTable(
  "report_view_events",
  {
    id: text("id").primaryKey(),
    reportVersionId: text("report_version_id").notNull(),
    viewedAt: createdAt(),
  },
  (t) => [index().on(t.reportVersionId, t.viewedAt)],
)

export const tasks = pgTable(
  "tasks",
  {
    id: text("id").primaryKey(),
    organisationId: text("organisation_id").notNull(),
    branchId: text("branch_id"),
    kind: text("kind").notNull(),
    status: text("status").notNull().default("open"),
    title: text("title").notNull(),
    detail: text("detail"),
    dueAt: ts("due_at").notNull(),
    urgent: boolean("urgent").notNull().default(false),
    assigneeUserId: text("assignee_user_id"),
    valuationId: text("valuation_id"),
    instructionId: text("instruction_id"),
    legKind: text("leg_kind"),
    dedupeKey: text("dedupe_key").unique(),
    completedAt: ts("completed_at"),
    completionNote: text("completion_note"),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.organisationId, t.status, t.dueAt), index().on(t.valuationId)],
)

export const instructions = pgTable(
  "instructions",
  {
    id: text("id").primaryKey(),
    organisationId: text("organisation_id").notNull(),
    reference: text("reference").notNull(),
    kind: text("kind").notNull(),
    status: text("status").notNull().default("draft"),
    propertyId: text("property_id").notNull(),
    branchId: text("branch_id").notNull(),
    brandId: text("brand_id").notNull(),
    valuationId: text("valuation_id"),
    ownerPartyIds: text("owner_party_ids").array().notNull(),
    terms: jsonb("terms").notNull(),
    hmoLicensed: boolean("hmo_licensed").notNull().default(false),
    companyLet: boolean("company_let").notNull().default(false),
    hasSection21PersonalInterest: boolean("has_section21_personal_interest")
      .notNull()
      .default(false),
    signingChannel: text("signing_channel"),
    ownerIsConsumer: boolean("owner_is_consumer").notNull().default(true),
    signedAt: ts("signed_at"),
    coolingOffEndsAt: ts("cooling_off_ends_at"),
    earlyStartWaiverSignedAt: ts("early_start_waiver_signed_at"),
    ownerComplianceClearedAt: ts("owner_compliance_cleared_at"),
    ownershipVerifiedAt: ts("ownership_verified_at"),
    financeSetup: jsonb("finance_setup"),
    financeSetupCompletedAt: ts("finance_setup_completed_at"),
    revokedAt: ts("revoked_at"),
    revocationReason: text("revocation_reason"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex().on(t.organisationId, t.reference), index().on(t.propertyId)],
)

export const listings = pgTable(
  "listings",
  {
    id: text("id").primaryKey(),
    organisationId: text("organisation_id").notNull(),
    instructionId: text("instruction_id").notNull(),
    propertyId: text("property_id").notNull(),
    kind: text("kind").notNull(),
    status: text("status").notNull().default("instructed"),
    archivedAt: ts("archived_at"),
    onMarket: boolean("on_market").notNull().default(false),
    marketFrom: date("market_from", { mode: "string" }),
    marketTo: date("market_to", { mode: "string" }),
    pricePence: pence("price_pence"),
    materialInfo: jsonb("material_info").notNull(),
    primaryPhotoMediaId: text("primary_photo_media_id"),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex().on(t.instructionId), index().on(t.propertyId)],
)

export const verifications = pgTable(
  "verifications",
  {
    id: text("id").primaryKey(),
    organisationId: text("organisation_id").notNull(),
    partyId: text("party_id").notNull(),
    subjectRole: text("subject_role").notNull(),
    instructionId: text("instruction_id"),
    use: text("use").notNull(),
    provider: text("provider").notNull(),
    status: text("status").notNull().default("pending"),
    identity: text("identity").notNull().default("pending"),
    sanctions: text("sanctions").notNull().default("pending"),
    pepFlag: boolean("pep_flag").notNull().default(false),
    attempts: integer("attempts").notNull().default(1),
    providerSessionId: text("provider_session_id"),
    linkUrl: text("link_url"),
    linkExpiresAt: ts("link_expires_at"),
    remindersSent: integer("reminders_sent").notNull().default(0),
    completedAt: ts("completed_at"),
    expiresOn: date("expires_on", { mode: "string" }),
    overrideReason: text("override_reason"),
    providerSummary: text("provider_summary"),
    reportDocumentName: text("report_document_name"),
    recordedByUserId: text("recorded_by_user_id"),
    confirmedByUserId: text("confirmed_by_user_id"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index().on(t.instructionId),
    index().on(t.partyId),
    uniqueIndex().on(t.provider, t.providerSessionId),
  ],
)

export const complianceHolds = pgTable(
  "compliance_holds",
  {
    id: text("id").primaryKey(),
    organisationId: text("organisation_id").notNull(),
    instructionId: text("instruction_id").notNull(),
    status: text("status").notNull().default("active"),
    reportedByUserId: text("reported_by_user_id").notNull(),
    reportText: text("report_text").notNull(),
    decision: text("decision"),
    decisionNote: text("decision_note"),
    consentRequestedAt: ts("consent_requested_at"),
    createdAt: createdAt(),
    closedAt: ts("closed_at"),
  },
  (t) => [index().on(t.instructionId, t.status)],
)

export const fileNotes = pgTable(
  "file_notes",
  {
    id: text("id").primaryKey(),
    organisationId: text("organisation_id").notNull(),
    entityType: text("entity_type").notNull(),
    entityId: text("entity_id").notNull(),
    kind: text("kind").notNull(),
    body: text("body").notNull(),
    restricted: boolean("restricted").notNull().default(false),
    authorUserId: text("author_user_id"),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.entityType, t.entityId)],
)

export const outboxEvents = pgTable(
  "outbox_events",
  {
    id: text("id").primaryKey(),
    organisationId: text("organisation_id").notNull(),
    branchId: text("branch_id"),
    topic: text("topic").notNull(),
    audience: text("audience").notNull().default("branch"),
    entity: text("entity").notNull(),
    entityId: text("entity_id").notNull(),
    payload: jsonb("payload").notNull(),
    createdAt: createdAt(),
    publishedAt: ts("published_at"),
    attempts: integer("attempts").notNull().default(0),
    lastError: text("last_error"),
  },
  (t) => [index().on(t.publishedAt, t.createdAt)],
)

export const auditEvents = pgTable(
  "audit_events",
  {
    id: text("id").primaryKey(),
    organisationId: text("organisation_id").notNull(),
    actorUserId: text("actor_user_id"),
    entityType: text("entity_type").notNull(),
    entityId: text("entity_id").notNull(),
    action: text("action").notNull(),
    detail: text("detail"),
    restricted: boolean("restricted").notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.entityType, t.entityId)],
)

export const outboundMessages = pgTable(
  "outbound_messages",
  {
    id: text("id").primaryKey(),
    organisationId: text("organisation_id").notNull(),
    channel: text("channel").notNull(),
    toAddress: text("to_address").notNull(),
    template: text("template").notNull(),
    subject: text("subject"),
    body: text("body").notNull(),
    status: text("status").notNull().default("queued"),
    relatedEntity: text("related_entity"),
    relatedId: text("related_id"),
    createdAt: createdAt(),
    sentAt: ts("sent_at"),
    lastError: text("last_error"),
  },
  (t) => [index().on(t.status, t.createdAt)],
)
