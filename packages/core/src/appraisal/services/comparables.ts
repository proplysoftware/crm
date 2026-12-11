import { Effect, Schema } from "effect"

import {
  ComparableEvidence,
  type Coordinates,
  type LegKind,
  MarketSource,
  NotFound,
  PropertyType,
  type SelectedComparableInput,
  type StaffActor,
  TransactionKind,
} from "@proply/contracts/appraisal"
import {
  and,
  comparableEvidence,
  Database,
  desc,
  eq,
  gte,
  inArray,
  marketTransactions,
  or,
  sql,
} from "@proply/db"

import { Audit } from "../../platform/audit"
import { Ids } from "../../platform/ids"
import { Outbox } from "../../platform/outbox"
import { decodeStored } from "../../platform/stored"
import { now } from "../../platform/time"
import { Transaction } from "../../platform/transaction"
import { COMPARABLE_SEARCH, COMPARABLES, GEO } from "../config"
import {
  addLondonMonths,
  checkLegAction,
  type ComparableSubject,
  haversineMetres,
  londonDate,
  type MarketRow,
  outwardCodeOf,
  rankComparables,
} from "../domain"
import { preconditionFailed } from "../domain/failures"
import {
  decodeVisitData,
  legOfKind,
  legStatusOf,
  loadIntelligence,
  loadPropertyRow,
  loadVisitRow,
  type PropertyRow,
  requireValuationRow,
} from "./read-models"

type EvidenceRow = typeof comparableEvidence.$inferSelect

export interface SourcedMarketRow extends MarketRow {
  readonly providerName: string | null
  readonly rentFrequency: string | null
  readonly attribution: string | null
}

const DEGREES_PER_RADIAN = 180 / Math.PI
const isPropertyType = Schema.is(PropertyType)
const isMarketSource = Schema.is(MarketSource)
const isTransactionKind = Schema.is(TransactionKind)

export const transactionKindFor = (leg: LegKind): TransactionKind =>
  leg === "sales" ? "sold" : "let"

export const comparableOf = (row: EvidenceRow) =>
  decodeStored(ComparableEvidence, { table: "comparable_evidence", rowId: row.id })({
    id: row.id,
    legKind: row.legKind,
    marketTransactionId: row.marketTransactionId,
    kind: row.kind,
    source: row.source,
    providerName: row.providerName,
    address: row.address,
    postcode: row.postcode,
    propertyType: row.propertyType,
    bedrooms: row.bedrooms,
    floorAreaSqFt: row.floorAreaSqFt,
    amountPence: row.amountPence,
    rentFrequency: row.rentFrequency,
    transactedOn: row.transactedOn,
    distanceMetres: row.distanceMetres,
    adjustmentPence: row.adjustmentPence,
    adjustmentReason: row.adjustmentReason,
    attribution: row.attribution,
  }).pipe(Effect.orDie)

export const loadComparables = Effect.fn("Comparables.load")(function* (
  valuationId: string,
  leg?: LegKind,
) {
  const db = yield* Database
  const rows = yield* db.query.comparableEvidence
    .findMany({
      where: leg === undefined ? { valuationId } : { valuationId, legKind: leg },
      orderBy: { legKind: "desc", createdAt: "asc", id: "asc" },
    })
    .pipe(Effect.orDie)
  return yield* Effect.forEach(rows, comparableOf)
})

export const subjectCoordinates = Effect.fn("Comparables.subjectCoordinates")(function* (
  property: PropertyRow,
) {
  if (property.latitude !== null && property.longitude !== null) {
    return { latitude: property.latitude, longitude: property.longitude } satisfies Coordinates
  }
  const intelligence = yield* loadIntelligence(property.id)
  return intelligence?.coordinates?.value ?? null
})

export const comparableSubject = Effect.fn("Comparables.subject")(function* (
  property: PropertyRow,
  valuationId: string | null,
  kind: TransactionKind,
) {
  const visitRow = valuationId === null ? undefined : yield* loadVisitRow(valuationId)
  const visit = visitRow === undefined ? null : yield* decodeVisitData(visitRow)
  const propertyType = visit?.propertyType.value ?? property.propertyType
  return {
    coordinates: yield* subjectCoordinates(property),
    outwardCode: outwardCodeOf(property.postcode),
    propertyType: isPropertyType(propertyType) ? propertyType : null,
    bedrooms: visit?.bedrooms.value ?? property.bedrooms,
    kind,
  } satisfies ComparableSubject
})

export const loadMarketRows = Effect.fn("Comparables.loadMarketRows")(function* (
  organisationId: string,
  subject: ComparableSubject,
  at: Date,
) {
  const db = yield* Database
  const cutoff = addLondonMonths(londonDate(at), -COMPARABLES.lookbackMonths)
  const widest = COMPARABLES.searchRadiusMetres * COMPARABLES.radiusWidenFactor
  const outward = eq(marketTransactions.outwardCode, subject.outwardCode)
  const area =
    subject.coordinates === null
      ? outward
      : (() => {
          const { latitude, longitude } = subject.coordinates
          const latDelta = (widest / GEO.earthRadiusMetres) * DEGREES_PER_RADIAN
          const lngDelta =
            latDelta / Math.max(Math.cos(latitude / DEGREES_PER_RADIAN), Number.EPSILON)
          return or(
            outward,
            and(
              sql`${marketTransactions.latitude} BETWEEN ${latitude - latDelta} AND ${latitude + latDelta}`,
              sql`${marketTransactions.longitude} BETWEEN ${longitude - lngDelta} AND ${longitude + lngDelta}`,
            ),
          )
        })()
  const rows = yield* db
    .select()
    .from(marketTransactions)
    .where(
      and(
        or(
          sql`${marketTransactions.organisationId} IS NULL`,
          eq(marketTransactions.organisationId, organisationId),
        ),
        eq(marketTransactions.kind, subject.kind),
        gte(marketTransactions.transactedOn, cutoff),
        area,
      ),
    )
    .orderBy(desc(marketTransactions.transactedOn))
    .limit(COMPARABLE_SEARCH.maxScanRows)
    .pipe(Effect.orDie)
  return rows.flatMap((row): Array<SourcedMarketRow> => {
    if (!isTransactionKind(row.kind) || !isMarketSource(row.source)) return []
    return [
      {
        id: row.id,
        kind: row.kind,
        source: row.source,
        address: row.address,
        postcode: row.postcode,
        latitude: row.latitude,
        longitude: row.longitude,
        propertyType: isPropertyType(row.propertyType) ? row.propertyType : null,
        bedrooms: row.bedrooms,
        floorAreaSqFt: row.floorAreaSqFt,
        amountPence: row.amountPence,
        transactedOn: row.transactedOn,
        providerName: row.providerName,
        rentFrequency: row.rentFrequency,
        attribution: row.attribution,
      },
    ]
  })
})

const requireLeg = Effect.fn("Comparables.requireLeg")(function* (
  valuationId: string,
  leg: LegKind,
) {
  const db = yield* Database
  const legs = yield* db.query.valuationLegs.findMany({ where: { valuationId } }).pipe(Effect.orDie)
  const row = legOfKind(legs, leg)
  if (row === undefined)
    return yield* new NotFound({ entity: "valuation_leg", id: `${valuationId}:${leg}` })
  return row
})

export const suggestComparables = Effect.fn("Comparables.suggest")(function* (
  organisationId: string,
  valuationId: string,
  propertyId: string,
  leg: LegKind,
) {
  const db = yield* Database
  const at = yield* now
  const property = yield* loadPropertyRow(organisationId, propertyId)
  const subject = yield* comparableSubject(property, valuationId, transactionKindFor(leg))
  const rows = yield* loadMarketRows(organisationId, subject, at)
  const selected = yield* db.query.comparableEvidence
    .findMany({ where: { valuationId, legKind: leg } })
    .pipe(Effect.orDie)
  const selectedIds = new Set(
    selected.flatMap((row) => (row.marketTransactionId === null ? [] : [row.marketTransactionId])),
  )
  return rankComparables(subject, rows, at, selectedIds)
})

export const valuationSuggestComparables = Effect.fn("Comparables.suggestForActor")(function* (
  actor: StaffActor,
  valuationId: string,
  leg: LegKind,
) {
  const valuation = yield* requireValuationRow(actor, valuationId)
  yield* requireLeg(valuationId, leg)
  return yield* suggestComparables(actor.organisationId, valuationId, valuation.propertyId, leg)
})

export const valuationListComparables = Effect.fn("Comparables.list")(function* (
  actor: StaffActor,
  valuationId: string,
) {
  yield* requireValuationRow(actor, valuationId)
  return yield* loadComparables(valuationId)
})

export const valuationSetComparables = Effect.fn("Comparables.set")(function* (
  actor: StaffActor,
  valuationId: string,
  leg: LegKind,
  selections: ReadonlyArray<SelectedComparableInput>,
) {
  const valuation = yield* requireValuationRow(actor, valuationId)
  const legRow = yield* requireLeg(valuationId, leg)
  yield* checkLegAction(yield* legStatusOf(legRow), "update_terms")
  const db = yield* Database
  const ids = yield* Ids
  const outbox = yield* Outbox
  const audit = yield* Audit
  const transaction = yield* Transaction
  const kind = transactionKindFor(leg)
  const property = yield* loadPropertyRow(actor.organisationId, valuation.propertyId)
  const origin = yield* subjectCoordinates(property)

  const invalid = selections.flatMap((selection, index) =>
    (selection.marketTransactionId === null) === (selection.manual === null)
      ? [`selections[${index}]`]
      : selection.manual !== null && selection.manual.kind !== kind
        ? [`selections[${index}].manual.kind`]
        : [],
  )
  if (invalid.length > 0) {
    return yield* preconditionFailed(
      "INVALID_TRANSITION",
      "Each comparable needs either a market record or manual details for this leg.",
      invalid,
    )
  }

  const marketIds = selections.flatMap((selection) =>
    selection.marketTransactionId === null ? [] : [selection.marketTransactionId],
  )
  const marketRows =
    marketIds.length === 0
      ? []
      : yield* db
          .select()
          .from(marketTransactions)
          .where(
            and(
              inArray(marketTransactions.id, marketIds),
              or(
                sql`${marketTransactions.organisationId} IS NULL`,
                eq(marketTransactions.organisationId, actor.organisationId),
              ),
            ),
          )
          .pipe(Effect.orDie)
  const marketById = new Map(marketRows.map((row) => [row.id, row]))
  for (const id of marketIds) {
    const row = marketById.get(id)
    if (row === undefined) return yield* new NotFound({ entity: "market_transaction", id })
    if (row.kind !== kind) {
      return yield* preconditionFailed(
        "INVALID_TRANSITION",
        "That record is the wrong kind of transaction for this leg.",
        [id],
      )
    }
  }

  const distanceTo = (latitude: number | null, longitude: number | null) =>
    origin === null || latitude === null || longitude === null
      ? null
      : Math.round(haversineMetres(origin, { latitude, longitude }))

  const values = yield* Effect.forEach(selections, (selection) =>
    Effect.gen(function* () {
      const id = yield* ids.make("comparable")
      const base = {
        id,
        valuationId,
        legKind: leg,
        adjustmentPence: selection.adjustmentPence,
        adjustmentReason: selection.adjustmentReason,
      }
      const market =
        selection.marketTransactionId === null
          ? undefined
          : marketById.get(selection.marketTransactionId)
      if (market !== undefined) {
        return {
          ...base,
          marketTransactionId: market.id,
          kind: market.kind,
          source: market.source,
          providerName: market.providerName,
          address: market.address,
          postcode: market.postcode,
          propertyType: market.propertyType,
          bedrooms: market.bedrooms,
          floorAreaSqFt: market.floorAreaSqFt,
          amountPence: market.amountPence,
          rentFrequency: market.rentFrequency,
          transactedOn: market.transactedOn,
          distanceMetres: distanceTo(market.latitude, market.longitude),
          attribution: market.attribution,
        }
      }
      const manual = selection.manual
      if (manual === null) return yield* Effect.die("Selection has neither market nor manual data")
      return {
        ...base,
        marketTransactionId: null,
        kind: manual.kind,
        source: "manual",
        providerName: null,
        address: manual.address,
        postcode: manual.postcode,
        propertyType: manual.propertyType,
        bedrooms: manual.bedrooms,
        floorAreaSqFt: manual.floorAreaSqFt,
        amountPence: manual.amountPence,
        rentFrequency: manual.rentFrequency,
        transactedOn: manual.transactedOn,
        distanceMetres: null,
        attribution: null,
      }
    }),
  )

  yield* transaction.run(
    Effect.gen(function* () {
      yield* db
        .delete(comparableEvidence)
        .where(
          and(eq(comparableEvidence.valuationId, valuationId), eq(comparableEvidence.legKind, leg)),
        )
        .pipe(Effect.orDie)
      if (values.length > 0) yield* db.insert(comparableEvidence).values(values).pipe(Effect.orDie)
      yield* outbox.enqueue({
        organisationId: actor.organisationId,
        branchId: valuation.branchId,
        topic: "valuation.comparables_updated",
        entity: "valuation",
        entityId: valuationId,
      })
      yield* audit.record({
        organisationId: actor.organisationId,
        actorUserId: actor.userId,
        entityType: "valuation",
        entityId: valuationId,
        action: "valuation.comparables_set",
        detail: `${leg}:${values.length}`,
      })
    }),
  )

  return yield* loadComparables(valuationId, leg)
})
