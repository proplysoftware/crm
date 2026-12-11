import { createHash, randomUUID } from "node:crypto"
import { Effect, Schema } from "effect"
import { NotFound, type StaffActor } from "@proply/contracts/appraisal"
import { ArrearsError, CaseState, Policy, Posting, type Abatement } from "@proply/contracts/arrears"
import {
  and,
  arrearsCases,
  arrearsCommands,
  arrearsCycles,
  Database,
  eq,
  sql,
  tenancies,
} from "@proply/db"
import {
  Audit,
  Outbox,
  Tasks,
  Transaction,
  decodeStored,
  encodeStored,
  requireBranchAccess,
  requireRole,
} from "../platform"
import { defaultPolicy, initialState } from "./rules"

export type Row = typeof arrearsCases.$inferSelect
export interface Scope {
  organisationId: string
  branchId: string
}
export interface TenantScope extends Scope {
  tenancyId: string
}
export interface Account extends TenantScope {
  id: string
  state: CaseState
  policy: Policy
  version: number
}
export const problem = (code: ArrearsError["code"], message: string) =>
  new ArrearsError({ code, message })
export const invalid = (message: string) => problem("INVALID_INPUT", message)
export const blocked = (message: string) => problem("INVALID_TRANSITION", message)
export const sourceError = () =>
  problem("SOURCE_UNAVAILABLE", "Check the linked tenancy, bank and rent records.")
export const transaction = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.flatMap(Transaction, (t) => t.run(effect))
export const scope = (row: Scope) => ({
  organisationId: row.organisationId,
  branchId: row.branchId,
})
export const checkStaff = (actor: StaffActor) =>
  requireRole(actor, ["accounts", "admin", "manager", "negotiator", "property_manager"])
export const checkAccounts = (actor: StaffActor) =>
  requireRole(actor, ["accounts", "manager", "admin"])
export const checkManager = (actor: StaffActor) => requireRole(actor, ["manager", "admin"])
export const digest = (input: unknown) =>
  createHash("sha256")
    .update(JSON.stringify(input, (_, v: unknown) => (typeof v === "bigint" ? v.toString() : v)))
    .digest("hex")
export const event = Effect.fn("Arrears.event")(function* (
  ctx: Scope,
  id: string,
  userId: string | null,
  action: string,
  detail?: string,
) {
  yield* (yield* Audit).record({
    organisationId: ctx.organisationId,
    actorUserId: userId,
    entityType: "arrears",
    entityId: id,
    action,
    detail,
  })
  yield* (yield* Outbox).enqueue({ ...scope(ctx), entity: "ledger", entityId: id, topic: action })
})
export const task = Effect.fn("Arrears.task")(function* (
  account: Account,
  key: string,
  title: string,
  dueAt: Date,
  urgent = true,
) {
  return yield* (yield* Tasks).create({
    ...scope(account),
    kind: "arrears_review",
    title,
    detail: account.tenancyId,
    dueAt,
    urgent,
    assigneeUserId: null,
    valuationId: null,
    instructionId: null,
    legKind: null,
    dedupeKey: ["arrears", account.id, key].join(":"),
  })
})
export const reserve = Effect.fn("Arrears.reserve")(function* (
  actor: StaffActor,
  branchId: string,
  key: string,
  targetId: string,
  input: unknown,
) {
  yield* requireBranchAccess(actor, branchId)
  const db = yield* Database
  const record = {
    organisationId: actor.organisationId,
    branchId,
    actorId: actor.userId,
    targetId,
    key,
    digest: digest(input),
  }
  const [created] = yield* db
    .insert(arrearsCommands)
    .values(record)
    .onConflictDoNothing()
    .returning()
    .pipe(Effect.orDie)
  if (created) return false
  const existing = yield* db.query.arrearsCommands
    .findFirst({ where: { organisationId: actor.organisationId, key } })
    .pipe(Effect.orDie)
  if (
    existing?.actorId !== actor.userId ||
    existing.branchId !== branchId ||
    existing.targetId !== targetId ||
    existing.digest !== record.digest
  )
    return yield* problem("IDEMPOTENCY_CONFLICT", "This key belongs to another request.")
  return true
})
export const decodeCase = Effect.fn("Arrears.decodeCase")(function* (row: Row) {
  const location = { table: "arrears_cases", rowId: row.id }
  const state = yield* decodeStored(
    CaseState,
    location,
  )(row.state).pipe(Effect.mapError(sourceError))
  const policy = yield* decodeStored(
    Policy,
    location,
  )(row.policy).pipe(Effect.mapError(sourceError))
  return {
    ...scope(row),
    tenancyId: row.tenancyId,
    id: row.id,
    version: row.version,
    state,
    policy,
  } satisfies Account
})
export const ensureCase = Effect.fn("Arrears.ensureCase")(function* (ctx: TenantScope) {
  const db = yield* Database
  const t = yield* db.query.tenancies
    .findFirst({ where: { ...scope(ctx), id: ctx.tenancyId, archivedAt: { isNull: true } } })
    .pipe(Effect.orDie)
  if (!t || t.serviceLevel === "let_only")
    return yield* problem("NOT_ELIGIBLE", "No managed tenancy in this branch.")
  const [inserted] = yield* db
    .insert(arrearsCases)
    .values({
      ...scope(ctx),
      tenancyId: ctx.tenancyId,
      id: randomUUID(),
      state: Schema.encodeSync(CaseState)(initialState(randomUUID())),
      policy: Schema.encodeSync(Policy)(defaultPolicy),
    })
    .onConflictDoNothing()
    .returning()
    .pipe(Effect.orDie)
  if (inserted) yield* event(ctx, inserted.id, null, "arrears.monitoring.started")
  const row =
    inserted ??
    (yield* db.query.arrearsCases
      .findFirst({ where: { ...scope(ctx), tenancyId: ctx.tenancyId } })
      .pipe(Effect.orDie))
  if (!row) return yield* sourceError()
  return row.id
})
export const findCase = Effect.fn("Arrears.findCase")(function* (actor: StaffActor, id: string) {
  yield* checkStaff(actor)
  const db = yield* Database
  const row = yield* db.query.arrearsCases
    .findFirst({ where: { organisationId: actor.organisationId, id } })
    .pipe(Effect.orDie)
  if (!row) return yield* new NotFound({ entity: "arrears", id })
  yield* requireBranchAccess(actor, row.branchId)
  return row
})
export const lockCase = Effect.fn("Arrears.lockCase")(function* (id: string, ctx: TenantScope) {
  const db = yield* Database
  const [tenant] = yield* db
    .select({ id: tenancies.id, service: tenancies.serviceLevel })
    .from(tenancies)
    .where(
      and(
        eq(tenancies.id, ctx.tenancyId),
        eq(tenancies.organisationId, ctx.organisationId),
        eq(tenancies.branchId, ctx.branchId),
      ),
    )
    .for("update")
    .pipe(Effect.orDie)
  if (!tenant || tenant.service === "let_only")
    return yield* problem("NOT_ELIGIBLE", "This tenancy is outside rent collection.")
  const [row] = yield* db
    .select()
    .from(arrearsCases)
    .where(
      and(
        eq(arrearsCases.id, id),
        eq(arrearsCases.organisationId, ctx.organisationId),
        eq(arrearsCases.branchId, ctx.branchId),
        eq(arrearsCases.tenancyId, ctx.tenancyId),
      ),
    )
    .for("update")
    .pipe(Effect.orDie)
  if (!row) return yield* sourceError()
  return yield* decodeCase(row)
})
export const save = Effect.fn("Arrears.save")(function* (account: Account, at: Date) {
  const db = yield* Database
  const location = { table: "arrears_cases", rowId: account.id }
  const state = yield* encodeStored(
    CaseState,
    location,
  )(account.state).pipe(Effect.mapError(sourceError))
  const policy = yield* encodeStored(
    Policy,
    location,
  )(account.policy).pipe(Effect.mapError(sourceError))
  yield* db
    .update(arrearsCases)
    .set({ state, policy, version: account.version + 1, reviewedAt: at })
    .where(eq(arrearsCases.id, account.id))
    .pipe(Effect.orDie)
})
export const archivedClaims = Effect.fn("Arrears.archivedClaims")(function* (account: Account) {
  const db = yield* Database
  const rows = yield* db
    .select()
    .from(arrearsCycles)
    .where(
      and(
        eq(arrearsCycles.caseId, account.id),
        sql`jsonb_array_length(${arrearsCycles.snapshot}->'indemnities') > 0`,
      ),
    )
    .orderBy(arrearsCycles.createdAt)
    .pipe(Effect.orDie)
  return yield* Effect.forEach(rows, (row) =>
    Effect.gen(function* () {
      const state = yield* decodeStored(CaseState, { table: "arrears_cycles", rowId: row.id })(
        row.snapshot,
      ).pipe(Effect.mapError(sourceError))
      if (state.cycleId !== row.id || !state.claimReference) return yield* sourceError()
      return { ...account, state }
    }),
  )
})
export const readPostings = Effect.fn("Arrears.readPostings")(function* (account: Account) {
  const db = yield* Database
  const rows = yield* db.query.arrearsPostings
    .findMany({
      where: { caseId: account.id, cycleId: account.state.cycleId },
      orderBy: { createdAt: "asc" },
    })
    .pipe(Effect.orDie)
  return yield* Effect.forEach(rows, (row) =>
    decodeStored(Posting, { table: "arrears_postings", rowId: row.id })(row.posting).pipe(
      Effect.mapError(sourceError),
      Effect.map((value) => ({ ...value, id: row.id, journalId: row.journalId })),
    ),
  )
})
export const mergeAbatement = (s: CaseState, a: Abatement): CaseState => {
  const prior = s.abatements.find((x) => x.decantId === a.decantId)
  if (prior?.endDate || (prior && digest(prior) === digest(a))) return s
  return { ...s, abatements: [...s.abatements.filter((x) => x.decantId !== a.decantId), a] }
}
