import { createHash, randomUUID } from "node:crypto"
import { Effect, Schema } from "effect"
import type { StaffActor } from "@proply/contracts/appraisal"
import { LedgerEvent, Snapshot, StoredItems, type PayoutResult } from "@proply/contracts/payouts"
import {
  and,
  asc,
  branches,
  Database,
  eq,
  inArray,
  properties,
  payoutStatements,
  type payoutSchedules,
  type payoutCycles,
} from "@proply/db"
import { Audit, Outbox, Tasks, requireBranchAccess, requireRole, now } from "../platform"
import { londonDate } from "../appraisal/domain/dates"
import { PAYOUTS as C } from "./config"
import { failure, missing } from "./domain"
import { ledger } from "./ledger"

export type ScheduleRow = typeof payoutSchedules.$inferSelect
export type Statement = typeof payoutStatements.$inferSelect
export type Cycle = typeof payoutCycles.$inferSelect
export const topUpRef = (id: string) =>
  ("TOP-" + id.replaceAll("-", "")).slice(0, C.maxReferenceLength).toUpperCase()
export const makeId = () => randomUUID()
export const digest = (data: string | Uint8Array) => createHash("sha256").update(data).digest("hex")
export const fingerprint = <T>(data: T) =>
  digest(JSON.stringify(data, (_, value) => (typeof value === "bigint" ? value.toString() : value)))
export const invalidStored = () =>
  failure("INTEGRITY_ERROR", "A stored payout record failed validation.")
export const decodeSnapshot = (row: Statement) =>
  Schema.decodeUnknownEffect(Snapshot)(row.snapshot).pipe(Effect.mapError(invalidStored))
export const decodeItems = (row: Cycle) =>
  Schema.decodeUnknownEffect(StoredItems)(row.sources).pipe(Effect.mapError(invalidStored))
export const result = (id: string, related: readonly string[] = []): PayoutResult => ({
  id,
  related,
})

export const contextFor = Effect.fn("Payout.context")(function* (
  actor: StaffActor,
  branchId: string,
  automated = false,
) {
  yield* requireRole(actor, ["admin", "manager", "accounts"])
  yield* requireBranchAccess(actor, branchId)
  const db = yield* Database
  const at = yield* now
  const scope = { organisationId: actor.organisationId, branchId }
  return { actor, db, ledger, at, automated, today: londonDate(at), scope }
})
export type Desk = Effect.Success<ReturnType<typeof contextFor>>
export const lockProperties = Effect.fn("Payout.lockProperties")(function* (
  ctx: Desk,
  ids: readonly string[],
) {
  const unique = [...new Set(ids)]
  const rows = yield* ctx.db
    .select()
    .from(properties)
    .where(
      and(
        eq(properties.organisationId, ctx.scope.organisationId),
        eq(properties.branchId, ctx.scope.branchId),
        inArray(properties.id, unique),
      ),
    )
    .orderBy(asc(properties.id))
    .for("update")
    .pipe(Effect.orDie)
  if (rows.length !== unique.length) return yield* missing()
  return rows
})
export const getPlan = Effect.fn("Payout.getPlan")(function* (ctx: Desk, propertyId: string) {
  const plan = yield* ctx.db.query.payoutSchedules
    .findFirst({ where: { ...ctx.scope, propertyId } })
    .pipe(Effect.orDie)
  if (!plan) return yield* missing()
  return plan
})
export const findStatement = Effect.fn("Payout.findStatement")(function* (ctx: Desk, id: string) {
  const row = yield* ctx.db.query.payoutStatements
    .findFirst({ where: { ...ctx.scope, id } })
    .pipe(Effect.orDie)
  if (!row) return yield* missing()
  yield* lockProperties(ctx, [row.propertyId])
  const [locked] = yield* ctx.db
    .select()
    .from(payoutStatements)
    .where(eq(payoutStatements.id, id))
    .for("update")
    .pipe(Effect.orDie)
  if (!locked) return yield* missing()
  return locked
})
export const signal = Effect.fn("Payout.signal")(function* (
  ctx: Desk,
  topic: string,
  payload: LedgerEvent,
) {
  const audit = yield* Audit
  const outbox = yield* Outbox
  const encoded = yield* Schema.encodeEffect(LedgerEvent)(payload).pipe(
    Effect.mapError(invalidStored),
  )
  yield* audit.record({
    organisationId: ctx.actor.organisationId,
    actorUserId: ctx.automated ? null : ctx.actor.userId,
    entityType: "ledger",
    entityId: payload.id,
    action: topic,
    detail: JSON.stringify(encoded),
    restricted: true,
  })
  const q = ctx.db.$client
  yield* q`select pg_notify('proply_events',${topic})`.pipe(Effect.orDie)
  yield* outbox.enqueue(
    { ...ctx.scope, entity: "ledger", entityId: payload.id, topic },
    { schema: LedgerEvent, value: payload },
  )
})
export const task = Effect.fn("Payout.task")(function* (
  ctx: Desk,
  key: string,
  title: string,
  detail: string,
) {
  const tasks = yield* Tasks
  yield* tasks.create({
    ...ctx.scope,
    kind: "accounts_review",
    title,
    detail,
    dueAt: ctx.at,
    urgent: true,
    assigneeUserId: null,
    valuationId: null,
    instructionId: null,
    legKind: null,
    dedupeKey: "payout:" + ctx.scope.branchId + ":" + key,
  })
})
export const freshBank = Effect.fn("Payout.freshBank")(function* (ctx: Desk) {
  const position = yield* ctx.ledger.bank(ctx.actor, {
    branchId: ctx.scope.branchId,
    bank: "client_account",
  })
  const last = position.latestFeedAt ? Date.parse(position.latestFeedAt) : NaN
  const age = ctx.at.getTime() - last
  if (!position.bankAccountId || !Number.isFinite(age) || age < 0 || age > C.feedLifetime)
    return yield* failure("STALE_FEED", "Refresh the client bank feed before processing payouts.")
  return position
})

export const lockedContext = Effect.fn("Payout.lockedContext")(function* (
  actor: StaffActor,
  branchId: string,
  automated = false,
) {
  const db = yield* Database
  const [branch] = yield* db
    .select({ id: branches.id })
    .from(branches)
    .where(and(eq(branches.id, branchId), eq(branches.organisationId, actor.organisationId)))
    .for("no key update")
    .pipe(Effect.orDie)
  if (!branch) return yield* missing()
  return yield* contextFor(actor, branchId, automated)
})
