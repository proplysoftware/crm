import { Effect } from "effect"

import {
  Conflict,
  type FactProvenance,
  type Pence,
  type StaffActor,
  ValuationVisit,
  type VisitPatch,
  type VisitPromise,
} from "@proply/contracts/appraisal"
import {
  and,
  Database,
  eq,
  inArray,
  properties,
  propertyChangeLog,
  propertyMedia,
  valuationLegs,
  valuations,
  valuationVisits,
} from "@proply/db"

import { Audit } from "../../platform/audit"
import { Ids } from "../../platform/ids"
import { Outbox } from "../../platform/outbox"
import { requireBranchAccess } from "../../platform/policy"
import { decodeStored } from "../../platform/stored"
import { Tasks } from "../../platform/tasks"
import { now, toIso } from "../../platform/time"
import { Transaction } from "../../platform/transaction"
import { TASK_TIMING } from "../config"
import { addMs, emptyVisit, londonDayStart } from "../domain"
import { preconditionFailed } from "../domain/failures"
import { suggestComparables } from "./comparables"
import { loadLatestPack } from "./packs"
import {
  currentAppointment,
  decodeLettingsTerms,
  decodeSalesTerms,
  decodeVisitData,
  encodeLettingsTerms,
  encodeSalesTerms,
  encodeVisitData,
  type LegRow,
  legOfKind,
  loadIntelligence,
  loadPropertyOwners,
  loadValuation,
  loadValuationSummaries,
  loadVisitRow,
  lockValuationRow,
  requireValuationRow,
} from "./read-models"
import { loadInstructionModels } from "./instruction-state"

const CONFIRMED: ReadonlySet<FactProvenance> = new Set(["valuer_confirmed", "corrected"])
const VISIT_STATUSES: ReadonlySet<string> = new Set(["booked", "completed"])
const TERMS_EDITABLE: ReadonlySet<string> = new Set([
  "pending",
  "completed",
  "awaiting_response",
  "deferred",
])

const confirmed = <A>(fact: {
  readonly value: A | null
  readonly provenance: FactProvenance | null
}): A | null =>
  fact.value !== null && fact.provenance !== null && CONFIRMED.has(fact.provenance)
    ? fact.value
    : null

const visitOf = (valuationId: string, version: number, visit: VisitPatch, updatedAt: Date) =>
  decodeStored(ValuationVisit, { table: "valuation_visits", rowId: valuationId })({
    ...visit,
    valuationId,
    version,
    updatedAt: toIso(updatedAt),
  }).pipe(Effect.orDie)

export const loadVisit = Effect.fn("Visits.load")(function* (
  valuationId: string,
  fallbackUpdatedAt: Date,
) {
  const row = yield* loadVisitRow(valuationId)
  if (row === undefined) return yield* visitOf(valuationId, 0, emptyVisit(), fallbackUpdatedAt)
  return yield* visitOf(valuationId, row.version, yield* decodeVisitData(row), row.updatedAt)
})

export const valuationGetVisit = Effect.fn("Visits.get")(function* (
  actor: StaffActor,
  valuationId: string,
) {
  const valuation = yield* requireValuationRow(actor, valuationId)
  return yield* loadVisit(valuationId, valuation.updatedAt)
})

const promiseKey = (valuationId: string, promise: VisitPromise, index: number): string =>
  `promise:${valuationId}:${index}:${promise.dueOn ?? "none"}:${promise.text.trim().toLowerCase()}`

const updateLegExpectation = Effect.fn("Visits.updateLegExpectation")(function* (
  leg: LegRow | undefined,
  expectation: Pence | null,
) {
  if (leg === undefined || expectation === null || !TERMS_EDITABLE.has(leg.legStatus)) return false
  const db = yield* Database
  if (leg.kind === "sales") {
    const terms = yield* decodeSalesTerms(leg)
    if (terms.ownerExpectationPence === expectation) return false
    const next = yield* encodeSalesTerms(leg.id, { ...terms, ownerExpectationPence: expectation })
    yield* db
      .update(valuationLegs)
      .set({ terms: next })
      .where(eq(valuationLegs.id, leg.id))
      .pipe(Effect.orDie)
    return true
  }
  const terms = yield* decodeLettingsTerms(leg)
  if (terms.ownerExpectationPence === expectation) return false
  const next = yield* encodeLettingsTerms(leg.id, { ...terms, ownerExpectationPence: expectation })
  yield* db
    .update(valuationLegs)
    .set({ terms: next })
    .where(eq(valuationLegs.id, leg.id))
    .pipe(Effect.orDie)
  return true
})

export const valuationSaveVisit = Effect.fn("Visits.save")(function* (
  actor: StaffActor,
  valuationId: string,
  expectedVersion: number,
  visit: VisitPatch,
) {
  const db = yield* Database
  const ids = yield* Ids
  const tasks = yield* Tasks
  const outbox = yield* Outbox
  const audit = yield* Audit
  const transaction = yield* Transaction
  const at = yield* now

  yield* transaction.run(
    Effect.gen(function* () {
      const valuation = yield* lockValuationRow(actor.organisationId, valuationId)
      yield* requireBranchAccess(actor, valuation.branchId)
      if (!VISIT_STATUSES.has(valuation.appointmentStatus)) {
        return yield* preconditionFailed(
          "INVALID_TRANSITION",
          "Visit notes can be saved once the appointment is booked.",
          [valuation.appointmentStatus],
        )
      }
      const existing = yield* loadVisitRow(valuationId)
      const currentVersion = existing?.version ?? 0
      if (expectedVersion !== currentVersion) {
        return yield* new Conflict({
          code: "VISIT_VERSION_CONFLICT",
          message: "The visit was saved somewhere else. Reload to see the latest version.",
          existingId: valuationId,
        })
      }

      const appointments = yield* db.query.valuationAppointments
        .findMany({ where: { valuationId } })
        .pipe(Effect.orDie)
      const appointment = currentAppointment(appointments)
      const assignee = appointment?.valuerUserIds[0] ?? actor.userId

      const promises = yield* Effect.forEach(visit.promises, (promise, index) =>
        Effect.gen(function* () {
          if (promise.taskId !== null || promise.dueOn === null) return promise
          const stored = yield* tasks.create({
            organisationId: actor.organisationId,
            branchId: valuation.branchId,
            kind: "promise",
            title: promise.text,
            detail: null,
            dueAt: addMs(londonDayStart(promise.dueOn), TASK_TIMING.workdayStartMs),
            urgent: false,
            assigneeUserId: assignee,
            valuationId,
            instructionId: null,
            legKind: null,
            dedupeKey: promiseKey(valuationId, promise, index),
          })
          return { ...promise, taskId: stored.task.id }
        }),
      )
      const saved: VisitPatch = { ...visit, promises }
      const data = yield* encodeVisitData(valuationId, saved)
      const version = currentVersion + 1
      yield* db
        .insert(valuationVisits)
        .values({ valuationId, version, data })
        .onConflictDoUpdate({ target: valuationVisits.valuationId, set: { version, data } })
        .pipe(Effect.orDie)

      if (saved.photoMediaIds.length > 0) {
        yield* db
          .update(propertyMedia)
          .set({ capturedDuringValuationId: valuationId, visibility: "internal" })
          .where(
            and(
              eq(propertyMedia.organisationId, actor.organisationId),
              eq(propertyMedia.propertyId, valuation.propertyId),
              inArray(propertyMedia.id, [...saved.photoMediaIds]),
            ),
          )
          .pipe(Effect.orDie)
      }

      const property = yield* db.query.properties
        .findFirst({ where: { id: valuation.propertyId } })
        .pipe(Effect.orDie)
      if (property !== undefined) {
        const changes: Array<{
          readonly field: string
          readonly old: string | null
          readonly next: string
        }> = []
        const propertyType = confirmed(saved.propertyType)
        const bedrooms = confirmed(saved.bedrooms)
        const tenure = confirmed(saved.tenure)
        if (propertyType !== null && propertyType !== property.propertyType) {
          changes.push({ field: "propertyType", old: property.propertyType, next: propertyType })
        }
        if (bedrooms !== null && bedrooms !== property.bedrooms) {
          changes.push({
            field: "bedrooms",
            old: property.bedrooms === null ? null : String(property.bedrooms),
            next: String(bedrooms),
          })
        }
        if (tenure !== null && tenure !== property.tenure) {
          changes.push({ field: "tenure", old: property.tenure, next: tenure })
        }
        if (changes.length > 0) {
          yield* db
            .update(properties)
            .set({
              ...(propertyType === null ? {} : { propertyType }),
              ...(bedrooms === null ? {} : { bedrooms }),
              ...(tenure === null ? {} : { tenure }),
            })
            .where(eq(properties.id, property.id))
            .pipe(Effect.orDie)
          const logRows = yield* Effect.forEach(changes, (change) =>
            Effect.map(ids.make("changeLog"), (id) => ({
              id,
              organisationId: actor.organisationId,
              propertyId: property.id,
              userId: actor.userId,
              field: change.field,
              oldValue: change.old,
              newValue: change.next,
            })),
          )
          yield* db.insert(propertyChangeLog).values(logRows).pipe(Effect.orDie)
          yield* outbox.enqueue({
            organisationId: actor.organisationId,
            branchId: property.branchId,
            topic: "property.updated",
            entity: "property",
            entityId: property.id,
          })
        }
      }

      const moveReason = confirmed(saved.moveReason)
      const timeframe = confirmed(saved.timeframe)
      const valuationChanges = {
        ...(moveReason !== null && moveReason !== valuation.moveReason ? { moveReason } : {}),
        ...(timeframe !== null && timeframe !== valuation.desiredMoveTimeframe
          ? { desiredMoveTimeframe: timeframe }
          : {}),
      }
      const legs = yield* db.query.valuationLegs
        .findMany({ where: { valuationId } })
        .pipe(Effect.orDie)
      const salesChanged = yield* updateLegExpectation(
        legOfKind(legs, "sales"),
        confirmed(saved.ownerExpectationSalePence),
      )
      const lettingsChanged = yield* updateLegExpectation(
        legOfKind(legs, "lettings"),
        confirmed(saved.ownerExpectationRentPence),
      )
      if (Object.keys(valuationChanges).length > 0 || salesChanged || lettingsChanged) {
        yield* db
          .update(valuations)
          .set({ ...valuationChanges, version: valuation.version + 1 })
          .where(eq(valuations.id, valuationId))
          .pipe(Effect.orDie)
        yield* outbox.enqueue({
          organisationId: actor.organisationId,
          branchId: valuation.branchId,
          topic: "valuation.updated",
          entity: "valuation",
          entityId: valuationId,
        })
      }

      const arrivedAt = appointment?.arrivedAt ?? null
      const captured =
        arrivedAt !== null &&
        (existing === undefined || existing.updatedAt.getTime() < arrivedAt.getTime())
      yield* outbox.enqueue({
        organisationId: actor.organisationId,
        branchId: valuation.branchId,
        topic: captured ? "valuation.visit.captured" : "valuation.visit.saved",
        entity: "valuation",
        entityId: valuationId,
      })
      yield* audit.record({
        organisationId: actor.organisationId,
        actorUserId: actor.userId,
        entityType: "valuation",
        entityId: valuationId,
        action: "valuation.visit_saved",
        detail: `version ${version}`,
      })
    }),
  )

  return yield* loadVisit(valuationId, at)
})

export const valuationGetPrep = Effect.fn("Visits.getPrep")(function* (
  actor: StaffActor,
  valuationId: string,
) {
  const db = yield* Database
  const valuation = yield* loadValuation(actor, valuationId)
  const propertyId = valuation.property.id
  const primaryLeg = [valuation.salesLeg, valuation.lettingsLeg].find(
    (leg) => leg !== null && leg.legStatus !== "cancelled",
  )
  const [pack, intelligence, suggestedComparables, owners, pastValuationRows, instructionRows] =
    yield* Effect.all([
      loadLatestPack(valuationId),
      loadIntelligence(propertyId),
      primaryLeg === undefined || primaryLeg === null
        ? Effect.succeed([])
        : suggestComparables(actor.organisationId, valuationId, propertyId, primaryLeg.kind),
      loadPropertyOwners(actor.organisationId, propertyId),
      db.query.valuations
        .findMany({
          where: {
            organisationId: actor.organisationId,
            propertyId,
            id: { ne: valuationId },
            branchId: { in: [...actor.branchIds] },
          },
          orderBy: { createdAt: "desc" },
        })
        .pipe(Effect.orDie),
      db.query.instructions
        .findMany({
          where: { organisationId: actor.organisationId, propertyId },
          orderBy: { createdAt: "desc" },
        })
        .pipe(Effect.orDie),
    ])
  return {
    valuation,
    pack,
    intelligence,
    suggestedComparables,
    history: {
      pastValuations: yield* loadValuationSummaries(actor.organisationId, pastValuationRows),
      pastInstructions: yield* loadInstructionModels(actor.organisationId, instructionRows),
    },
    owners,
  }
})
