import { Effect } from "effect"
import type {
  Certificate,
  ComplianceEvent,
  FileUpload,
  Inspection,
} from "@proply/contracts/compliance"
import { and, complianceEvents, Database, eq } from "@proply/db"
import { readIssue } from "../maintenance/store"
import { addLondonDays, londonDate, londonDayStart } from "../appraisal/domain/dates"
import { COMPLIANCE_CONFIG as C } from "./config"
import { notifyContractor, notifyOwners, queueCopies } from "./delivery"
import { storeFile } from "./documents"
import {
  effectiveExpiry,
  hasRemedials,
  inspectionExpiry,
  invalidInspection,
  mandatoryDefects,
  openForUpload,
  remedialDeadline,
} from "./domain"
import { syncEpc } from "./epc"
import { attemptsOf, type Case, getEvent, invalid, stale, workOf } from "./repository"
import { activePlanned, completedRemedial, queueWork, requireRegistration } from "./work"
import { closeTasks, emit, nextCycle, revoke, save, task, transition, writeEvent } from "./writes"

const finalise = Effect.fn("Compliance.finalise")(function* (
  c: Case,
  event: ComplianceEvent,
  by: string,
) {
  const certificate = event.data.certificate
  if (!certificate) return yield* invalid("No report attached.")
  const expiry = effectiveExpiry(
    certificate,
    c.ownerIds,
    Boolean(event.data.exemptionInvalidatedAt),
  )
  if (!expiry || expiry <= c.today)
    return yield* invalid(
      "A current certificate and any required exemption must cover the renewal.",
    )
  const complete = transition(event, "complete", { previousVerifiedId: c.verified?.id ?? null })
  yield* writeEvent(complete)
  if (!complete.data.remedialProofId) yield* revoke(complete.id, c.at)
  yield* closeTasks(c)
  const next = yield* nextCycle(c, expiry)
  const result = yield* save(c, {
    current: next,
    verified: complete,
    programme: { hseDefenceStatus: "none" },
  })
  yield* syncEpc(result)
  if (complete.data.remedialProofId && complete.data.completionDate) {
    yield* queueCopies(c, complete, complete.data.remedialProofId, complete.data.completionDate)
    if (c.def.trade === "electrical")
      yield* task(
        c,
        "authority",
        "Serve remedial evidence to local authority",
        londonDayStart(addLondonDays(complete.data.completionDate, C.deliveryDays)),
      )
    yield* emit(c.p, by, "compliance.remedial_resolved", complete.data.remedialProofId)
  } else yield* queueCopies(c, complete, certificate.documentId, certificate.inspectionDate)
  yield* emit(c.p, by, "compliance.renewed", complete.data.review?.note)
})

export const review = Effect.fn("Compliance.review")(function* (
  c: Case,
  decision: "approve" | "reject",
  note: string,
  by: string,
  contractorId?: string,
) {
  const original = c.current
  const certificate =
    original.data.certificate && contractorId && !original.data.certificate.contractorId
      ? { ...original.data.certificate, contractorId }
      : original.data.certificate
  const e = transition(original, original.status, { certificate })
  if (e.status !== "awaiting_review" || !certificate)
    return yield* stale("This report is no longer awaiting review.")
  const stamp = { by, at: c.at.toISOString(), note }
  if (decision === "reject") {
    const rejected = yield* save(c, {
      current: transition(e, "in_progress", { review: { ...stamp, decision: "rejected" } }),
    })
    if (rejected.current.data.contractorId) yield* notifyContractor(rejected)
    else if (certificate.uploadedBy.startsWith("portal:")) yield* notifyOwners(rejected)
    yield* closeTasks(c, "review:" + certificate.documentId)
    yield* task(c, "correct:" + certificate.documentId, "Obtain a corrected report")
    yield* emit(c.p, by, "compliance.event.review_rejected", note)
    return
  }
  const reason = invalidInspection(c.def, certificate, c.today, c.ownerIds)
  if (reason) return yield* invalid(reason)
  const failures = mandatoryDefects(certificate.defects)
  if (failures.length) {
    const deadline = remedialDeadline(certificate.inspectionDate, failures, certificate.remedialBy)
    const failed = transition(e, "remedials_raised", {
      deadline,
      review: { ...stamp, decision: "failed" },
    })
    const updated = yield* save(c, { current: failed })
    yield* closeTasks(c)
    yield* queueWork(updated, "remedial", by)
    yield* task(c, "remedial", "Verify completion of remedial works", londonDayStart(deadline))
    yield* queueCopies(c, failed, certificate.documentId, certificate.inspectionDate)
    yield* notifyOwners(updated)
    yield* emit(c.p, by, "compliance.remedial_raised", note)
    return
  }
  yield* requireRegistration(c, certificate)
  yield* finalise(c, transition(e, e.status, { review: { ...stamp, decision: "approved" } }), by)
})

export const upload = Effect.fn("Compliance.upload")(function* (
  c: Case,
  inspection: Inspection,
  file: FileUpload,
  by: string,
  external = false,
) {
  const e = c.current
  if (c.p.notApplicable || !openForUpload(e))
    return yield* invalid("This cycle is not accepting certificates.")
  const error = invalidInspection(c.def, inspection, c.today, c.ownerIds)
  if (error) return yield* invalid(error)
  const previous = c.verified?.data.certificate
  if (previous && inspection.inspectionDate <= previous.inspectionDate)
    return yield* invalid("A renewal must follow the last verified inspection.")
  const expected = e.data.contractorId
  if (expected && expected !== inspection.contractorId && e.status !== "awaiting_approval")
    return yield* stale(
      "The contractor is already assigned. Confirm cancellation in Maintenance before replacing this visit.",
    )
  yield* activePlanned(c)
  const dates = inspectionExpiry(c.def, inspection, previous?.expiry ?? null)
  const documentId = yield* storeFile(e.id, file)
  const certificate: Certificate = {
    ...inspection,
    ...dates,
    documentId,
    uploadedBy: by,
    uploadedAt: c.at.toISOString(),
  }
  const failures = mandatoryDefects(inspection.defects)
  const current = transition(e, "awaiting_review", {
    certificate,
    deadline: failures.length
      ? remedialDeadline(inspection.inspectionDate, failures, inspection.remedialBy)
      : null,
    review: null,
    ...(e.status === "awaiting_approval"
      ? { approval: null, contractorId: null, appointmentDate: null }
      : {}),
  })
  yield* revoke(e.id, c.at)
  yield* closeTasks(c)
  yield* emit(c.p, by, "compliance.event.awaiting_review", documentId)
  if (!c.def.requiresReview && !c.def.isStatutory && !external && !failures.length) {
    yield* review({ ...c, current }, "approve", "Validated against programme rules", by)
    return
  }
  yield* save(c, { current })
  yield* task(c, "review:" + documentId, "Review report")
  if (inspection.defects.some((code) => code === "ID" || code === "C1"))
    yield* task(c, "immediate", "Urgent safety inspection failure")
})

export const resolve = Effect.fn("Compliance.resolve")(function* (
  c: Case,
  file: FileUpload,
  note: string,
  by: string,
  contractorId?: string,
) {
  const e = c.current
  if (!hasRemedials(e) || !e.data.certificate)
    return yield* invalid("There is no failed inspection to resolve.")
  const completionDate = londonDate(yield* completedRemedial(c))
  if (completionDate < e.data.certificate.inspectionDate || completionDate > c.today)
    return yield* invalid("Check the date of completion.")
  const certificate =
    contractorId && !e.data.contractorId
      ? { ...e.data.certificate, contractorId }
      : e.data.certificate
  yield* requireRegistration(c, certificate)
  const remedialProofId = yield* storeFile(e.id, file)
  const resolved = transition(e, e.status, {
    certificate,
    remedialProofId,
    completionDate,
    review: { by, at: c.at.toISOString(), note, decision: "resolved" },
  })
  yield* finalise(c, resolved, by)
})

export const reopen = Effect.fn("Compliance.reopen")(function* (
  c: Case,
  eventId: string,
  reason: string,
  by: string,
) {
  const { verified, current } = c
  if (
    !verified ||
    eventId !== verified.id ||
    verified.status !== "complete" ||
    current.status !== "pending" ||
    current.data.instructionReminderAt ||
    current.data.licenceApplication ||
    (yield* attemptsOf([current.id])).length ||
    (yield* workOf([current.id])).length
  )
    return yield* stale("Only the latest approval with an untouched next cycle can be reopened.")
  const db = yield* Database
  const [locked] = yield* db
    .select({ id: complianceEvents.id })
    .from(complianceEvents)
    .where(
      and(
        eq(complianceEvents.programmeId, c.p.id),
        eq(complianceEvents.id, eventId),
        eq(complianceEvents.status, "complete"),
      ),
    )
    .for("update")
    .pipe(Effect.orDie)
  if (!locked) return yield* stale("The review has already changed.")
  const work = yield* workOf([verified.id])
  for (const row of work) {
    if (!row.issueId) continue
    const issue = yield* readIssue(c.p, row.issueId).pipe(
      Effect.catchTag("RepairError", () =>
        invalid("Check the linked maintenance issue before reopening."),
      ),
    )
    if (
      issue.sourceId !== row.sourceId ||
      issue.orders.some(
        (o) => o.status === "invoiced" || o.status === "posting_pending" || o.invoice?.postingId,
      )
    )
      return yield* invalid(
        "A linked invoice was posted. Resolve this with accounts before reopening.",
      )
  }
  const previous = verified.data.previousVerifiedId
    ? yield* getEvent(c.p.id, verified.data.previousVerifiedId)
    : null
  yield* writeEvent(transition(current, "cancelled", { cancellationReason: reason }))
  yield* revoke(current.id, c.at)
  yield* revoke(verified.id, c.at)
  yield* closeTasks(c)
  const restored = transition(
    verified,
    verified.data.remedialProofId ? "remedials_raised" : "awaiting_review",
    { review: null, authorityProof: null, remedialProofId: null, completionDate: null },
  )
  yield* writeEvent(restored)
  const updated = yield* save(c, { current: restored, verified: previous })
  yield* syncEpc(updated)
  yield* task(updated, "reopen:" + c.p.version, "Recheck withdrawn approval")
  yield* emit(updated.p, by, "compliance.event.reopened", reason)
})
