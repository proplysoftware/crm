import { Effect } from "effect"
import {
  and,
  asc,
  complianceProgrammes,
  complianceWorkRequests,
  Database,
  eq,
  gt,
  isNull,
  lt,
  or,
} from "@proply/db"
import { londonDate } from "../appraisal/domain/dates"
import { getPreferredContractor } from "../maintenance"
import { outstanding } from "../maintenance/domain"
import { HOUR_MS } from "../units"
import { document, readIssue } from "../maintenance/store"
import { now, Transaction } from "../platform"
import { cancel, recordAccess, requestInstruction } from "./commands"
import { COMPLIANCE_CONFIG as C } from "./config"
import { notifyContractor, notifyOwners } from "./delivery"
import { authorisingStaff, deliverRequest } from "./dispatch"
import { assess, openForUpload } from "./domain"
import { syncEpc } from "./epc"
import { attemptsOf, type Case, loadCase, programmeRow } from "./repository"
import { authorisation, queueWork, supplierValid } from "./work"
import { closeTasks, emit, nextCycle, revoke, save, task, transition, writeEvent } from "./writes"

const syncOrders = Effect.fn("Compliance.syncOrders")(function* (initial: Case) {
  let c = initial
  const db = yield* Database
  const requests = yield* db.query.complianceWorkRequests
    .findMany({
      where: { eventId: c.current.id, organisationId: c.p.organisationId, branchId: c.p.branchId },
    })
    .pipe(Effect.orDie)
  for (const row of requests) {
    if (row.status === "queued" && row.nextAttemptAt <= c.at) {
      const audit = yield* db.query.auditEvents
        .findFirst({
          where: {
            entityId: c.p.id,
            organisationId: c.p.organisationId,
            action: "compliance.work.requested",
            detail: row.sourceId,
          },
        })
        .pipe(Effect.orDie)
      yield* deliverRequest(c, row, audit?.actorUserId ?? null)
      continue
    }
    if (row.kind !== "planned" || !row.issueId || !["accepted", "handed_back"].includes(row.status))
      continue
    const issue = yield* readIssue(c.p, row.issueId)
    if (c.def.certificateType === "gas_safety_cp12" && openForUpload(c.current)) {
      const prior = yield* attemptsOf([c.current.id])
      const known = new Set(prior.map((a) => a.attemptedAt))
      for (const visit of issue.orders.flatMap((o) => o.visits)) {
        if (
          visit.status !== "no_access" ||
          !visit.proof ||
          !visit.arrivedAt ||
          known.has(visit.arrivedAt) ||
          Date.parse(visit.arrivedAt) > c.at.getTime()
        )
          continue
        const file = yield* document(c.p, issue.id, visit.proof.id)
        const noticeHoursGiven = visit.noticeAt
          ? Math.max(
              0,
              Math.floor((Date.parse(visit.startsAt) - Date.parse(visit.noticeAt)) / HOUR_MS),
            )
          : 0
        const result = yield* recordAccess(c, "maintenance:" + visit.id, {
          kind: "access",
          file: { name: file.name, mediaType: file.mediaType, base64: file.content },
          attempt: {
            attemptedAt: visit.arrivedAt,
            formalNotice: false,
            channel: "contractor_site_visit",
            outcome: "no_access_on_site",
            noticeHoursGiven,
          },
        }).pipe(Effect.catch(() => Effect.succeed(null)))
        if (result) {
          c = result
          known.add(visit.arrivedAt)
        } else yield* task(c, "access:" + visit.id, "Review the failed visit and its evidence")
      }
    }
    const order = outstanding(issue).at(-1)
    if (order?.completedAt && order.completionFile && order.status !== "on_hold") {
      yield* db
        .update(complianceWorkRequests)
        .set({
          status: "completed",
          workOrderId: order.id,
          completionDocumentId: order.completionFile.id,
          completedAt: new Date(order.completedAt),
        })
        .where(eq(complianceWorkRequests.sourceId, row.sourceId))
        .pipe(Effect.orDie)
      if (c.current.status === "in_progress")
        yield* task(
          c,
          "completion:" + order.completionFile.id,
          "Check the maintenance report and enter inspection details",
        )
      yield* emit(c.p, null, "compliance.work.completed", row.issueId)
    } else if (
      order &&
      (c.current.status === "instruction_requested" ||
        (c.current.status === "in_progress" && order.id !== row.workOrderId))
    ) {
      yield* db
        .update(complianceWorkRequests)
        .set({ status: "accepted", workOrderId: order.id })
        .where(eq(complianceWorkRequests.sourceId, row.sourceId))
        .pipe(Effect.orDie)
      yield* revoke(c.current.id, c.at)
      const booked = yield* save(c, {
        current: transition(c.current, "in_progress", {
          contractorId: order.contractorId,
          appointmentDate: null,
        }),
      })
      yield* notifyContractor(booked)
      yield* emit(c.p, null, "compliance.event.instructed", order.id)
    }
    if (
      !order &&
      row.workOrderId &&
      row.status === "accepted" &&
      c.current.status === "in_progress"
    ) {
      yield* db
        .update(complianceWorkRequests)
        .set({ status: "handed_back", workOrderId: null })
        .where(eq(complianceWorkRequests.sourceId, row.sourceId))
        .pipe(Effect.orDie)
      yield* revoke(c.current.id, c.at)
      yield* save(c, {
        current: transition(c.current, "instruction_requested", {
          appointmentDate: null,
          contractorId: null,
          approval: null,
          supplierWarning: false,
        }),
      })
      yield* task(c, "reallocate:" + row.workOrderId, "Reallocate returned inspection")
      yield* emit(c.p, null, "compliance.event.handed_back", row.issueId)
    }
  }
})

const sweepActive = Effect.fn("Compliance.sweepActive")(function* (initial: Case) {
  let c = initial
  const { level, automatic, wal } = yield* authorisation(c)
  if (c.p.serviceLevel !== level) {
    let current = c.current
    if (
      !automatic &&
      ["instruction_requested", "awaiting_approval"].includes(current.status) &&
      !current.data.approval?.approvedAt
    ) {
      yield* cancel(c, null, "Service level downgraded")
      current = yield* nextCycle(c, current.dueDate)
    }
    if (!automatic && current.status === "in_progress")
      yield* task(c, "handover", "Review contractor handover")
    c = yield* save(c, { current, programme: { serviceLevel: level } })
    yield* emit(c.p, null, "compliance.service_level.changed", level)
    if (automatic && !c.verified) yield* task(c, "onboard", "Obtain missing certificate")
  }
  const exemption = c.verified?.data.certificate?.energy?.exemption
  if (
    c.verified &&
    exemption &&
    !c.verified.data.exemptionInvalidatedAt &&
    !c.ownerIds.includes(exemption.ownerPartyId)
  ) {
    const verified = transition(c.verified, "complete", {
      exemptionInvalidatedAt: c.at.toISOString(),
    })
    yield* writeEvent(verified)
    c = yield* save(c, { verified })
    yield* syncEpc(c)
    yield* emit(c.p, null, "compliance.exemption.invalidated", "Ownership transferred")
    yield* task(c, "exemption", "Review EPC after transfer")
  }
  const state = assess(c.p, c.current, c.verified, c.ownerIds, c.today)
  const band = state.alertBand
  const alert = band !== "none" && band !== c.current.data.notifiedBand
  const due = c.current.status === "pending" && c.current.instructionDate <= c.today
  const reminder = !automatic && due && !c.current.data.instructionReminderAt
  if (
    alert ||
    reminder ||
    state.complianceState !== c.p.complianceState ||
    band !== c.p.alertBand
  ) {
    const current = transition(c.current, c.current.status, {
      notifiedBand: band,
      ...(reminder ? { instructionReminderAt: c.at.toISOString() } : {}),
    })
    c = yield* save(c, { current })
    if (alert) {
      if (level !== "let_only")
        yield* task(
          c,
          band,
          band === "overdue"
            ? "Overdue inspection or remedial work"
            : "Renewal reminder " + band.replace("days_", "") + " days",
          c.at,
          band !== "days_60",
        )
      yield* emit(
        c.p,
        null,
        band === "overdue" ? "compliance.expired" : "compliance.expiring_soon",
        band,
      )
    }
    if (!automatic && (alert || reminder)) {
      yield* notifyOwners(c)
      yield* emit(c.p, null, "compliance.reminder.requested", band)
    }
  }
  if (automatic && due) {
    yield* requestInstruction(c, null)
    const actor = yield* authorisingStaff(c, null)
    if (!actor) return
    const { branchId, propertyId, blockId, preferredContractorId } = c.p
    const contractorId =
      preferredContractorId ??
      (yield* getPreferredContractor(actor, { branchId, propertyId, blockId, trade: c.def.trade }))
    if (!contractorId || !wal) return
    const through = c.current.dueDate > c.today ? c.current.dueDate : c.today
    if (!(yield* supplierValid(c, contractorId, through))) {
      yield* task(c, "supplier", "Reassign contractor or update credentials")
      return
    }
    const requested = {
      ...c,
      current: transition(c.current, "instruction_requested", { contractorId }),
    }
    yield* writeEvent(requested.current)
    yield* queueWork(requested, "planned", null, {
      contractorId,
      trade: c.def.trade,
      authorisedLimitPence: wal,
    })
    return
  }
  const e = c.current
  const { contractorId, appointmentDate } = e.data
  if (e.status === "in_progress" && contractorId) {
    const valid = yield* supplierValid(
      c,
      contractorId,
      appointmentDate && appointmentDate > c.today ? appointmentDate : c.today,
    )
    if (valid === e.data.supplierWarning) {
      c = yield* save(c, { current: transition(e, e.status, { supplierWarning: !valid }) })
      if (!valid) yield* task(c, "supplier", "Confirm renewed credentials or reassign")
      else yield* closeTasks(c, "supplier")
      yield* emit(c.p, null, "compliance.supplier.checked", valid ? "Current" : "Expired")
    }
  }
  yield* syncOrders(c)
})

export const sweepProgramme = Effect.fn("Compliance.sweepProgramme")(function* (
  id: string,
  organisationId: string,
  at: Date,
) {
  const tx = yield* Transaction
  const db = yield* Database
  return yield* tx.run(
    Effect.gen(function* () {
      const p = yield* programmeRow(id, organisationId, true)
      let c = { ...(yield* loadCase(p)), at, today: londonDate(at) }
      if (c.asset.archived && !p.paused) {
        const current =
          c.current.status === "pending" ? yield* cancel(c, null, "Property archived") : c.current
        yield* save(c, { current, programme: { paused: true } })
        yield* emit(p, null, "compliance.programme.paused")
      } else if (!c.asset.archived && !p.notApplicable) {
        if (p.paused) {
          const current =
            c.current.status === "cancelled"
              ? yield* nextCycle(c, p.currentExpiryDate ?? c.today)
              : c.current
          c = yield* save(c, { current, programme: { paused: false } })
          yield* emit(c.p, null, "compliance.programme.resumed")
        }
        yield* sweepActive(c)
      }
      yield* db
        .update(complianceProgrammes)
        .set({ lastSweepAt: at })
        .where(eq(complianceProgrammes.id, id))
        .pipe(Effect.orDie)
    }),
  )
})

export const complianceNightlySweep = Effect.fn("Compliance.sweep")(function* () {
  const db = yield* Database
  const at = yield* now
  const before = new Date(at.getTime() - C.sweepMs)
  let cursor = ""
  let total = 0
  for (;;) {
    const rows = yield* db
      .select({ id: complianceProgrammes.id, org: complianceProgrammes.organisationId })
      .from(complianceProgrammes)
      .where(
        and(
          gt(complianceProgrammes.id, cursor),
          isNull(complianceProgrammes.notApplicable),
          or(
            isNull(complianceProgrammes.lastSweepAt),
            lt(complianceProgrammes.lastSweepAt, before),
          ),
        ),
      )
      .orderBy(asc(complianceProgrammes.id))
      .limit(C.batch)
      .pipe(Effect.orDie)
    if (!rows.length) break
    for (const row of rows) {
      cursor = row.id
      const ok = yield* sweepProgramme(row.id, row.org, at).pipe(
        Effect.as(true),
        Effect.catchCause((cause) =>
          Effect.logError("Compliance sweep failed", row.id, cause).pipe(Effect.as(false)),
        ),
      )
      if (ok) total++
    }
  }
  return total
})
export const COMPLIANCE_JOB = {
  name: "wf07-register-sweep",
  intervalMs: C.retryMs,
  run: complianceNightlySweep(),
} as const
