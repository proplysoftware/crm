import { Effect } from "effect"
import type { StaffActor } from "@proply/contracts/appraisal"
import {
  Desk,
  Issue,
  StaffRequest,
  type DeskQuery,
  type RepairAction,
  type StaffCommand,
  type TargetTerms,
} from "@proply/contracts/maintenance"
import {
  Database,
  and,
  eq,
  maintenanceGrants,
  maintenanceDocuments,
  maintenanceAppointments,
  tasks,
} from "@proply/db"
import { Ids, now } from "../platform"
import { londonDate } from "../appraisal/domain/dates"
import {
  authority,
  conflict,
  fail,
  forbidden,
  hasKeys,
  hazardOrder,
  issueStatus,
  missing,
  note,
  outstanding,
  preferred,
  priorities,
  settled,
  wal,
  workingDays,
  type Repair,
} from "./domain"
import { REPAIRS as C } from "./config"
import {
  atomic,
  attach,
  audit,
  decode,
  deskUser,
  digest,
  document,
  lock,
  manager,
  once,
  readIssue,
  receipt,
  saveIssue,
  scopeOf,
  staffIssue,
  staffPrincipal,
  type Principal,
} from "./store"
import { fromTarget, setup, suppliersFor, targetFor, verifyCurrent } from "./registry"
import { createIssue } from "./intake"
import { instruct, quoteAction, type Action } from "./dispatch"
import { orderFor, work } from "./work"
import { billing } from "./billing"
import { landlordNotice } from "./notices"
import { inviteParticipants } from "./links"
import { linkedRequests, reviewRequest } from "./requests"
import { activeRenewals, reviewRenewal } from "./renewals"
import { notifyChanges } from "./notifications"

export const staffDocument = Effect.fn("Repair.file")(function* (
  actor: StaffActor,
  issueId: string,
  documentId: string,
) {
  const i = yield* staffIssue(actor, issueId)
  return yield* document(
    { organisationId: actor.organisationId, branchId: i.branchId },
    issueId,
    documentId,
  )
})
export const getDesk = Effect.fn("Repair.desk")(function* (
  actor: StaffActor,
  query: typeof DeskQuery.Type,
) {
  const db = yield* Database
  const branches = yield* db.query.branches
    .findMany({
      where: { organisationId: actor.organisationId, id: { in: [...actor.branchIds] } },
      columns: { id: true, name: true },
      orderBy: { name: "asc" },
    })
    .pipe(Effect.orDie)
  const issue = query.issueId ? yield* staffIssue(actor, query.issueId) : null
  if (query.branchId && issue && query.branchId !== issue.branchId) return yield* forbidden()
  const branchId = issue?.branchId ?? query.branchId ?? branches[0]?.id
  if (!branchId || !branches.some((b) => b.id === branchId)) return yield* forbidden()
  const p = yield* staffPrincipal(actor, branchId)
  const s = scopeOf(p)
  const at = yield* now
  const properties = yield* db.query.properties
    .findMany({
      where: { ...s, archivedAt: { isNull: true } },
      columns: { id: true, line1: true, postcode: true },
      orderBy: { line1: "asc" },
    })
    .pipe(Effect.orDie)
  const blocks = yield* db.query.complianceBlocks
    .findMany({ where: s, columns: { id: true, label: true, costCode: true } })
    .pipe(Effect.orDie)
  const keys = yield* db.query.keySets.findMany({ where: s }).pipe(Effect.orDie)
  const owners =
    manager(p) && properties.length
      ? yield* db.query.propertyOwners
          .findMany({ where: { propertyId: { in: properties.map((x) => x.id) } } })
          .pipe(Effect.orDie)
      : []
  const states = yield* db.query.maintenanceTargets
    .findMany({ where: s, orderBy: { label: "asc" } })
    .pipe(Effect.orDie)
  const targets = yield* Effect.forEach(states, fromTarget)
  const contacts = [
    ...new Set([
      ...owners.map((r) => r.partyId),
      ...targets.flatMap((t) => [
        ...t.terms.occupiers,
        ...(t.terms.landlordId ? [t.terms.landlordId] : []),
      ]),
    ]),
  ]
  const parties = contacts.length
    ? yield* db.query.parties
        .findMany({
          where: { organisationId: p.organisationId, id: { in: contacts } },
          columns: { id: true, displayName: true },
          orderBy: { displayName: "asc" },
        })
        .pipe(Effect.orDie)
    : []
  const staff = manager(p)
    ? yield* db.query.staffMemberships
        .findMany({ where: { organisationId: p.organisationId } })
        .pipe(Effect.orDie)
    : []
  const users = staff.length
    ? yield* db.query.user
        .findMany({
          where: { id: { in: staff.map((r) => r.userId) } },
          columns: { id: true, name: true },
        })
        .pipe(Effect.orDie)
    : []
  const suppliers = yield* suppliersFor(p)
  const links = yield* db.query.maintenanceGrants
    .findMany({
      where: {
        ...s,
        ...(issue ? { issueId: issue.id } : { issueId: { isNull: true as const } }),
        revokedAt: { isNull: true },
        usedAt: { isNull: true },
        expiresAt: { gt: at },
      },
      columns: {
        id: true,
        kind: true,
        issueId: true,
        partyId: true,
        subjectId: true,
        targetId: true,
        expiresAt: true,
      },
    })
    .pipe(Effect.orDie)
  const rows = yield* db.query.maintenanceIssues
    .findMany({
      where: { ...s, ...(query.cursor ? { reference: { lt: query.cursor } } : {}) },
      orderBy: { reference: "desc" },
      limit: C.pageSize + 1,
      columns: { state: true },
    })
    .pipe(Effect.orDie)
  const issues = yield* Effect.forEach(rows.slice(0, C.pageSize), (r) =>
    Effect.map(decode(Issue, r.state), (i) => ({
      id: i.id,
      reference: i.reference,
      title: i.title,
      version: i.version,
      location: i.target.label,
      priority: i.priority,
      status: issueStatus(i),
      dueAt: i.remediationDueAt,
    })),
  )
  const trade =
    issue?.hazard === "gas_leak"
      ? "gas"
      : issue?.hazard === "electrical_hazard"
        ? "electrical"
        : "general"
  return yield* decode(Desk, {
    ...s,
    branches,
    role: p.role,
    limit: p.limit,
    targets,
    suppliers,
    renewals: yield* activeRenewals(p, at),
    requests: yield* linkedRequests(actor, p),
    issue,
    issues,
    status: issue ? issueStatus(issue) : null,
    wal: issue ? wal(issue) : null,
    preferredId: issue ? preferred(issue.target, suppliers, trade, londonDate(at)) : null,
    next: rows.length > C.pageSize ? (issues.at(-1)?.reference ?? null) : null,
    properties: properties.map((r) => ({ id: r.id, name: r.line1 + ", " + r.postcode })),
    blocks: blocks.map((r) => ({ id: r.id, name: r.label, costCode: r.costCode })),
    keys: keys.map((k) => ({ ...k, name: k.tag })),
    parties: parties.map((r) => ({ id: r.id, name: r.displayName })),
    staff: staff
      .filter((r) => r.branchIds.includes(branchId))
      .map((r) => ({ id: r.userId, name: users.find((u) => u.id === r.userId)?.name ?? r.userId })),
    links: links.map((l) => ({ ...l, expiresAt: l.expiresAt.toISOString() })),
  })
})

const merge = Effect.fn("Repair.merge")(function* (
  p: Principal,
  i: Repair,
  c: Action<"merge">,
  at: Date,
) {
  if (!deskUser(p) || i.id === c.duplicateId) return yield* forbidden()
  const duplicate: Repair = yield* readIssue(p, c.duplicateId, true)
  if (duplicate.version !== c.duplicateVersion || duplicate.closedReason) return yield* conflict()
  if (
    (duplicate.hazard !== "none" && i.hazard !== "none" && duplicate.hazard !== i.hazard) ||
    duplicate.target.id !== i.target.id ||
    duplicate.target.version !== i.target.version ||
    duplicate.target.terms.tenancyId !== i.target.terms.tenancyId ||
    duplicate.authority !== i.authority ||
    duplicate.overrideWal !== i.overrideWal
  )
    return yield* fail("Only matching repair targets and management instructions can be merged.")
  if (
    [i, duplicate].some(
      (x) =>
        x.orders.some((o) => o.invoice || o.reversed?.length) ||
        !!x.landlordNotices?.length ||
        x.source === "viewing" ||
        x.source === "agency_remedial_work" ||
        !!x.signedAuthorities?.length ||
        x.source === "compliance" ||
        x.source === "decant" ||
        hasKeys(x) ||
        x.quotes.some((q) => q.status === "awaiting_approval"),
    ) ||
    (outstanding(i).length && outstanding(duplicate).length)
  )
    return yield* fail("Resolve open orders, approvals, keys and financial links before merging.")
  const db = yield* Database
  i.title = c.title
  i.orders = [...i.orders, ...duplicate.orders]
  i.quotes = [...i.quotes, ...duplicate.quotes]
  i.messages = [...i.messages, ...duplicate.messages].toSorted((a, b) => a.at.localeCompare(b.at))
  i.files = [...i.files, ...duplicate.files]
  i.reportFiles = [...i.reportFiles, ...duplicate.reportFiles]
  i.escalated ||= duplicate.escalated
  if (priorities.indexOf(duplicate.priority) < priorities.indexOf(i.priority))
    i.priority = duplicate.priority
  if (hazardOrder.indexOf(duplicate.hazard) < hazardOrder.indexOf(i.hazard))
    i.hazard = duplicate.hazard
  if (duplicate.hazard !== "none") {
    i.remediation = null
    i.inspectedAt = null
    i.findingsAt = null
  }
  i.investigationDueAt =
    i.investigationDueAt < duplicate.investigationDueAt
      ? i.investigationDueAt
      : duplicate.investigationDueAt
  i.remediationDueAt =
    i.remediationDueAt < duplicate.remediationDueAt
      ? i.remediationDueAt
      : duplicate.remediationDueAt
  i.reminded = false
  duplicate.closedReason = "merged_duplicate"
  duplicate.mergedInto = i.id
  yield* db
    .update(maintenanceAppointments)
    .set({ issueId: i.id })
    .where(eq(maintenanceAppointments.issueId, duplicate.id))
    .pipe(Effect.orDie)
  yield* db
    .update(maintenanceDocuments)
    .set({ issueId: i.id })
    .where(eq(maintenanceDocuments.issueId, duplicate.id))
    .pipe(Effect.orDie)
  yield* db
    .update(maintenanceGrants)
    .set({ revokedAt: at })
    .where(eq(maintenanceGrants.issueId, duplicate.id))
    .pipe(Effect.orDie)
  yield* saveIssue(p, duplicate, at, "merged_duplicate", "maintenance.issue.merged", i.id)
  note(i, at, "internal", "Merged " + duplicate.reference)
})
const close = Effect.fn("Repair.close")(function* (
  p: Principal,
  i: Repair,
  c: Action<"close">,
  at: Date,
) {
  if (!deskUser(p)) return yield* forbidden()
  if (hasKeys(i) || !outstanding(i).every(settled))
    return yield* fail("Settle every work order and return all keys first.")
  if (c.disengagement) {
    if (!manager(p) || !i.escalated) return yield* forbidden()
    i.files = [...i.files, yield* attach(p, { issueId: i.id }, c.disengagement)]
    yield* audit(p, i.id, "manager_statutory_disengagement", c.reason)
  } else if (i.hazard !== "none" && (!i.remediation || i.escalated))
    return yield* fail(
      "Remediation evidence is required before closure.",
      "STATUTORY_HAZARD_CLOSE_BLOCKED",
    )
  i.closedReason = c.reason
  i.quotes = i.quotes.map((q) =>
    ["requested", "submitted", "awaiting_approval"].includes(q.status)
      ? { ...q, status: "withdrawn" }
      : q,
  )
  note(i, at, "tenant_visible", "This repair has been closed.")
  note(i, at, "landlord_visible", "This repair has been closed.")
  const db = yield* Database
  yield* db
    .update(tasks)
    .set({ status: "cancelled" })
    .where(
      and(
        eq(tasks.organisationId, p.organisationId),
        eq(tasks.kind, "maintenance_review"),
        eq(tasks.detail, i.id),
        eq(tasks.urgent, false),
        eq(tasks.status, "open"),
      ),
    )
    .pipe(Effect.orDie)
})
const termsIdentity = (terms: TargetTerms) =>
  digest({
    ...terms,
    evidence: null,
    assetSupplier: null,
    propertySupplier: null,
    landlordSupplier: null,
    blockSupplier: null,
    keySets: [],
  })
export const changeIssue = Effect.fn("Repair.change")(function* (
  p: Principal,
  id: string,
  version: number,
  c: RepairAction,
  at: Date,
  staff?: StaffActor,
) {
  if (c["_tag"] === "merge") yield* lock("merge:" + p.organisationId)
  const i: Repair = yield* readIssue(p, id, true)
  if (i.version !== version) return yield* conflict()
  if (i.closedReason && !(["dispute", "resolve"].includes(c["_tag"]) && !i.mergedInto))
    return yield* fail("This repair is closed.")
  const before = i.messages.length
  const previousOrders = i.orders.length
  let result = receipt(id, i.reference)
  switch (c["_tag"]) {
    case "landlordNotice": {
      if (!manager(p) || !p.userId || !i.escalated || i.remediation || !i.target.terms.landlordId)
        return yield* forbidden()
      yield* verifyCurrent(p, i.target)
      const letter = yield* landlordNotice(p, p.userId, i, c.body, at)
      i.files = [...i.files, letter]
      i.landlordNotices = [...(i.landlordNotices ?? []), letter]
      note(i, at, "internal", "Landlord notice prepared for " + i.reference + ".")
      break
    }
    case "authority": {
      if (
        i.authority !== "landlord_self_managed" ||
        !(p.role === "landlord" || (deskUser(p) && c.evidence))
      )
        return yield* forbidden()
      yield* verifyCurrent(p, i.target)
      if (c.evidence) i.files = [...i.files, yield* attach(p, { issueId: id }, c.evidence)]
      i.authority = "one_off_authorised"
      i.overrideWal = c.wal
      note(i, at, "landlord_visible", "One-off authority was recorded.")
      break
    }
    case "refreshAuthority": {
      if (!manager(p)) return yield* forbidden()
      const target = yield* targetFor(p, i.target.id)
      if (target.version === i.target.version) return yield* conflict()
      yield* verifyCurrent(p, target)
      const previous = i.target.terms
      if (
        (previous.service !== "unverified" && previous.tenancyId !== target.terms.tenancyId) ||
        (previous.landlordId && previous.landlordId !== target.terms.landlordId) ||
        (previous.tenancyId &&
          target.terms.occupiers.some((party) => !previous.occupiers.includes(party)))
      )
        return yield* fail("Open a new issue for the changed tenancy or ownership.")
      if (termsIdentity(previous) !== termsIdentity(target.terms)) {
        if (outstanding(i).length)
          return yield* fail(
            "Do not change the terms of an existing work order. Review the commitments first.",
          )
        i.authority = authority(target.terms)
        i.overrideWal = null
        i.warrantyDeclined = false
        if (previous.occupiers.some((party) => !target.terms.occupiers.includes(party))) {
          i.allowKeys = false
          i.accessNotes = null
        }
      }
      yield* audit(
        p,
        id,
        "maintenance.instruction_reviewed",
        JSON.stringify({ from: i.target.version, to: target.version }),
      )
      i.target = target
      i.quotes = i.quotes.map((q) => (q.status === "approved" ? q : { ...q, status: "withdrawn" }))
      break
    }
    case "warrantyDeclined": {
      if (!deskUser(p) || !i.target.terms.warranty || outstanding(i).some((o) => o.warranty))
        return yield* forbidden()
      i.warrantyDeclined = true
      note(i, at, "internal", c.reason)
      break
    }
    case "requestQuotes":
    case "submitQuote":
    case "requestApproval":
    case "decide":
      yield* quoteAction(p, i, c, at)
      break
    case "instruct":
      yield* instruct(p, i, c, at)
      break
    case "message": {
      const expected =
        p.role === "landlord"
          ? "landlord_visible"
          : p.role === "tenant"
            ? "tenant_visible"
            : p.role === "contractor"
              ? "contractor_visible"
              : null
      if (expected && expected !== c.audience) return yield* forbidden()
      const contractor = p.role === "contractor" ? p.partyId : c.contractorId
      if (
        c.audience === "contractor_visible" &&
        (!contractor || ![...i.quotes, ...i.orders].some((o) => o.contractorId === contractor))
      )
        return yield* forbidden()
      note(i, at, c.audience, c.body, c.audience === "contractor_visible" ? contractor : null)
      break
    }
    case "merge":
      yield* merge(p, i, c, at)
      break
    case "close":
      yield* close(p, i, c, at)
      break
    case "hazardEvidence": {
      if (!deskUser(p) || i.hazard === "none") return yield* forbidden()
      const file = yield* attach(p, { issueId: id }, c.file)
      i.files = [...i.files, file]
      if (c.step === "inspection" && !i.inspectedAt) {
        i.inspectedAt = at.toISOString()
        if (i.hazard === "damp_and_mould") i.findingsDueAt = workingDays(at, C.findingsDays)
      } else if (c.step === "findings" && i.inspectedAt && !i.findingsAt) {
        i.findingsAt = at.toISOString()
        const due = workingDays(at, C.remediationDays)
        if (i.hazard === "damp_and_mould" && due < i.remediationDueAt) i.remediationDueAt = due
      } else if (c.step === "remediation" && (i.hazard !== "damp_and_mould" || i.findingsAt)) {
        i.remediation = file
        i.escalated = false
      } else return yield* fail("Check the inspection and findings sequence.")
      break
    }
    case "furtherWorks": {
      const o = yield* orderFor(i, p, c.orderId)
      if ((!deskUser(p) && p.role !== "contractor") || (!o.completedAt && o.status !== "attended"))
        return yield* forbidden()
      const created = yield* createIssue(
        p,
        {
          ...c,
          target: i.target,
          parent: i,
          source: "further_works",
          sourceId: yield* (yield* Ids).make("repair"),
        },
        at,
        digest(c),
      )
      note(i, at, "internal", "Follow-up repair " + created.reference)
      result = receipt(created.issueId, created.reference)
      break
    }
    case "invoice":
    case "approveInvoice":
    case "reverseInvoice":
    case "returnInvoice":
    case "dispute":
    case "resolve":
      yield* billing(p, i, c, at, staff)
      break
    default:
      yield* work(p, i, c, at, staff)
  }
  if (i.orders.length > previousOrders && c["_tag"] !== "merge")
    result = receipt(i.id, i.reference, i.orders.at(-1)?.id ?? null)
  yield* saveIssue(
    p,
    i,
    at,
    "maintenance." + c["_tag"],
    c["_tag"] === "close"
      ? "maintenance.issue.closed"
      : c["_tag"] === "merge"
        ? "maintenance.issue.merged"
        : "maintenance.issue.status_changed",
    "reason" in c ? (c.reason ?? undefined) : undefined,
  )
  yield* inviteParticipants(p, i, at, c)
  if (c["_tag"] !== "merge") yield* notifyChanges(p, i, i.messages.slice(before))
  return result
})

const execute = Effect.fn("Repair.execute")(function* (
  actor: StaffActor,
  p: Principal,
  c: StaffCommand,
  key: string,
) {
  const at = yield* now
  if (c["_tag"] === "change")
    return yield* changeIssue(p, c.issueId, c.version, c.action, at, actor)
  if (c["_tag"] === "create") {
    if (!deskUser(p)) return yield* forbidden()
    const target = yield* targetFor(p, c.targetId)
    const created = yield* createIssue(
      p,
      { ...c, target, source: "staff", sourceId: digest([p.actorId, key]) },
      at,
      digest(c),
    )
    return receipt(created.issueId, created.reference)
  }
  if (c["_tag"] === "revoke") {
    if (!deskUser(p)) return yield* forbidden()
    const db = yield* Database
    const t = maintenanceGrants
    const rows = yield* db
      .update(t)
      .set({ revokedAt: at })
      .where(
        and(
          eq(t.id, c.grantId),
          eq(t.branchId, p.branchId),
          eq(t.organisationId, p.organisationId),
        ),
      )
      .returning()
      .pipe(Effect.orDie)
    if (!rows.length) return yield* missing()
    yield* audit(p, c.grantId, "maintenance.link_revoked")
    return receipt(c.grantId)
  }
  if (c["_tag"] === "agencyRemedy" || c["_tag"] === "signedAuthority")
    return yield* reviewRequest(actor, p, c, at)
  if (c["_tag"] === "reviewRenewal") return yield* reviewRenewal(p, c, at)
  return yield* setup(actor, p, c)
})
export const maintenanceCommand = (actor: StaffActor, input: StaffRequest) =>
  atomic(
    Effect.gen(function* () {
      const { branchId, key, command } = yield* decode(StaffRequest, input)
      const p = yield* staffPrincipal(actor, branchId)
      return yield* once(p, key, command, execute(actor, p, command, key))
    }),
  )
