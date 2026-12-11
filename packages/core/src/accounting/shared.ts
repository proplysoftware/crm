import { createHash, randomUUID } from "node:crypto"
import { Effect, Schema } from "effect"
import { AccountingError, Key } from "@proply/contracts/accounting"
import type { StaffActor } from "@proply/contracts/appraisal"
import type { DomainEntity } from "@proply/contracts/events"
import { Database, accountingRequests, branches, eq, and, properties, tenancies } from "@proply/db"
import { Audit, Outbox, Transaction, hasBranchAccess, hasRole, now } from "../platform"
import { londonDate } from "../appraisal/domain/dates"

export interface Scope {
  organisationId: string
  branchId: string
}
export interface Context extends Scope {
  userId: string | null
}
export interface BranchInput {
  branchId: string
}
export interface PropertyInput extends BranchInput {
  propertyId: string
}
export interface TenancyInput extends BranchInput {
  tenancyId: string
}
export interface Mutation extends BranchInput {
  idempotencyKey: string
}
export const id = () => randomUUID()
export const hash = (value: string | Uint8Array) => createHash("sha256").update(value).digest("hex")
export const today = Effect.map(now, londonDate)
export const fail = (message: string, code = "INVALID", status: AccountingError["status"] = 422) =>
  new AccountingError({ message, code, status })
export const locked = (message: string, code = "LOCKED") => fail(message, code, 409)
export const missing = (name: string) => fail(name + " not found.", "NOT_FOUND", 404)
export const denied = () => fail("You do not have permission for this action.", "FORBIDDEN", 403)
export const unavailable = (message: string) => fail(message, "UNAVAILABLE", 503)
export const manager = (actor: StaffActor) => hasRole(actor, ["admin", "manager"])
export const scope = (ctx: Scope) => ({
  organisationId: ctx.organisationId,
  branchId: ctx.branchId,
})
export const access = Effect.fn("Accounts.access")(function* (
  actor: StaffActor,
  branchId: string,
  area: "ledger" | "document" | "complaint" = "ledger",
) {
  if (
    !hasBranchAccess(actor, branchId) ||
    (area === "ledger" && !manager(actor) && actor.role !== "accounts") ||
    (area === "complaint" && !manager(actor))
  )
    return yield* denied()
  const ctx: Context = { organisationId: actor.organisationId, branchId, userId: actor.userId }
  yield* checkBranch(ctx)
  return ctx
})
export const checkBranch = Effect.fn(function* (ctx: Scope) {
  const db = yield* Database
  const [branch] = yield* db
    .select()
    .from(branches)
    .where(and(eq(branches.id, ctx.branchId), eq(branches.organisationId, ctx.organisationId)))
    .pipe(Effect.orDie)
  if (!branch) return yield* missing("Branch")
  return branch
})
export const propertyLock = Effect.fn(function* (ctx: Scope, propertyId: string) {
  const db = yield* Database
  const [row] = yield* db
    .select()
    .from(properties)
    .where(
      and(
        eq(properties.id, propertyId),
        eq(properties.organisationId, ctx.organisationId),
        eq(properties.branchId, ctx.branchId),
      ),
    )
    .for("update")
    .pipe(Effect.orDie)
  if (!row) return yield* missing("Property")
  return row
})
export const tenancy = Effect.fn(function* (ctx: Scope, tenancyId: string) {
  const db = yield* Database
  const [row] = yield* db
    .select()
    .from(tenancies)
    .where(
      and(
        eq(tenancies.id, tenancyId),
        eq(tenancies.organisationId, ctx.organisationId),
        eq(tenancies.branchId, ctx.branchId),
      ),
    )
    .for("update")
    .pipe(Effect.orDie)
  if (!row) return yield* missing("Tenancy")
  return row
})
export const emit = Effect.fn("Accounts.emit")(function* (
  ctx: Context,
  entity: DomainEntity,
  entityId: string,
  topic: string,
  detail?: string,
) {
  const db = yield* Database
  yield* (yield* Audit).record({
    organisationId: ctx.organisationId,
    actorUserId: ctx.userId,
    entityType: entity,
    entityId,
    action: topic,
    detail,
    restricted: entity === "complaint",
  })
  yield* (yield* Outbox).enqueue({ ...scope(ctx), entity, entityId, topic })
  const sql = db.$client
  yield* sql`select pg_notify('proply_events',${topic})`.pipe(Effect.orDie)
})
export const atomic = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.flatMap(Transaction, (tx) => tx.run(effect))
export const lock = Effect.fn(function* (key: string) {
  const sql = (yield* Database).$client
  yield* sql`select pg_advisory_xact_lock(hashtextextended(${key},0))`.pipe(Effect.orDie)
})
const serialise = (input: unknown) =>
  JSON.stringify(input, (_, v: unknown) => {
    if (typeof v === "bigint") return v.toString()
    if (v !== null && typeof v === "object" && !Array.isArray(v))
      return Object.fromEntries(Object.entries(v).toSorted(([a], [b]) => a.localeCompare(b)))
    return v
  })
export const once = <E, R>(
  ctx: Context,
  key: string,
  action: string,
  input: unknown,
  run: Effect.Effect<string, E, R>,
) =>
  atomic(
    Effect.gen(function* () {
      if (!Schema.is(Key)(key))
        return yield* fail("Provide a valid Idempotency-Key.", "IDEMPOTENCY_REQUIRED", 400)
      const db = yield* Database
      const digest = hash(serialise([action, input]))
      const where = { ...scope(ctx), key }
      yield* lock(serialise(where))
      const prior = yield* db.query.accountingRequests.findFirst({ where }).pipe(Effect.orDie)
      if (prior) {
        if (prior.digest !== digest)
          return yield* locked(
            "This key was already used for a different request.",
            "IDEMPOTENCY_MISMATCH",
          )
        return { id: prior.resultId }
      }
      const resultId = yield* run
      yield* db
        .insert(accountingRequests)
        .values({ ...where, digest, resultId })
        .pipe(Effect.orDie)
      return { id: resultId }
    }),
  )
export const financial = <I extends Mutation, E, R>(
  actor: StaffActor,
  schema: Schema.Decoder<I>,
  input: I,
  action: string,
  run: (ctx: Context) => Effect.Effect<string, E, R>,
) =>
  Effect.gen(function* () {
    const ctx = yield* access(actor, input.branchId)
    if (!Schema.is(Schema.toType(schema))(input)) return yield* fail("Invalid financial request.")
    return yield* once(ctx, input.idempotencyKey, action, input, run(ctx))
  })
