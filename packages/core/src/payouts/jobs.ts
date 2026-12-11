import { Effect, Schema } from "effect"
import { HolidayFeed } from "@proply/contracts/payouts"
import { Database, and, eq, isNotNull, isNull, payoutSchedules, payoutStatements } from "@proply/db"
import { Transaction, toStaffActor, now } from "../platform"
import { addLondonDays, londonDate } from "../appraisal/domain/dates"
import { PAYOUTS as C } from "./config"
import { failure, missing } from "./domain"
import { archiveFiles } from "./files"
import { unpaidCosts } from "./funds"
import { createRun } from "./runs"
import { cutoffPassed, workingCutoff } from "./schedule"
import { type Desk, type ScheduleRow, getPlan, lockedContext, task } from "./shared"
import { generateStatement, review } from "./statements"

const calendarUnavailable = () =>
  failure("INVALID_INPUT", "Bank holiday calendar unavailable. No scheduled dates were advanced.")
const loadHolidays = Effect.tryPromise({
  try: async () => {
    const response = await fetch(C.holidaysUrl, { signal: AbortSignal.timeout(C.holidayTimeout) })
    if (!response.ok) throw calendarUnavailable()
    return response.json() as Promise<unknown>
  },
  catch: calendarUnavailable,
}).pipe(
  Effect.flatMap(Schema.decodeUnknownEffect(HolidayFeed)),
  Effect.mapError(calendarUnavailable),
)

const scheduled = <E, R>(
  plan: ScheduleRow,
  run: (ctx: Desk, latest: ScheduleRow) => Effect.Effect<number, E, R>,
) =>
  Effect.gen(function* () {
    const db = yield* Database
    const tx = yield* Transaction
    return yield* tx.run(
      Effect.gen(function* () {
        const member = yield* db.query.staffMemberships
          .findFirst({ where: { organisationId: plan.organisationId, userId: plan.createdBy } })
          .pipe(Effect.orDie)
        if (!member) return yield* missing()
        const actor = yield* toStaffActor(member)
        const ctx = yield* lockedContext(actor, plan.branchId, true)
        const latest = yield* getPlan(ctx, plan.propertyId)
        if (latest.createdBy !== actor.userId) return 0
        return yield* run(ctx, latest)
      }),
    )
  }).pipe(
    Effect.catchCause(() =>
      Effect.logWarning("Payout schedule needs review", plan.propertyId).pipe(Effect.as(0)),
    ),
  )

type Calendar = typeof HolidayFeed.Type
export const draftDue = (plan: ScheduleRow, feed: Calendar | null) =>
  scheduled(plan, (ctx, current) =>
    Effect.gen(function* () {
      const { propertyId, due, cadence, region } = current
      if (!due) return 0
      const open = yield* ctx.db.query.payoutCycles
        .findFirst({ where: { ...ctx.scope, propertyId, closedAt: { isNull: true } } })
        .pipe(Effect.orDie)
      if (open) {
        const hold = yield* ctx.db.query.payoutStatements
          .findFirst({ where: { ...ctx.scope, cycleId: open.id, status: "held" } })
          .pipe(Effect.orDie)
        if (hold) yield* review(ctx, { _tag: "releaseStatementHold", statementId: hold.id })
        return 0
      }
      let cutoff = due
      if (cadence === "on_receipt" || cadence === "move_in_only") {
        if (due > ctx.today) return 0
        cutoff = ctx.today
      } else {
        const dates = feed?.[region].events.map((event) => event.date)
        if (!dates?.some((day) => day.slice(0, 4) === due.slice(0, 4)))
          return yield* calendarUnavailable()
        cutoff = workingCutoff(due, new Set(dates))
        if (!cutoffPassed(cutoff, cadence, ctx.at)) return 0
      }
      const result = yield* generateStatement(
        ctx,
        { _tag: "generateStatement", propertyId, cutoff, final: false },
        true,
      )
      return result.related.length
    }),
  )

const dueStatements = Effect.gen(function* () {
  const db = yield* Database
  const at = yield* now
  const due = yield* db.query.payoutSchedules
    .findMany({ where: { due: { lte: addLondonDays(londonDate(at), C.scheduleLookaheadDays) } } })
    .pipe(Effect.orDie)
  const held = yield* db
    .selectDistinct({ propertyId: payoutStatements.propertyId })
    .from(payoutStatements)
    .where(eq(payoutStatements.status, "held"))
    .pipe(Effect.orDie)
  const scheduledIds = new Set(due.map((p) => p.propertyId))
  const additional = held.filter((h) => !scheduledIds.has(h.propertyId)).map((h) => h.propertyId)
  if (additional.length)
    due.push(
      ...(yield* db.query.payoutSchedules
        .findMany({ where: { propertyId: { in: additional } } })
        .pipe(Effect.orDie)),
    )
  if (!due.length) return 0
  const needsCalendar = due.some(
    (plan) => plan.cadence !== "move_in_only" && plan.cadence !== "on_receipt",
  )
  const feed = needsCalendar
    ? yield* loadHolidays.pipe(
        Effect.catch(() =>
          Effect.logWarning("WF10 holiday calendar unavailable").pipe(Effect.as(null)),
        ),
      )
    : null
  let count = 0
  for (const plan of due) count += yield* draftDue(plan, feed)
  return count
})

export const prepareSweep = (plan: ScheduleRow) =>
  scheduled(plan, (ctx, { propertyId }) =>
    Effect.gen(function* () {
      const scope = { ...ctx.scope, propertyId }
      const costs = yield* unpaidCosts(ctx, propertyId)
      const pending = new Set(
        costs.filter((c) => c.closed && !c.claimed && c.item.kind === "fee").map((c) => c.cycleId),
      )
      if (!pending.size) return 0
      const prior = yield* ctx.db.query.payoutItems
        .findMany({ where: { ...scope, kind: "fee" }, columns: { sourceId: true } })
        .pipe(Effect.orDie)
      for (const cost of costs)
        if (prior.some((p) => p.sourceId === cost.item.id)) pending.delete(cost.cycleId)
      if (!pending.size) return 0
      const rows = yield* ctx.db.query.payoutStatements
        .findMany({
          where: {
            ...scope,
            cycleId: { in: [...pending] },
            sweepId: { isNull: true },
            finalizedAt: { isNotNull: true },
          },
          orderBy: { finalizedAt: "asc" },
        })
        .pipe(Effect.orDie)
      const statementIds = [...new Map(rows.map((r) => [r.cycleId, r.id])).values()].slice(
        0,
        C.maxItems,
      )
      if (!statementIds.length) return 0
      const run = yield* createRun(ctx, { _tag: "createFeeSweepRun", statementIds })
      yield* task(
        ctx,
        "sweep:" + run.id,
        "Review the fee sweep",
        "Check the client-to-office transfer before submitting the run for approval.",
      )
      return 1
    }),
  )

const feeSweeps = Effect.gen(function* () {
  const db = yield* Database
  const rows = yield* db
    .selectDistinct({ plan: payoutSchedules })
    .from(payoutSchedules)
    .innerJoin(payoutStatements, eq(payoutSchedules.propertyId, payoutStatements.propertyId))
    .where(and(isNotNull(payoutStatements.finalizedAt), isNull(payoutStatements.sweepId)))
    .pipe(Effect.orDie)
  let count = 0
  for (const row of rows) count += yield* prepareSweep(row.plan)
  return count
})

export const PAYOUT_JOBS = [
  { name: "wf10-draft-landlord-statements", intervalMs: C.schedulerInterval, run: dueStatements },
  { name: "wf10-prepare-fee-sweeps", intervalMs: C.schedulerInterval, run: feeSweeps },
  {
    name: "wf10-archive-sealed-files",
    intervalMs: C.schedulerInterval,
    run: archiveFiles,
  },
] as const
