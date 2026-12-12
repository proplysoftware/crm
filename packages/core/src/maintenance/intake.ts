import { Effect } from "effect"
import type { StaffActor } from "@proply/contracts/appraisal"
import {
  DocumentRef,
  Issue,
  MaintenanceIntake,
  type Target,
  type Upload,
} from "@proply/contracts/maintenance"
import {
  and,
  Database,
  eq,
  gt,
  isNull,
  maintenanceDocuments,
  maintenanceIssues,
  maintenancePostings,
} from "@proply/db"
import { lockedKey } from "../viewing/keys"
import { Ids, References, now } from "../platform"
import {
  allocationFor,
  authority,
  completed,
  deadlines,
  fail,
  forbidden,
  issueStatus,
  missing,
  note,
  outstanding,
  type Repair,
} from "./domain"
import { instruct } from "./dispatch"
import { inviteParticipants } from "./links"
import { notifyChanges } from "./notifications"
import { sourceTarget, verifyCurrent } from "./registry"
import {
  atomic,
  attach,
  audit,
  decode,
  deskUser,
  digest,
  lock,
  nextCheck,
  publish,
  readIssue,
  scopeOf,
  staffPrincipal,
  staffScope,
  task,
  type Principal,
} from "./store"

interface Intake extends Pick<
  Issue,
  "title" | "description" | "priority" | "hazard" | "source" | "sourceId"
> {
  target: Target
  parent?: Issue
  allowKeys?: boolean
  accessNotes?: string | null
  vulnerable?: boolean
  file?: Upload | null
  draftId?: string
  instruction?: MaintenanceIntake["instruction"]
}
export const createIssue = Effect.fn("Repair.create")(function* (
  p: Principal,
  c: Intake,
  at: Date,
  requestHash: string,
) {
  const db = yield* Database
  yield* verifyCurrent(p, c.target)
  const id = yield* (yield* Ids).make("repair")
  const reference = yield* (yield* References).next(p.organisationId, "MNT")
  const issue: Repair = {
    id,
    reference,
    branchId: p.branchId,
    version: 1,
    target: c.target,
    source: c.source,
    sourceId: c.sourceId,
    parentIssueId: c.parent?.id ?? null,
    reportedBy: p.partyId,
    title: c.title,
    description: c.description,
    hazard: c.hazard,
    ...deadlines(at, c.priority, c.hazard, c.vulnerable),
    createdAt: at.toISOString(),
    inspectedAt: null,
    findingsAt: null,
    findingsDueAt: null,
    remediation: null,
    escalated: false,
    reminded: false,
    allowKeys: c.allowKeys ?? false,
    accessNotes: c.accessNotes ?? null,
    authority: authority(c.target.terms),
    overrideWal: null,
    warrantyDeclined: false,
    closedReason: null,
    mergedInto: null,
    files: [],
    reportFiles: [],
    quotes: [],
    orders: [],
    messages: [],
  }
  note(
    issue,
    at,
    "tenant_visible",
    issue.authority === "landlord_self_managed"
      ? "Your report is with the landlord to arrange the repair."
      : "Your repair has been reported.",
  )
  if (issue.authority === "landlord_self_managed")
    note(
      issue,
      at,
      "landlord_visible",
      "Please arrange the repair or grant authority for this issue.",
    )
  const block =
    c.instruction && c.target.blockId
      ? yield* db.query.complianceBlocks
          .findFirst({ where: { ...scopeOf(p), id: c.target.blockId } })
          .pipe(Effect.orDie)
      : null
  const workOrderId = c.instruction
    ? yield* instruct(
        p,
        issue,
        {
          ...c.instruction,
          _tag: "instruct",
          allocation: allocationFor(c.target, block?.costCode ?? null),
          dependsOn: null,
          estimate: null,
          emergencyReason: null,
          override: null,
        },
        at,
      )
    : null
  yield* db
    .insert(maintenanceIssues)
    .values({
      ...scopeOf(p),
      id,
      reference,
      propertyId: c.target.propertyId,
      blockId: c.target.blockId,
      tenancyId: c.target.terms.tenancyId,
      source: c.source,
      sourceId: c.sourceId,
      requestHash,
      originalOrderId: workOrderId,
      status: issueStatus(issue),
      version: 1,
      state: yield* decode(Issue, issue),
      nextCheckAt: nextCheck(issue, at),
    })
    .pipe(Effect.orDie)
  if (c.file) issue.files = [yield* attach(p, { issueId: id }, c.file)]
  if (c.draftId) {
    const rows = yield* db
      .update(maintenanceDocuments)
      .set({ issueId: id, draftId: null })
      .where(eq(maintenanceDocuments.draftId, c.draftId))
      .returning()
      .pipe(Effect.orDie)
    issue.files = yield* Effect.forEach(rows, (r) => decode(DocumentRef, r))
  }
  issue.reportFiles = issue.files
  if (issue.files.length)
    yield* db
      .update(maintenanceIssues)
      .set({ state: yield* decode(Issue, issue) })
      .where(eq(maintenanceIssues.id, id))
      .pipe(Effect.orDie)
  if (issue.hazard !== "none" || issue.priority === "emergency" || c.parent)
    yield* task(p, id, "intake", "Review " + issue.priority + " repair " + reference)
  yield* audit(p, id, "maintenance.issue.created", c.sourceId)
  yield* publish(p, id, "maintenance.issue.created")
  yield* inviteParticipants(p, issue, at)
  yield* notifyChanges(p, issue, issue.messages)
  return { issueId: id, workOrderId, reference }
})

const verifyViewingLoss = Effect.fn("Repair.viewingLoss")(function* (
  actor: StaffActor,
  c: MaintenanceIntake,
) {
  if (!c.propertyId || c.blockId || c.instruction) return yield* forbidden()
  const keySetId = c.sourceId.slice("lost-key:".length)
  const { branchId, propertyId } = c
  const incident = yield* lockedKey(actor, { branchId, propertyId, blockId: null, keySetId }).pipe(
    Effect.mapError(missing),
  )
  if (
    incident.status !== "lost" ||
    !incident.lostAt ||
    !incident.incidentViewingId ||
    !incident.reportedByUserId
  )
    return yield* fail("The key has no recorded viewing loss.")
  const db = yield* Database
  const scope = { organisationId: actor.organisationId, branchId, propertyId }
  const visit = yield* db.query.viewings
    .findFirst({ where: { ...scope, id: incident.incidentViewingId } })
    .pipe(Effect.orDie)
  if (!visit) return yield* missing()
  const diary = yield* db.query.diaryEvents
    .findFirst({ where: { ...scope, id: visit.diaryEventId, kind: "viewing" } })
    .pipe(Effect.orDie)
  if (!diary) return yield* missing()
  const checkout = yield* db.query.keyCheckouts
    .findFirst({
      where: {
        keySetId,
        viewingId: visit.id,
        diaryEventId: diary.id,
        lost: true,
        closedByUserId: incident.reportedByUserId,
        closedAt: { eq: incident.lostAt },
      },
    })
    .pipe(Effect.orDie)
  if (!checkout?.holderUserId || checkout.holderUserId !== incident.lastHolderUserId)
    return yield* missing()
})
export const intakeMaintenance = (actor: StaffActor, input: MaintenanceIntake) =>
  atomic(
    Effect.gen(function* () {
      const c = yield* decode(MaintenanceIntake, input)
      const p = yield* staffPrincipal(actor, c.branchId)
      if (!deskUser(p)) return yield* forbidden()
      const db = yield* Database
      if (c.source === "viewing") yield* verifyViewingLoss(actor, c)
      const key = { organisationId: p.organisationId, source: c.source, sourceId: c.sourceId }
      yield* lock(digest(key))
      const requestHash = digest(c)
      const prior = yield* db.query.maintenanceIssues.findFirst({ where: key }).pipe(Effect.orDie)
      if (prior) {
        if (prior.branchId !== p.branchId) return yield* forbidden()
        if (prior.requestHash !== requestHash)
          return yield* fail("Source already used for a different request.", "CONFLICT")
        return { issueId: prior.id, workOrderId: prior.originalOrderId }
      }
      if (c.source === "compliance") {
        const id = /^compliance:([^:]+):(planned|remedial)$/.exec(c.sourceId)?.[1]
        if (!id) return yield* fail("Invalid compliance request.", "INVALID")
        const event = yield* db.query.complianceEvents
          .findFirst({ where: { id } })
          .pipe(Effect.orDie)
        if (!event || event.status === "cancelled" || event.status === "complete")
          return yield* missing()
        const programme = yield* db.query.complianceProgrammes
          .findFirst({ where: { ...scopeOf(p), id: event.programmeId } })
          .pipe(Effect.orDie)
        if (!programme || programme.propertyId !== c.propertyId || programme.blockId !== c.blockId)
          return yield* missing()
      }
      const target = yield* sourceTarget(actor, p, c.propertyId, c.blockId)
      const { issueId, workOrderId } = yield* createIssue(
        p,
        { ...c, target },
        yield* now,
        requestHash,
      )
      return { issueId, workOrderId }
    }),
  )

interface CompletionQuery {
  branchId: string
  sourceId: string
}
export const getMaintenanceCompletion = Effect.fn("Repair.completion")(function* (
  actor: StaffActor,
  input: CompletionQuery,
) {
  const s = yield* staffScope(actor, input.branchId)
  const db = yield* Database
  const row = yield* db.query.maintenanceIssues
    .findFirst({ where: { ...s, source: "compliance", sourceId: input.sourceId } })
    .pipe(Effect.orDie)
  if (!row) return null
  const orders = outstanding(yield* decode(Issue, row.state))
  if (!orders.every((o) => o.completedAt && o.status !== "on_hold")) return null
  const last = orders.toSorted((a, b) =>
    (b.completedAt ?? "").localeCompare(a.completedAt ?? ""),
  )[0]
  return last?.completedAt && last.completionFile && last.completionNotes
    ? {
        issueId: row.id,
        workOrderId: last.id,
        completedAt: last.completedAt,
        documentId: last.completionFile.id,
        notes: last.completionNotes,
      }
    : null
})
interface ProgressQuery {
  branchId: string
  issueId: string
}
export const getRepairProgress = Effect.fn("Repair.progress")(function* (
  actor: StaffActor,
  input: ProgressQuery,
) {
  const s = yield* staffScope(actor, input.branchId)
  const i = yield* readIssue(s, input.issueId)
  const workOrders = outstanding(i).map((o) => ({
    id: o.id,
    status: o.status,
    completed: completed(o),
    estimatedCompletion: o.estimatedCompletion,
  }))
  return {
    issueId: i.id,
    propertyId: i.target.propertyId,
    completed:
      !i.escalated &&
      (i.hazard === "none" || !!i.remediation) &&
      workOrders.length > 0 &&
      workOrders.every((o) => o.completed),
    estimatedCompletion:
      workOrders
        .flatMap((o) => (o.estimatedCompletion ? [o.estimatedCompletion] : []))
        .toSorted()
        .at(-1) ?? null,
    workOrders,
  }
})
interface Pending {
  branchId: string
  tenancyId: string
}
export const countPendingRecharges = Effect.fn("Repair.pendingRecharges")(function* (
  actor: StaffActor,
  input: Pending,
) {
  const s = yield* staffScope(actor, input.branchId)
  const db = yield* Database
  const tenancy = yield* db.query.tenancies
    .findFirst({ where: { ...s, id: input.tenancyId } })
    .pipe(Effect.orDie)
  if (!tenancy) return yield* missing()
  yield* lock("recharge:" + input.tenancyId)
  const t = maintenancePostings
  const rows = yield* db
    .select({ id: t.id })
    .from(t)
    .where(
      and(
        eq(t.organisationId, s.organisationId),
        eq(t.branchId, s.branchId),
        eq(t.tenancyId, input.tenancyId),
        gt(t.tenantPence, 0n),
        isNull(t.postedAt),
      ),
    )
    .pipe(Effect.orDie)
  return rows.length
})
