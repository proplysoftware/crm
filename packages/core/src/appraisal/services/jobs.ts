import { Effect, Result, Schema, Stream } from "effect"

import { DeliveryChannel, NoShowReason } from "@proply/contracts/appraisal"
import {
  and,
  auditEvents,
  branches,
  Database,
  eq,
  gt,
  gte,
  inArray,
  isNotNull,
  isNull,
  lte,
  marketCapabilityStatus,
  marketImportRuns,
  marketTransactions,
  notInArray,
  preValuationPacks,
  propertyIntelligence,
  sql,
  tasks as tasksTable,
  valuationAppointments,
  valuations,
} from "@proply/db"

import { IntegrationFailure } from "../../integrations/errors"
import { MarketData, type PpdFile, type PpdOperation } from "../../integrations/market"
import { Audit } from "../../platform/audit"
import { Ids } from "../../platform/ids"
import { decodeStored } from "../../platform/stored"
import { Tasks } from "../../platform/tasks"
import { now } from "../../platform/time"
import { Transaction } from "../../platform/transaction"
import { JOBS, MARKET_DATA, PACK, WORKER } from "../config"
import {
  addMs,
  loneWorkerOverdue,
  noShowCountsTowardEscalation,
  noShowEscalationDue,
  packReminderDue,
} from "../domain"
import { emitEvent } from "./instruction-state"
import { runCoolingOffChecks } from "./instructions"
import { runComplianceExpiry } from "./listings"
import { dispatchQueuedMessages, packUrl, publicLinks, queueMessages } from "./messages"
import { refreshPropertyIntelligence } from "./properties"
import { currentAppointment, sortAppointments } from "./read-models"
import { runStaleProposalPrompts, runUnopenedProposalAlerts } from "./reports"
import {
  expireCompletedVerifications,
  expireVerificationLinks,
  pollPendingVerifications,
  sendVerificationReminders,
} from "./verifications"

const PACK_REMINDER = {
  subject: "Before your valuation",
  body: (url: string) =>
    `Your valuation visit is coming up. Here is what to expect and how to prepare: ${url}`,
} as const

const CLOSED_OUTCOMES = [
  "lost",
  "deferred",
  "cancelled",
  "instructed_sales",
  "instructed_lettings",
  "instructed_both",
]
const DUE_NOTICE = "task.due_notified"
const DUE_NOTICE_KINDS = ["reapproach", "deferred_follow_up", "proposal_follow_up"]
const SOLD_PRICES = "sold_prices"

const decodeChannels = (packId: string, channels: ReadonlyArray<string>) =>
  decodeStored(Schema.Array(DeliveryChannel), {
    table: "pre_valuation_packs",
    column: "channels",
    rowId: packId,
  })(channels).pipe(Effect.orDie)

export const runPackReminders = Effect.fn("Jobs.packReminders")(function* () {
  const db = yield* Database
  const transaction = yield* Transaction
  const links = yield* publicLinks
  const at = yield* now
  const rows = yield* db
    .select({ pack: preValuationPacks, valuation: valuations })
    .from(preValuationPacks)
    .innerJoin(valuations, eq(valuations.id, preValuationPacks.valuationId))
    .where(
      and(
        eq(preValuationPacks.status, "sent"),
        isNotNull(preValuationPacks.sentAt),
        isNull(preValuationPacks.firstViewedAt),
        isNull(preValuationPacks.reminderSentAt),
        eq(valuations.appointmentStatus, "booked"),
        sql`EXISTS (SELECT 1 FROM ${valuationAppointments} WHERE ${valuationAppointments.valuationId} = ${valuations.id} AND ${valuationAppointments.status} = 'booked' AND ${valuationAppointments.startAt} > ${at} AND ${valuationAppointments.startAt} <= ${addMs(at, PACK.reminderBeforeMs)})`,
      ),
    )
    .limit(JOBS.batchSize)
    .pipe(Effect.orDie)
  let reminded = 0
  for (const { pack, valuation } of rows) {
    const appointments = yield* db.query.valuationAppointments
      .findMany({ where: { valuationId: valuation.id } })
      .pipe(Effect.orDie)
    const appointment = currentAppointment(appointments)
    if (appointment === undefined) continue
    const due = packReminderDue({
      sentAt: pack.sentAt,
      firstViewedAt: pack.firstViewedAt,
      reminderSentAt: pack.reminderSentAt,
      startAt: appointment.startAt,
      now: at,
    })
    if (!due) continue
    const channels = yield* decodeChannels(pack.id, pack.channels)
    const ownerLinks = yield* db.query.valuationOwners
      .findMany({ where: { valuationId: valuation.id } })
      .pipe(Effect.orDie)
    const owners =
      ownerLinks.length === 0
        ? []
        : yield* db.query.parties
            .findMany({ where: { id: { in: ownerLinks.map((link) => link.partyId) } } })
            .pipe(Effect.orDie)
    const queued = yield* transaction.run(
      Effect.gen(function* () {
        const count = yield* queueMessages(owners, channels, {
          organisationId: pack.organisationId,
          template: "pack_reminder",
          subject: PACK_REMINDER.subject,
          body: PACK_REMINDER.body(packUrl(links, pack.token)),
          relatedEntity: "pack",
          relatedId: pack.id,
        })
        if (count === 0) return 0
        yield* db
          .update(preValuationPacks)
          .set({ reminderSentAt: at })
          .where(and(eq(preValuationPacks.id, pack.id), isNull(preValuationPacks.reminderSentAt)))
          .pipe(Effect.orDie)
        yield* emitEvent(
          pack.organisationId,
          valuation.branchId,
          "pack",
          pack.id,
          "valuation.pack.reminder_sent",
        )
        return count
      }),
    )
    if (queued > 0) reminded += 1
  }
  return reminded
})

export const runLoneWorkerAlerts = Effect.fn("Jobs.loneWorkerAlerts")(function* () {
  const db = yield* Database
  const audit = yield* Audit
  const transaction = yield* Transaction
  const at = yield* now
  const rows = yield* db
    .select({ appointment: valuationAppointments, valuation: valuations })
    .from(valuationAppointments)
    .innerJoin(valuations, eq(valuations.id, valuationAppointments.valuationId))
    .innerJoin(branches, eq(branches.id, valuations.branchId))
    .where(
      and(
        isNotNull(valuationAppointments.arrivedAt),
        isNull(valuationAppointments.departedAt),
        isNull(valuationAppointments.loneWorkerAlertedAt),
        eq(branches.loneWorkerChecksEnabled, true),
        lte(valuationAppointments.endAt, at),
      ),
    )
    .limit(JOBS.batchSize)
    .pipe(Effect.orDie)
  let alerted = 0
  for (const { appointment, valuation } of rows) {
    const overdue = loneWorkerOverdue({
      endAt: appointment.endAt,
      arrivedAt: appointment.arrivedAt,
      departedAt: appointment.departedAt,
      alertedAt: appointment.loneWorkerAlertedAt,
      now: at,
    })
    if (!overdue) continue
    const flagged = yield* transaction.run(
      Effect.gen(function* () {
        const updated = yield* db
          .update(valuationAppointments)
          .set({ loneWorkerAlertedAt: at })
          .where(
            and(
              eq(valuationAppointments.id, appointment.id),
              isNull(valuationAppointments.loneWorkerAlertedAt),
            ),
          )
          .returning({ id: valuationAppointments.id })
          .pipe(Effect.orDie)
        if (updated.length === 0) return false
        yield* emitEvent(
          valuation.organisationId,
          valuation.branchId,
          "valuation",
          valuation.id,
          "valuation.lone_worker_overdue",
        )
        yield* audit.record({
          organisationId: valuation.organisationId,
          actorUserId: null,
          entityType: "valuation",
          entityId: valuation.id,
          action: "valuation.lone_worker_overdue",
          detail: appointment.valuerUserIds.join(", "),
        })
        return true
      }),
    )
    if (flagged) alerted += 1
  }
  return alerted
})

const decodeNoShowReason = (appointmentId: string, reason: string) =>
  decodeStored(NoShowReason, {
    table: "valuation_appointments",
    column: "no_show_reason",
    rowId: appointmentId,
  })(reason).pipe(Effect.orDie)

export const runNoShowEscalations = Effect.fn("Jobs.noShowEscalations")(function* () {
  const db = yield* Database
  const tasks = yield* Tasks
  const at = yield* now
  const rows = yield* db
    .select()
    .from(valuations)
    .where(
      and(
        gt(valuations.noShowCount, 0),
        eq(valuations.appointmentStatus, "not_attended"),
        notInArray(valuations.overallOutcome, CLOSED_OUTCOMES),
        sql`NOT EXISTS (SELECT 1 FROM ${tasksTable} WHERE ${tasksTable.dedupeKey} = 'no-show-escalation:' || ${valuations.id} || ':' || ${valuations.noShowCount})`,
      ),
    )
    .limit(JOBS.batchSize)
    .pipe(Effect.orDie)
  let prompted = 0
  for (const valuation of rows) {
    const appointments = sortAppointments(
      yield* db.query.valuationAppointments
        .findMany({ where: { valuationId: valuation.id } })
        .pipe(Effect.orDie),
    )
    const counted: Array<(typeof appointments)[number]> = []
    for (const appointment of appointments) {
      if (appointment.status !== "not_attended" || appointment.noShowReason === null) continue
      const reason = yield* decodeNoShowReason(appointment.id, appointment.noShowReason)
      if (noShowCountsTowardEscalation(reason)) counted.push(appointment)
    }
    const last = counted.at(-1)
    const due = noShowEscalationDue({
      noShowCount: valuation.noShowCount,
      lastNoShowAt: last?.endAt ?? null,
      hasFutureAppointment: appointments.some(
        (appointment) =>
          (appointment.status === "booked" || appointment.status === "provisional") &&
          appointment.startAt.getTime() > at.getTime(),
      ),
      now: at,
    })
    if (!due) continue
    yield* tasks.create({
      organisationId: valuation.organisationId,
      branchId: valuation.branchId,
      kind: "stale_valuation",
      title: "Defer the valuation or mark it lost",
      detail: `No new appointment since the owner missed ${valuation.noShowCount}.`,
      dueAt: at,
      urgent: true,
      assigneeUserId: last?.valuerUserIds[0] ?? null,
      valuationId: valuation.id,
      instructionId: null,
      legKind: null,
      dedupeKey: `no-show-escalation:${valuation.id}:${valuation.noShowCount}`,
    })
    prompted += 1
  }
  return prompted
})

export const runDueTaskNotices = Effect.fn("Jobs.dueTaskNotices")(function* () {
  const db = yield* Database
  const audit = yield* Audit
  const transaction = yield* Transaction
  const at = yield* now
  const rows = yield* db
    .select()
    .from(tasksTable)
    .where(
      and(
        eq(tasksTable.status, "open"),
        inArray(tasksTable.kind, DUE_NOTICE_KINDS),
        lte(tasksTable.dueAt, at),
        sql`NOT EXISTS (SELECT 1 FROM ${auditEvents} WHERE ${auditEvents.entityType} = 'task' AND ${auditEvents.entityId} = ${tasksTable.id} AND ${auditEvents.action} = ${DUE_NOTICE})`,
      ),
    )
    .limit(JOBS.batchSize)
    .pipe(Effect.orDie)
  yield* Effect.forEach(
    rows,
    (task) =>
      transaction.run(
        Effect.gen(function* () {
          yield* audit.record({
            organisationId: task.organisationId,
            actorUserId: null,
            entityType: "task",
            entityId: task.id,
            action: DUE_NOTICE,
          })
          const topic =
            task.kind === "reapproach" ? "valuation.reapproach_due" : "valuation.follow_up_due"
          yield* task.valuationId === null
            ? emitEvent(task.organisationId, task.branchId, "task", task.id, topic)
            : emitEvent(task.organisationId, task.branchId, "valuation", task.valuationId, topic)
        }),
      ),
    { discard: true },
  )
  return rows.length
})

const recordCapability = Effect.fn("Jobs.recordCapability")(function* (
  capability: string,
  provider: string,
  error: string | null,
) {
  const db = yield* Database
  const at = yield* now
  if (error === null) {
    yield* db
      .insert(marketCapabilityStatus)
      .values({ capability, provider, lastSuccessAt: at, lastError: null, consecutiveFailures: 0 })
      .onConflictDoUpdate({
        target: marketCapabilityStatus.capability,
        set: {
          provider,
          lastSuccessAt: at,
          lastError: null,
          consecutiveFailures: 0,
          disabledUntil: null,
        },
      })
      .pipe(Effect.orDie)
    return
  }
  yield* db
    .insert(marketCapabilityStatus)
    .values({ capability, provider, lastError: error, consecutiveFailures: 1 })
    .onConflictDoUpdate({
      target: marketCapabilityStatus.capability,
      set: {
        provider,
        lastError: error,
        consecutiveFailures: sql`${marketCapabilityStatus.consecutiveFailures} + 1`,
        disabledUntil: sql`CASE WHEN ${marketCapabilityStatus.consecutiveFailures} + 1 >= ${MARKET_DATA.providerFailureThreshold} THEN ${addMs(at, MARKET_DATA.providerCooldownMs)}::timestamptz ELSE NULL END`,
      },
    })
    .pipe(Effect.orDie)
})

const collapseOperations = (operations: ReadonlyArray<PpdOperation>) => {
  const latest = new Map<string, PpdOperation>()
  for (const operation of operations) {
    const key =
      operation.action === "upsert" ? operation.row.sourceRecordId : operation.sourceRecordId
    latest.set(key, operation)
  }
  return [...latest.values()]
}

const applyOperations = Effect.fn("Jobs.applyPricePaid")(function* (
  operations: ReadonlyArray<PpdOperation>,
) {
  const db = yield* Database
  const collapsed = collapseOperations(operations)
  const upserts = collapsed.flatMap((operation) =>
    operation.action === "upsert" ? [operation.row] : [],
  )
  const deletes = collapsed.flatMap((operation) =>
    operation.action === "delete" ? [operation.sourceRecordId] : [],
  )
  if (upserts.length > 0) {
    yield* db
      .insert(marketTransactions)
      .values(upserts)
      .onConflictDoUpdate({
        target: [marketTransactions.source, marketTransactions.sourceRecordId],
        set: {
          address: sql`excluded.address`,
          postcode: sql`excluded.postcode`,
          outwardCode: sql`excluded.outward_code`,
          propertyType: sql`excluded.property_type`,
          tenure: sql`excluded.tenure`,
          newBuild: sql`excluded.new_build`,
          amountPence: sql`excluded.amount_pence`,
          transactedOn: sql`excluded.transacted_on`,
          attribution: sql`excluded.attribution`,
        },
      })
      .pipe(Effect.orDie)
  }
  if (deletes.length > 0) {
    yield* db
      .delete(marketTransactions)
      .where(
        and(
          eq(marketTransactions.source, "hmlr_ppd"),
          inArray(marketTransactions.sourceRecordId, deletes),
        ),
      )
      .pipe(Effect.orDie)
  }
  return collapsed.length
})

const importFile = Effect.fn("Jobs.importPricePaidFile")(function* (file: PpdFile, at: Date) {
  const db = yield* Database
  const ids = yield* Ids
  const market = yield* MarketData
  const importer = market.pricePaid
  const existing = yield* db.query.marketImportRuns
    .findFirst({ where: { fileKey: file.key } })
    .pipe(Effect.orDie)
  if (existing !== undefined && existing.completedAt !== null) return 0
  const runId = existing?.id ?? (yield* ids.make("marketImport"))
  if (existing === undefined) {
    yield* db
      .insert(marketImportRuns)
      .values({ id: runId, source: importer.provider, fileKey: file.key })
      .onConflictDoNothing()
      .pipe(Effect.orDie)
  }
  const applied = yield* importer.operations(file, at).pipe(
    Stream.grouped(JOBS.pricePaidChunkSize),
    Stream.runFoldEffect(
      () => 0,
      (count, chunk) => Effect.map(applyOperations(chunk), (rows) => count + rows),
    ),
  )
  yield* db
    .update(marketImportRuns)
    .set({ rowsApplied: applied, completedAt: yield* now })
    .where(eq(marketImportRuns.fileKey, file.key))
    .pipe(Effect.orDie)
  return applied
})

export const runPricePaidImport = Effect.fn("Jobs.pricePaidImport")(function* () {
  const market = yield* MarketData
  const importer = market.pricePaid
  if (!importer.enabled) return 0
  const at = yield* now
  const monthly = yield* Effect.result(importer.monthlyFile)
  const files = [
    ...importer.initialFiles(at),
    ...(Result.isSuccess(monthly) ? [monthly.success] : []),
  ]
  let applied = 0
  for (const file of files) {
    const result = yield* Effect.result(importFile(file, at))
    if (Result.isFailure(result)) {
      const message =
        result.failure instanceof IntegrationFailure
          ? result.failure.message
          : `${result.failure.provider} ${result.failure.reason}`
      yield* recordCapability(SOLD_PRICES, importer.provider, message)
      yield* Effect.logWarning("Price Paid import failed", file.key, message)
      return applied
    }
    applied += result.success
  }
  if (Result.isFailure(monthly)) {
    yield* recordCapability(SOLD_PRICES, importer.provider, "Monthly file check failed")
    return applied
  }
  yield* recordCapability(SOLD_PRICES, importer.provider, null)
  return applied
})

export const runIntelligenceRefresh = Effect.fn("Jobs.intelligenceRefresh")(function* () {
  const db = yield* Database
  const at = yield* now
  const rows = yield* db
    .selectDistinct({
      organisationId: valuations.organisationId,
      propertyId: valuations.propertyId,
    })
    .from(valuations)
    .where(
      and(
        gte(valuations.createdAt, addMs(at, -JOBS.intelligenceRefreshWindowMs)),
        sql`NOT EXISTS (SELECT 1 FROM ${propertyIntelligence} WHERE ${propertyIntelligence.propertyId} = ${valuations.propertyId} AND (${propertyIntelligence.manual} OR ${propertyIntelligence.expiresAt} > ${at}))`,
      ),
    )
    .limit(JOBS.batchSize)
    .pipe(Effect.orDie)
  let refreshed = 0
  for (const row of rows) {
    const result = yield* Effect.result(
      refreshPropertyIntelligence(row.organisationId, row.propertyId),
    )
    if (Result.isFailure(result)) {
      yield* Effect.logWarning("Intelligence refresh failed", row.propertyId, result.failure)
      continue
    }
    refreshed += 1
  }
  return refreshed
})

export interface JobDefinition<E, R> {
  readonly name: string
  readonly intervalMs: number
  readonly run: Effect.Effect<number, E, R>
}

const job = <E, R>(
  name: string,
  intervalMs: number,
  run: Effect.Effect<number, E, R>,
): JobDefinition<E, R> => ({
  name,
  intervalMs,
  run,
})

const jobs = [
  job("pack-reminders", WORKER.schedulerTickMs, runPackReminders()),
  job("proposal-unopened-alerts", WORKER.schedulerTickMs, runUnopenedProposalAlerts()),
  job("proposal-stale-prompts", WORKER.schedulerTickMs, runStaleProposalPrompts()),
  job("lone-worker-alerts", WORKER.schedulerTickMs, runLoneWorkerAlerts()),
  job("no-show-escalations", WORKER.schedulerTickMs, runNoShowEscalations()),
  job("due-task-notices", WORKER.schedulerTickMs, runDueTaskNotices()),
  job("verification-reminders", WORKER.schedulerTickMs, sendVerificationReminders()),
  job("verification-link-expiry", WORKER.schedulerTickMs, expireVerificationLinks()),
  job("verification-polling", WORKER.schedulerTickMs, pollPendingVerifications()),
  job("verification-expiry", WORKER.schedulerTickMs, expireCompletedVerifications()),
  job("cooling-off-checks", WORKER.schedulerTickMs, runCoolingOffChecks()),
  job("compliance-expiry", WORKER.schedulerTickMs, runComplianceExpiry()),
  job("outbound-dispatch", WORKER.schedulerTickMs, dispatchQueuedMessages()),
  job("intelligence-refresh", WORKER.schedulerTickMs, runIntelligenceRefresh()),
  job("price-paid-import", JOBS.pricePaidCheckMs, runPricePaidImport()),
] as const

type AnyJob = (typeof jobs)[number]
export type AppraisalJobServices = AnyJob extends JobDefinition<unknown, infer R> ? R : never

export const APPRAISAL_JOBS: ReadonlyArray<JobDefinition<unknown, AppraisalJobServices>> = jobs
