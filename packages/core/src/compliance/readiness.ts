import { Effect, Schema } from "effect"
import { LettingsServiceLevel, type StaffActor } from "@proply/contracts/appraisal"
import {
  CalendarDay,
  type CertificateCheck,
  ComplianceEvent,
  type ProgrammeDetail,
  ReadinessInput,
  type Readiness,
} from "@proply/contracts/compliance"
import { LIMITS } from "@proply/contracts/lettings"
import { and, Database, eq, inArray, isNull, parties, tenancies, tenancyParties } from "@proply/db"
import { addLondonMonths, londonDate } from "../appraisal/domain/dates"
import { suppliersFor } from "../maintenance/registry"
import { LETTINGS } from "../lettings/config"
import { hasRole, now, requireBranchAccess } from "../platform"
import { assess, deliveryDeadline, hasUnresolvedDefects } from "./domain"
import {
  attemptsOf,
  editors,
  managers,
  authorisedCase,
  type Case,
  deliveriesOf,
  findAsset,
  invalid,
  loadCase,
  missing,
  programmeRow,
  readStored,
  summaryOf,
  workOf,
} from "./repository"

type Scope = {
  organisationId: string
  branchId: string
  propertyId: string | null
  blockId: string | null
}
export const recipientsFor = Effect.fn("Compliance.recipients")(function* (
  scope: Scope,
  today: string,
) {
  const db = yield* Database
  const ids = scope.propertyId
    ? [scope.propertyId]
    : (yield* db.query.complianceUnits
        .findMany({ where: { blockId: scope.blockId ?? "" } })
        .pipe(Effect.orDie)).map((u) => u.propertyId)
  if (!ids.length) return []
  const rows = yield* db
    .select({
      tenancyId: tenancies.id,
      partyId: parties.id,
      name: parties.displayName,
      email: parties.email,
      phone: parties.phone,
      party: tenancyParties,
      startDate: tenancies.startDate,
      status: tenancies.status,
      vacateDate: tenancies.vacateDate,
    })
    .from(tenancies)
    .innerJoin(tenancyParties, eq(tenancies.id, tenancyParties.tenancyId))
    .innerJoin(parties, eq(parties.id, tenancyParties.partyId))
    .where(
      and(
        eq(tenancies.organisationId, scope.organisationId),
        eq(tenancies.branchId, scope.branchId),
        eq(parties.organisationId, scope.organisationId),
        eq(parties.kind, "person"),
        inArray(tenancies.propertyId, ids),
        inArray(tenancies.status, ["open", "active", "ending"]),
        isNull(tenancies.archivedAt),
      ),
    )
    .pipe(Effect.orDie)
  return rows.filter(({ party, startDate, vacateDate, status }) => {
    const day = status === "open" && startDate > today ? startDate : today
    return (
      party.role !== "guarantor" &&
      (!vacateDate || vacateDate >= day) &&
      (!party.movedOutDate || party.movedOutDate >= day) &&
      (!party.movedInDate || party.movedInDate <= day) &&
      (!party.dateOfBirth ||
        addLondonMonths(party.dateOfBirth, LIMITS.adultYears * LETTINGS.monthsPerYear) <= day)
    )
  })
})

export const mandateFor = Effect.fn("Compliance.mandate")(function* (scope: Scope) {
  if (!scope.propertyId) return null
  const db = yield* Database
  const active = yield* db.query.tenancies
    .findMany({
      where: {
        propertyId: scope.propertyId,
        organisationId: scope.organisationId,
        branchId: scope.branchId,
        status: { in: ["active", "ending"] },
        archivedAt: { isNull: true },
      },
    })
    .pipe(Effect.orDie)
  if (!active.length) return null
  const levels = yield* Effect.forEach(active, (t) =>
    readStored(LettingsServiceLevel, "tenancies", t.id, t.serviceLevel),
  )
  const serviceLevel: typeof LettingsServiceLevel.Type = levels.includes("let_only")
    ? "let_only"
    : levels.includes("rent_collection")
      ? "rent_collection"
      : "fully_managed"
  const limits = active.flatMap((t) =>
    t.landlordWalPence === null ? [] : [Number(t.landlordWalPence)],
  )
  return {
    serviceLevel,
    wal: limits.length === active.length ? Math.min(...limits) : null,
    managed: active.every((t) => t.managementAuthority === "agency_managed"),
  }
})

const casesFor = Effect.fn("Compliance.casesFor")(function* (scope: Scope) {
  const db = yield* Database
  const rows = yield* db.query.complianceProgrammes
    .findMany({
      where: {
        organisationId: scope.organisationId,
        branchId: scope.branchId,
        ...(scope.propertyId ? { propertyId: scope.propertyId } : { blockId: scope.blockId ?? "" }),
      },
    })
    .pipe(Effect.orDie)
  return yield* Effect.forEach(rows, (row) =>
    Effect.flatMap(programmeRow(row.id, scope.organisationId, false), loadCase),
  )
})

const checkFor = (c: Case, day: string): CertificateCheck => {
  const { verified, currentExpiryDate, complianceState } = assess(
    c.p,
    c.current,
    c.verified,
    c.ownerIds,
    day,
  )
  const cert = c.verified?.data.certificate
  return {
    programmeId: c.p.id,
    certificateType: c.def.certificateType,
    state: complianceState,
    verified: verified && !c.asset.archived && !c.p.paused,
    inspectionDate: cert?.inspectionDate ?? null,
    expiryDate: currentExpiryDate,
    documentId: cert?.documentId ?? null,
    eventId: c.verified?.id ?? null,
  }
}

export const getComplianceCertificate = Effect.fn("Compliance.certificate")(function* (
  actor: StaffActor,
  input: {
    propertyId: string | null
    blockId: string | null
    certificateType: string
    asOf?: string
  },
) {
  const { organisationId } = actor
  const asset = yield* findAsset(organisationId, input.propertyId, input.blockId)
  yield* requireBranchAccess(actor, asset.branchId)
  const day = input.asOf ?? londonDate(yield* now)
  if (!Schema.is(CalendarDay)(day)) return yield* invalid("Invalid certificate date.")
  const matches = (yield* casesFor({ ...input, organisationId, branchId: asset.branchId }))
    .filter((c) => c.def.certificateType === input.certificateType)
    .map((c) => checkFor(c, day))
  return matches.find((c) => !c.verified) ?? matches[0] ?? null
})

export const getComplianceReadiness = Effect.fn("Compliance.readiness")(function* (
  actor: StaffActor,
  input: ReadinessInput,
) {
  if (!Schema.is(ReadinessInput)(input)) return yield* invalid("Invalid readiness request.")
  const { propertyId, tenancyId } = input
  const db = yield* Database
  const { organisationId } = actor
  const asset = yield* findAsset(organisationId, propertyId, null)
  yield* requireBranchAccess(actor, asset.branchId)
  const scope = { propertyId, blockId: null, organisationId, branchId: asset.branchId }
  const today = londonDate(yield* now)
  const tenancy = tenancyId
    ? yield* db.query.tenancies
        .findFirst({
          where: {
            id: tenancyId,
            propertyId,
            organisationId,
            branchId: asset.branchId,
            archivedAt: { isNull: true },
            status: { in: ["open", "active", "ending"] },
          },
        })
        .pipe(Effect.orDie)
    : null
  if (tenancyId && !tenancy) return yield* missing("tenancy", tenancyId)
  const day = input.asOf ?? (tenancy && tenancy.startDate > today ? tenancy.startDate : today)
  const cases = yield* casesFor(scope)
  const certificates = cases.map((c) => checkFor(c, day))
  const warnings: string[] = []
  const moveInBlockers: string[] = []
  const lettingBlockers: string[] = []
  const recipients = tenancy
    ? (yield* recipientsFor(scope, day)).filter((r) => r.tenancyId === tenancy.id)
    : []
  if (
    tenancy &&
    (!recipients.length ||
      input.adultPartyIds?.some((id) => !recipients.some((r) => r.partyId === id)))
  )
    moveInBlockers.push("Confirm all adult occupiers on this tenancy.")
  if (!tenancy && input.adultPartyIds?.length)
    moveInBlockers.push("A tenancy is required to check delivery.")
  if (asset.archived) {
    moveInBlockers.push("Property archived")
    lettingBlockers.push("Property archived")
  }
  const gas = cases.find((c) => c.def.certificateType === "gas_safety_cp12")
  const electrical = cases.filter((c) =>
    ["electrical_eicr", "electrical_eic"].includes(c.def.certificateType),
  )
  const validElectrical = electrical.find((c) => checkFor(c, day).verified)
  const epc = cases.find((c) => c.def.certificateType === "epc")
  if (!gas) moveInBlockers.push("Gas safety not assessed")
  if (!validElectrical) moveInBlockers.push("Current electrical report required")
  if (!epc) {
    lettingBlockers.push("EPC missing")
    moveInBlockers.push("EPC missing")
  }
  if (
    tenancy?.isHmo &&
    !cases.some(
      (c) =>
        ["hmo_licence", "additional_licensing"].includes(c.def.certificateType) &&
        checkFor(c, day).verified,
    )
  )
    moveInBlockers.push("HMO licence required")
  const deliveries = yield* deliveriesOf(cases.flatMap((c) => (c.verified ? [c.verified.id] : [])))
  for (const c of cases) {
    if (!c.def.isStatutory) continue
    if (c.p.notApplicable) continue
    const check = checkFor(c, day)
    if (electrical.includes(c) && c !== validElectrical && !hasUnresolvedDefects(c.current))
      continue
    if (!check.verified) {
      moveInBlockers.push(c.def.label + " requires verification")
      if (c === epc || c.def.licensing) lettingBlockers.push(c.def.label + " requires verification")
      continue
    }
    if (
      c.verified?.data.remedialProofId &&
      electrical.includes(c) &&
      !c.verified.data.authorityProof
    )
      warnings.push("Electrical remedial proof outstanding for local authority")
    const limit = c.verified?.data.certificate?.licence?.maxOccupiers
    if (limit && recipients.length > limit) moveInBlockers.push("Licence occupancy limit exceeded")
    if (!tenancy) continue
    const required = [
      { id: check.documentId, from: check.inspectionDate },
      { id: c.verified?.data.remedialProofId, from: c.verified?.data.completionDate },
    ]
    let outstanding = false
    let late = false
    for (const r of recipients) {
      for (const { id, from } of required) {
        if (!id || !from) continue
        const receipt = deliveries.find(
          (d) =>
            d.eventId === check.eventId &&
            d.documentId === id &&
            d.tenancyId === tenancyId &&
            d.partyId === r.partyId,
        )
        const served = receipt && londonDate(new Date(receipt.servedAt))
        if (!served || served > day) outstanding = true
        else if (
          served > deliveryDeadline(from, r.party.movedInDate ?? r.startDate, r.status === "open")
        )
          late = true
      }
    }
    if (outstanding) moveInBlockers.push(c.def.label + " delivery outstanding")
    if (late) warnings.push(c.def.label + " delivered late")
  }
  const unit = yield* db.query.complianceUnits
    .findFirst({ where: { propertyId } })
    .pipe(Effect.orDie)
  if (unit) {
    const shared = yield* casesFor({ ...scope, propertyId: null, blockId: unit.blockId })
    for (const c of shared)
      if (c.def.isStatutory && !c.p.notApplicable && !checkFor(c, day).verified)
        warnings.push(c.asset.label + " — " + c.def.label)
  }
  if (tenancy?.tdpStatutoryBreach || tenancy?.section21Blocked)
    warnings.push("Review deposit protection and prescribed information.")
  return { certificates, moveInBlockers, lettingBlockers, warnings } satisfies Readiness
})

export const getProgramme = Effect.fn("Compliance.get")(function* (actor: StaffActor, id: string) {
  const db = yield* Database
  const c = yield* authorisedCase(actor, id)
  const rows = yield* db.query.complianceEvents
    .findMany({ where: { programmeId: id }, orderBy: { cycleNumber: "desc" } })
    .pipe(Effect.orDie)
  const events = yield* Effect.forEach(rows, (r) =>
    readStored(ComplianceEvent, "compliance_events", r.id, r),
  )
  const ids = events.map((e) => e.id)
  const audit = yield* db.query.auditEvents
    .findMany({
      where: {
        organisationId: c.p.organisationId,
        entityId: id,
        entityType: "compliance",
        restricted: false,
      },
      orderBy: { createdAt: "desc" },
    })
    .pipe(Effect.orDie)
  return {
    canEdit: hasRole(actor, editors),
    canManage: hasRole(actor, managers),
    summary: summaryOf(c.p, c.current, c.verified, c.def, c.asset, c.ownerIds, c.today),
    events,
    attempts: yield* attemptsOf(ids),
    deliveries: yield* deliveriesOf(ids),
    work: yield* workOf(ids),
    recipients: (yield* recipientsFor(c.p, c.today)).map(({ tenancyId, partyId, name }) => ({
      tenancyId,
      partyId,
      name,
    })),
    suppliers: (yield* suppliersFor(c.p).pipe(
      Effect.catchTag("RepairError", () => invalid("Cannot read the contractor register.")),
    ))
      .filter((s) => s.active && s.trades.includes(c.def.trade))
      .map((s) => ({ id: s.id, name: s.name })),
    owners: c.owners.map((owner) => ({ id: owner.id, name: owner.name })),
    history: audit.map((a) => ({
      at: a.createdAt.toISOString(),
      actor: a.actorUserId,
      action: a.action,
      detail: a.detail,
    })),
    readiness: c.p.propertyId
      ? yield* getComplianceReadiness(actor, { propertyId: c.p.propertyId })
      : null,
  } satisfies ProgrammeDetail
})
