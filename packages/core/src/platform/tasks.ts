import { Context, Effect, Layer, Schema } from "effect"

import {
  type LegKind,
  NotFound,
  Task,
  type TaskKind,
  type TaskId,
} from "@proply/contracts/appraisal"
import { Database, tasks } from "@proply/db"
import type { Fragment } from "effect/sql/Statement"

import { TASKS } from "./config"
import { Ids } from "./ids"
import { Outbox } from "./outbox"
import { decodeStored } from "./stored"
import { now, toIso } from "./time"

export const TaskQueue = Schema.Literals([
  "follow_ups",
  "approvals",
  "reapproach",
  "rebook",
  "all_open",
])
export type TaskQueue = typeof TaskQueue.Type

export const QUEUE_KINDS = {
  follow_ups: [
    "viewing_follow_up",
    "viewing_no_show",
    "viewing_access",
    "key_security_incident",
    "marketing_review",
    "proposal_follow_up",
    "proposal_unopened",
    "proposal_hot",
    "owner_response",
    "stale_valuation",
    "deferred_follow_up",
    "review_owner_answers",
    "promise",
    "verification_chase",
    "rent_review",
    "accounts_review",
    "complaint_review",
  ],
  approvals: ["approval_request"],
  reapproach: ["reapproach"],
  rebook: ["rebook"],
  all_open: [
    "maintenance_review",
    "compliance",
    "viewing_follow_up",
    "viewing_no_show",
    "viewing_access",
    "key_security_incident",
    "marketing_review",
    "sales_follow_up",
    "proposal_follow_up",
    "proposal_unopened",
    "proposal_hot",
    "owner_response",
    "stale_valuation",
    "deferred_follow_up",
    "reapproach",
    "rebook",
    "review_owner_answers",
    "approval_request",
    "promise",
    "verification_chase",
    "rent_review",
  ],
} as const satisfies { readonly [Q in TaskQueue]: ReadonlyArray<TaskKind> }

export interface NewTask {
  readonly organisationId: string
  readonly branchId: string | null
  readonly kind: TaskKind
  readonly title: string
  readonly detail: string | null
  readonly dueAt: Date
  readonly urgent: boolean
  readonly assigneeUserId: string | null
  readonly valuationId: string | null
  readonly instructionId: string | null
  readonly legKind: LegKind | null
  readonly dedupeKey: string | null
}

export interface TaskCancelScope {
  readonly organisationId: string
  readonly valuationId: string
  readonly legKind?: LegKind
  readonly kinds?: ReadonlyArray<TaskKind>
}

export interface QueueQuery {
  readonly organisationId: string
  readonly queue: TaskQueue
  readonly branchIds: ReadonlyArray<string>
  readonly assigneeUserId?: string
}

export interface StoredTask {
  readonly task: Task
  readonly branchId: string | null
}

type TaskRow = typeof tasks.$inferSelect

const toStoredTask = (row: TaskRow): Effect.Effect<StoredTask> =>
  decodeStored(Task, { table: "tasks", rowId: row.id })({
    id: row.id,
    kind: row.kind,
    status: row.status,
    title: row.title,
    detail: row.detail,
    dueAt: toIso(row.dueAt),
    urgent: row.urgent,
    assigneeUserId: row.assigneeUserId,
    valuationId: row.valuationId,
    instructionId: row.instructionId,
    legKind: row.legKind,
    createdAt: toIso(row.createdAt),
  }).pipe(
    Effect.map((task) => ({ task, branchId: row.branchId })),
    Effect.orDie,
  )

export class Tasks extends Context.Service<
  Tasks,
  {
    readonly create: (task: NewTask) => Effect.Effect<StoredTask>
    readonly get: (organisationId: string, taskId: TaskId) => Effect.Effect<StoredTask, NotFound>
    readonly complete: (
      organisationId: string,
      taskId: TaskId,
      note: string | null,
    ) => Effect.Effect<StoredTask, NotFound>
    readonly snooze: (
      organisationId: string,
      taskId: TaskId,
      until: Date,
    ) => Effect.Effect<StoredTask, NotFound>
    readonly cancelFor: (scope: TaskCancelScope) => Effect.Effect<number>
    readonly listQueue: (query: QueueQuery) => Effect.Effect<ReadonlyArray<StoredTask>>
  }
>()("@proply/core/platform/Tasks") {
  static readonly layer = Layer.effect(
    Tasks,
    Effect.gen(function* () {
      const db = yield* Database
      const ids = yield* Ids
      const outbox = yield* Outbox
      const sql = db.$client

      const changed = (
        organisationId: string,
        branchId: string | null,
        taskId: string,
        topic: string,
      ) => outbox.enqueue({ organisationId, branchId, topic, entity: "task", entityId: taskId })

      const findRow = (organisationId: string, taskId: string) =>
        db.query.tasks.findFirst({ where: { id: taskId, organisationId } }).pipe(Effect.orDie)

      const get = Effect.fn("Tasks.get")(function* (organisationId: string, taskId: TaskId) {
        const row = yield* findRow(organisationId, taskId)
        if (row === undefined) return yield* new NotFound({ entity: "task", id: taskId })
        return yield* toStoredTask(row)
      })

      const create = Effect.fn("Tasks.create")(function* (task: NewTask) {
        const id = yield* ids.make("task")
        const inserted = yield* db
          .insert(tasks)
          .values({
            id,
            organisationId: task.organisationId,
            branchId: task.branchId,
            kind: task.kind,
            title: task.title,
            detail: task.detail,
            dueAt: task.dueAt,
            urgent: task.urgent,
            assigneeUserId: task.assigneeUserId,
            valuationId: task.valuationId,
            instructionId: task.instructionId,
            legKind: task.legKind,
            dedupeKey: task.dedupeKey,
          })
          .onConflictDoNothing({ target: tasks.dedupeKey })
          .returning()
          .pipe(Effect.orDie)
        const [created] = inserted
        if (created !== undefined) {
          yield* changed(created.organisationId, created.branchId, created.id, "task.created")
          return yield* toStoredTask(created)
        }
        const existing =
          task.dedupeKey === null
            ? undefined
            : yield* db.query.tasks
                .findFirst({ where: { dedupeKey: task.dedupeKey } })
                .pipe(Effect.orDie)
        if (existing === undefined) return yield* Effect.die("Task insert returned no row")
        return yield* toStoredTask(existing)
      })

      const complete = Effect.fn("Tasks.complete")(function* (
        organisationId: string,
        taskId: TaskId,
        note: string | null,
      ) {
        const at = yield* now
        const updated = yield* sql`
          UPDATE tasks
          SET status = 'done', completed_at = ${at}, completion_note = ${note}
          WHERE id = ${taskId} AND organisation_id = ${organisationId} AND status = 'open'
          RETURNING id
        `.pipe(Effect.orDie)
        const stored = yield* get(organisationId, taskId)
        if (updated.length > 0) {
          yield* changed(organisationId, stored.branchId, taskId, "task.completed")
        }
        return stored
      })

      const snooze = Effect.fn("Tasks.snooze")(function* (
        organisationId: string,
        taskId: TaskId,
        until: Date,
      ) {
        const updated = yield* sql`
          UPDATE tasks
          SET due_at = ${until}
          WHERE id = ${taskId} AND organisation_id = ${organisationId} AND status = 'open'
          RETURNING id
        `.pipe(Effect.orDie)
        const stored = yield* get(organisationId, taskId)
        if (updated.length > 0) {
          yield* changed(organisationId, stored.branchId, taskId, "task.snoozed")
        }
        return stored
      })

      const cancelFor = Effect.fn("Tasks.cancelFor")(function* (scope: TaskCancelScope) {
        const conditions: Array<Fragment> = [
          sql`organisation_id = ${scope.organisationId}`,
          sql`valuation_id = ${scope.valuationId}`,
          sql`status = 'open'`,
        ]
        if (scope.legKind !== undefined) conditions.push(sql`leg_kind = ${scope.legKind}`)
        if (scope.kinds !== undefined) {
          if (scope.kinds.length === 0) return 0
          conditions.push(sql.in("kind", scope.kinds))
        }
        const rows = yield* sql`
          UPDATE tasks SET status = 'cancelled'
          WHERE ${sql.and(conditions)}
          RETURNING id, branch_id
        `.pipe(
          Effect.flatMap(
            Schema.decodeUnknownEffect(
              Schema.Array(
                Schema.Struct({ id: Schema.String, branch_id: Schema.NullOr(Schema.String) }),
              ),
            ),
          ),
          Effect.orDie,
        )
        for (const row of rows) {
          yield* changed(scope.organisationId, row.branch_id, row.id, "task.cancelled")
        }
        return rows.length
      })

      const listQueue = Effect.fn("Tasks.listQueue")(function* (query: QueueQuery) {
        const kinds = [...QUEUE_KINDS[query.queue]]
        const branchScope =
          query.branchIds.length === 0
            ? { branchId: { isNull: true as const } }
            : {
                OR: [
                  { branchId: { in: [...query.branchIds] } },
                  { branchId: { isNull: true as const } },
                ],
              }
        const rows = yield* db.query.tasks
          .findMany({
            where: {
              organisationId: query.organisationId,
              status: "open",
              kind: { in: kinds },
              ...(query.assigneeUserId === undefined
                ? {}
                : { assigneeUserId: query.assigneeUserId }),
              ...branchScope,
            },
            orderBy: { urgent: "desc", dueAt: "asc" },
            limit: TASKS.queueLimit,
          })
          .pipe(Effect.orDie)
        return yield* Effect.forEach(rows, toStoredTask)
      })

      return Tasks.of({ create, get, complete, snooze, cancelFor, listQueue })
    }),
  )
}
