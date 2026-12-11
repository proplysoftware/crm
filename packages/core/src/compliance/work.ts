import { Effect, Schema } from "effect"
import { WorkIntake, type Certificate, type ProgrammeAction } from "@proply/contracts/compliance"
import { and, complianceWorkRequests, Database, eq } from "@proply/db"
import { getSupplier } from "../maintenance/registry"
import { readIssue } from "../maintenance/store"
import { completed, outstanding } from "../maintenance/domain"
import { type Case, invalid, stale, workOf } from "./repository"
import { authorisingStaff, deliverRequest } from "./dispatch"
import { mandateFor } from "./readiness"
import { COMPLIANCE_CONFIG as C } from "./config"
import { closeTasks, revoke, emit, save, task, transition } from "./writes"

export const sourceId = (eventId: string, kind: "planned" | "remedial") =>
  `compliance:${eventId}:${kind}`

export const supplierValid = Effect.fn("Compliance.supplierValid")(function* (
  c: Case,
  contractorId: string,
  day: string,
  certificate?: Certificate,
) {
  const supplier = yield* getSupplier(c.p, contractorId).pipe(
    Effect.catchTag("RepairError", () => Effect.succeed(null)),
  )
  if (!supplier?.active || !supplier.trades.includes(c.def.trade)) return false
  const active = supplier.certificates.filter((s) => s.verified && s.expiryDate >= day)
  if (!certificate && !active.some((s) => s.kind === "pli")) return false
  const skills = c.def.certifications.filter((key) => key !== "assessor" && key !== "other")
  return (
    !skills.length ||
    active.some(
      (s) =>
        skills.some((kind) => s.kind === kind) &&
        (!certificate ||
          (certificate.registration === s.kind && certificate.registrationNumber === s.reference)),
    )
  )
})

export const activePlanned = Effect.fn("Compliance.activePlanned")(function* (c: Case) {
  const work = (yield* workOf([c.current.id])).find(
    (w) => w.kind === "planned" && w.status !== "cancelled",
  )
  if (!work) return null
  if (!work.issueId || !work.workOrderId)
    return yield* invalid("Resolve the outstanding instruction in Maintenance first.")
  const issue = yield* readIssue(c.p, work.issueId).pipe(
    Effect.catchTag("RepairError", () => invalid("Check the maintenance instruction.")),
  )
  const order = outstanding(issue).find((o) => o.id === work.workOrderId)
  if (
    !order ||
    issue.source !== "compliance" ||
    issue.sourceId !== work.sourceId ||
    order.contractorId !== c.current.data.contractorId ||
    issue.target.propertyId !== c.p.propertyId ||
    issue.target.blockId !== c.p.blockId ||
    order.status === "on_hold" ||
    (issue.closedReason && !completed(order))
  )
    return yield* invalid("This inspection is no longer assigned. Check the maintenance issue.")
  return order
})

export const requireRegistration = Effect.fn("Compliance.registration")(function* (
  c: Case,
  certificate: Certificate,
) {
  yield* activePlanned(c)
  const id = c.current.data.contractorId ?? certificate.contractorId
  if (c.current.data.contractorId && certificate.contractorId !== c.current.data.contractorId)
    return yield* invalid("The report does not match the instructed contractor.")
  if (c.def.certifications.some((k) => k !== "assessor" && k !== "other") && !id)
    return yield* invalid("Select a registered contractor before approval.")
  if (id && !(yield* supplierValid(c, id, certificate.inspectionDate, certificate)))
    return yield* invalid("Verify this contractor’s registration for the inspection date.")
})

export const queueWork = Effect.fn("Compliance.queueWork")(function* (
  c: Case,
  kind: "planned" | "remedial",
  by: string | null,
  instruction?: WorkIntake["instruction"],
) {
  const db = yield* Database
  const { id: eventId, data } = c.current
  const { branchId, organisationId, propertyId, blockId } = c.p
  const key = sourceId(eventId, kind)
  const codes = data.certificate?.defects ?? []
  const gas = codes.includes("ID") || codes.includes("AR")
  const shock = codes.some((code) => ["C1", "C2", "FI"].includes(code))
  const remedial = kind === "remedial"
  const intake: WorkIntake = {
    sourceId: key,
    source: "compliance",
    propertyId,
    blockId,
    branchId,
    title: c.def.label + (remedial ? " remedial work" : " renewal"),
    description: remedial
      ? `Remedy ${codes.join(", ")} by ${data.deadline}. Record written confirmation.`
      : `Inspect and provide evidence by ${c.current.dueDate}.`,
    priority: remedial
      ? codes.includes("ID") || codes.includes("C1") || codes.includes("FRA_INTOLERABLE")
        ? "emergency"
        : "urgent"
      : "routine_normal",
    hazard: gas
      ? "gas_leak"
      : shock
        ? "electrical_hazard"
        : codes.some((code) => code.startsWith("FRA_"))
          ? "structural_security"
          : "none",
    ...(instruction ? { instruction } : {}),
  }
  if (!Schema.is(WorkIntake)(intake))
    return yield* invalid("Check the work request target, supplier and spending limit.")
  const inserted = yield* db
    .insert(complianceWorkRequests)
    .values({ sourceId: key, organisationId, branchId, eventId, kind, intake, status: "queued" })
    .onConflictDoNothing()
    .returning()
    .pipe(Effect.orDie)
  const row = inserted[0]
  if (!row) return yield* stale("A maintenance request is already linked to this cycle.")
  const manual = Boolean(by && !by.startsWith("portal:"))
  const staffId = manual ? by : ((yield* authorisingStaff(c, by))?.userId ?? null)
  yield* emit(c.p, staffId, "compliance.work.requested", key)
  yield* deliverRequest(c, row, staffId, manual)
  if (codes.includes("ID") || codes.includes("C1"))
    yield* task(c, "habitability", "Urgent safety and decant assessment")
})

export const authorisation = Effect.fn("Compliance.authority")(function* (c: Case) {
  const active = yield* mandateFor(c.p)
  const level = active?.serviceLevel ?? c.p.serviceLevel
  const automatic = Boolean(c.p.blockId) || (level === "fully_managed" && (active?.managed ?? true))
  return { level, automatic, wal: c.p.walOverridePence ?? active?.wal ?? null }
})
export const arrange = Effect.fn("Compliance.arrange")(function* (
  c: Case,
  action: Extract<ProgrammeAction, { kind: "instruct" }>,
  by: string,
) {
  const { current: e } = c
  if (!["pending", "instruction_requested"].includes(e.status))
    return yield* invalid("This inspection cannot be instructed at its current stage.")
  const { level, automatic, wal } = yield* authorisation(c)
  if (level === "let_only" && !c.p.blockId)
    return yield* invalid("Let-only programmes cannot instruct a contractor.")
  if ((yield* workOf([e.id])).some((w) => w.kind === "planned" && w.status !== "cancelled"))
    return yield* stale("Continue on the linked Maintenance issue.")
  if (
    action.appointmentDate < c.today ||
    !(yield* supplierValid(c, action.contractorId, action.appointmentDate))
  )
    return yield* invalid("Check the appointment, trade registration and liability insurance.")
  const approvalRequired = !automatic || wal === null || action.estimatePence > wal
  const current = transition(e, approvalRequired ? "awaiting_approval" : "instruction_requested", {
    contractorId: action.contractorId,
    appointmentDate: action.appointmentDate,
    approval: {
      estimatePence: action.estimatePence,
      requestedAt: c.at.toISOString(),
      approvedAt: approvalRequired ? null : c.at.toISOString(),
      evidence: approvalRequired ? null : "Within works authorisation limit",
    },
  })
  const updated = yield* save(c, { current })
  if (approvalRequired) {
    yield* emit(c.p, by, "maintenance.quote.approval_requested")
    yield* task(
      c,
      "approval",
      "Follow up spending approval",
      new Date(c.at.getTime() + C.approvalMs),
      false,
    )
  } else
    yield* queueWork(updated, "planned", by, {
      contractorId: action.contractorId,
      trade: c.def.trade,
      authorisedLimitPence: action.estimatePence,
    })
})

export const decideApproval = Effect.fn("Compliance.approval")(function* (
  c: Case,
  action: Extract<ProgrammeAction, { kind: "approval" }>,
  by: string,
) {
  const { current: e } = c
  const { approval, contractorId, appointmentDate } = e.data
  if (e.status !== "awaiting_approval" || !approval || !contractorId || !appointmentDate)
    return yield* stale("Approval is no longer pending.")
  if (
    action.approve &&
    (appointmentDate < c.today || !(yield* supplierValid(c, contractorId, appointmentDate)))
  )
    return yield* invalid("Reschedule and confirm valid credentials before approval.")
  const current = transition(e, "instruction_requested", {
    approval: {
      ...approval,
      evidence: action.evidence,
      approvedAt: action.approve ? c.at.toISOString() : null,
    },
    ...(!action.approve ? { contractorId: null, appointmentDate: null } : {}),
  })
  const updated = yield* save(c, { current })
  yield* closeTasks(c, "approval")
  yield* revoke(e.id, c.at)
  if (action.approve)
    yield* queueWork(updated, "planned", by, {
      contractorId,
      trade: c.def.trade,
      authorisedLimitPence: approval.estimatePence,
    })
  else yield* task(c, "declined", "Escalate declined compliance spend")
  yield* emit(
    c.p,
    by,
    action.approve ? "maintenance.quote.approved" : "maintenance.quote.rejected",
    action.evidence,
  )
})
export const cancelUnsent = Effect.fn("Compliance.cancelUnsent")(function* (c: Case) {
  const db = yield* Database
  const key = sourceId(c.current.id, "planned")
  const row = yield* db.query.complianceWorkRequests
    .findFirst({ where: { sourceId: key } })
    .pipe(Effect.orDie)
  if (!row || row.status === "cancelled") return
  if (row.issueId) {
    const issue = yield* readIssue(c.p, row.issueId, true).pipe(
      Effect.catchTag("RepairError", () => invalid("Confirm the work order in Maintenance.")),
    )
    if (!issue.closedReason || issue.orders.some((order) => order.completedAt || order.invoice))
      return yield* invalid(
        "Cancel the active inspection in Maintenance first. Completed work must be reviewed.",
      )
  }
  yield* db
    .update(complianceWorkRequests)
    .set({ status: "cancelled" })
    .where(
      and(
        eq(complianceWorkRequests.sourceId, key),
        eq(complianceWorkRequests.organisationId, c.p.organisationId),
      ),
    )
    .pipe(Effect.orDie)
})

export const completedRemedial = Effect.fn("Compliance.completedRemedial")(function* (c: Case) {
  const db = yield* Database
  const request = yield* db.query.complianceWorkRequests
    .findFirst({
      where: {
        sourceId: sourceId(c.current.id, "remedial"),
        organisationId: c.p.organisationId,
        branchId: c.p.branchId,
      },
    })
    .pipe(Effect.orDie)
  if (!request?.issueId)
    return yield* invalid("Maintenance has not acknowledged this remedial request.")
  const issue = yield* readIssue(c.p, request.issueId, true).pipe(
    Effect.catchTag("RepairError", () => invalid("Verify the linked maintenance record.")),
  )
  const orders = outstanding(issue)
  if (
    issue.source !== "compliance" ||
    issue.sourceId !== request.sourceId ||
    issue.target.propertyId !== c.p.propertyId ||
    issue.target.blockId !== c.p.blockId ||
    issue.escalated ||
    (!issue.remediation && issue.hazard !== "none") ||
    !orders.length ||
    !orders.every((o) => completed(o) && o.completionFile && o.completedAt)
  )
    return yield* invalid("All linked remedial works must be signed off with evidence.")
  const order = orders.reduce((a, b) => ((a.completedAt ?? "") > (b.completedAt ?? "") ? a : b))
  if (!order.completedAt || !order.completionFile)
    return yield* invalid("The contractor has not supplied confirmation.")
  yield* db
    .update(complianceWorkRequests)
    .set({
      status: "completed",
      workOrderId: order.id,
      completionDocumentId: order.completionFile.id,
      completedAt: new Date(order.completedAt),
    })
    .where(eq(complianceWorkRequests.sourceId, request.sourceId))
    .pipe(Effect.orDie)
  return new Date(order.completedAt)
})
