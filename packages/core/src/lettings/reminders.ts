import { Effect } from "effect"
import {
  sql,
  and,
  asc,
  Database,
  documents,
  esignEnvelopes,
  eq,
  holdingDeposits,
  inArray,
  isNotNull,
  isNull,
  lettingReminders as reminders,
  lte,
  tasks,
  tenancies,
  tenancyApplications,
} from "@proply/db"
import { addLondonDays, londonDayStart, londonDate } from "../appraisal/domain/dates"
import { Audit, Ids, now, Outbox, Tasks, Transaction } from "../platform"
import { LETTINGS } from "./config"
import { dayOf, today } from "./shared"

interface Subject {
  readonly organisationId: string
  readonly branchId: string
  readonly id: string
  readonly reference: string
}
export const schedule = Effect.fn("Lettings.schedule")(function* (
  subject: Subject,
  kind: string,
  dueOn: string,
  title: string,
  urgent = true,
) {
  const db = yield* Database
  yield* db
    .insert(reminders)
    .values({
      id: yield* (yield* Ids).make("lettingReminder"),
      organisationId: subject.organisationId,
      branchId: subject.branchId,
      subjectId: subject.id,
      kind,
      dueOn,
      title: subject.reference + " " + title,
      urgent,
    })
    .pipe(Effect.orDie)
})
export const retire = Effect.fn("Lettings.retire")(function* (
  subjectId: string,
  kinds?: readonly string[],
) {
  const db = yield* Database
  const closed = yield* db
    .update(reminders)
    .set({ closedAt: yield* now })
    .where(
      and(
        eq(reminders.subjectId, subjectId),
        isNull(reminders.closedAt),
        kinds ? inArray(reminders.kind, [...kinds]) : undefined,
      ),
    )
    .returning()
    .pipe(Effect.orDie)
  const ids = closed.flatMap((r) => (r.taskId ? [r.taskId] : []))
  if (ids.length)
    yield* db
      .update(tasks)
      .set({ status: "cancelled" })
      .where(and(inArray(tasks.id, ids), eq(tasks.status, "open")))
      .pipe(Effect.orDie)
})
export const holdingClocks = Effect.fn("Lettings.holdingClocks")(function* (
  subject: Subject,
  deadline: string,
) {
  yield* retire(subject.id, ["holding", "expires"])
  for (const d of LETTINGS.holdingAlerts) {
    const expiry = d === LETTINGS.holdingDays
    yield* schedule(
      subject,
      expiry ? "expires" : "holding",
      addLondonDays(deadline, d - LETTINGS.holdingDays),
      expiry
        ? "Holding deadline today. Agree or refund."
        : "Review holding deposit before " + deadline,
    )
  }
})
export const startProtection = Effect.fn("Lettings.startProtection")(function* (
  subject: Subject,
  receivedOn: string,
) {
  for (const d of LETTINGS.protectionAlerts) {
    yield* schedule(
      subject,
      "protection",
      dayOf(receivedOn, d),
      `Day ${d}. Check deposit protection and prescribed information.`,
      d >= LETTINGS.protectionAlerts[2],
    )
  }
  yield* schedule(
    subject,
    "breach",
    addLondonDays(receivedOn, LETTINGS.protectionDays),
    "Deposit deadline passed. Escalate protection and service.",
  )
})
export const followUp = Effect.fn("Lettings.followUp")(function* (
  subject: Subject,
  partyId: string,
  date: string | null,
  failed: boolean,
) {
  const kind = "right:" + partyId
  yield* retire(subject.id, [kind])
  if (failed)
    yield* schedule(
      subject,
      kind,
      yield* today,
      "Failed Right to Rent follow-up. Report to the Home Office.",
    )
  if (date)
    for (const d of LETTINGS.followUpAlerts)
      yield* schedule(
        subject,
        kind,
        addLondonDays(date, -d),
        "Repeat Right to Rent check before " + date,
      )
})

const processReminder = Effect.fn("Lettings.reminder")(function* (
  candidate: typeof reminders.$inferSelect,
) {
  const db = yield* Database
  const { organisationId, subjectId, branchId, kind } = candidate
  const q = db.$client
  const holding = [
    "expires",
    "notice",
    "notice_pending",
    "holding",
    "refund",
    "signed",
    "settlement_due",
  ].includes(kind)
  if (holding)
    yield* q`SELECT id FROM tenancy_applications WHERE id=${subjectId} FOR UPDATE`.pipe(
      Effect.orDie,
    )
  else yield* q`SELECT id FROM tenancies WHERE id=${subjectId} FOR UPDATE`.pipe(Effect.orDie)
  const [pending] = yield* db
    .select()
    .from(reminders)
    .where(
      and(eq(reminders.id, candidate.id), isNull(reminders.closedAt), isNull(reminders.taskId)),
    )
    .for("update", { skipLocked: true })
    .pipe(Effect.orDie)
  if (!pending) return 0
  const reminderTask = yield* Tasks
  const outbox = yield* Outbox
  let title = pending.title
  let topic = "lettings.reminder.due"
  if (kind === "expires" || kind === "notice" || kind === "settlement_due") {
    const [hd] = yield* db
      .update(holdingDeposits)
      .set({
        status: "refund_due",
        refundDue:
          kind === "settlement_due"
            ? addLondonDays(pending.dueOn, -1)
            : kind === "notice"
              ? pending.dueOn
              : dayOf(pending.dueOn, LETTINGS.dispositionDays),
      })
      .where(
        and(
          eq(holdingDeposits.applicationId, subjectId),
          eq(holdingDeposits.status, kind === "notice" ? "notice_due" : "received"),
          isNull(holdingDeposits.disposedAt),
        ),
      )
      .returning()
      .pipe(Effect.orDie)
    if (hd) {
      title =
        kind === "settlement_due"
          ? "Refund overdue after signing. Escalate to the branch manager."
          : kind === "expires"
            ? "Holding agreement expired. Refund by " + hd.refundDue
            : "Retention notice missed. Refund the holding deposit immediately."
      topic = "holding_deposit.deadline_expired"
      const [app] = yield* db
        .update(tenancyApplications)
        .set({ version: sql`${tenancyApplications.version}+1` })
        .where(eq(tenancyApplications.id, subjectId))
        .returning()
        .pipe(Effect.orDie)
      if (app) title = app.reference + " " + title
    }
  }
  if (kind === "breach" || kind === "protection") {
    const t = yield* db.query.tenancies.findFirst({ where: { id: subjectId } }).pipe(Effect.orDie)
    if (!t || t.prescribedInfoServedAt || !t.tdpDeadlineAt || t.status === "cancelled") {
      yield* retire(subjectId, ["protection", "breach"])
      return 0
    }
  }
  if (kind === "breach") {
    const [breached] = yield* db
      .update(tenancies)
      .set({
        section21Blocked: true,
        tdpStatutoryBreach: true,
        version: sql`${tenancies.version}+1`,
      })
      .where(and(eq(tenancies.id, subjectId), isNull(tenancies.prescribedInfoServedAt)))
      .returning()
      .pipe(Effect.orDie)
    if (breached) topic = "deposit.deadline_missed"
  }
  const created = yield* reminderTask.create({
    organisationId,
    branchId,
    kind: "lettings",
    title,
    detail: subjectId,
    urgent: pending.urgent,
    dueAt: londonDayStart(pending.dueOn),
    dedupeKey: "lettings:" + pending.id,
    assigneeUserId: null,
    valuationId: null,
    instructionId: null,
    legKind: null,
  })
  yield* db
    .update(reminders)
    .set({ taskId: created.task.id })
    .where(eq(reminders.id, pending.id))
    .pipe(Effect.orDie)
  yield* (yield* Audit).record({
    organisationId,
    actorUserId: null,
    entityType: holding ? "application" : "tenancy",
    entityId: subjectId,
    action: topic,
    detail: pending.id,
  })
  yield* outbox.enqueue({
    organisationId,
    branchId,
    entity: "lettings",
    entityId: subjectId,
    topic,
  })
  return 1
})
const trackAgreements = Effect.fn("Lettings.trackAgreements")(function* () {
  const db = yield* Database
  const apps = yield* db
    .select({
      app: tenancyApplications,
      signedAt: esignEnvelopes.completedAt,
      holding: holdingDeposits,
    })
    .from(tenancyApplications)
    .innerJoin(holdingDeposits, eq(holdingDeposits.applicationId, tenancyApplications.id))
    .innerJoin(
      documents,
      and(
        eq(documents.linkedEntityId, tenancyApplications.convertedTenancyId),
        eq(documents.organisationId, tenancyApplications.organisationId),
        eq(documents.branchId, tenancyApplications.branchId),
      ),
    )
    .innerJoin(
      esignEnvelopes,
      and(
        eq(esignEnvelopes.documentId, documents.id),
        eq(esignEnvelopes.organisationId, tenancyApplications.organisationId),
        eq(esignEnvelopes.branchId, tenancyApplications.branchId),
      ),
    )
    .where(
      and(
        eq(holdingDeposits.status, "received"),
        isNull(holdingDeposits.refundDue),
        eq(documents.category, "tenancy_agreement_ast"),
        eq(esignEnvelopes.status, "completed"),
        isNotNull(esignEnvelopes.completedAt),
      ),
    )
    .orderBy(asc(esignEnvelopes.completedAt))
    .limit(LETTINGS.batchSize)
    .for("update", { of: tenancyApplications, skipLocked: true })
    .pipe(Effect.orDie)
  for (const { app, signedAt, holding } of apps) {
    if (!signedAt) continue
    const grant = londonDate(signedAt)
    const due = dayOf(
      grant < holding.agreementDeadlineAt ? grant : holding.agreementDeadlineAt,
      LETTINGS.dispositionDays,
    )
    const [updated] = yield* db
      .update(holdingDeposits)
      .set({
        refundDue: due,
        ...(grant >= holding.agreementDeadlineAt ? { status: "refund_due" } : {}),
      })
      .where(
        and(
          eq(holdingDeposits.id, holding.id),
          isNull(holdingDeposits.refundDue),
          isNull(holdingDeposits.disposedAt),
        ),
      )
      .returning()
      .pipe(Effect.orDie)
    if (!updated) continue
    yield* retire(app.id, ["holding", "expires"])
    yield* schedule(
      app,
      "signed",
      grant,
      grant < holding.agreementDeadlineAt
        ? "Refund or allocate the holding deposit by " + due
        : "Refund the holding deposit by " + due,
    )
    yield* schedule(app, "settlement_due", addLondonDays(due, 1), "Holding deposit refund overdue.")
  }
})
export const runLettingReminders = Effect.fn("Lettings.runReminders")(function* () {
  const db = yield* Database
  const tx = yield* Transaction
  const day = yield* today
  yield* tx.run(trackAgreements())
  yield* tx.run(
    Effect.gen(function* () {
      const untracked = yield* db
        .select()
        .from(tenancies)
        .where(
          and(
            eq(tenancies.depositHeldBy, "agent"),
            inArray(tenancies.status, ["open", "active", "ending"]),
            isNotNull(tenancies.depositReceivedAt),
            isNotNull(tenancies.tdpDeadlineAt),
            isNull(tenancies.prescribedInfoServedAt),
            sql`not exists (select 1 from ${reminders} where ${reminders.subjectId}=${tenancies.id} and ${reminders.kind}='breach' and ${reminders.closedAt} is null)`,
          ),
        )
        .limit(LETTINGS.batchSize)
        .for("update", { skipLocked: true })
        .pipe(Effect.orDie)
      for (const t of untracked)
        if (t.depositReceivedAt) yield* startProtection(t, londonDate(t.depositReceivedAt))
    }),
  )
  const due = yield* db
    .select()
    .from(reminders)
    .where(and(isNull(reminders.closedAt), isNull(reminders.taskId), lte(reminders.dueOn, day)))
    .orderBy(asc(reminders.dueOn), asc(reminders.id))
    .limit(LETTINGS.batchSize)
    .pipe(Effect.orDie)
  let processed = 0
  for (const row of due) processed += yield* tx.run(processReminder(row))
  return processed
})
export const LETTING_JOB = {
  name: "wf04-lettings-reminders",
  intervalMs: LETTINGS.sweepMs,
  run: runLettingReminders(),
}
