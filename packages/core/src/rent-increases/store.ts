import { createHash } from "node:crypto"
import { Effect, Schema } from "effect"

import type { StaffActor } from "@proply/contracts/appraisal"
import {
  RentReviewSource,
  ReviewResult,
  ReviewState,
  type ReviewEvent,
  type RentReviewError,
} from "@proply/contracts/rent-increases"
import {
  and,
  Database,
  eq,
  inArray,
  rentIncreaseCases as cases,
  rentIncreaseCommands as commands,
  rentIncreaseHistory,
  tenancies,
} from "@proply/db"

import { Audit, hasRole, Outbox, Transaction } from "../platform"
import { forbidden, missing, problem } from "./errors"

export const sha256 = (data: string | Uint8Array) => createHash("sha256").update(data).digest("hex")
export const makeId = (prefix: string) => prefix + "_" + crypto.randomUUID().replaceAll("-", "")
export const stored = <S extends Schema.Decoder<unknown>>(schema: S, input: unknown) =>
  Schema.decodeUnknownEffect(schema)(input).pipe(
    Effect.mapError(() =>
      problem("INVALID_STORED_DATA", "Review data could not be validated.", 500),
    ),
  )
export const encode = <A, I>(schema: Schema.Codec<A, I>, value: A) =>
  Schema.encodeEffect(schema)(value).pipe(
    Effect.mapError(() => problem("INVALID_STORED_DATA", "Review data could not be saved.", 500)),
  )

export const isManager = (actor: StaffActor) => hasRole(actor, ["admin", "manager"])
export const staffAccess = (actor: StaffActor, write = false) =>
  isManager(actor) || actor.role === "negotiator" || (!write && actor.role === "accounts")
    ? Effect.void
    : Effect.fail(forbidden())

export const atomic = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.flatMap(Transaction, (tx) => tx.run(effect))

export const once = <R>(
  scope: string,
  key: string,
  payload: unknown,
  work: Effect.Effect<ReviewResult, RentReviewError, R>,
) =>
  atomic(
    Effect.gen(function* () {
      const db = yield* Database
      const digest = sha256(
        JSON.stringify(payload, (_key, value) =>
          typeof value === "bigint" ? String(value) : value,
        ),
      )
      const sql = db.$client
      yield* sql`select pg_advisory_xact_lock(hashtext(${scope}), hashtext(${key}))`.pipe(
        Effect.orDie,
      )
      const prior = yield* db.query.rentIncreaseCommands
        .findFirst({ where: { scope, key } })
        .pipe(Effect.orDie)
      if (prior) {
        if (prior.digest !== digest)
          return yield* problem(
            "IDEMPOTENCY_CONFLICT",
            "This key has already been used for a different command.",
            409,
          )
        return yield* stored(ReviewResult, prior.result)
      }
      const result = yield* work
      yield* db.insert(commands).values({ scope, key, digest, result }).pipe(Effect.orDie)
      return result
    }),
  )

export const staffScope = (actor: StaffActor) =>
  sha256(
    JSON.stringify([
      actor.organisationId,
      actor.userId,
      [...actor.branchIds].toSorted(),
      actor.role,
    ]),
  )

export interface ReviewCase {
  id: string
  version: number
  source: RentReviewSource
  state: ReviewState
  updatedAt: Date
}
export const decodeCase = Effect.fn("RentIncrease.decode")(function* (
  row: typeof cases.$inferSelect,
) {
  const source = yield* stored(RentReviewSource, row.source)
  const state = yield* stored(ReviewState, row.state)
  if (
    source.organisationId !== row.organisationId ||
    source.branchId !== row.branchId ||
    source.tenancyId !== row.tenancyId ||
    state.status !== row.status
  )
    return yield* missing()
  return {
    id: row.id,
    version: row.version,
    updatedAt: row.updatedAt,
    source,
    state,
  } satisfies ReviewCase
})

export const readCase = Effect.fn("RentIncrease.read")(function* (
  id: string,
  actor: StaffActor | null,
  lock = false,
) {
  const db = yield* Database
  if (actor) yield* staffAccess(actor)
  const condition = and(
    eq(cases.id, id),
    actor ? eq(cases.organisationId, actor.organisationId) : undefined,
    actor ? inArray(cases.branchId, [...actor.branchIds]) : undefined,
  )
  const [row] = yield* db.select().from(cases).where(condition).pipe(Effect.orDie)
  if (!row) return yield* missing()
  if (!lock) return yield* decodeCase(row)
  yield* lockTenancy(row.organisationId, [row.branchId], row.tenancyId)
  const [fresh] = yield* db.select().from(cases).where(condition).for("update").pipe(Effect.orDie)
  if (!fresh) return yield* missing()
  return yield* decodeCase(fresh)
})

export const lockTenancy = Effect.fn("RentIncrease.lockTenancy")(function* (
  organisationId: string,
  branchIds: readonly string[],
  tenancyId: string,
) {
  const db = yield* Database
  const [tenancy] = yield* db
    .select()
    .from(tenancies)
    .where(
      and(
        eq(tenancies.id, tenancyId),
        eq(tenancies.organisationId, organisationId),
        inArray(tenancies.branchId, [...branchIds]),
      ),
    )
    .for("update")
    .pipe(Effect.orDie)
  if (!tenancy) return yield* missing()
  return tenancy
})

export const record = Effect.fn("RentIncrease.record")(function* (
  review: ReviewCase,
  event: ReviewEvent,
  userId: string | null,
  partyId: string | null = null,
  note: string | null = null,
) {
  const db = yield* Database
  const audit = yield* Audit
  const outbox = yield* Outbox
  const { organisationId, branchId, tenancyId } = review.source
  const topic = "tenancy.rent_increase." + event
  yield* db
    .insert(rentIncreaseHistory)
    .values({
      caseId: review.id,
      event,
      actor: partyId ?? userId,
      note,
      payload: yield* encode(ReviewState, review.state),
      createdAt: review.updatedAt,
    })
    .pipe(Effect.orDie)
  yield* audit.record({
    organisationId,
    actorUserId: userId,
    entityType: "rent_increase",
    entityId: review.id,
    action: topic,
    detail: JSON.stringify({ version: review.version, partyId, note }),
  })
  yield* outbox.enqueue(
    { organisationId, branchId, topic, entity: "tenancy", entityId: tenancyId },
    { schema: ReviewResult, value: { caseId: review.id, version: review.version } },
  )
})
