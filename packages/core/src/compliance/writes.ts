import { createHash } from "node:crypto"
import { Effect, Schema } from "effect"
import { type StaffActor } from "@proply/contracts/appraisal"
import {
  BindProgramme,
  type ChangeProgramme,
  type ComplianceEvent,
  type CreateBlock,
  type CycleData,
  type CycleStatus,
  type Programme,
  type ProgrammeDefinition,
} from "@proply/contracts/compliance"
import {
  and,
  complianceBlocks,
  complianceUnits,
  complianceDefinitions,
  complianceEvents,
  complianceGrants,
  complianceProgrammes,
  complianceReceipts,
  Database,
  eq,
  isNull,
} from "@proply/db"
import { addLondonDays, londonDate } from "../appraisal/domain/dates"
import {
  Audit,
  Ids,
  now,
  Outbox,
  requireBranchAccess,
  requireRole,
  Tasks,
  Transaction,
} from "../platform"
import { COMPLIANCE_CONFIG as C, templates } from "./config"
import { assess } from "./domain"
import { getSupplier } from "../maintenance/registry"
import { mandateFor } from "./readiness"
import {
  type Case,
  definitionId,
  definitionsFor,
  editAccess,
  findAsset,
  invalid,
  loadCase,
  managers,
  missing,
  programmeRow,
  stale,
} from "./repository"

export const digest = (value: string | Buffer) => createHash("sha256").update(value).digest("hex")

export const emit = Effect.fn("Compliance.transition")(function* (
  p: Programme,
  actorId: string | null,
  topic: string,
  detail: string | null = null,
) {
  const audit = yield* Audit
  const outbox = yield* Outbox
  yield* audit.record({
    organisationId: p.organisationId,
    actorUserId: actorId,
    entityType: "compliance",
    entityId: p.id,
    action: topic,
    detail,
  })
  yield* outbox.enqueue(
    {
      organisationId: p.organisationId,
      branchId: p.branchId,
      entity: "compliance",
      entityId: p.id,
      topic,
    },
    { schema: Schema.Struct({ eventId: Schema.String }), value: { eventId: p.mostRecentEventId } },
  )
})

export const task = Effect.fn("Compliance.task")(function* (
  c: Case,
  key: string,
  title: string,
  dueAt = c.at,
  urgent = true,
) {
  const queue = yield* Tasks
  const { organisationId, branchId, id } = c.p
  return yield* queue.create({
    organisationId,
    branchId,
    kind: "compliance",
    title: `${title} — ${c.def.label}`,
    detail: `${c.asset.label}\n/compliance/${id}`,
    dueAt,
    urgent,
    assigneeUserId: null,
    valuationId: null,
    instructionId: null,
    legKind: null,
    dedupeKey: `compliance:${c.current.id}:${key}`,
  })
})

export const closeTasks = Effect.fn("Compliance.closeTasks")(function* (c: Case, key?: string) {
  const db = yield* Database
  const prefix = `compliance:${c.current.id}:`
  const sql = db.$client
  const rows =
    yield* sql`UPDATE tasks SET status='done', completed_at=${c.at} WHERE organisation_id=${c.p.organisationId} AND status='open' AND kind='compliance' AND ${key ? sql`dedupe_key=${prefix + key}` : sql`starts_with(dedupe_key, ${prefix}) AND NOT starts_with(dedupe_key,${prefix + "serve:"})`} RETURNING id`.pipe(
      Effect.flatMap(
        Schema.decodeUnknownEffect(Schema.Array(Schema.Struct({ id: Schema.String }))),
      ),
      Effect.orDie,
    )
  const outbox = yield* Outbox
  for (const row of rows)
    yield* outbox.enqueue({
      organisationId: c.p.organisationId,
      branchId: c.p.branchId,
      entity: "task",
      entityId: row.id,
      topic: "task.completed",
    })
})

export const revoke = Effect.fn("Compliance.revoke")(function* (eventId: string, at: Date) {
  const db = yield* Database
  yield* db
    .update(complianceGrants)
    .set({ revokedAt: at })
    .where(and(eq(complianceGrants.eventId, eventId), isNull(complianceGrants.revokedAt)))
    .pipe(Effect.orDie)
})

export const pending = (
  id: string,
  programmeId: string,
  cycleNumber: number,
  dueDate: string,
  instructionDays: number,
): ComplianceEvent => ({
  id,
  programmeId,
  cycleNumber,
  dueDate,
  instructionDate: addLondonDays(dueDate, -instructionDays),
  status: "pending",
  data: {
    certificate: null,
    review: null,
    previousVerifiedId: null,
    deadline: null,
    remedialProofId: null,
    completionDate: null,
    authorityProof: null,
    cancellationReason: null,
    exemptionInvalidatedAt: null,
    instructionReminderAt: null,
    appointmentDate: null,
    contractorId: null,
    supplierWarning: false,
    approval: null,
    licenceApplication: null,
  },
})

export const transition = (
  event: ComplianceEvent,
  status: CycleStatus,
  patch: Partial<CycleData> = {},
): ComplianceEvent => ({ ...event, status, data: { ...event.data, ...patch } })
export const writeEvent = Effect.fn("Compliance.writeEvent")(function* (e: ComplianceEvent) {
  const db = yield* Database
  yield* db
    .update(complianceEvents)
    .set({ status: e.status, data: e.data, instructionDate: e.instructionDate, dueDate: e.dueDate })
    .where(and(eq(complianceEvents.programmeId, e.programmeId), eq(complianceEvents.id, e.id)))
    .pipe(Effect.orDie)
})
export const nextCycle = Effect.fn("Compliance.nextCycle")(function* (
  c: Case,
  dueDate: string,
  immediate = false,
) {
  const db = yield* Database
  const ids = yield* Ids
  const latest = yield* db.query.complianceEvents
    .findFirst({
      where: { programmeId: c.p.id },
      orderBy: { cycleNumber: "desc" },
      columns: { cycleNumber: true },
    })
    .pipe(Effect.orDie)
  const next = pending(
    yield* ids.make("occurrence"),
    c.p.id,
    (latest?.cycleNumber ?? 0) + 1,
    dueDate,
    immediate ? 0 : c.def.instructionDays,
  )
  yield* db.insert(complianceEvents).values(next).pipe(Effect.orDie)
  return next
})

export const save = Effect.fn("Compliance.save")(function* (
  c: Case,
  changes: {
    current?: ComplianceEvent
    verified?: ComplianceEvent | null
    programme?: Partial<Programme>
  } = {},
) {
  const db = yield* Database
  const current = changes.current ?? c.current
  const verified = changes.verified === undefined ? c.verified : changes.verified
  const p = { ...c.p, ...changes.programme }
  if (current !== c.current && current.id === c.current.id) yield* writeEvent(current)
  const { complianceState, alertBand, currentExpiryDate } = assess(
    p,
    current,
    verified,
    c.ownerIds,
    c.today,
  )
  const updates = {
    ...changes.programme,
    mostRecentEventId: current.id,
    mostRecentCompliantEventId: verified?.id ?? null,
    complianceState,
    alertBand,
    currentExpiryDate,
    version: c.p.version + 1,
  }
  yield* db
    .update(complianceProgrammes)
    .set(updates)
    .where(eq(complianceProgrammes.id, p.id))
    .pipe(Effect.orDie)
  return { ...c, p: { ...p, ...updates }, current, verified }
})

export const replayable = <E, R>(
  actor: StaffActor,
  input: BindProgramme | ChangeProgramme,
  run: Effect.Effect<string, E, R>,
) =>
  Effect.gen(function* () {
    const db = yield* Database
    const transaction = yield* Transaction
    const { organisationId, userId: actorId } = actor
    const { requestId } = input
    const hash = digest(JSON.stringify(input))
    return yield* transaction.run(
      Effect.gen(function* () {
        yield* editAccess(actor)
        yield* db.$client`SELECT pg_advisory_xact_lock(hashtext(${organisationId}),hashtext(${requestId}))`.pipe(
          Effect.orDie,
        )
        const previous = yield* db.query.complianceReceipts
          .findFirst({ where: { organisationId, requestId } })
          .pipe(Effect.orDie)
        if (previous) {
          if (previous.digest !== hash || previous.actorId !== actorId)
            return yield* stale("Request ID already used for a different action.")
          const row = yield* programmeRow(previous.programmeId, organisationId, false)
          yield* requireBranchAccess(actor, row.branchId)
          return row.id
        }
        const programmeId = yield* run
        yield* db
          .insert(complianceReceipts)
          .values({ organisationId, requestId, actorId, programmeId, digest: hash })
          .pipe(Effect.orDie)
        return programmeId
      }),
    )
  })

export const validatePreference = Effect.fn("Compliance.preferred")(function* (
  scope: { organisationId: string; branchId: string },
  def: ProgrammeDefinition,
  id: string | null,
) {
  if (!id) return
  const supplier = yield* getSupplier(scope, id).pipe(
    Effect.catchTag("RepairError", () => invalid("Select a contractor in this branch.")),
  )
  if (!supplier.active || !supplier.trades.includes(def.trade))
    return yield* invalid("Choose an active contractor for the required trade.")
})
export const bindProgramme = Effect.fn("Compliance.bind")(function* (
  actor: StaffActor,
  input: BindProgramme,
) {
  if (!Schema.is(BindProgramme)(input))
    return yield* invalid("Choose one target and valid management terms.")
  return yield* replayable(
    actor,
    input,
    Effect.gen(function* () {
      const { organisationId } = actor
      const db = yield* Database
      const ids = yield* Ids
      const { propertyId, blockId, code } = input
      const asset = yield* findAsset(organisationId, propertyId, blockId)
      yield* requireBranchAccess(actor, asset.branchId)
      if (asset.archived) return yield* invalid("Restore the property first.")
      const def = (yield* definitionsFor(organisationId)).find((d) => d.code === code)
      if (!def) return yield* missing("compliance_definition", code)
      if (def.scope !== "either" && def.scope !== asset.kind)
        return yield* invalid("This certificate is for a different type of asset.")
      const programmeDefId = definitionId(organisationId, code)
      yield* db
        .insert(complianceDefinitions)
        .values({ id: programmeDefId, organisationId, code, settings: def })
        .onConflictDoNothing()
        .pipe(Effect.orDie)
      const id = yield* ids.make("programme")
      const first = pending(yield* ids.make("occurrence"), id, 1, londonDate(yield* now), 0)
      const scope = { organisationId, branchId: asset.branchId, propertyId, blockId }
      if (input.walOverridePence !== null || input.preferredContractorId)
        yield* requireRole(actor, managers)
      yield* validatePreference(scope, def, input.preferredContractorId)
      const mandate = yield* mandateFor(scope)
      const insert = yield* db
        .insert(complianceProgrammes)
        .values({
          ...scope,
          id,
          programmeDefId,
          mostRecentEventId: first.id,
          serviceLevel: blockId ? "fully_managed" : (mandate?.serviceLevel ?? input.serviceLevel),
          walOverridePence: input.walOverridePence,
          preferredContractorId: input.preferredContractorId,
        })
        .onConflictDoNothing()
        .returning({ id: complianceProgrammes.id })
        .pipe(Effect.orDie)
      if (!insert.length) return yield* stale("This programme is already on the register.")
      yield* db.insert(complianceEvents).values(first).pipe(Effect.orDie)
      const c = yield* loadCase(yield* programmeRow(id, organisationId, false))
      yield* emit(c.p, actor.userId, "compliance.programme.bound", def.label)
      if (def.isStatutory && c.p.serviceLevel !== "let_only")
        yield* task(c, "missing", "Obtain missing certificate")
      return id
    }),
  )
})

export const createBlock = Effect.fn("Compliance.block")(function* (
  actor: StaffActor,
  input: CreateBlock,
) {
  yield* requireRole(actor, managers)
  const db = yield* Database
  const ids = yield* Ids
  const tx = yield* Transaction
  const { organisationId } = actor
  return yield* tx.run(
    Effect.gen(function* () {
      const units = yield* Effect.forEach([...new Set(input.propertyIds)], (id) =>
        findAsset(organisationId, id, null),
      )
      const branchId = units[0]?.branchId
      if (!branchId || units.some((u) => u.archived || u.branchId !== branchId))
        return yield* invalid("Select active properties in the same branch.")
      yield* requireBranchAccess(actor, branchId)
      const id = yield* ids.make("complianceBlock")
      const inserted = yield* db
        .insert(complianceBlocks)
        .values({ id, organisationId, branchId, label: input.label, costCode: input.costCode })
        .onConflictDoNothing()
        .returning()
        .pipe(Effect.orDie)
      if (!inserted.length) return yield* stale("This block already exists.")
      const linked = yield* db
        .insert(complianceUnits)
        .values(units.map((u) => ({ propertyId: u.id, blockId: id })))
        .onConflictDoNothing()
        .returning()
        .pipe(Effect.orDie)
      if (linked.length !== units.length)
        return yield* stale("A selected property already belongs to a block.")
      const audit = yield* Audit
      yield* audit.record({
        organisationId,
        actorUserId: actor.userId,
        entityType: "compliance_block",
        entityId: id,
        action: "compliance.block.created",
        detail: input.costCode,
      })
      const outbox = yield* Outbox
      yield* outbox.enqueue({
        organisationId,
        branchId,
        entity: "compliance",
        entityId: id,
        topic: "compliance.block.created",
      })
      return id
    }),
  )
})

export const setDefinition = Effect.fn("Compliance.definition")(function* (
  actor: StaffActor,
  input: Pick<ProgrammeDefinition, "code" | "instructionDays" | "requiresReview">,
) {
  yield* requireRole(actor, managers)
  const { organisationId } = actor
  const db = yield* Database
  const tx = yield* Transaction
  const base = templates.find((t) => t.code === input.code)
  if (!base) return yield* missing("compliance_definition", input.code)
  if (
    input.instructionDays > C.maxOffset ||
    (!input.requiresReview && (base.isStatutory || base.certifications.length))
  )
    return yield* invalid("Check the lead time. Regulated checks require staff review.")
  const settings = {
    ...base,
    requiresReview: input.requiresReview,
    instructionDays: input.instructionDays,
  }
  const id = definitionId(organisationId, base.code)
  return yield* tx.run(
    Effect.gen(function* () {
      yield* db
        .insert(complianceDefinitions)
        .values({ id, organisationId, code: base.code, settings })
        .onConflictDoUpdate({ target: complianceDefinitions.id, set: { settings } })
        .pipe(Effect.orDie)
      const audit = yield* Audit
      yield* audit.record({
        organisationId,
        actorUserId: actor.userId,
        entityType: "compliance_definition",
        entityId: id,
        action: "compliance.definition.updated",
        detail: JSON.stringify(input),
      })
      const outbox = yield* Outbox
      yield* outbox.enqueue({
        organisationId,
        branchId: null,
        topic: "compliance.definition.updated",
        entity: "compliance",
        entityId: id,
      })
      return settings
    }),
  )
})
