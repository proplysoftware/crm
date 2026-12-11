import { Option, Schema } from "effect"

import {
  type FactProvenance,
  type LettingsReadiness,
  type PartySummary,
  type ValuationVisit,
  VisitPatch,
} from "@proply/contracts/appraisal"

import { VALUATION_VISIT } from "./config"
import { formatDate, formatPence } from "./format"
import {
  CERTIFICATE_STATUS_LABELS,
  CONDITION_LABELS,
  CONSENT_STATUS_LABELS,
  FURNISHING_LABELS,
  LICENSING_LABELS,
  MOVE_REASON_LABELS,
  OCCUPANCY_LABELS,
  ONWARD_POSITION_LABELS,
  OWNER_PRIORITY_LABELS,
  PROPERTY_TYPE_LABELS,
  RESIDENCE_LABELS,
  TENURE_LABELS,
} from "./labels"

export type VisitDraftPatch = typeof VisitPatch.Type
export type VisitKey = keyof VisitDraftPatch

export interface FactValue<T> {
  readonly value: T | null
  readonly provenance: FactProvenance | null
}

const VisitDraftSchema = Schema.Struct({
  baseVersion: Schema.Int,
  savedAt: Schema.String,
  visit: VisitPatch,
})
export type VisitDraft = typeof VisitDraftSchema.Type

const VisitDraftJson = Schema.fromJsonString(VisitDraftSchema)
const decodeDraft = Schema.decodeUnknownOption(VisitDraftJson)
const encodeDraft = Schema.encodeSync(VisitDraftJson)

function storageKey(valuationId: string): string {
  return `${VALUATION_VISIT.storageKeyPrefix}${valuationId}`
}

export function readVisitDraft(valuationId: string): VisitDraft | null {
  try {
    const raw = window.localStorage.getItem(storageKey(valuationId))
    if (raw === null) return null
    return Option.getOrNull(decodeDraft(raw))
  } catch {
    return null
  }
}

export function writeVisitDraft(valuationId: string, draft: VisitDraft): boolean {
  try {
    window.localStorage.setItem(storageKey(valuationId), encodeDraft(draft))
    return true
  } catch {
    return false
  }
}

export function clearVisitDraft(valuationId: string): void {
  try {
    window.localStorage.removeItem(storageKey(valuationId))
  } catch {
    return
  }
}

export function toVisitPatch(visit: ValuationVisit): VisitDraftPatch {
  const { valuationId: _valuationId, version: _version, updatedAt: _updatedAt, ...patch } = visit
  return patch
}

export function sameValue<T>(a: T, b: T): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}

const VISIT_KEYS: ReadonlyArray<VisitKey> = [
  "ownersPresent",
  "othersPresent",
  "propertyType",
  "bedrooms",
  "bathrooms",
  "receptions",
  "floorAreaSqFt",
  "tenure",
  "leaseYearsRemaining",
  "construction",
  "heating",
  "parking",
  "outsideSpace",
  "conditionByArea",
  "improvements",
  "issues",
  "moveReason",
  "timeframe",
  "onwardPosition",
  "chainNotes",
  "ownerExpectationSalePence",
  "ownerExpectationRentPence",
  "ownerPriorities",
  "competingAgents",
  "objections",
  "questionsAsked",
  "promises",
  "lettingsReadiness",
  "photoMediaIds",
]

export const VISIT_FIELD_LABELS: Record<VisitKey, string> = {
  ownersPresent: "Owners present",
  othersPresent: "Others present",
  propertyType: "Property type",
  bedrooms: "Bedrooms",
  bathrooms: "Bathrooms",
  receptions: "Reception rooms",
  floorAreaSqFt: "Floor area",
  tenure: "Tenure",
  leaseYearsRemaining: "Lease years left",
  construction: "Construction",
  heating: "Heating",
  parking: "Parking",
  outsideSpace: "Outside space",
  conditionByArea: "Condition by area",
  improvements: "Improvements",
  issues: "Issues noted",
  moveReason: "Reason for moving",
  timeframe: "Timeframe",
  onwardPosition: "Onward purchase",
  chainNotes: "Chain notes",
  ownerExpectationSalePence: "Owner expects (sale)",
  ownerExpectationRentPence: "Owner expects (rent)",
  ownerPriorities: "What matters most",
  competingAgents: "Competing agents",
  objections: "Objections",
  questionsAsked: "Questions asked",
  promises: "Promises made",
  lettingsReadiness: "Lettings readiness",
  photoMediaIds: "Photos",
}

export function changedKeys(a: VisitDraftPatch, b: VisitDraftPatch): VisitKey[] {
  return VISIT_KEYS.filter((key) => !sameValue(a[key], b[key]))
}

export function editFact<T>(fact: FactValue<T>, value: T | null): FactValue<T> {
  if (value === null) return { value: null, provenance: null }
  if (fact.provenance === "owner_stated" || fact.provenance === "corrected") {
    return { value, provenance: sameValue(fact.value, value) ? fact.provenance : "corrected" }
  }
  return { value, provenance: "valuer_confirmed" }
}

export function confirmFact<T>(fact: FactValue<T>): FactValue<T> {
  if (fact.value === null) return fact
  return { value: fact.value, provenance: "valuer_confirmed" }
}

const EMPTY_FACT = { value: null, provenance: null } as const

export function emptyLettingsReadiness(): LettingsReadiness {
  return {
    occupancy: EMPTY_FACT,
    tenancyEndsOn: null,
    furnishing: EMPTY_FACT,
    gasSupply: EMPTY_FACT,
    gasSafety: EMPTY_FACT,
    eicr: EMPTY_FACT,
    epc: EMPTY_FACT,
    smokeCoAlarms: EMPTY_FACT,
    licensing: EMPTY_FACT,
    mortgageConsentToLet: EMPTY_FACT,
    leaseSublet: EMPTY_FACT,
    residence: EMPTY_FACT,
    notes: null,
  }
}

export function emptyVisitPatch(): VisitDraftPatch {
  return {
    ownersPresent: [],
    othersPresent: null,
    propertyType: EMPTY_FACT,
    bedrooms: EMPTY_FACT,
    bathrooms: EMPTY_FACT,
    receptions: EMPTY_FACT,
    floorAreaSqFt: EMPTY_FACT,
    tenure: EMPTY_FACT,
    leaseYearsRemaining: EMPTY_FACT,
    construction: null,
    heating: null,
    parking: null,
    outsideSpace: null,
    conditionByArea: [],
    improvements: [],
    issues: null,
    moveReason: EMPTY_FACT,
    timeframe: EMPTY_FACT,
    onwardPosition: EMPTY_FACT,
    chainNotes: null,
    ownerExpectationSalePence: EMPTY_FACT,
    ownerExpectationRentPence: EMPTY_FACT,
    ownerPriorities: [],
    competingAgents: [],
    objections: [],
    questionsAsked: [],
    promises: [],
    lettingsReadiness: null,
    photoMediaIds: [],
  }
}

function joinOrEmpty(items: ReadonlyArray<string>): string {
  return items.length === 0 ? "None" : items.join(", ")
}

function factText<T>(fact: FactValue<T>, render: (value: T) => string): string {
  return fact.value === null ? "Not recorded" : render(fact.value)
}

function certificateText(value: {
  status: keyof typeof CERTIFICATE_STATUS_LABELS
  expiresOn: string | null
}): string {
  return `${CERTIFICATE_STATUS_LABELS[value.status]}${value.expiresOn ? `, expires ${formatDate(value.expiresOn)}` : ""}`
}

function readinessSummary(readiness: LettingsReadiness | null): string {
  if (readiness === null) return "Not recorded"
  return [
    `Occupancy: ${factText(readiness.occupancy, (value) => OCCUPANCY_LABELS[value])}`,
    `Furnishing: ${factText(readiness.furnishing, (value) => FURNISHING_LABELS[value])}`,
    `Gas safety: ${factText(readiness.gasSafety, certificateText)}`,
    `EICR: ${factText(readiness.eicr, certificateText)}`,
    `EPC: ${factText(readiness.epc, (value) => `${value.band ?? "Unknown"}${value.expiresOn ? `, expires ${formatDate(value.expiresOn)}` : ""}`)}`,
    `Alarms: ${factText(readiness.smokeCoAlarms, (value) => CERTIFICATE_STATUS_LABELS[value])}`,
    `Licensing: ${factText(readiness.licensing, (value) => `${LICENSING_LABELS[value.requirement]}, ${CONSENT_STATUS_LABELS[value.status]}`)}`,
    `Mortgage consent: ${factText(readiness.mortgageConsentToLet, (value) => CONSENT_STATUS_LABELS[value])}`,
    `Lease consent: ${factText(readiness.leaseSublet, (value) => CONSENT_STATUS_LABELS[value])}`,
    `Residence: ${factText(readiness.residence, (value) => RESIDENCE_LABELS[value])}`,
  ].join(". ")
}

export function describeVisitField(
  key: VisitKey,
  patch: VisitDraftPatch,
  owners: ReadonlyArray<PartySummary>,
): string {
  switch (key) {
    case "ownersPresent":
      return joinOrEmpty(
        patch.ownersPresent.map(
          (id) => owners.find((owner) => owner.id === id)?.displayName ?? "Unknown owner",
        ),
      )
    case "othersPresent":
      return patch.othersPresent ?? "None"
    case "propertyType":
      return factText(patch.propertyType, (value) => PROPERTY_TYPE_LABELS[value])
    case "bedrooms":
    case "bathrooms":
    case "receptions":
    case "leaseYearsRemaining":
      return factText(patch[key], (value) => String(value))
    case "floorAreaSqFt":
      return factText(patch.floorAreaSqFt, (value) => `${value} sq ft`)
    case "tenure":
      return factText(patch.tenure, (value) => TENURE_LABELS[value])
    case "construction":
    case "heating":
    case "parking":
    case "outsideSpace":
    case "issues":
    case "chainNotes":
      return patch[key] ?? "Not recorded"
    case "conditionByArea":
      return joinOrEmpty(
        patch.conditionByArea.map((item) => `${item.area}: ${CONDITION_LABELS[item.condition]}`),
      )
    case "improvements":
      return joinOrEmpty(
        patch.improvements.map((item) => (item.year ? `${item.item} (${item.year})` : item.item)),
      )
    case "moveReason":
      return factText(patch.moveReason, (value) => MOVE_REASON_LABELS[value])
    case "timeframe":
      return factText(patch.timeframe, (value) => value)
    case "onwardPosition":
      return factText(patch.onwardPosition, (value) => ONWARD_POSITION_LABELS[value])
    case "ownerExpectationSalePence":
    case "ownerExpectationRentPence":
      return factText(patch[key], (value) => formatPence(value))
    case "ownerPriorities":
      return joinOrEmpty(patch.ownerPriorities.map((item) => OWNER_PRIORITY_LABELS[item]))
    case "competingAgents":
      return joinOrEmpty(
        patch.competingAgents.map((item) =>
          item.theirFigurePence === null
            ? item.agency
            : `${item.agency} at ${formatPence(item.theirFigurePence)}`,
        ),
      )
    case "objections":
    case "questionsAsked":
      return joinOrEmpty(patch[key])
    case "promises":
      return joinOrEmpty(
        patch.promises.map((item) =>
          item.dueOn ? `${item.text} by ${formatDate(item.dueOn)}` : item.text,
        ),
      )
    case "lettingsReadiness":
      return readinessSummary(patch.lettingsReadiness)
    case "photoMediaIds":
      return `${patch.photoMediaIds.length} photos`
  }
}

export function mergeVisit(
  mine: VisitDraftPatch,
  theirs: VisitDraftPatch,
  keepMine: ReadonlySet<VisitKey>,
): VisitDraftPatch {
  const merged: VisitDraftPatch = { ...theirs }
  return VISIT_KEYS.reduce<VisitDraftPatch>(
    (acc, key) => (keepMine.has(key) ? { ...acc, [key]: mine[key] } : acc),
    merged,
  )
}
