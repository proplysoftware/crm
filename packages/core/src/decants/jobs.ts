import { DecantAbatement } from "@proply/contracts/decants"
import { applyArrearsAbatement } from "../arrears"
import { Effect, Schema } from "effect"
import {
  and,
  asc,
  Database,
  decantCases,
  decantHandoffs,
  isNull,
  eq,
  inArray,
  lte,
  sql,
  staffMemberships,
  tasks,
} from "@proply/db"
import { addLondonDays, londonDate } from "../appraisal/domain/dates"
import { Audit, now, Outbox, toStaffActor } from "../platform"
import { requestExtension } from "./case"
import { repairProgress } from "./gates"
import { policyWarning } from "./money"
import { currentPlacement, days, limits, summarise, terminal, timing, type Draft } from "./rules"
import { atomic, byId, decide, persist, writeFor } from "./store"

export const checkDecant = (caseId: string, at: Date) =>
  atomic(
    Effect.gen(function* () {
      const db = yield* Database
      const before = yield* byId(caseId, true)
      const due = before.tasks.filter((t) => !t.alerted && t.dueAt <= at.toISOString())
      if (!due.length) return 0
      const organisationId = before.tenancy.organisationId
      const scope = { organisationId, branchId: before.branchId }
      if (terminal(before)) {
        const cleared = yield* db
          .update(decantCases)
          .set({ nextCheckAt: null })
          .where(and(eq(decantCases.id, caseId), lte(decantCases.nextCheckAt, at)))
          .returning({ id: decantCases.id })
          .pipe(Effect.orDie)
        if (!cleared.length) return 0
        yield* db
          .update(tasks)
          .set({ urgent: true })
          .where(
            and(
              eq(tasks.organisationId, organisationId),
              eq(tasks.status, "open"),
              eq(tasks.dedupeKey, caseId + ":grace:" + due[0]?.dueAt),
            ),
          )
          .pipe(Effect.orDie)
        yield* (yield* Outbox).enqueue({
          ...scope,
          entity: "tenancy",
          entityId: before.tenancyId,
          topic: "tenancy.decant_hold.review",
        })
        yield* (yield* Audit).record({
          organisationId,
          actorUserId: null,
          entityId: caseId,
          entityType: "decant",
          action: "decant.grace.review_due",
        })
        return 1
      }
      const item: Draft = {
        ...before,
        version: before.version + 1,
        updatedAt: at.toISOString(),
        tasks: before.tasks.map((t) => (due.includes(t) ? { ...t, alerted: true } : t)),
      }
      const topics = ["decant.task.due"]
      if (due.some((t) => t.kind === "grace")) topics.push("tenancy.decant_hold.review")
      const stay = currentPlacement(item)
      if (
        stay &&
        due.some((t) => t.kind === "extension") &&
        !item.extension &&
        (item.status === "PlacedInTemporary" || item.status === "PermanentRehousing")
      ) {
        const [manager] = yield* db
          .select()
          .from(staffMemberships)
          .where(
            and(
              eq(staffMemberships.organisationId, organisationId),
              inArray(staffMemberships.role, ["admin", "manager"]),
              sql`${item.branchId}=ANY(${staffMemberships.branchIds})`,
            ),
          )
          .limit(1)
          .pipe(Effect.orDie)
        const progress = manager ? yield* repairProgress(yield* toStaffActor(manager), item) : []
        const estimate = progress
          .flatMap((r) =>
            !r.completed && r.estimatedCompletion
              ? [londonDate(new Date(r.estimatedCompletion))]
              : [],
          )
          .toSorted()
          .at(-1)
        const fallback = addLondonDays(stay.checkoutDate, limits.extensionDays)
        const until = estimate && estimate > fallback ? estimate : fallback
        yield* decide(() =>
          requestExtension(item, {
            requestedNewCheckoutDate: until,
            incrementalCostPence: stay.nightlyRatePence * BigInt(days(stay.checkoutDate, until)),
            reason: "Checkout is approaching without a confirmed return.",
          }),
        )
        policyWarning(item, at.toISOString())
        topics.push("decant.extension.requested", "decant.case.status_changed")
      }
      const write = writeFor(
        "system",
        "check:" + caseId + ":" + item.version,
        "alert",
        { due: due.map((t) => t.kind) },
        due.map((t) => t.title).join(", "),
      )
      yield* persist(before, summarise(item), write, topics)
      return 1
    }),
  )
export const sweepDecants = Effect.fn("Decants.sweep")(function* () {
  const db = yield* Database
  const at = yield* now
  const rows = yield* db
    .select({ id: decantCases.id })
    .from(decantCases)
    .where(lte(decantCases.nextCheckAt, at))
    .orderBy(asc(decantCases.nextCheckAt))
    .limit(limits.batchSize)
    .pipe(Effect.orDie)
  let count = 0
  for (const { id } of rows)
    count += yield* checkDecant(id, at).pipe(
      Effect.catchCause(() =>
        Effect.gen(function* () {
          yield* Effect.logError("Decant check failed", id)
          yield* db
            .update(decantCases)
            .set({ nextCheckAt: new Date(at.getTime() + timing.sweepMs) })
            .where(and(eq(decantCases.id, id), lte(decantCases.nextCheckAt, at)))
            .pipe(Effect.orDie)
          return 0
        }),
      ),
    )
  return count
})
export const decantJob = {
  name: "wf12-decant-deadlines",
  intervalMs: timing.sweepMs,
  run: sweepDecants(),
} as const

const pending = isNull(decantHandoffs.acknowledgedAt)
const firstPending = sql`not exists(select 1 from decant_handoffs earlier where earlier.case_id = ${decantHandoffs.caseId} and earlier.version < ${decantHandoffs.version} and earlier.acknowledged_at is null)`
export const deliverHandoff = (id: string, at: Date) =>
  atomic(
    Effect.gen(function* () {
      const db = yield* Database
      const [row] = yield* db
        .select()
        .from(decantHandoffs)
        .where(
          and(
            eq(decantHandoffs.id, id),
            pending,
            firstPending,
            lte(decantHandoffs.nextAttemptAt, at),
          ),
        )
        .for("update", { skipLocked: true })
        .pipe(Effect.orDie)
      if (!row) return 0
      const payload = yield* Schema.decodeUnknownEffect(DecantAbatement)(row.payload)
      const item = yield* byId(row.caseId, false)
      if (
        payload.decantId !== item.id ||
        payload.organisationId !== item.tenancy.organisationId ||
        payload.tenancyId !== item.tenancyId ||
        payload.branchId !== item.branchId ||
        row.topic !== "tenancy.rent_abatement." + (payload.endDate ? "ended" : "activated")
      )
        return yield* Effect.fail("Mismatched decant handoff")
      yield* applyArrearsAbatement(payload)
      yield* db
        .update(decantHandoffs)
        .set({ acknowledgedAt: at, attempts: row.attempts + 1 })
        .where(eq(decantHandoffs.id, id))
        .pipe(Effect.orDie)
      return 1
    }),
  ).pipe(
    Effect.catchCause(() =>
      Effect.gen(function* () {
        const db = yield* Database
        yield* Effect.logError("Decant arrears handoff failed", id)
        yield* db
          .update(decantHandoffs)
          .set({
            attempts: sql`${decantHandoffs.attempts}+1`,
            nextAttemptAt: sql`${at.toISOString()}::timestamptz + least(${timing.maxRetryMs}::numeric,${timing.retryMs}::numeric*power(2,least(${limits.maximumRetryPower},${decantHandoffs.attempts}))) * interval '1 millisecond'`,
          })
          .where(and(eq(decantHandoffs.id, id), pending, lte(decantHandoffs.nextAttemptAt, at)))
          .pipe(Effect.orDie)
        return 0
      }),
    ),
  )
export const deliverHandoffs = Effect.gen(function* () {
  const db = yield* Database
  const at = yield* now
  const rows = yield* db
    .select({ id: decantHandoffs.id })
    .from(decantHandoffs)
    .where(and(pending, firstPending, lte(decantHandoffs.nextAttemptAt, at)))
    .orderBy(asc(decantHandoffs.nextAttemptAt))
    .limit(limits.batchSize)
    .pipe(Effect.orDie)
  let count = 0
  for (const row of rows) count += yield* deliverHandoff(row.id, at)
  return count
})
export const handoffJob = {
  name: "wf12-arrears-abatements",
  intervalMs: timing.retryMs,
  run: deliverHandoffs,
} as const
