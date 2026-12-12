import { Effect, Result } from "effect"
import type { StaffActor } from "@proply/contracts/appraisal"
import {
  SavedRepair,
  Draft,
  GrantKind,
  LinkRequest,
  PortalRequest,
  PortalView,
  type RepairAction,
} from "@proply/contracts/maintenance"
import { Database, and, eq, isNull, maintenanceDrafts, maintenanceGrants } from "@proply/db"
import { Ids, now } from "../platform"
import { eligible, grantLink, onceOnly } from "./links"
import { REPAIRS as C } from "./config"
import {
  active,
  conflict,
  deadlines,
  fail,
  faultFor,
  faults,
  forbidden,
  issueStatus,
  missing,
  payable,
} from "./domain"
import { createIssue } from "./intake"
import { changeIssue } from "./service"
import { targetFor, verifyCurrent } from "./registry"
import {
  atomic,
  attach,
  audit,
  currentVisit,
  decode,
  deskUser,
  digest,
  document,
  hash,
  once,
  readIssue,
  receipt,
  scopeOf,
  staffPrincipal,
  type Principal,
} from "./store"

type Grant = typeof maintenanceGrants.$inferSelect
export type Credential = { token: string } | { userId: string; grantId: string }
const grantActor = (row: Grant): Principal => ({
  ...scopeOf(row),
  actorId: row.id,
  userId: row.userId,
  partyId: row.partyId,
  subjectId: row.subjectId,
  limit: 0,
  role:
    row.kind === "report" || row.kind === "track"
      ? "tenant"
      : row.kind === "approve" || row.kind === "confirm-limits" || row.kind === "notice"
        ? "landlord"
        : "contractor",
})
export const repairLink = (actor: StaffActor, input: LinkRequest) =>
  atomic(
    Effect.gen(function* () {
      const l = yield* decode(LinkRequest, input)
      const p = yield* staffPrincipal(actor, l.branchId)
      if (!deskUser(p)) return yield* forbidden()
      const at = yield* now
      const i = l.issueId ? yield* readIssue(p, l.issueId, true) : null
      const target = yield* targetFor(p, l.targetId)
      yield* verifyCurrent(p, target)
      const result = yield* grantLink(p, target, l, i, at, false)
      if (!result) return yield* missing()
      return result
    }),
  )

const findGrant = Effect.fn("Repair.access")(function* (credential: Credential, write = false) {
  const db = yield* Database
  const t = maintenanceGrants
  const check =
    "token" in credential
      ? eq(t.tokenHash, hash(credential.token))
      : and(eq(t.id, credential.grantId), eq(t.userId, credential.userId))
  const query = db
    .select()
    .from(t)
    .where(and(check, isNull(t.revokedAt)))
  const [row] = yield* (write ? query.for("update") : query).pipe(Effect.orDie)
  if (!row || row.expiresAt <= (yield* now)) return yield* forbidden()
  return row
})
const open = Effect.fn("Repair.open")(function* (row: Grant) {
  if (row.usedAt) return yield* forbidden()
  const kind = yield* decode(GrantKind, row.kind)
  const issue = row.issueId ? yield* readIssue(row, row.issueId) : null
  const target = yield* targetFor(row, row.targetId)
  if (row.targetVersion !== target.version || !eligible(target, { ...row, kind }, issue))
    return yield* forbidden()
  yield* verifyCurrent(row, target)
  return { kind, issue, target }
})
const saved = Effect.fn("Repair.saved")(function* (g: Grant) {
  const { kind, issue, target } = yield* open(g)
  const reference =
    issue?.orders.find((o) => o.id === g.subjectId)?.reference ?? issue?.reference ?? target.label
  return yield* decode(SavedRepair, {
    id: g.id,
    kind,
    reference,
    expiresAt: g.expiresAt.toISOString(),
  })
})
export const saveRepairLink = (userId: string, token: string) =>
  atomic(
    Effect.gen(function* () {
      const g = yield* findGrant({ token }, true)
      if (g.userId && g.userId !== userId) return yield* forbidden()
      const summary = yield* saved(g)
      const db = yield* Database
      yield* db
        .update(maintenanceGrants)
        .set({ userId })
        .where(eq(maintenanceGrants.id, g.id))
        .pipe(Effect.orDie)
      yield* audit({ ...grantActor(g), userId }, g.id, "maintenance.link_saved")
      return summary
    }),
  )
export const myRepairLinks = Effect.fn("Repair.links")(function* (userId: string) {
  const db = yield* Database
  const rows = yield* db.query.maintenanceGrants
    .findMany({
      where: {
        userId,
        usedAt: { isNull: true },
        revokedAt: { isNull: true },
        expiresAt: { gt: yield* now },
      },
      orderBy: { createdAt: "desc" },
    })
    .pipe(Effect.orDie)
  const links: (typeof SavedRepair.Type)[] = []
  for (const row of rows) {
    const summary = yield* Effect.result(saved(row))
    if (Result.isSuccess(summary)) links.push(summary.success)
  }
  return links
})

export const portalView = Effect.fn("Repair.view")(function* (credential: Credential) {
  const g = yield* findGrant(credential)
  const { kind, issue: i, target } = yield* open(g)
  const db = yield* Database
  const tenant = kind === "track",
    supplier = kind === "jobs",
    communal = tenant && !!target.blockId
  const location = kind === "quote" ? "Quote request" : target.label
  if (!i) {
    const at = yield* now
    const drafts = yield* db.query.maintenanceDrafts
      .findMany({
        where: {
          ...scopeOf(g),
          targetId: g.targetId,
          targetVersion: g.targetVersion,
          partyId: g.partyId,
          outcome: { isNull: true },
          createdAt: { gt: new Date(at.getTime() - C.draftTtl) },
        },
        orderBy: { createdAt: "desc" },
      })
      .pipe(Effect.orDie)
    const visible = yield* Effect.forEach(drafts, (row) =>
      Effect.gen(function* () {
        const draft = yield* decode(Draft, row.state)
        const f = faultFor(draft)
        return {
          id: row.id,
          fault: draft.fault,
          description: draft.description,
          emergency:
            deadlines(at, draft.emergency ? "emergency" : f.priority, f.hazard, draft.vulnerable)
              .priority === "emergency",
        }
      }),
    )
    return yield* decode(PortalView, {
      kind,
      communal: !!target.blockId,
      location,
      faults,
      drafts: visible,
      issue: null,
    })
  }
  const orders = i.orders
    .filter(
      (o) =>
        active(o) && (tenant || (supplier && o.contractorId === g.partyId && o.id === g.subjectId)),
    )
    .map((o) => {
      const v = currentVisit(o)
      const charge = o.invoice?.amounts.tenantPence
      return {
        id: o.id,
        reference: o.reference,
        trade: o.trade,
        status: o.status,
        estimatedCompletion: o.estimatedCompletion,
        startsAt: v?.startsAt ?? null,
        endsAt: v?.endsAt ?? null,
        visitId: v?.id ?? null,
        completionNotes: communal ? null : o.completionNotes,
        ...(supplier
          ? {
              authorisedLimitPence: o.authorisedLimitPence,
              ...(!i.closedReason && i.accessNotes ? { accessNotes: i.accessNotes } : {}),
              ...(!i.closedReason && v ? { access: v.access } : {}),
              ...(o.invoice ? { invoiceNumber: o.invoice.number } : {}),
            }
          : {}),
        ...(tenant && !communal && charge && o.status === "invoiced"
          ? {
              tenantPence: charge - (o.invoice?.creditPence ?? 0),
              ...(o.invoice?.dispute ? { dispute: o.invoice.dispute } : {}),
            }
          : {}),
      }
    })
  const quotes = i.quotes
    .filter((q) => (kind === "quote" || kind === "approve") && q.id === g.subjectId)
    .map((q) => ({
      id: q.id,
      deadline: q.deadline,
      trade: q.trade,
      status: q.status,
      price: q.amounts ? (kind === "approve" ? q.amounts.landlordPence : payable(q.amounts)) : null,
      lines: q.lines.map((l) => l.description),
    }))
  const messages =
    communal || kind === "quote"
      ? []
      : i.messages.filter((m) =>
          tenant
            ? m.audience === "tenant_visible"
            : supplier
              ? m.audience === "contractor_visible" && m.contractorId === g.partyId
              : m.audience === "landlord_visible",
        )
  const files =
    kind === "notice"
      ? (i.landlordNotices ?? []).filter((d) => d.id === g.subjectId)
      : communal || (supplier && !!i.closedReason) || kind === "quote"
        ? []
        : [
            ...i.reportFiles,
            ...(tenant
              ? i.orders.flatMap((o) =>
                  o.visits.flatMap((v) => (v.noticeProof ? [v.noticeProof] : [])),
                )
              : []),
            ...(supplier
              ? i.orders.flatMap((o) =>
                  o.id === g.subjectId && o.completionFile ? [o.completionFile] : [],
                )
              : []),
          ]
  return yield* decode(PortalView, {
    kind,
    communal,
    location,
    faults: [],
    drafts: [],
    issue: {
      id: i.id,
      version: i.version,
      reference: i.reference,
      title: communal ? "Communal repair" : i.title,
      description:
        communal || (supplier && !!i.closedReason) || kind === "quote" ? null : i.description,
      priority: i.priority,
      status: issueStatus(i),
      orders,
      quotes,
      messages,
      files,
    },
  })
})
export const portalDocument = Effect.fn("Repair.portalFile")(function* (
  credential: Credential,
  id: string,
) {
  const g = yield* findGrant(credential)
  const view = yield* portalView(credential)
  if (!view.issue?.files.some((f) => f.id === id)) return yield* missing()
  return yield* document(g, view.issue.id, id)
})
function allows(kind: typeof GrantKind.Type, c: RepairAction, scope: Grant) {
  if (kind === "track")
    return (
      c["_tag"] === "signOff" ||
      c["_tag"] === "confirmVisit" ||
      c["_tag"] === "dispute" ||
      c["_tag"] === "message"
    )
  if (
    (kind === "confirm-limits" || kind === "approve" || kind === "notice") &&
    c["_tag"] === "message"
  )
    return true
  if (kind === "confirm-limits") return c["_tag"] === "authority" && !c.evidence
  if (kind === "approve") return c["_tag"] === "decide" && c.quoteId === scope.subjectId
  if (kind === "quote") return c["_tag"] === "submitQuote" && c.quoteId === scope.subjectId
  if (kind === "jobs")
    return (
      c["_tag"] === "message" ||
      ("orderId" in c &&
        c.orderId === scope.subjectId &&
        [
          "book",
          "cancelVisit",
          "handBack",
          "attend",
          "noAccess",
          "complete",
          "quoteInstead",
          "furtherWorks",
          "invoice",
        ].includes(c["_tag"]))
    )
  return false
}
const execute = Effect.fn("Repair.portalCommand")(function* (g: Grant, input: PortalRequest) {
  const p = grantActor(g)
  const { kind, issue, target } = yield* open(g)
  const db = yield* Database
  const at = yield* now
  const c = input.command
  if (c["_tag"] === "change") {
    if (
      !issue ||
      issue.id !== c.issueId ||
      !allows(kind, c.action, g) ||
      (target.blockId && kind === "track")
    )
      return yield* forbidden()
    const result = yield* changeIssue(p, c.issueId, c.version, c.action, at)
    if (onceOnly(g.kind) && c.action["_tag"] !== "message")
      yield* db
        .update(maintenanceGrants)
        .set({ usedAt: at })
        .where(eq(maintenanceGrants.id, g.id))
        .pipe(Effect.orDie)
    return result
  }
  if (kind !== "report") return yield* forbidden()
  if (c["_tag"] === "draft") {
    const id = yield* (yield* Ids).make("repair")
    yield* db
      .insert(maintenanceDrafts)
      .values({
        ...scopeOf(g),
        id,
        targetId: g.targetId,
        targetVersion: g.targetVersion,
        partyId: g.partyId,
        state: c.draft,
      })
      .pipe(Effect.orDie)
    if (c.file) yield* attach(p, { draftId: id }, c.file)
    return receipt(id)
  }
  const d = maintenanceDrafts
  const [row] = yield* db
    .select()
    .from(d)
    .where(
      and(
        eq(d.id, c.draftId),
        eq(d.partyId, g.partyId),
        eq(d.targetId, g.targetId),
        eq(d.targetVersion, g.targetVersion),
        isNull(d.outcome),
      ),
    )
    .for("update")
    .pipe(Effect.orDie)
  if (!row || row.createdAt.getTime() + C.draftTtl <= at.getTime()) return yield* conflict()
  const draft = yield* decode(Draft, row.state)
  const f = faultFor(draft)
  const priority = draft.emergency ? "emergency" : f.priority
  const emergency = deadlines(at, priority, f.hazard, draft.vulnerable).priority === "emergency"
  if (c["_tag"] === "deflect") {
    if (!f.advice || emergency) return yield* fail("Submit this fault for review.")
    yield* db.update(d).set({ outcome: "deflected" }).where(eq(d.id, row.id)).pipe(Effect.orDie)
    yield* audit(p, row.id, "maintenance.draft.deflected", draft.fault)
    return receipt(row.id)
  }
  if (emergency && !c.acknowledged) return yield* fail("Acknowledge the emergency warning.")
  const result = yield* createIssue(
    p,
    {
      ...draft,
      source: "resident",
      sourceId: row.id,
      title: f.label,
      hazard: f.hazard,
      priority,
      target,
      draftId: row.id,
    },
    at,
    digest(draft),
  )
  yield* db.update(d).set({ outcome: "committed" }).where(eq(d.id, row.id)).pipe(Effect.orDie)
  yield* db
    .update(maintenanceGrants)
    .set({ kind: "track", issueId: result.issueId })
    .where(eq(maintenanceGrants.id, g.id))
    .pipe(Effect.orDie)
  return receipt(result.issueId, result.reference)
})
export const portalCommand = (credential: Credential, input: PortalRequest) =>
  atomic(
    Effect.gen(function* () {
      const request = yield* decode(PortalRequest, input)
      const row = yield* findGrant(credential, true)
      const g = "token" in credential ? { ...row, userId: null } : row
      return yield* once(grantActor(g), request.key, request.command, execute(g, request))
    }),
  )
