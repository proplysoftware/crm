import { Effect } from "effect"
import { Supplier } from "@proply/contracts/maintenance"
import { Database, lt, maintenanceDrafts } from "@proply/db"
import { now } from "../platform"
import { addLondonDays, londonDate } from "../appraisal/domain/dates"
import { queueMessages } from "../appraisal/services/messages"
import { REPAIRS as C } from "./config"
import { note, outstanding, setOrder, type Repair } from "./domain"
import { escalate } from "./dispatch"
import { notifyChanges } from "./notifications"
import {
  atomic,
  audit,
  decode,
  hazardDue,
  lock,
  publish,
  readIssue,
  reminderTime,
  saveIssue,
  scopeOf,
  task,
  type Principal,
  type Scope,
} from "./store"

const system = (s: Scope): Principal => ({
  ...scopeOf(s),
  role: "system",
  actorId: "worker",
  partyId: null,
  subjectId: null,
  userId: null,
  limit: 0,
})
export const checkRepair = Effect.fn("Repair.timeouts")(function* (s: Scope, id: string, at: Date) {
  const i: Repair = yield* readIssue(s, id, true)
  if (i.closedReason) return 0
  const p = system(s)
  const before = i.messages.length
  let changed = false
  if (!i.reminded && reminderTime(i) <= at.getTime()) {
    i.reminded = true
    changed = true
    if (i.priority !== "emergency" || !outstanding(i).length)
      yield* task(
        p,
        i.id,
        "reminder",
        "Check overdue repair " + i.reference,
        i.priority === "emergency",
      )
  }
  if (!i.escalated && i.hazard !== "none" && !i.remediation && hazardDue(i) <= at.getTime()) {
    yield* escalate(p, i, at)
    changed = true
  }
  for (const o of i.orders) {
    if (
      o.status !== "awaiting_sign_off" ||
      !o.signOffDueAt ||
      Date.parse(o.signOffDueAt) > at.getTime()
    )
      continue
    changed = true
    if (i.hazard !== "none" && !i.remediation) {
      setOrder(i, { ...o, status: "on_hold" })
      yield* task(p, i.id, "signoff:" + o.id, "Verify hazard remediation for " + o.reference)
    } else {
      setOrder(i, { ...o, status: "confirmed", signedAt: at.toISOString() })
      note(i, at, "tenant_visible", "The review window for " + o.reference + " has ended.")
      yield* audit(p, o.id, "maintenance.sign_off_timeout")
      yield* publish(p, i.id, "maintenance.work_order.tenant_signed_off")
    }
  }
  if (!changed) return 0
  yield* saveIssue(p, i, at, "maintenance.clock")
  yield* notifyChanges(p, i, i.messages.slice(before))
  return 1
})
export const sweepRepairs = Effect.fn("Repair.sweep")(function* () {
  const db = yield* Database
  const at = yield* now
  const rows = yield* db.query.maintenanceIssues
    .findMany({
      where: { nextCheckAt: { lte: at } },
      columns: { id: true, branchId: true, organisationId: true },
      orderBy: { nextCheckAt: "asc" },
      limit: C.batch,
    })
    .pipe(Effect.orDie)
  let total = 0
  for (const r of rows)
    total += yield* atomic(checkRepair(r, r.id, at)).pipe(
      Effect.catch((e) => Effect.logError("Repair check failed", r.id, e.code).pipe(Effect.as(0))),
    )
  return total
})
export const purgeDrafts = Effect.fn("Repair.purge")(function* () {
  const db = yield* Database
  const at = yield* now
  const rows = yield* db
    .delete(maintenanceDrafts)
    .where(lt(maintenanceDrafts.createdAt, new Date(at.getTime() - C.draftTtl)))
    .returning({ id: maintenanceDrafts.id })
    .pipe(Effect.orDie)
  return rows.length
})
export const credentialReminders = Effect.fn("Repair.credentials")(function* () {
  const db = yield* Database
  const today = londonDate(yield* now)
  let total = 0
  let last = ""
  for (;;) {
    const rows = yield* db.query.maintenanceSuppliers
      .findMany({ where: { id: { gt: last } }, orderBy: { id: "asc" }, limit: C.batch })
      .pipe(Effect.orDie)
    for (const r of rows) {
      last = r.id
      const s = yield* decode(Supplier, r.state)
      if (!s.active) continue
      for (const c of s.certificates) {
        const days = C.certificateReminders.find((d) => addLondonDays(today, d) === c.expiryDate)
        if (days === undefined) continue
        total += yield* atomic(
          Effect.gen(function* () {
            const key = ["maintenance", r.organisationId, s.id, c.kind, c.expiryDate, days].join(
              ":",
            )
            yield* lock(key)
            if (yield* db.query.tasks.findFirst({ where: { dedupeKey: key } }).pipe(Effect.orDie))
              return 0
            const title = s.name + " " + c.kind.replaceAll("_", " ") + " expires " + c.expiryDate
            yield* task(r, s.id, [c.kind, c.expiryDate, days].join(":"), title, days === 0)
            yield* queueMessages([{ email: s.email, phone: null }], ["email"], {
              organisationId: r.organisationId,
              subject: "Supplier credential reminder",
              body: title + ". Send your renewed evidence to your agency.",
              template: "maintenance_update",
              relatedEntity: "maintenance",
              relatedId: s.id,
            })
            return 1
          }),
        )
      }
    }
    if (rows.length < C.batch) return total
  }
})
export const MAINTENANCE_JOBS = [
  { name: "maintenance-sla-sign-off", intervalMs: C.sweepInterval, run: sweepRepairs() },
  { name: "maintenance-purge-drafts", intervalMs: C.expiryInterval, run: purgeDrafts() },
  {
    name: "maintenance-credential-expiry",
    intervalMs: C.expiryInterval,
    run: credentialReminders(),
  },
] as const
