import { Effect, Result } from "effect"
import { WorkIntake } from "@proply/contracts/compliance"
import { complianceWorkRequests, Database, eq } from "@proply/db"
import { intakeMaintenance } from "../maintenance"
import { hasBranchAccess, hasRole, toStaffActor } from "../platform"
import { COMPLIANCE_CONFIG as C } from "./config"
import { notifyContractor } from "./delivery"
import { type Case, editors, invalid, readStored } from "./repository"
import { closeTasks, emit, save, task, transition } from "./writes"

export const authorisingStaff = Effect.fn("Compliance.authorisingStaff")(function* (
  c: Case,
  by: string | null,
) {
  const db = yield* Database
  const { organisationId, branchId, id } = c.p
  let userId = by
  if (!userId || userId.startsWith("portal:")) {
    const record = yield* db.query.auditEvents
      .findFirst({
        where: {
          organisationId,
          entityId: id,
          entityType: "compliance",
          action: {
            in: [
              "compliance.programme.bound",
              "compliance.programme.configured",
              "maintenance.quote.approval_requested",
            ],
          },
        },
        orderBy: { createdAt: "desc" },
      })
      .pipe(Effect.orDie)
    userId = record?.actorUserId ?? null
  }
  if (!userId) return null
  const member = yield* db.query.staffMemberships
    .findFirst({ where: { organisationId, userId } })
    .pipe(Effect.orDie)
  if (!member) return null
  const actor = yield* toStaffActor(member)
  return hasBranchAccess(actor, branchId) && hasRole(actor, editors) ? actor : null
})
export const deliverRequest = Effect.fn("Compliance.deliverRequest")(function* (
  c: Case,
  row: typeof complianceWorkRequests.$inferSelect,
  by: string | null,
  manual = false,
) {
  const db = yield* Database
  const actor = by ? yield* authorisingStaff(c, by) : null
  const intake = yield* readStored(WorkIntake, "compliance_work_requests", row.sourceId, row.intake)
  const result = actor ? yield* Effect.result(intakeMaintenance(actor, intake)) : null
  if (!result || Result.isFailure(result)) {
    const lastError = result?.failure.message ?? "Review the staff mandate for this programme."
    if (row.kind === "planned" && intake.instruction && manual) return yield* invalid(lastError)
    yield* db
      .update(complianceWorkRequests)
      .set({
        attempts: row.attempts + 1,
        lastError,
        nextAttemptAt: new Date(c.at.getTime() + C.retryMs),
      })
      .where(eq(complianceWorkRequests.sourceId, row.sourceId))
      .pipe(Effect.orDie)
    yield* task(c, "handoff:" + row.kind, "Review maintenance handoff")
    return
  }
  const { issueId, workOrderId } = result.success
  yield* db
    .update(complianceWorkRequests)
    .set({ attempts: row.attempts + 1, status: "accepted", issueId, workOrderId, lastError: null })
    .where(eq(complianceWorkRequests.sourceId, row.sourceId))
    .pipe(Effect.orDie)
  yield* closeTasks(c, "handoff:" + row.kind)
  if (workOrderId && row.kind === "planned") {
    const booked = yield* save(c, { current: transition(c.current, "in_progress") })
    yield* closeTasks(c, "arrange")
    yield* notifyContractor(booked)
    yield* emit(c.p, by, "compliance.event.instructed", workOrderId)
  }
  yield* emit(c.p, by, "compliance.work.accepted", issueId)
})
