import { Effect, Schema } from "effect"
import { CasesView, ComplaintCommand, Policy, Region } from "@proply/contracts/accounting"
import type { StaffActor } from "@proply/contracts/appraisal"
import {
  Database,
  and,
  eq,
  isNull,
  complaints,
  complaintEvents,
  accountingPolicies,
  workflowRequests,
} from "@proply/db"
import { addLondonDays, addLondonMonths, londonDate } from "../appraisal/domain/dates"
import { queueMessages } from "../appraisal/services/messages"
import { References, Tasks, now } from "../platform"
import { holidays } from "./bank-holidays"
import { GOVERNANCE as G } from "./config"
import { invoice, adjustment, item, setBalance } from "./invoices"
import { cash, credit, debit, halfUp, nonzero, post } from "./ledger"
import { reportPdf } from "./pdf"
import {
  access,
  atomic,
  denied,
  emit,
  fail,
  hash,
  id,
  locked,
  missing,
  once,
  scope,
  today,
  type Context,
  type Scope,
} from "./shared"

type CaseRow = typeof complaints.$inferSelect
type Change = Exclude<ComplaintCommand, { action: "log" | "policy" }>
type PolicyRow = typeof Policy.Type
const addWorking = (day: string, count: number, region: Region) => {
  const dates: readonly string[] = holidays[region]
  let date = day
  while (count > 0) {
    date = addLondonDays(date, 1)
    const d = new Date(date).getUTCDay()
    if (d !== 0 && d !== 6 && !dates.includes(date)) count--
  }
  return date
}
export const deadlines = (start: string, region: Region) => ({
  ackDue: addWorking(start, G.ack, region),
  stageDue: addWorking(start, G.stage, region),
  finalDue: addLondonDays(start, G.final),
})
const policy = Effect.fn(function* (branchId: string) {
  const row = yield* (yield* Database).query.accountingPolicies
    .findFirst({ where: { branchId } })
    .pipe(Effect.orDie)
  return yield* Schema.decodeUnknownEffect(Schema.toType(Policy))(
    row ?? { region: "england_wales", stageFromReceipt: false, managerLimitPence: 0n },
  ).pipe(Effect.mapError(() => fail("Invalid complaint settings.")))
})
const getCase = Effect.fn(function* (ctx: Scope, complaintId: string) {
  const db = yield* Database
  const [row] = yield* db
    .select()
    .from(complaints)
    .where(
      and(
        eq(complaints.organisationId, ctx.organisationId),
        eq(complaints.branchId, ctx.branchId),
        eq(complaints.id, complaintId),
      ),
    )
    .for("update")
    .pipe(Effect.orDie)
  if (!row) return yield* missing("Complaint")
  return row
})
const recordEvent = Effect.fn(function* (
  ctx: Context,
  event: Omit<typeof complaintEvents.$inferInsert, "id" | "actorId">,
  topic: string,
) {
  const db = yield* Database
  const eventId = id()
  yield* db
    .insert(complaintEvents)
    .values({ ...event, id: eventId, actorId: ctx.userId })
    .pipe(Effect.orDie)
  yield* emit(ctx, "complaint", event.complaintId, topic, event.action + " " + eventId)
  return eventId
})
const notify = Effect.fn(function* (
  row: CaseRow,
  key: string,
  label: string,
  assigneeUserId: string | null = null,
) {
  const db = yield* Database
  const ctx = scope(row)
  const staff = yield* db.query.staffMemberships
    .findMany({ where: { organisationId: ctx.organisationId } })
    .pipe(Effect.orDie)
  const ids = staff
    .filter(
      (s) =>
        s.branchIds.includes(ctx.branchId) &&
        (assigneeUserId
          ? s.userId === assigneeUserId
          : ["admin", "manager"].includes(s.role) || s.permissions.includes("nominated_officer")),
    )
    .map((s) => s.userId)
  const title = row.reference + " " + label
  yield* (yield* Tasks).create({
    ...ctx,
    title,
    detail: null,
    urgent: true,
    dueAt: yield* now,
    kind: "complaint_review",
    assigneeUserId: assigneeUserId ?? ids[0] ?? null,
    valuationId: null,
    instructionId: null,
    legKind: null,
    dedupeKey: row.id + ":" + key,
  })
  const users = ids.length
    ? yield* db.query.user.findMany({ where: { id: { in: ids } } }).pipe(Effect.orDie)
    : []
  yield* queueMessages(
    users.map((u) => ({ email: u.email, phone: null })),
    ["email"],
    {
      organisationId: ctx.organisationId,
      template: "complaint_notice",
      subject: title,
      body: "Review the case in Complaints.",
      relatedEntity: "complaint",
      relatedId: row.id,
    },
  )
})
const member = Effect.fn(function* (ctx: Scope, userId: string) {
  const staff = yield* (yield* Database).query.staffMemberships
    .findFirst({ where: { organisationId: ctx.organisationId, userId } })
    .pipe(Effect.orDie)
  if (
    !staff ||
    !staff.branchIds.includes(ctx.branchId) ||
    !["manager", "admin"].includes(staff.role)
  )
    return yield* fail("Choose a manager or administrator in this branch.")
})
const log = Effect.fn(function* (
  ctx: Context,
  cmd: Extract<ComplaintCommand, { action: "log" }>,
  rules: PolicyRow,
) {
  const db = yield* Database
  const receivedAt = new Date(cmd.receivedAt)
  if (receivedAt > (yield* now)) return yield* fail("Receipt cannot be in the future.")
  if (cmd.parentComplaintId && !(yield* getCase(ctx, cmd.parentComplaintId)).closedAt)
    return yield* fail("Follow up a closed case only.")
  const reference = yield* (yield* References).next(ctx.organisationId, "CMP")
  const [row] = yield* db
    .insert(complaints)
    .values({
      ...scope(ctx),
      id: id(),
      reference,
      contact: cmd.contact,
      summary: cmd.summary,
      category: cmd.category,
      channel: cmd.channel,
      linkedEntityId: cmd.linkedEntityId,
      parentComplaintId: cmd.parentComplaintId,
      receivedAt,
      region: rules.region,
      fromReceipt: rules.stageFromReceipt,
      ...deadlines(londonDate(receivedAt), rules.region),
    })
    .returning()
    .pipe(Effect.orDie)
  if (!row) return yield* fail("Could not open complaint.")
  yield* recordEvent(
    ctx,
    { complaintId: row.id, action: "logged", detail: cmd.summary },
    "complaint.logged",
  )
  yield* notify(row, "logged", "Acknowledge by " + row.ackDue)
  return row.id
})
const waive = Effect.fn(function* (ctx: Context, cmd: Extract<Change, { action: "fee_waiver" }>) {
  const db = yield* Database
  const bill = yield* invoice(ctx, cmd.invoiceId)
  if (bill.kind !== "landlord_invoice" || bill.status === "cancelled")
    return yield* missing("Fee invoice")
  const prior = yield* db.query.accountingAdjustments
    .findMany({ where: { invoiceId: bill.id, kind: "fee_waiver" } })
    .pipe(Effect.orDie)
  const waived = prior.reduce((n, r) => n + r.amountPence, 0n)
  const amount = cmd.amountPence
  if (amount + waived > bill.totalPence) return yield* fail("Waiver exceeds the remaining fee.")
  const tax = (n: bigint) => halfUp(bill.vatPence * n, bill.totalPence)
  const vat = tax(waived + amount) - tax(waived)
  const paid = bill.balancePence === 0n
  if (!paid) yield* setBalance(bill, bill.balancePence - amount)
  const location = { propertyId: bill.propertyId, tenancyId: bill.tenancyId }
  const entry = yield* post(ctx, {
    ...location,
    entryDate: yield* today,
    sourceId: bill.id,
    sourceType: "fee_waiver",
    description: cmd.reason,
    lines: nonzero([
      debit("agency_commission", amount - vat),
      debit("vat_control", vat),
      credit("landlord_payable", amount),
      ...(paid ? [cash("office_account", -amount), cash("client_account", amount)] : []),
    ]),
  })
  yield* adjustment(ctx, {
    ...location,
    kind: "fee_waiver",
    sourceId: cmd.complaintId,
    invoiceId: bill.id,
    amountPence: amount,
    journalEntryId: entry,
  })
  yield* item(ctx, {
    ...location,
    id: entry,
    invoiceId: bill.id,
    kind: "fee",
    amountPence: -amount,
    vatPence: -vat,
  })
  return entry
})
const invalid = () => locked("Action unavailable at this stage.", "INVALID_TRANSITION")
const change = Effect.fn(function* (
  ctx: Context,
  actor: StaffActor,
  cmd: Change,
  rules: PolicyRow,
) {
  const row = yield* getCase(ctx, cmd.complaintId)
  if (row.closedAt) return yield* locked("This complaint is closed. Create a linked follow-up.")
  const db = yield* Database
  const time = yield* now
  const day = londonDate(time)
  const patch: Partial<typeof complaints.$inferInsert> = {}
  let detail = ""
  let entry: string | null = null
  const amount = "amountPence" in cmd ? cmd.amountPence : 0n
  if (amount > rules.managerLimitPence && actor.role !== "admin") return yield* denied()

  switch (cmd.action) {
    case "acknowledge": {
      if (row.status !== "logged") return yield* invalid()
      yield* member(ctx, cmd.investigatorUserId)
      patch.status = "acknowledged"
      patch.investigatorUserId = cmd.investigatorUserId
      patch.acknowledgedAt = time
      if (!row.fromReceipt)
        patch.stageDue = addWorking(day, G.stage, Schema.decodeUnknownSync(Region)(row.region))
      detail = cmd.evidence + " investigator " + cmd.investigatorUserId
      break
    }
    case "investigate":
      if (row.status !== "acknowledged") return yield* invalid()
      if (actor.userId !== row.investigatorUserId) return yield* denied()
      patch.status = "investigating"
      detail = cmd.detail
      break
    case "stage_1":
      if (row.status !== "investigating") return yield* invalid()
      if (actor.userId !== row.investigatorUserId) return yield* denied()
      patch.status = "stage_1_issued"
      detail = [cmd.rootCause, cmd.findings, cmd.evidence].join("\n")
      break
    case "escalate":
      if (row.status !== "stage_1_issued") return yield* invalid()
      if (cmd.reviewerUserId === row.investigatorUserId)
        return yield* fail("Choose a different reviewer.", "INDEPENDENCE", 412)
      yield* member(ctx, cmd.reviewerUserId)
      patch.status = "escalated_stage_2"
      patch.reviewerUserId = cmd.reviewerUserId
      detail = cmd.reason + "\nReviewer " + cmd.reviewerUserId
      yield* notify(row, "escalation", "Review stage two", cmd.reviewerUserId)
      break
    case "final":
      if (row.status !== "escalated_stage_2") return yield* invalid()
      if (row.reviewerUserId !== actor.userId || row.investigatorUserId === actor.userId)
        return yield* denied()
      patch.status = "final_viewpoint"
      patch.scheme = cmd.scheme
      patch.finalViewpointAt = time
      patch.referralDue = addLondonMonths(day, G.referralMonths)
      detail = cmd.evidence + "\nReferral notice confirmed for " + cmd.scheme
      break
    case "resolve":
      if (!["stage_1_issued", "final_viewpoint"].includes(row.status)) return yield* invalid()
      patch.status = "resolved"
      patch.closedAt = time
      detail = cmd.detail
      break
    case "refer":
      if (
        row.status !== "final_viewpoint" &&
        !(["investigating", "escalated_stage_2"].includes(row.status) && day > row.finalDue)
      )
        return yield* invalid()
      if (row.scheme && row.scheme !== cmd.scheme)
        return yield* fail("Use the redress scheme in the final letter.")
      patch.status = "ombudsman_referred"
      patch.caseId = cmd.caseId
      patch.scheme = cmd.scheme
      detail = cmd.scheme + " " + cmd.caseId
      break
    case "adjudicate":
    case "goodwill_payment":
      if (cmd.action === "adjudicate") {
        if (row.status !== "ombudsman_referred") return yield* invalid()
        patch.status = "adjudicated_closed"
        patch.closedAt = time
        detail = [cmd.outcome, cmd.directions, cmd.evidence].join("\n")
      } else {
        if (row.status === "ombudsman_referred") return yield* invalid()
        detail = cmd.evidence
      }
      if (amount > 0n)
        entry = yield* post(ctx, {
          propertyId: null,
          tenancyId: null,
          entryDate: day,
          sourceType: "redress",
          sourceId: row.id,
          description: cmd.evidence,
          lines: [debit("agency_expense", amount), cash("office_account", -amount)],
        })
      break
    case "fee_waiver":
      if (row.status === "ombudsman_referred") return yield* invalid()
      entry = yield* waive(ctx, cmd)
      detail = cmd.reason + "\nInvoice " + cmd.invoiceId
      break
    case "apology":
      if (row.status === "ombudsman_referred") return yield* invalid()
      detail = cmd.evidence
      break
    case "remedial_work":
      if (row.status === "ombudsman_referred" || !row.linkedEntityId)
        return yield* fail("A property or case link is required for remedial work.")
      detail = cmd.detail
      break
  }
  if (patch.status)
    yield* db.update(complaints).set(patch).where(eq(complaints.id, row.id)).pipe(Effect.orDie)
  const eventId = yield* recordEvent(
    ctx,
    {
      complaintId: row.id,
      action: patch.status ?? cmd.action,
      amountPence: amount,
      journalEntryId: entry,
      detail,
    },
    patch.closedAt
      ? "complaint.resolved"
      : patch.status
        ? "complaint.stage_changed"
        : "complaint.redress",
  )
  if (cmd.action === "remedial_work" && row.linkedEntityId)
    yield* db
      .insert(workflowRequests)
      .values({
        ...scope(ctx),
        id: id(),
        kind: "agency_remedial_work",
        sourceId: eventId,
        linkedEntityId: row.linkedEntityId,
      })
      .pipe(Effect.orDie)
  return row.id
})
export const complaintCommand = Effect.fn(function* (actor: StaffActor, cmd: ComplaintCommand) {
  const ctx = yield* access(actor, cmd.branchId, "complaint")
  if (!Schema.is(ComplaintCommand)(cmd))
    return yield* fail("Complete the required complaint fields.")
  return yield* once(
    ctx,
    cmd.idempotencyKey,
    "complaint",
    cmd,
    Effect.gen(function* () {
      const rules = yield* policy(ctx.branchId)
      if (cmd.action === "policy") {
        if (actor.role !== "admin") return yield* denied()
        const db = yield* Database
        const set = {
          managerLimitPence: cmd.managerLimitPence,
          stageFromReceipt: cmd.stageFromReceipt,
          region: cmd.region,
        }
        yield* db
          .insert(accountingPolicies)
          .values({ branchId: ctx.branchId, ...set })
          .onConflictDoUpdate({ target: accountingPolicies.branchId, set })
          .pipe(Effect.orDie)
        yield* emit(ctx, "complaint", ctx.branchId, "complaint.policy.updated", cmd.region)
        return ctx.branchId
      }
      return cmd.action === "log"
        ? yield* log(ctx, cmd, rules)
        : yield* change(ctx, actor, cmd, rules)
    }),
  )
})
export const listComplaints = Effect.fn(function* (actor: StaffActor, branchId: string) {
  const ctx = yield* access(actor, branchId, "complaint")
  const db = yield* Database
  const cases = yield* db.query.complaints
    .findMany({ where: scope(ctx), orderBy: { receivedAt: "desc" } })
    .pipe(Effect.orDie)
  const events = cases.length
    ? yield* db.query.complaintEvents
        .findMany({
          where: { complaintId: { in: cases.map((c) => c.id) } },
          orderBy: { createdAt: "asc" },
        })
        .pipe(Effect.orDie)
    : []
  return yield* Schema.decodeUnknownEffect(Schema.toType(CasesView))({
    today: yield* today,
    policy: yield* policy(branchId),
    cases: cases.map((c) => ({
      ...c,
      receivedAt: c.receivedAt.toISOString(),
      events: events
        .filter((e) => e.complaintId === c.id)
        .map((e) => ({ ...e, createdAt: e.createdAt.toISOString() })),
    })),
  }).pipe(Effect.mapError(() => locked("Invalid complaint record.")))
})
interface Hold {
  branchId: string
  linkedEntityId: string
}
export const hasComplaintHold = Effect.fn(function* (actor: StaffActor, input: Hold) {
  const ctx = yield* access(actor, input.branchId, "document")
  return !!(yield* (yield* Database).query.complaints
    .findFirst({
      where: { ...scope(ctx), linkedEntityId: input.linkedEntityId, closedAt: { isNull: true } },
    })
    .pipe(Effect.orDie))
})
export const complaintPack = Effect.fn(function* (
  actor: StaffActor,
  branchId: string,
  complaintId: string,
) {
  const record = (yield* listComplaints(actor, branchId)).cases.find((c) => c.id === complaintId)
  if (!record) return yield* missing("Complaint")
  const pdf = yield* reportPdf("Complaint record", [
    record.reference,
    record.contact,
    record.receivedAt,
    record.category,
    record.channel,
    record.summary,
    record.status,
    ...record.events.flatMap((e) => [
      "",
      e.createdAt + " " + (e.actorId ?? "System"),
      e.action,
      e.detail,
      ...(e.amountPence ? [e.amountPence + " pence"] : []),
    ]),
  ])
  return { title: record.reference, sha256: hash(pdf), pdf: Buffer.from(pdf).toString("base64") }
})
const checkDeadlines = (candidate: CaseRow, day: string) =>
  atomic(
    Effect.gen(function* () {
      const db = yield* Database
      const row = yield* getCase(candidate, candidate.id)
      if (row.closedAt || row.finalViewpointAt || row.status === "ombudsman_referred") return 0
      const region = Schema.decodeUnknownSync(Region)(row.region)
      const start = londonDate(row.receivedAt)
      const stageStart =
        row.fromReceipt || !row.acknowledgedAt ? start : londonDate(row.acknowledgedAt)
      const clocks = [
        ...(!row.acknowledgedAt
          ? [
              {
                key: "Acknowledgement",
                due: row.ackDue,
                risk: [addWorking(start, G.ackRisk, region)],
              },
            ]
          : []),
        ...(["logged", "acknowledged", "investigating"].includes(row.status)
          ? [
              {
                key: "Stage one",
                due: row.stageDue,
                risk: [addWorking(stageStart, G.stageRisk, region)],
              },
            ]
          : []),
        {
          key: "Final response",
          due: row.finalDue,
          risk: G.finalRisk.map((n) => addLondonDays(start, n)),
        },
      ]
      let count = 0
      for (const clock of clocks) {
        const breached = day > clock.due
        const risk = clock.risk.filter((d) => d <= day).at(-1)
        if (!breached && !risk) continue
        const action = breached ? "sla_breached" : "sla_at_risk"
        const alertKey = [row.id, clock.key, action, breached ? clock.due : risk].join(":")
        if (yield* db.query.complaintEvents.findFirst({ where: { alertKey } }).pipe(Effect.orDie))
          continue
        const detail = clock.key + (breached ? " overdue since " : " due ") + clock.due
        yield* recordEvent(
          { ...scope(row), userId: null },
          { complaintId: row.id, action, detail, alertKey },
          "complaint." + action,
        )
        yield* notify(row, alertKey, detail)
        count++
      }
      return count
    }),
  )
export const sweepComplaints = Effect.fn(function* () {
  const time = yield* now
  const hour = Number(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "Europe/London",
      hour: "numeric",
      hourCycle: "h23",
    }).format(time),
  )
  if (hour < G.alertHour) return 0
  const db = yield* Database
  const rows = yield* db
    .select()
    .from(complaints)
    .where(and(isNull(complaints.closedAt), isNull(complaints.finalViewpointAt)))
    .pipe(Effect.orDie)
  let count = 0
  for (const row of rows) count += yield* checkDeadlines(row, londonDate(time))
  return count
})
