import { LETTINGS } from "./config"
import { Effect, Schema } from "effect"
import { Forbidden, NotFound, type StaffActor } from "@proply/contracts/appraisal"
import { Day, LIMITS, TenancySnapshot, type RentInterval } from "@proply/contracts/lettings"
import {
  and,
  Database,
  eq,
  inArray,
  isNull,
  lte,
  parties,
  tenancies,
  tenancyParties,
} from "@proply/db"
import { addLondonDays, addLondonMonths, londonDate } from "../appraisal/domain/dates"
import { decodeStored, now, requireBranchAccess, requireRole, toIsoOrNull } from "../platform"

export const requireLettingsAccess = (actor: StaffActor) =>
  requireRole(actor, ["manager", "admin", "accounts", "negotiator"])

const readTenancy = Effect.fn("Lettings.readTenancy")(function* (
  actor: StaffActor,
  tenancyId: string,
  activeOnly: boolean,
) {
  const db = yield* Database
  const rows = yield* db
    .select({ tenancy: tenancies, party: tenancyParties })
    .from(tenancies)
    .innerJoin(tenancyParties, eq(tenancyParties.tenancyId, tenancies.id))
    .where(
      and(
        eq(tenancies.organisationId, actor.organisationId),
        eq(tenancies.id, tenancyId),
        activeOnly ? and(eq(tenancies.status, "active"), isNull(tenancies.archivedAt)) : undefined,
      ),
    )
    .pipe(Effect.orDie)
  const t = rows[0]?.tenancy
  if (!t) return yield* new NotFound({ entity: "tenancy", id: tenancyId })
  yield* requireBranchAccess(actor, t.branchId)
  return yield* decodeStored(Schema.toType(TenancySnapshot), { table: "tenancies", rowId: t.id })({
    ...t,
    activatedAt: toIsoOrNull(t.activatedAt),
    cancelledAt: toIsoOrNull(t.cancelledAt),
    terminatedAt: toIsoOrNull(t.terminatedAt),
    depositReceivedAt: toIsoOrNull(t.depositReceivedAt),
    depositProtectedAt: toIsoOrNull(t.depositProtectedAt),
    prescribedInfoServedAt: toIsoOrNull(t.prescribedInfoServedAt),
    parties: rows.map((r) => r.party),
  }).pipe(Effect.orDie)
})

export const getTenancy = Effect.fn("Lettings.getTenancy")(function* (
  actor: StaffActor,
  tenancyId: string,
) {
  yield* requireLettingsAccess(actor)
  return yield* readTenancy(actor, tenancyId, false)
})

export const getTenancyForDecant = Effect.fn("Lettings.getTenancyForDecant")(function* (
  actor: StaffActor,
  tenancyId: string,
) {
  yield* requireRole(actor, ["admin", "manager", "negotiator", "property_manager"])
  const t = yield* readTenancy(actor, tenancyId, true)
  return {
    id: t.id,
    organisationId: t.organisationId,
    branchId: t.branchId,
    propertyId: t.propertyId,
    landlordPartyId: t.landlordPartyId,
    leadTenantId: t.leadTenantId,
    reference: t.reference,
    status: t.status,
    serviceLevel: t.serviceLevel,
    startDate: t.startDate,
    originalTermStartDate: t.originalTermStartDate,
    vacateDate: t.vacateDate,
    rentPence: t.rentPence,
    rentFrequencyUnit: t.rentFrequencyUnit,
    rentFrequencyCount: t.rentFrequencyCount,
    depositPence: t.depositPence,
    tdpReference: t.tdpReference,
    prescribedInfoServedAt: t.prescribedInfoServedAt,
    depositProtectedAt: t.depositProtectedAt,
    tdpStatutoryBreach: t.tdpStatutoryBreach,
    parties: t.parties
      .filter((p) => p.role !== "guarantor")
      .map(({ partyId, role, movedInDate, movedOutDate }) => ({
        partyId,
        role,
        movedInDate,
        movedOutDate,
      })),
  } as const
})

export interface OccupancyScope {
  readonly organisationId: string
  readonly branchId: string
  readonly propertyId: string
  readonly visitDate?: string
}
const occupancyReaders: readonly string[] = [
  "admin",
  "manager",
  "negotiator",
  "valuer",
  "property_manager",
]
export const listActiveOccupiers = Effect.fn("Lettings.listActiveOccupiers")(function* (
  actor: StaffActor,
  scope: OccupancyScope,
) {
  yield* requireBranchAccess(actor, scope.branchId)
  if (scope.organisationId !== actor.organisationId)
    return yield* new NotFound({ entity: "property", id: scope.propertyId })
  const db = yield* Database
  if (!occupancyReaders.includes(actor.role))
    return yield* new Forbidden({ reason: "Occupancy access required." })
  const property = yield* db.query.properties
    .findFirst({ where: { id: scope.propertyId, organisationId: actor.organisationId } })
    .pipe(Effect.orDie)
  if (!property) return yield* new NotFound({ entity: "property", id: scope.propertyId })
  yield* requireBranchAccess(actor, property.branchId)
  const today = scope.visitDate ?? londonDate(yield* now)
  if (!Schema.is(Day)(today))
    return yield* new Forbidden({ reason: "A valid visit date is required." })
  const rows = yield* db
    .select({
      tenancyId: tenancies.id,
      party: tenancyParties,
      kind: parties.kind,
      vacate: tenancies.vacateDate,
      branchId: tenancies.branchId,
    })
    .from(tenancies)
    .innerJoin(tenancyParties, eq(tenancyParties.tenancyId, tenancies.id))
    .innerJoin(parties, eq(parties.id, tenancyParties.partyId))
    .where(
      and(
        eq(tenancies.organisationId, actor.organisationId),
        eq(parties.organisationId, actor.organisationId),
        lte(tenancies.startDate, today),
        eq(tenancies.propertyId, scope.propertyId),
        inArray(tenancies.status, ["active", "ending"]),
        isNull(tenancies.archivedAt),
      ),
    )
    .pipe(Effect.orDie)
  const occupants = new Map<string, string[]>()
  for (const { tenancyId, party, kind, vacate, branchId } of rows) {
    if (vacate && vacate < today) continue
    yield* requireBranchAccess(actor, branchId)
    const ids = occupants.get(tenancyId) ?? []
    occupants.set(tenancyId, ids)
    if (
      kind !== "person" ||
      party.role === "guarantor" ||
      (party.movedOutDate && party.movedOutDate < today) ||
      (party.movedInDate && party.movedInDate > today)
    )
      continue
    if (
      party.dateOfBirth &&
      addLondonMonths(party.dateOfBirth, LIMITS.adultYears * LETTINGS.monthsPerYear) > today
    )
      continue
    ids.push(party.partyId)
  }
  return Array.from(occupants, ([tenancyId, partyIds]) => ({ tenancyId, partyIds }))
})

export const nextRentDate = (start: string, terms: RentInterval): string =>
  terms.rentFrequencyUnit === "weekly"
    ? addLondonDays(start, terms.rentFrequencyCount * LETTINGS.daysPerWeek)
    : addLondonMonths(start, terms.rentFrequencyCount)

export const firstDemand = (tenancyId: string, start: string, terms: RentInterval) => ({
  amountPence: terms.rentPence,
  dueDate: start,
  nextDueDate: nextRentDate(start, terms),
  idempotencyKey: `rent:${tenancyId}:${start}`,
})

export const annualRent = (terms: RentInterval) => ({
  numerator:
    terms.rentPence *
    BigInt(terms.rentFrequencyUnit === "weekly" ? LETTINGS.weeksPerYear : LETTINGS.monthsPerYear),
  denominator: BigInt(terms.rentFrequencyCount),
})

export const depositCaps = (terms: RentInterval) => {
  const { numerator, denominator } = annualRent(terms)
  const weeks =
    numerator < LETTINGS.highRentThreshold * denominator
      ? LETTINGS.depositWeeks
      : LETTINGS.highDepositWeeks
  return {
    holdingPence: numerator / (BigInt(LETTINGS.weeksPerYear) * denominator),
    depositPence: (numerator * weeks) / (BigInt(LETTINGS.weeksPerYear) * denominator),
  }
}
