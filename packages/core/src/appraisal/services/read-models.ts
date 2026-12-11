import { Array as Arr, Effect, Order, Schema } from "effect"

import {
  BroadbandFacts,
  Coordinates,
  EpcFacts,
  LastSale,
  LettingsLeg,
  LettingsTerms,
  LostDetail,
  MeesExemption,
  NotFound,
  PartySummary,
  PlanningFacts,
  PropertyIntelligence,
  PropertyOwner,
  PropertySummary,
  SalesLeg,
  SalesTerms,
  type StaffActor,
  Valuation,
  ValuationAppointment,
  type ValuationSummary,
  type Forbidden,
  type LegKind,
  VisitPatch,
} from "@proply/contracts/appraisal"
import * as P from "@proply/contracts/appraisal"
import {
  Database,
  type instructions,
  type parties,
  type preValuationPacks,
  type properties,
  type propertyIntelligence,
  type valuationAppointments,
  type valuationLegs,
  type valuations,
  type valuationVisits,
} from "@proply/db"

import { requireBranchAccess } from "../../platform/policy"
import { decodeStored, encodeStored } from "../../platform/stored"
import { toIso, toIsoOrNull } from "../../platform/time"

export type ValuationRow = typeof valuations.$inferSelect
export type LegRow = typeof valuationLegs.$inferSelect
export type AppointmentRow = typeof valuationAppointments.$inferSelect
export type PropertyRow = typeof properties.$inferSelect
export type PartyRow = typeof parties.$inferSelect
export type PackRow = typeof preValuationPacks.$inferSelect
export type InstructionRow = typeof instructions.$inferSelect
export type IntelligenceRow = typeof propertyIntelligence.$inferSelect
export type VisitRow = typeof valuationVisits.$inferSelect

export const CompetitorListingRecord = Schema.Struct({
  portalUrl: Schema.NullOr(Schema.String),
  askingPence: Schema.NullOr(P.Pence),
  listedOn: Schema.NullOr(P.IsoDate),
  withdrawnOn: Schema.NullOr(P.IsoDate),
  priceHistory: Schema.Array(Schema.Struct({ askingPence: P.Pence, recordedAt: P.IsoDateTime })),
  updatedAt: P.IsoDateTime,
})
export type CompetitorListingRecord = typeof CompetitorListingRecord.Type

export const INTELLIGENCE_KEYS = [
  "coordinates",
  "epc",
  "planning",
  "broadband",
  "lastSale",
  "councilTaxBand",
] as const
export type IntelligenceKey = (typeof INTELLIGENCE_KEYS)[number]

export const INTELLIGENCE_VALUE_SCHEMAS = {
  coordinates: Coordinates,
  epc: EpcFacts,
  planning: PlanningFacts,
  broadband: BroadbandFacts,
  lastSale: LastSale,
  councilTaxBand: Schema.String,
} as const

export const defaultSalesTerms = (): SalesTerms => ({
  lowAmountPence: null,
  highAmountPence: null,
  recommendedAmountPence: null,
  ownerExpectationPence: null,
  priceQualifier: "none",
  agencyType: null,
  feeType: null,
  feeValue: null,
  vatType: "inc_vat",
  upfrontFeePence: null,
  contractLengthWeeks: null,
  noticePeriodDays: null,
  soleSellingRights: false,
})

export const defaultLettingsTerms = (): LettingsTerms => ({
  lowRentPence: null,
  highRentPence: null,
  recommendedRentPence: null,
  ownerExpectationPence: null,
  rentFrequency: "monthly",
  recommendedFurnishing: null,
  proposedServiceLevel: null,
  managementFeeType: null,
  managementFeeValue: null,
  setupFeePence: null,
  renewalFeePence: null,
  inventoryFeePence: null,
  vatType: "inc_vat",
})

export const decodeSalesTerms = (row: { readonly id: string; readonly terms: unknown }) =>
  decodeStored(SalesTerms, { table: "valuation_legs", column: "terms", rowId: row.id })(
    row.terms,
  ).pipe(Effect.orDie)

export const decodeLettingsTerms = (row: { readonly id: string; readonly terms: unknown }) =>
  decodeStored(LettingsTerms, { table: "valuation_legs", column: "terms", rowId: row.id })(
    row.terms,
  ).pipe(Effect.orDie)

export const encodeSalesTerms = (rowId: string, terms: SalesTerms) =>
  encodeStored(SalesTerms, { table: "valuation_legs", column: "terms", rowId })(terms).pipe(
    Effect.orDie,
  )

export const encodeLettingsTerms = (rowId: string, terms: LettingsTerms) =>
  encodeStored(LettingsTerms, { table: "valuation_legs", column: "terms", rowId })(terms).pipe(
    Effect.orDie,
  )

export const decodeLostDetail = (row: LegRow) =>
  decodeStored(Schema.NullOr(LostDetail), {
    table: "valuation_legs",
    column: "lost_detail",
    rowId: row.id,
  })(row.lostDetail).pipe(Effect.orDie)

export const decodeCompetitorListing = (row: LegRow) =>
  decodeStored(Schema.NullOr(CompetitorListingRecord), {
    table: "valuation_legs",
    column: "competitor_listing",
    rowId: row.id,
  })(row.competitorListing).pipe(Effect.orDie)

export const decodeMeesExemption = (row: PropertyRow) =>
  decodeStored(Schema.NullOr(MeesExemption), {
    table: "properties",
    column: "mees_exemption",
    rowId: row.id,
  })(row.meesExemption).pipe(Effect.orDie)

export const partySummaryOf = (row: PartyRow) =>
  decodeStored(PartySummary, { table: "parties", rowId: row.id })({
    id: row.id,
    kind: row.kind,
    displayName: row.displayName,
    email: row.email,
    phone: row.phone,
    marketingConsent: row.marketingConsent,
  }).pipe(Effect.orDie)

const propertyFields = (row: PropertyRow) => ({
  id: row.id,
  branchId: row.branchId,
  address: {
    line1: row.line1,
    line2: row.line2,
    town: row.town,
    county: row.county,
    postcode: row.postcode,
    uprn: row.uprn,
  },
  coordinates:
    row.latitude === null || row.longitude === null
      ? null
      : { latitude: row.latitude, longitude: row.longitude },
  propertyType: row.propertyType,
  bedrooms: row.bedrooms,
  tenure: row.tenure,
  archivedAt: toIsoOrNull(row.archivedAt),
})

export const propertySummaryOf = (row: PropertyRow) =>
  decodeStored(PropertySummary, { table: "properties", rowId: row.id })(propertyFields(row)).pipe(
    Effect.orDie,
  )

const appointmentFields = (row: AppointmentRow) => ({
  id: row.id,
  startAt: toIso(row.startAt),
  endAt: toIso(row.endAt),
  valuerUserIds: row.valuerUserIds,
  status: row.status,
  noShowReason: row.noShowReason,
  cancellationReason: row.cancellationReason,
  arrivedAt: toIsoOrNull(row.arrivedAt),
  departedAt: toIsoOrNull(row.departedAt),
  recordedByUserId: row.recordedByUserId,
})

export const appointmentOf = (row: AppointmentRow) =>
  decodeStored(ValuationAppointment, { table: "valuation_appointments", rowId: row.id })(
    appointmentFields(row),
  ).pipe(Effect.orDie)

const legBaseFields = (row: LegRow) => ({
  id: row.id,
  valuerUserId: row.valuerUserId,
  legStatus: row.legStatus,
  introMessage: row.introMessage,
  noComparablesReason: row.noComparablesReason,
  deferredUntil: row.deferredUntil,
  deferralReason: row.deferralReason,
  cancellationReason: row.cancellationReason,
  lostDetail: row.lostDetail,
  competitorListing: row.competitorListing,
  convertedInstructionId: row.convertedInstructionId,
  updatedAt: toIso(row.updatedAt),
})

export const salesLegOf = (row: LegRow) =>
  decodeStored(SalesLeg, { table: "valuation_legs", rowId: row.id })({
    kind: "sales",
    ...legBaseFields(row),
    terms: row.terms,
  }).pipe(Effect.orDie)

export const lettingsLegOf = (row: LegRow) =>
  decodeStored(LettingsLeg, { table: "valuation_legs", rowId: row.id })({
    kind: "lettings",
    ...legBaseFields(row),
    terms: row.terms,
    estimatedAnnualRentPence: row.estimatedAnnualRentPence,
    estimatedGrossYieldBps: row.estimatedGrossYieldBps,
  }).pipe(Effect.orDie)

export const isLegKind = Schema.is(P.LegKind)

export const legOfKind = (legs: ReadonlyArray<LegRow>, kind: LegKind): LegRow | undefined =>
  legs.find((leg) => leg.kind === kind)

const byCreatedThenId: Order.Order<AppointmentRow> = Order.combine(
  Order.mapInput(Order.Number, (row: AppointmentRow) => row.createdAt.getTime()),
  Order.mapInput(Order.String, (row: AppointmentRow) => row.id),
)

export const sortAppointments = (rows: ReadonlyArray<AppointmentRow>): Array<AppointmentRow> =>
  Arr.sort(rows, byCreatedThenId)

export const currentAppointment = (
  rows: ReadonlyArray<AppointmentRow>,
): AppointmentRow | undefined => sortAppointments(rows).at(-1)

export const findValuationRow = Effect.fn("ReadModels.findValuationRow")(function* (
  organisationId: string,
  valuationId: string,
) {
  const db = yield* Database
  const row = yield* db.query.valuations
    .findFirst({ where: { id: valuationId, organisationId } })
    .pipe(Effect.orDie)
  if (row === undefined) return yield* new NotFound({ entity: "valuation", id: valuationId })
  return row
})

export const requireValuationRow = (
  actor: StaffActor,
  valuationId: string,
): Effect.Effect<ValuationRow, NotFound | Forbidden, Database> =>
  Effect.tap(findValuationRow(actor.organisationId, valuationId), (row) =>
    requireBranchAccess(actor, row.branchId),
  )

const ReportEngagementRows = Schema.Array(
  Schema.Struct({
    valuation_id: Schema.String,
    views: Schema.Int,
    last_viewed_at: Schema.NullOr(Schema.Date),
  }),
)

const groupBy = <A>(items: ReadonlyArray<A>, key: (item: A) => string): Map<string, Array<A>> => {
  const groups = new Map<string, Array<A>>()
  for (const item of items) {
    const existing = groups.get(key(item))
    if (existing === undefined) groups.set(key(item), [item])
    else existing.push(item)
  }
  return groups
}

const unique = <A>(items: ReadonlyArray<A>): Array<A> => [...new Set(items)]

export const loadValuations = Effect.fn("ReadModels.loadValuations")(function* (
  organisationId: string,
  rows: ReadonlyArray<ValuationRow>,
) {
  if (rows.length === 0) return []
  const db = yield* Database
  const sql = db.$client
  const ids = rows.map((row) => row.id)
  const propertyIds = unique(rows.map((row) => row.propertyId))

  const [propertyRows, ownerLinks, appointmentRows, legRows, packRows, engagement] =
    yield* Effect.all(
      [
        db.query.properties.findMany({ where: { id: { in: propertyIds }, organisationId } }),
        db.query.valuationOwners.findMany({ where: { valuationId: { in: ids } } }),
        db.query.valuationAppointments.findMany({ where: { valuationId: { in: ids } } }),
        db.query.valuationLegs.findMany({ where: { valuationId: { in: ids } } }),
        db.query.preValuationPacks.findMany({
          where: { valuationId: { in: ids }, organisationId },
          orderBy: { version: "desc" },
        }),
        sql`
          SELECT valuation_id,
            coalesce(sum(view_count), 0)::int AS views,
            max(last_viewed_at) AS last_viewed_at
          FROM valuation_report_versions
          WHERE ${sql.in("valuation_id", ids)} AND organisation_id = ${organisationId}
          GROUP BY valuation_id
        `.pipe(Effect.flatMap(Schema.decodeUnknownEffect(ReportEngagementRows))),
      ],
      { concurrency: "unbounded" },
    ).pipe(Effect.orDie)

  const partyIds = unique(ownerLinks.map((link) => link.partyId))
  const partyRows =
    partyIds.length === 0
      ? []
      : yield* db.query.parties
          .findMany({ where: { id: { in: partyIds }, organisationId } })
          .pipe(Effect.orDie)

  const propertiesById = new Map(propertyRows.map((row) => [row.id, row]))
  const partiesById = new Map(partyRows.map((row) => [row.id, row]))
  const ownersByValuation = groupBy(ownerLinks, (link) => link.valuationId)
  const appointmentsByValuation = groupBy(appointmentRows, (row) => row.valuationId)
  const legsByValuation = groupBy(legRows, (row) => row.valuationId)
  const latestPackByValuation = new Map<string, PackRow>()
  for (const pack of packRows) {
    if (!latestPackByValuation.has(pack.valuationId))
      latestPackByValuation.set(pack.valuationId, pack)
  }
  const engagementByValuation = new Map(engagement.map((row) => [row.valuation_id, row]))

  return yield* Effect.forEach(rows, (row) =>
    Effect.gen(function* () {
      const property = propertiesById.get(row.propertyId)
      if (property === undefined) {
        return yield* Effect.die(`Valuation ${row.id} references a missing property`)
      }
      const owners = (ownersByValuation.get(row.id) ?? []).flatMap((link) => {
        const party = partiesById.get(link.partyId)
        return party === undefined ? [] : [party]
      })
      const appointments = sortAppointments(appointmentsByValuation.get(row.id) ?? [])
      const latest = appointments.at(-1)
      const legs = legsByValuation.get(row.id) ?? []
      const salesRow = legOfKind(legs, "sales")
      const lettingsRow = legOfKind(legs, "lettings")
      const views = engagementByValuation.get(row.id)
      const valuerUserIds = unique([
        ...(latest?.valuerUserIds ?? []),
        ...legs.flatMap((leg) => (leg.valuerUserId === null ? [] : [leg.valuerUserId])),
      ])
      return yield* decodeStored(Valuation, { table: "valuations", rowId: row.id })({
        id: row.id,
        reference: row.reference,
        branchId: row.branchId,
        brandId: row.brandId,
        property: propertyFields(property),
        owners: owners.map((party) => ({
          id: party.id,
          kind: party.kind,
          displayName: party.displayName,
          email: party.email,
          phone: party.phone,
          marketingConsent: party.marketingConsent,
        })),
        valuationType: row.valuationType,
        appointmentStatus: row.appointmentStatus,
        nextAppointment: latest === undefined ? null : appointmentFields(latest),
        overallOutcome: row.overallOutcome,
        valuerUserIds,
        packStatus: latestPackByValuation.get(row.id)?.status ?? null,
        proposalViewCount: views?.views ?? 0,
        proposalLastViewedAt: toIsoOrNull(views?.last_viewed_at ?? null),
        createdAt: toIso(row.createdAt),
        updatedAt: toIso(row.updatedAt),
        leadSource: row.leadSource,
        moveReason: row.moveReason,
        desiredMoveTimeframe: row.desiredMoveTimeframe,
        yearsOwned: row.yearsOwned,
        appointments: appointments.map(appointmentFields),
        noShowCount: row.noShowCount,
        salesLeg:
          salesRow === undefined
            ? null
            : { kind: "sales", ...legBaseFields(salesRow), terms: salesRow.terms },
        lettingsLeg:
          lettingsRow === undefined
            ? null
            : {
                kind: "lettings",
                ...legBaseFields(lettingsRow),
                terms: lettingsRow.terms,
                estimatedAnnualRentPence: lettingsRow.estimatedAnnualRentPence,
                estimatedGrossYieldBps: lettingsRow.estimatedGrossYieldBps,
              },
        version: row.version,
      }).pipe(Effect.orDie)
    }),
  )
})

export const summaryOf = (valuation: Valuation): ValuationSummary => ({
  id: valuation.id,
  reference: valuation.reference,
  branchId: valuation.branchId,
  brandId: valuation.brandId,
  property: valuation.property,
  owners: valuation.owners,
  valuationType: valuation.valuationType,
  appointmentStatus: valuation.appointmentStatus,
  nextAppointment: valuation.nextAppointment,
  overallOutcome: valuation.overallOutcome,
  valuerUserIds: valuation.valuerUserIds,
  packStatus: valuation.packStatus,
  proposalViewCount: valuation.proposalViewCount,
  proposalLastViewedAt: valuation.proposalLastViewedAt,
  createdAt: valuation.createdAt,
  updatedAt: valuation.updatedAt,
})

export const loadValuationSummaries = (
  organisationId: string,
  rows: ReadonlyArray<ValuationRow>,
): Effect.Effect<ReadonlyArray<ValuationSummary>, never, Database> =>
  Effect.map(loadValuations(organisationId, rows), (loaded) => loaded.map(summaryOf))

export const loadValuationForOrganisation = Effect.fn("ReadModels.loadValuationForOrganisation")(
  function* (organisationId: string, valuationId: string) {
    const row = yield* findValuationRow(organisationId, valuationId)
    const [valuation] = yield* loadValuations(organisationId, [row])
    if (valuation === undefined)
      return yield* new NotFound({ entity: "valuation", id: valuationId })
    return valuation
  },
)

export const loadValuation = Effect.fn("ReadModels.loadValuation")(function* (
  actor: StaffActor,
  valuationId: string,
) {
  const row = yield* requireValuationRow(actor, valuationId)
  const [valuation] = yield* loadValuations(actor.organisationId, [row])
  if (valuation === undefined) return yield* new NotFound({ entity: "valuation", id: valuationId })
  return valuation
})

export const loadValuationSummary = Effect.fn("ReadModels.loadValuationSummary")(function* (
  organisationId: string,
  valuationId: string,
) {
  const valuation = yield* loadValuationForOrganisation(organisationId, valuationId)
  return summaryOf(valuation)
})

export const loadPropertyRow = Effect.fn("ReadModels.loadPropertyRow")(function* (
  organisationId: string,
  propertyId: string,
) {
  const db = yield* Database
  const row = yield* db.query.properties
    .findFirst({ where: { id: propertyId, organisationId } })
    .pipe(Effect.orDie)
  if (row === undefined) return yield* new NotFound({ entity: "property", id: propertyId })
  return row
})

export const loadPropertySummary = Effect.fn("ReadModels.loadPropertySummary")(function* (
  organisationId: string,
  propertyId: string,
) {
  const row = yield* loadPropertyRow(organisationId, propertyId)
  return yield* propertySummaryOf(row)
})

export const loadPartySummaries = Effect.fn("ReadModels.loadPartySummaries")(function* (
  organisationId: string,
  partyIds: ReadonlyArray<string>,
) {
  if (partyIds.length === 0) return []
  const db = yield* Database
  const rows = yield* db.query.parties
    .findMany({ where: { id: { in: [...partyIds] }, organisationId } })
    .pipe(Effect.orDie)
  const byId = new Map(rows.map((row) => [row.id, row]))
  const ordered = partyIds.flatMap((id) => {
    const row = byId.get(id)
    return row === undefined ? [] : [row]
  })
  return yield* Effect.forEach(ordered, partySummaryOf)
})

export const loadPropertyOwners = Effect.fn("ReadModels.loadPropertyOwners")(function* (
  organisationId: string,
  propertyId: string,
) {
  const db = yield* Database
  const links = yield* db.query.propertyOwners
    .findMany({ where: { propertyId } })
    .pipe(Effect.orDie)
  const summaries = yield* loadPartySummaries(
    organisationId,
    links.map((link) => link.partyId),
  )
  const linksByParty = new Map(links.map((link) => [link.partyId, link]))
  return yield* Effect.forEach(summaries, (party) =>
    decodeStored(PropertyOwner, { table: "property_owners", rowId: `${propertyId}:${party.id}` })({
      party,
      sharePercent: linksByParty.get(party.id)?.sharePercent ?? null,
      role: linksByParty.get(party.id)?.role ?? "owner",
    }).pipe(Effect.orDie),
  )
})

const provenanced = (row: IntelligenceRow) => ({
  value: row.value,
  provider: row.provider,
  fetchedAt: toIso(row.fetchedAt),
  attribution: row.attribution,
  manual: row.manual,
})

export const pickIntelligenceRows = (
  rows: ReadonlyArray<IntelligenceRow>,
): Map<string, IntelligenceRow> => {
  const picked = new Map<string, IntelligenceRow>()
  for (const row of rows) {
    const key = row.capability.replace(/:manual$/, "")
    const existing = picked.get(key)
    if (existing === undefined || (row.manual && !existing.manual)) picked.set(key, row)
  }
  return picked
}

export const intelligenceOf = (propertyId: string, rows: ReadonlyArray<IntelligenceRow>) => {
  const picked = pickIntelligenceRows(rows)
  const field = (key: IntelligenceKey) => {
    const row = picked.get(key)
    return row === undefined ? null : provenanced(row)
  }
  return decodeStored(PropertyIntelligence, {
    table: "property_intelligence",
    rowId: propertyId,
  })({
    propertyId,
    coordinates: field("coordinates"),
    epc: field("epc"),
    planning: field("planning"),
    broadband: field("broadband"),
    lastSale: field("lastSale"),
    councilTaxBand: field("councilTaxBand"),
  }).pipe(Effect.orDie)
}

export const loadIntelligence = Effect.fn("ReadModels.loadIntelligence")(function* (
  propertyId: string,
) {
  const db = yield* Database
  const rows = yield* db.query.propertyIntelligence
    .findMany({ where: { propertyId } })
    .pipe(Effect.orDie)
  if (rows.length === 0) return null
  return yield* intelligenceOf(propertyId, rows)
})

export const lockValuationRow = Effect.fn("ReadModels.lockValuationRow")(function* (
  organisationId: string,
  valuationId: string,
) {
  const db = yield* Database
  const sql = db.$client
  yield* sql`
    SELECT id FROM valuations
    WHERE id = ${valuationId} AND organisation_id = ${organisationId}
    FOR UPDATE
  `.pipe(Effect.orDie)
  return yield* findValuationRow(organisationId, valuationId)
})

export const decodeVisitData = (row: VisitRow) =>
  decodeStored(VisitPatch, { table: "valuation_visits", column: "data", rowId: row.valuationId })(
    row.data,
  ).pipe(Effect.orDie)

export const encodeVisitData = (valuationId: string, visit: VisitPatch) =>
  encodeStored(VisitPatch, { table: "valuation_visits", column: "data", rowId: valuationId })(
    visit,
  ).pipe(Effect.orDie)

export const loadVisitRow = Effect.fn("ReadModels.loadVisitRow")(function* (valuationId: string) {
  const db = yield* Database
  return yield* db.query.valuationVisits.findFirst({ where: { valuationId } }).pipe(Effect.orDie)
})

export const legStatusOf = (row: LegRow) =>
  decodeStored(P.LegStatus, { table: "valuation_legs", column: "leg_status", rowId: row.id })(
    row.legStatus,
  ).pipe(Effect.orDie)

export const appointmentStatusOf = (row: AppointmentRow) =>
  decodeStored(P.AppointmentStatus, {
    table: "valuation_appointments",
    column: "status",
    rowId: row.id,
  })(row.status).pipe(Effect.orDie)

export const valuationTypeOf = (row: ValuationRow) =>
  decodeStored(P.ValuationType, { table: "valuations", column: "valuation_type", rowId: row.id })(
    row.valuationType,
  ).pipe(Effect.orDie)
