import { Schema } from "effect"

import type {
  ComparableCandidate,
  Coordinates,
  MarketSource,
  PropertyType,
  TransactionKind,
} from "@proply/contracts/appraisal"
import { IsoDate, MarketTransactionId, Pence, Postcode } from "@proply/contracts/appraisal"

import { COMPARABLES, GEO } from "../config"
import { DAY_MS } from "../../units"
import { addLondonMonths, londonDate, londonDayStart, msBetween } from "./dates"

const DEGREES_PER_HALF_TURN = 180
const OUTWARD_CODE_TAIL_LENGTH = 3

const toRadians = (degrees: number) => (degrees * Math.PI) / DEGREES_PER_HALF_TURN

export const haversineMetres = (a: Coordinates, b: Coordinates): number => {
  const dLat = toRadians(b.latitude - a.latitude)
  const dLon = toRadians(b.longitude - a.longitude)
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRadians(a.latitude)) * Math.cos(toRadians(b.latitude)) * Math.sin(dLon / 2) ** 2
  return 2 * GEO.earthRadiusMetres * Math.asin(Math.min(1, Math.sqrt(h)))
}

export interface ComparableSubject {
  readonly coordinates: Coordinates | null
  readonly outwardCode: string
  readonly propertyType: PropertyType | null
  readonly bedrooms: number | null
  readonly kind: TransactionKind
}

export interface MarketRow {
  readonly id: string
  readonly kind: TransactionKind
  readonly source: MarketSource
  readonly address: string
  readonly postcode: string
  readonly latitude: number | null
  readonly longitude: number | null
  readonly propertyType: PropertyType | null
  readonly bedrooms: number | null
  readonly floorAreaSqFt: number | null
  readonly amountPence: number
  readonly transactedOn: string
}

export const outwardCodeOf = (postcode: string): string => {
  const compact = postcode.replace(/\s+/g, "").toUpperCase()
  return compact.length > OUTWARD_CODE_TAIL_LENGTH
    ? compact.slice(0, -OUTWARD_CODE_TAIL_LENGTH)
    : compact
}

const isPostcode = Schema.is(Postcode)
const isIsoDate = Schema.is(IsoDate)
const isPence = Schema.is(Pence)
const isMarketTransactionId = Schema.is(MarketTransactionId)

interface Located {
  readonly row: MarketRow
  readonly distanceMetres: number | null
}

interface Ranked {
  readonly candidate: ComparableCandidate
  readonly similarity: number
  readonly own: boolean
}

const unit = (value: number) => Math.min(1, Math.max(0, value))

const daysBetween = (from: string, to: string) =>
  Math.round(msBetween(londonDayStart(from), londonDayStart(to)) / DAY_MS)

const similarityOf = (subject: ComparableSubject, row: MarketRow): number => {
  const weights = COMPARABLES.scoreWeights
  const typePoints =
    subject.propertyType !== null && row.propertyType === subject.propertyType
      ? weights.propertyType
      : 0
  if (subject.bedrooms === null || row.bedrooms === null) return typePoints
  const gap = Math.abs(subject.bedrooms - row.bedrooms)
  const bedroomPoints =
    gap === 0
      ? weights.bedrooms
      : gap === 1
        ? weights.bedrooms * COMPARABLES.bedroomNearMatchShare
        : 0
  return typePoints + bedroomPoints
}

export const rankComparables = (
  subject: ComparableSubject,
  rows: ReadonlyArray<MarketRow>,
  now: Date,
  selectedIds: ReadonlySet<string>,
): ReadonlyArray<ComparableCandidate> => {
  const today = londonDate(now)
  const cutoff = addLondonMonths(today, -COMPARABLES.lookbackMonths)
  const lookbackDays = Math.max(1, daysBetween(cutoff, today))
  const subjectOutward = subject.outwardCode.replace(/\s+/g, "").toUpperCase()

  const located: ReadonlyArray<Located> = rows
    .filter(
      (row) => row.kind === subject.kind && row.transactedOn >= cutoff && row.transactedOn <= today,
    )
    .map((row) => ({
      row,
      distanceMetres:
        subject.coordinates !== null && row.latitude !== null && row.longitude !== null
          ? haversineMetres(subject.coordinates, {
              latitude: row.latitude,
              longitude: row.longitude,
            })
          : null,
    }))

  const withinRadius = (radius: number) =>
    located.filter((entry) =>
      entry.distanceMetres === null
        ? outwardCodeOf(entry.row.postcode) === subjectOutward
        : entry.distanceMetres <= radius,
    )

  const firstPass = withinRadius(COMPARABLES.searchRadiusMetres)
  const widened = firstPass.length < COMPARABLES.minPerLeg
  const radius = widened
    ? COMPARABLES.searchRadiusMetres * COMPARABLES.radiusWidenFactor
    : COMPARABLES.searchRadiusMetres
  const inArea = widened ? withinRadius(radius) : firstPass

  const ranked: Array<Ranked> = []
  for (const { row, distanceMetres } of inArea) {
    const { id, postcode, transactedOn, amountPence } = row
    if (
      !isMarketTransactionId(id) ||
      !isPostcode(postcode) ||
      !isIsoDate(transactedOn) ||
      !isPence(amountPence)
    ) {
      continue
    }
    const weights = COMPARABLES.scoreWeights
    const similarity = similarityOf(subject, row)
    const proximity =
      distanceMetres === null ? 0 : weights.distance * unit(1 - distanceMetres / radius)
    const recency = weights.recency * unit(1 - daysBetween(transactedOn, today) / lookbackDays)
    ranked.push({
      similarity,
      own: row.source === "agency_completed",
      candidate: {
        marketTransactionId: id,
        kind: row.kind,
        source: row.source,
        address: row.address,
        postcode,
        propertyType: row.propertyType,
        bedrooms: row.bedrooms,
        floorAreaSqFt: row.floorAreaSqFt,
        amountPence,
        transactedOn,
        distanceMetres: distanceMetres === null ? null : Math.round(distanceMetres),
        score: similarity + proximity + recency,
        alreadySelected: selectedIds.has(id),
      },
    })
  }

  return ranked
    .toSorted(
      (a, b) =>
        b.similarity - a.similarity ||
        Number(b.own) - Number(a.own) ||
        b.candidate.score - a.candidate.score ||
        b.candidate.transactedOn.localeCompare(a.candidate.transactedOn) ||
        a.candidate.marketTransactionId.localeCompare(b.candidate.marketTransactionId),
    )
    .slice(0, COMPARABLES.maxCandidates)
    .map((entry) => entry.candidate)
}

export const adjustedRange = (
  comparables: ReadonlyArray<{ readonly amountPence: number; readonly adjustmentPence: number }>,
): { readonly lowPence: number; readonly highPence: number } | null => {
  if (comparables.length === 0) return null
  const adjusted = comparables.map((comparable) =>
    Math.max(0, comparable.amountPence + comparable.adjustmentPence),
  )
  return { lowPence: Math.min(...adjusted), highPence: Math.max(...adjusted) }
}
