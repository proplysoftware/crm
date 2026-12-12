import { Effect, type Schema } from "effect"
import { NotFound, type StaffActor } from "@proply/contracts/appraisal"
import {
  AccessLog,
  type Asset,
  ComplianceEvent,
  Delivery,
  Programme,
  ProgrammeDefinition,
  type ProgrammeSummary,
  WorkRequest,
} from "@proply/contracts/compliance"
import {
  and,
  or,
  complianceEvents as eventsTable,
  complianceProgrammes,
  Database,
  eq,
  inArray,
  parties,
  propertyOwners,
} from "@proply/db"
import { conflict, preconditionFailed } from "../appraisal/domain/failures"
import { londonDate } from "../appraisal/domain/dates"
import { decodeStored, hasRole, now, requireBranchAccess, requireRole } from "../platform"
import { templates } from "./config"
import { assess } from "./domain"

export const invalid = (message: string) => preconditionFailed("INVALID_TRANSITION", message)
export const stale = (message: string) => conflict("COMPLIANCE_CONFLICT", message)
export const missing = (entity: string, id: string) => new NotFound({ entity, id })
export const managers = ["admin", "manager"] as const
export const editors = [...managers, "property_manager"] as const
export const editAccess = (actor: StaffActor) => requireRole(actor, editors)
export const readStored = <S extends Schema.Decoder<unknown>>(
  schema: S,
  table: string,
  rowId: string,
  value: unknown,
) => decodeStored(schema, { table, rowId })(value).pipe(Effect.orDie)
export const definitionId = (organisationId: string, code: string) => `${organisationId}:${code}`

export const definitionsFor = Effect.fn("Compliance.definitions")(function* (
  organisationId: string,
) {
  const db = yield* Database
  const rows = yield* db.query.complianceDefinitions
    .findMany({ where: { organisationId } })
    .pipe(Effect.orDie)
  const definitions = new Map(templates.map((d) => [d.code, d]))
  for (const row of rows)
    definitions.set(
      row.code,
      yield* readStored(ProgrammeDefinition, "compliance_programme_defs", row.id, row.settings),
    )
  return [...definitions.values()]
})

const propertyAsset = (p: {
  id: string
  line1: string
  town: string
  postcode: string
  branchId: string
  archivedAt: Date | null
}): Asset => ({
  id: p.id,
  branchId: p.branchId,
  kind: "property",
  label: [p.line1, p.town, p.postcode].filter(Boolean).join(", "),
  archived: p.archivedAt !== null,
})
const blockAsset = (p: { id: string; label: string; branchId: string }): Asset => ({
  id: p.id,
  branchId: p.branchId,
  kind: "block",
  label: p.label,
  archived: false,
})

export const findAsset = Effect.fn("Compliance.asset")(function* (
  organisationId: string,
  propertyId: string | null,
  blockId: string | null,
) {
  const db = yield* Database
  if ((propertyId === null) === (blockId === null))
    return yield* invalid("Choose one property or block.")
  if (propertyId !== null) {
    const p = yield* db.query.properties
      .findFirst({ where: { id: propertyId, organisationId } })
      .pipe(Effect.orDie)
    if (!p) return yield* missing("property", propertyId)
    return propertyAsset(p)
  }
  const b = yield* db.query.complianceBlocks
    .findFirst({ where: { id: blockId ?? "", organisationId } })
    .pipe(Effect.orDie)
  if (!b) return yield* missing("block", blockId ?? "")
  return blockAsset(b)
})

export const ownersOf = Effect.fn("Compliance.owners")(function* (
  organisationId: string,
  propertyIds: readonly string[],
) {
  if (!propertyIds.length) return []
  const db = yield* Database
  return yield* db
    .select({
      id: parties.id,
      name: parties.displayName,
      email: parties.email,
      phone: parties.phone,
      propertyId: propertyOwners.propertyId,
    })
    .from(propertyOwners)
    .innerJoin(parties, eq(propertyOwners.partyId, parties.id))
    .where(
      and(
        inArray(propertyOwners.propertyId, [...propertyIds]),
        eq(parties.organisationId, organisationId),
        eq(propertyOwners.role, "owner"),
      ),
    )
    .pipe(Effect.orDie)
})
export const programmeRow = Effect.fn("Compliance.row")(function* (
  id: string,
  organisationId: string,
  lock: boolean,
) {
  const db = yield* Database
  const q = db
    .select()
    .from(complianceProgrammes)
    .where(
      and(eq(complianceProgrammes.id, id), eq(complianceProgrammes.organisationId, organisationId)),
    )
  const [row] = yield* (lock ? q.for("update") : q).pipe(Effect.orDie)
  if (!row) return yield* missing("compliance_programme", id)
  return yield* readStored(Programme, "compliance_programmes", row.id, row)
})
export const getEvent = Effect.fn("Compliance.event")(function* (
  programmeId: string,
  eventId: string,
) {
  const db = yield* Database
  const row = yield* db.query.complianceEvents
    .findFirst({ where: { id: eventId, programmeId } })
    .pipe(Effect.orDie)
  if (!row) return yield* missing("compliance_event", eventId)
  return yield* readStored(ComplianceEvent, "compliance_events", eventId, row)
})
export const loadCase = Effect.fn("Compliance.load")(function* (p: Programme) {
  const db = yield* Database
  const asset = yield* findAsset(p.organisationId, p.propertyId, p.blockId)
  const definition = yield* db.query.complianceDefinitions
    .findFirst({ where: { id: p.programmeDefId, organisationId: p.organisationId } })
    .pipe(Effect.orDie)
  if (!definition || asset.branchId !== p.branchId)
    return yield* missing("compliance_programme", p.id)
  const def = yield* readStored(
    ProgrammeDefinition,
    "compliance_programme_defs",
    definition.id,
    definition.settings,
  )
  const current = yield* getEvent(p.id, p.mostRecentEventId)
  const verified = p.mostRecentCompliantEventId
    ? yield* getEvent(p.id, p.mostRecentCompliantEventId)
    : null
  const owners = yield* ownersOf(p.organisationId, p.propertyId ? [p.propertyId] : [])
  const at = yield* now
  return {
    p,
    asset,
    def,
    current,
    verified,
    owners,
    ownerIds: owners.map((o) => o.id),
    at,
    today: londonDate(at),
  }
})
export type Case = Effect.Success<ReturnType<typeof loadCase>>
export const authorisedCase = Effect.fn("Compliance.authorised")(function* (
  actor: StaffActor,
  id: string,
  lock = false,
) {
  const p = yield* programmeRow(id, actor.organisationId, lock)
  yield* requireBranchAccess(actor, p.branchId)
  return yield* loadCase(p)
})

export const attemptsOf = Effect.fn("Compliance.attempts")(function* (eventIds: readonly string[]) {
  const db = yield* Database
  if (!eventIds.length) return []
  const rows = yield* db.query.complianceAttempts
    .findMany({ where: { eventId: { in: [...eventIds] } }, orderBy: { attemptNumber: "asc" } })
    .pipe(Effect.orDie)
  return yield* Effect.forEach(rows, (r) =>
    readStored(AccessLog, "compliance_access_attempts", r.eventId, {
      ...r,
      attemptedAt: r.attemptedAt.toISOString(),
    }),
  )
})
export const deliveriesOf = Effect.fn("Compliance.deliveries")(function* (
  eventIds: readonly string[],
) {
  const db = yield* Database
  if (!eventIds.length) return []
  const rows = yield* db.query.complianceDeliveries
    .findMany({ where: { eventId: { in: [...eventIds] } }, orderBy: { servedAt: "desc" } })
    .pipe(Effect.orDie)
  return yield* Effect.forEach(rows, (r) =>
    readStored(Delivery, "compliance_tenant_service", r.eventId, {
      ...r,
      servedAt: r.servedAt.toISOString(),
    }),
  )
})
export const workOf = Effect.fn("Compliance.work")(function* (eventIds: readonly string[]) {
  const db = yield* Database
  if (!eventIds.length) return []
  const rows = yield* db.query.complianceWorkRequests
    .findMany({ where: { eventId: { in: [...eventIds] } } })
    .pipe(Effect.orDie)
  return yield* Effect.forEach(rows, (r) =>
    readStored(WorkRequest, "compliance_work_requests", r.sourceId, {
      ...r,
      completedAt: r.completedAt?.toISOString() ?? null,
    }),
  )
})
export const summaryOf = (
  p: Programme,
  current: ComplianceEvent,
  verified: ComplianceEvent | null,
  def: ProgrammeDefinition,
  asset: Asset,
  owners: readonly string[],
  today: string,
): ProgrammeSummary => {
  const { verified: valid, booked, ...state } = assess(p, current, verified, owners, today)
  return {
    programme: { ...p, ...state, paused: p.paused || asset.archived },
    definition: def,
    address: asset.label,
    stage: current.status,
    dueDate: current.dueDate,
    instructionDate: current.instructionDate,
    deadline: current.data.deadline,
    verified: valid,
    booked,
  }
}

export const listRegister = Effect.fn("Compliance.register")(function* (actor: StaffActor) {
  const db = yield* Database
  const { organisationId } = actor
  const definitions = yield* definitionsFor(organisationId)
  const programmes: ProgrammeSummary[] = []
  const assets: Asset[] = []
  const result = {
    branches: yield* db.query.branches
      .findMany({
        where: { organisationId, id: { in: [...actor.branchIds] } },
        columns: { id: true, name: true },
        orderBy: { name: "asc" },
      })
      .pipe(Effect.orDie),
    definitions,
    programmes,
    assets,
    canManage: hasRole(actor, managers),
    canEdit: hasRole(actor, editors),
  }
  if (!actor.branchIds.length) return result
  const where = { organisationId, branchId: { in: [...actor.branchIds] } }
  const properties = yield* db.query.properties
    .findMany({ where, orderBy: { line1: "asc" } })
    .pipe(Effect.orDie)
  const blocks = yield* db.query.complianceBlocks
    .findMany({ where, orderBy: { label: "asc" } })
    .pipe(Effect.orDie)
  assets.push(...properties.map(propertyAsset), ...blocks.map(blockAsset))
  const rows = yield* db.query.complianceProgrammes
    .findMany({ where, orderBy: { currentExpiryDate: "asc", id: "asc" } })
    .pipe(Effect.orDie)
  if (!rows.length) return result
  const byAsset = new Map(assets.map((a) => [a.id, a]))
  const byDef = new Map(definitions.map((d) => [definitionId(organisationId, d.code), d]))
  const events = yield* db
    .select({ raw: eventsTable })
    .from(complianceProgrammes)
    .innerJoin(
      eventsTable,
      and(
        eq(eventsTable.programmeId, complianceProgrammes.id),
        or(
          eq(eventsTable.id, complianceProgrammes.mostRecentEventId),
          eq(eventsTable.id, complianceProgrammes.mostRecentCompliantEventId),
        ),
      ),
    )
    .where(
      and(
        eq(complianceProgrammes.organisationId, organisationId),
        inArray(complianceProgrammes.branchId, [...actor.branchIds]),
      ),
    )
    .pipe(Effect.orDie)
  const byEvent = new Map<string, ComplianceEvent>()
  for (const { raw } of events)
    byEvent.set(raw.id, yield* readStored(ComplianceEvent, "compliance_events", raw.id, raw))
  const owners = new Map<string, string[]>()
  for (const owner of yield* ownersOf(
    organisationId,
    properties.map((p) => p.id),
  ))
    owners.set(owner.propertyId, [...(owners.get(owner.propertyId) ?? []), owner.id])
  const today = londonDate(yield* now)
  for (const row of rows) {
    const p = yield* readStored(Programme, "compliance_programmes", row.id, row)
    const asset = byAsset.get(p.propertyId ?? p.blockId ?? "")
    const def = byDef.get(p.programmeDefId)
    const current = byEvent.get(p.mostRecentEventId)
    const verified = p.mostRecentCompliantEventId ? byEvent.get(p.mostRecentCompliantEventId) : null
    if (!asset || !def || asset.branchId !== p.branchId) continue
    if (!current || verified === undefined)
      return yield* stale("Register changed. Refresh to load the latest certificates.")
    programmes.push(summaryOf(p, current, verified, def, asset, owners.get(asset.id) ?? [], today))
  }
  return result
})
