import { createHash } from "node:crypto"
import { Effect, Schema } from "effect"
import type { StaffActor } from "@proply/contracts/appraisal"
import {
  Issue,
  Receipt,
  REPAIR_LIMITS,
  Upload,
  type DocumentRef,
  type StaffCommand,
  type PortalCommand,
  type WorkOrder,
} from "@proply/contracts/maintenance"
import {
  and,
  Database,
  eq,
  maintenanceDocuments,
  maintenanceIssues,
  maintenanceRequests,
  fileNotes,
} from "@proply/db"
import { Audit, Ids, Outbox, Tasks, Transaction, hasBranchAccess, now } from "../platform"
import { fail, forbidden, missing, issueStatus, conflict, type Repair } from "./domain"
import { validatePdf } from "../accounting/pdf"
import { REPAIRS as C } from "./config"

export interface Scope {
  organisationId: string
  branchId: string
}
export interface Principal extends Scope {
  userId: string | null
  actorId: string
  role: StaffActor["role"] | "tenant" | "landlord" | "contractor" | "system"
  partyId: string | null
  subjectId: string | null
  limit: number
}
export const manager = (p: Principal) => p.role === "manager" || p.role === "admin"
export const deskUser = (p: Principal) =>
  manager(p) || p.role === "negotiator" || p.role === "property_manager"
export const finance = (p: Principal) => manager(p) || p.role === "accounts"
export const scopeOf = (s: Scope): Scope => ({
  organisationId: s.organisationId,
  branchId: s.branchId,
})
export const staffScope = Effect.fn("Repair.scope")(function* (
  actor: StaffActor,
  branchId: string,
) {
  if (!hasBranchAccess(actor, branchId) || actor.role === "valuer") return yield* forbidden()
  const db = yield* Database
  if (
    !(yield* db.query.branches
      .findFirst({ where: { organisationId: actor.organisationId, id: branchId } })
      .pipe(Effect.orDie))
  )
    return yield* forbidden()
  return { organisationId: actor.organisationId, branchId }
})
export const staffPrincipal = Effect.fn("Repair.staff")(function* (
  actor: StaffActor,
  branchId: string,
) {
  const scope = yield* staffScope(actor, branchId)
  const db = yield* Database
  const row = yield* db.query.maintenanceLimits
    .findFirst({ where: { ...scope, userId: actor.userId } })
    .pipe(Effect.orDie)
  return {
    ...scope,
    userId: actor.userId,
    actorId: actor.userId,
    role: actor.role,
    partyId: null,
    subjectId: null,
    limit: row?.pence ?? 0,
  } satisfies Principal
})
export const hash = (data: string | Uint8Array) => createHash("sha256").update(data).digest("hex")
export const digest = <T>(input: T) =>
  hash(
    JSON.stringify(input, (_, v: unknown) =>
      v && typeof v === "object" && !Array.isArray(v)
        ? Object.fromEntries(Object.entries(v).toSorted(([a], [b]) => a.localeCompare(b)))
        : v,
    ),
  )
export const atomic = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.flatMap(Transaction, (t) => t.run(effect))
export const lock = Effect.fn("Repair.lock")(function* (key: string) {
  const db = yield* Database
  yield* db.$client`SELECT pg_advisory_xact_lock(hashtextextended(${"wf06:" + key},0))`.pipe(
    Effect.orDie,
  )
})
export const decode = <S extends Schema.Decoder<unknown>>(schema: S, data: unknown) =>
  Schema.decodeUnknownEffect(schema)(data).pipe(
    Effect.mapError(() => fail("Invalid maintenance data.", "INVALID")),
  )
export const receipt = (
  id: string,
  reference: string | null = null,
  workOrderId: string | null = null,
): Receipt => ({ id, reference, workOrderId })
export function once<E, R>(
  p: Principal,
  key: string,
  input: StaffCommand | PortalCommand,
  effect: Effect.Effect<Receipt, E, R>,
) {
  return Effect.gen(function* () {
    const db = yield* Database
    const identity = { organisationId: p.organisationId, actorId: p.actorId, key }
    yield* lock(digest(identity))
    const requestHash = digest({ branchId: p.branchId, input })
    const existing = yield* db.query.maintenanceRequests
      .findFirst({ where: identity })
      .pipe(Effect.orDie)
    if (existing) {
      if (existing.requestHash !== requestHash)
        return yield* fail(
          "The request key has already been used for different details.",
          "CONFLICT",
        )
      return yield* decode(Receipt, existing.result)
    }
    const result = yield* effect
    yield* db
      .insert(maintenanceRequests)
      .values({ ...identity, requestHash, result })
      .pipe(Effect.orDie)
    return result
  })
}

export const audit = Effect.fn("Repair.audit")(function* (
  p: Principal,
  entityId: string,
  action: string,
  detail?: string,
) {
  const service = yield* Audit
  yield* service.record({
    organisationId: p.organisationId,
    actorUserId: p.userId,
    action,
    entityType: "maintenance",
    entityId,
    detail: p.userId ? detail : [p.actorId, detail].filter(Boolean).join(" "),
  })
})
export const publish = Effect.fn("Repair.publish")(function* (s: Scope, id: string, topic: string) {
  yield* (yield* Outbox).enqueue({ ...scopeOf(s), entity: "repair", entityId: id, topic })
})
export const task = Effect.fn("Repair.task")(function* (
  s: Scope,
  id: string,
  key: string,
  title: string,
  urgent = true,
) {
  const at = yield* now
  yield* (yield* Tasks).create({
    ...scopeOf(s),
    kind: "maintenance_review",
    title,
    detail: id,
    dueAt: at,
    urgent,
    assigneeUserId: null,
    valuationId: null,
    instructionId: null,
    legKind: null,
    dedupeKey: ["maintenance", s.organisationId, id, key].join(":"),
  })
})
export const pin = Effect.fn("Repair.pin")(function* (p: Principal, issue: Issue) {
  const db = yield* Database
  const ids = yield* Ids
  for (const entityId of [issue.id, issue.target.propertyId ?? issue.target.blockId]) {
    if (entityId)
      yield* db
        .insert(fileNotes)
        .values({
          id: yield* ids.make("note"),
          organisationId: p.organisationId,
          entityId,
          entityType:
            entityId === issue.id ? "maintenance" : issue.target.propertyId ? "property" : "block",
          kind: "sticky",
          body: "Hazard escalation for " + issue.reference,
          authorUserId: p.userId,
        })
        .pipe(Effect.orDie)
  }
})
export const readIssue = Effect.fn("Repair.read")(function* (s: Scope, id: string, write = false) {
  const db = yield* Database
  const t = maintenanceIssues
  const q = db
    .select()
    .from(t)
    .where(and(eq(t.id, id), eq(t.organisationId, s.organisationId), eq(t.branchId, s.branchId)))
  const [row] = yield* (write ? q.for("update") : q).pipe(Effect.orDie)
  if (!row) return yield* missing()
  const issue = yield* decode(Issue, row.state)
  if (issue.id !== id || issue.version !== row.version || issue.branchId !== s.branchId)
    return yield* conflict()
  return issue
})
export const staffIssue = Effect.fn("Repair.staffRead")(function* (actor: StaffActor, id: string) {
  const db = yield* Database
  const row = yield* db.query.maintenanceIssues
    .findFirst({ columns: { branchId: true }, where: { id, organisationId: actor.organisationId } })
    .pipe(Effect.orDie)
  if (!row) return yield* missing()
  return yield* readIssue(yield* staffScope(actor, row.branchId), id)
})
export function nextCheck(issue: Issue, at: Date) {
  if (issue.closedReason) return null
  const due = issue.orders.flatMap((o) =>
    o.status === "awaiting_sign_off" && o.signOffDueAt ? [Date.parse(o.signOffDueAt)] : [],
  )
  if (!issue.reminded) due.push(reminderTime(issue))
  if (issue.hazard !== "none" && !issue.escalated && !issue.remediation) due.push(hazardDue(issue))
  if (!due.length) return null
  return new Date(Math.max(at.getTime(), Math.min(...due)))
}
export function reminderTime(i: Issue) {
  const start = Date.parse(i.createdAt)
  return (
    start +
    (i.priority === "emergency"
      ? C.immediate
      : (Date.parse(i.remediationDueAt) - start) * C.reminderFraction)
  )
}
export function hazardDue(i: Issue) {
  return Math.min(
    Date.parse(i.remediationDueAt),
    !i.inspectedAt
      ? Date.parse(i.investigationDueAt)
      : i.findingsDueAt && !i.findingsAt
        ? Date.parse(i.findingsDueAt)
        : Infinity,
  )
}
export const saveIssue = Effect.fn("Repair.save")(function* (
  p: Principal,
  issue: Repair,
  at: Date,
  action: string,
  topic = "maintenance.issue.status_changed",
  detail?: string,
) {
  const db = yield* Database
  const version = issue.version
  issue.version++
  const state = yield* decode(Issue, issue)
  const t = maintenanceIssues
  const rows = yield* db
    .update(t)
    .set({
      state,
      status: issueStatus(issue),
      version: issue.version,
      updatedAt: at,
      nextCheckAt: nextCheck(issue, at),
      tenancyId: issue.target.terms.tenancyId,
    })
    .where(
      and(
        eq(t.id, issue.id),
        eq(t.version, version),
        eq(t.organisationId, p.organisationId),
        eq(t.branchId, p.branchId),
      ),
    )
    .returning({ id: t.id })
    .pipe(Effect.orDie)
  if (!rows.length) return yield* conflict()
  yield* audit(p, issue.id, action, detail)
  yield* publish(p, issue.id, topic)
})
export const validateUpload = Effect.fn("Repair.validateUpload")(function* (file: Upload) {
  const bytes = Buffer.from(file.content, "base64")
  const sig =
    file.mediaType === "application/pdf"
      ? "255044462d"
      : file.mediaType === "image/jpeg"
        ? "ffd8ff"
        : "89504e470d0a1a0a"
  if (
    bytes.length > REPAIR_LIMITS.attachmentBytes ||
    bytes.toString("base64") !== file.content ||
    !bytes.subarray(0, sig.length / 2).equals(Buffer.from(sig, "hex")) ||
    /[\\/\p{Cc}]/u.test(file.name)
  )
    return yield* fail("Choose a valid PDF, JPEG or PNG file.", "INVALID")
  if (file.mediaType === "application/pdf")
    yield* validatePdf(file.content).pipe(
      Effect.mapError(() =>
        fail("Upload a readable PDF without encryption or active content.", "INVALID"),
      ),
    )
  return hash(bytes)
})
export const attach = Effect.fn("Repair.attach")(function* (
  p: Scope,
  owner: { issueId: string } | { draftId: string },
  file: Upload,
) {
  const sha256 = yield* validateUpload(file)
  const id = yield* (yield* Ids).make("media")
  const db = yield* Database
  yield* db
    .insert(maintenanceDocuments)
    .values({ ...scopeOf(p), ...owner, id, ...file, sha256 })
    .pipe(Effect.orDie)
  return { id, name: file.name, mediaType: file.mediaType } satisfies DocumentRef
})
export const document = Effect.fn("Repair.document")(function* (
  s: Scope,
  issueId: string,
  id: string,
) {
  const db = yield* Database
  const row = yield* db.query.maintenanceDocuments
    .findFirst({ where: { ...scopeOf(s), id, issueId } })
    .pipe(Effect.orDie)
  if (!row || hash(Buffer.from(row.content, "base64")) !== row.sha256) return yield* missing()
  return yield* decode(Upload, row)
})
export const currentVisit = (order: WorkOrder) => order.visits.at(-1)
