import { Effect } from "effect"

import type { StaffActor, TaskId } from "@proply/contracts/appraisal"
import { Database } from "@proply/db"

import { Audit } from "../../platform/audit"
import { requireBranchAccess } from "../../platform/policy"
import { type StoredTask, type TaskQueue, Tasks } from "../../platform/tasks"
import { now } from "../../platform/time"
import { Transaction } from "../../platform/transaction"
import { preconditionFailed } from "../domain/failures"
import { loadValuationSummaries } from "./read-models"

const requireTaskAccess = Effect.fn("Queues.requireTaskAccess")(function* (
  actor: StaffActor,
  taskId: TaskId,
) {
  const tasks = yield* Tasks
  const stored = yield* tasks.get(actor.organisationId, taskId)
  if (stored.branchId !== null) yield* requireBranchAccess(actor, stored.branchId)
  return stored
})

export const queueList = Effect.fn("Queues.list")(function* (
  actor: StaffActor,
  input: {
    readonly queue: TaskQueue
    readonly branchId?: string
    readonly assigneeUserId?: string
  },
) {
  const db = yield* Database
  const tasks = yield* Tasks
  if (input.branchId !== undefined) yield* requireBranchAccess(actor, input.branchId)
  const stored = yield* tasks.listQueue({
    organisationId: actor.organisationId,
    queue: input.queue,
    branchIds: input.branchId === undefined ? actor.branchIds : [input.branchId],
    ...(input.assigneeUserId === undefined ? {} : { assigneeUserId: input.assigneeUserId }),
  })
  const valuationIds = [
    ...new Set(stored.flatMap(({ task }) => (task.valuationId === null ? [] : [task.valuationId]))),
  ]
  const rows =
    valuationIds.length === 0
      ? []
      : yield* db.query.valuations
          .findMany({ where: { id: { in: valuationIds }, organisationId: actor.organisationId } })
          .pipe(Effect.orDie)
  const summaries = yield* loadValuationSummaries(actor.organisationId, rows)
  return stored.map(({ task }: StoredTask) => ({
    task,
    valuation: summaries.find((summary) => summary.id === task.valuationId) ?? null,
  }))
})

export const taskComplete = Effect.fn("Queues.complete")(function* (
  actor: StaffActor,
  input: { readonly taskId: TaskId; readonly note?: string },
) {
  const tasks = yield* Tasks
  const audit = yield* Audit
  const transaction = yield* Transaction
  const stored = yield* transaction.run(
    Effect.gen(function* () {
      yield* requireTaskAccess(actor, input.taskId)
      const completed = yield* tasks.complete(
        actor.organisationId,
        input.taskId,
        input.note ?? null,
      )
      yield* audit.record({
        organisationId: actor.organisationId,
        actorUserId: actor.userId,
        entityType: "task",
        entityId: input.taskId,
        action: "task.completed",
        detail: input.note ?? null,
      })
      return completed
    }),
  )
  return stored.task
})

export const taskSnooze = Effect.fn("Queues.snooze")(function* (
  actor: StaffActor,
  input: { readonly taskId: TaskId; readonly until: string },
) {
  const tasks = yield* Tasks
  const audit = yield* Audit
  const transaction = yield* Transaction
  const until = new Date(input.until)
  const at = yield* now
  if (until.getTime() <= at.getTime()) {
    return yield* preconditionFailed("INVALID_TRANSITION", "Choose a time in the future.", [
      "until",
    ])
  }
  const stored = yield* transaction.run(
    Effect.gen(function* () {
      yield* requireTaskAccess(actor, input.taskId)
      const snoozed = yield* tasks.snooze(actor.organisationId, input.taskId, until)
      yield* audit.record({
        organisationId: actor.organisationId,
        actorUserId: actor.userId,
        entityType: "task",
        entityId: input.taskId,
        action: "task.snoozed",
        detail: input.until,
      })
      return snoozed
    }),
  )
  return stored.task
})
