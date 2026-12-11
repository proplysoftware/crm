import { Effect, Schema } from "effect"
import { AccountingWork, Name, type WorkKind } from "@proply/contracts/accounting"
import type { StaffActor } from "@proply/contracts/appraisal"
import { Database, and, eq, workflowRequests } from "@proply/db"
import { now } from "../platform"
import { FINANCE } from "./config"
import { access, atomic, emit, fail, locked, missing, scope, type Scope } from "./shared"

export const workStatus = Effect.fn(function* (ctx: Scope, sourceIds: string[]) {
  const rows = sourceIds.length
    ? yield* (yield* Database).query.workflowRequests
        .findMany({ where: { ...scope(ctx), sourceId: { in: sourceIds } } })
        .pipe(Effect.orDie)
    : []
  return new Map(rows.map((r) => [r.sourceId, { resultId: r.resultId }]))
})

interface Selection {
  branchId: string
  kind: WorkKind
}
type Row = typeof workflowRequests.$inferSelect
const request = Effect.fn(function* (row: Row) {
  let detail: string | null = null
  if (row.kind === "agency_remedial_work") {
    const db = yield* Database
    const event = yield* db.query.complaintEvents
      .findFirst({ where: { id: row.sourceId, action: "remedial_work" } })
      .pipe(Effect.orDie)
    if (
      !event ||
      !(yield* db.query.complaints
        .findFirst({
          where: { ...scope(row), id: event.complaintId, linkedEntityId: row.linkedEntityId },
        })
        .pipe(Effect.orDie))
    )
      return yield* missing("Remedial work request")
    detail = event.detail
  }
  return yield* Schema.decodeUnknownEffect(AccountingWork)({ ...row, detail }).pipe(
    Effect.mapError(() => locked("Invalid linked work request.")),
  )
})

export const pendingAccountingRequests = Effect.fn(function* (actor: StaffActor, input: Selection) {
  const ctx = yield* access(actor, input.branchId, "complaint")
  const rows = yield* (yield* Database).query.workflowRequests
    .findMany({
      where: { ...scope(ctx), kind: input.kind, acknowledgedAt: { isNull: true } },
      orderBy: { createdAt: "asc", id: "asc" },
      limit: FINANCE.batch,
    })
    .pipe(Effect.orDie)
  return yield* Effect.forEach(rows, (r) => request(r))
})

export const processAccountingRequest = <E, R>(
  actor: StaffActor,
  input: Selection & { id: string },
  apply: (work: AccountingWork) => Effect.Effect<{ id: string }, E, R>,
) =>
  atomic(
    Effect.gen(function* () {
      const ctx = yield* access(actor, input.branchId, "complaint")
      const db = yield* Database
      const [row] = yield* db
        .select()
        .from(workflowRequests)
        .where(
          and(
            eq(workflowRequests.id, input.id),
            eq(workflowRequests.organisationId, ctx.organisationId),
            eq(workflowRequests.branchId, ctx.branchId),
            eq(workflowRequests.kind, input.kind),
          ),
        )
        .for("update")
        .pipe(Effect.orDie)
      if (!row) return yield* missing("Linked work request")
      if (row.resultId) return { id: row.resultId }
      const result = yield* apply(yield* request(row))
      if (!Schema.is(Name)(result.id)) return yield* fail("A linked record is required.")
      yield* db
        .update(workflowRequests)
        .set({ acknowledgedAt: yield* now, resultId: result.id })
        .where(eq(workflowRequests.id, row.id))
        .pipe(Effect.orDie)
      const remedial = row.kind === "agency_remedial_work"
      yield* emit(
        ctx,
        remedial ? "complaint" : "document",
        row.sourceId,
        remedial ? "complaint.maintenance.linked" : "esign.envelope.applied",
        result.id,
      )
      return { id: result.id }
    }),
  )

const agreementMismatch = () => locked("Check the signature request for this agreement.")

export const acknowledgeAgreement = Effect.fn("Accounts.acknowledgeAgreement")(function* (
  actor: StaffActor,
  input: Pick<AccountingWork, "branchId" | "linkedEntityId" | "sourceId"> & {
    kind: "tenancy_agreement_ast" | "guarantor_deed" | "decant_agreement"
  },
) {
  const { branchId, kind, sourceId, linkedEntityId } = input
  const row = yield* (yield* Database).query.workflowRequests
    .findFirst({
      columns: { id: true },
      where: { organisationId: actor.organisationId, branchId, kind, sourceId, linkedEntityId },
    })
    .pipe(Effect.orDie)
  if (!row) return yield* agreementMismatch()
  const result = yield* processAccountingRequest(actor, { branchId, kind, id: row.id }, (work) =>
    work.sourceId === sourceId && work.linkedEntityId === linkedEntityId
      ? Effect.succeed({ id: linkedEntityId })
      : Effect.fail(agreementMismatch()),
  )
  if (result.id !== linkedEntityId) return yield* agreementMismatch()
})
