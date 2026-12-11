import { Effect, Schema as S } from "effect"
import { BranchId, OrganisationId, UserId, type StaffActor } from "@proply/contracts/appraisal"
import type { Source, State } from "@proply/contracts/tenancy"
import { Database } from "@proply/db"
import { addLondonDays as days, londonDate } from "../appraisal/domain/dates"
import { now } from "../platform"
import { TENANCY_LIFECYCLE_CONFIG as C } from "./lifecycle-config"
import { holdover, inspectionSlot, scheduleMove } from "./move"
import { assured } from "./rules"
import { atomic, handOff, persist } from "./service"
import { cancelPrompts, digest, load, prompt, replacement } from "./store"
import { applyRenewal, change, rollover } from "./transitions"

const timedChange = Effect.fn("Tenancy.timedChange")(function* (
  s: Source,
  state: State,
  today: string,
) {
  const { stage, renewal, notice, moveOut, settlement: d } = state
  if (state.voidDue && state.voidDue <= today) {
    const occupied = (yield* replacement(s, false)).some((r) => r.start <= today)
    if (!occupied) yield* inspectionSlot(s, state.assignedUserId, today, "void")
    if (!occupied) yield* prompt(s, "void", "Inspect vacant property for insurance", today, true)
    return change(state, occupied ? "tenancy.void_ended" : "inspection.void_due", {
      voidDue: occupied ? null : days(today, C.voidRepeatDays),
    })
  }
  if (stage === "terminated") return null
  if (d?.dueOn) {
    const alert =
      days(d.dueOn, C.alertDays.breach - C.releaseDays) <= today
        ? "breach"
        : days(d.dueOn, C.alertDays.urgent - C.releaseDays) <= today
          ? "urgent"
          : days(d.dueOn, C.alertDays.warning - C.releaseDays) <= today
            ? "warning"
            : null
    if (alert && alert !== d.alert) {
      yield* cancelPrompts(s, ["release"])
      yield* prompt(
        s,
        "release",
        "Deposit release " + alert + " — due " + d.dueOn,
        today,
        alert !== "warning",
      )
      return change(state, "deposit.release_" + alert, { settlement: { ...d, alert } })
    }
  }
  if (state.deceased) return null
  if (
    stage === "notice_served" &&
    notice &&
    notice.kind !== "section_8" &&
    days(notice.expiresOn, -C.preparationDays) <= today
  ) {
    const scheduled = yield* scheduleMove(
      s,
      state,
      {
        _tag: "moveOut",
        on: notice.expiresOn,
        inspection: s.serviceLevel === "fully_managed",
        remarketAuthority: null,
        availableFrom: null,
        agreement: null,
      },
      null,
      today,
    )
    return change(state, "tenancy.ending", {
      stage: "ending",
      moveOut: scheduled,
      rentSyncDue: true,
    })
  }
  if (stage === "ending" && moveOut && moveOut.on < today) {
    yield* holdover(s, state, today)
    return change(state, "tenancy.holdover_started", {
      stage: "holdover_possession",
      rentSyncDue: true,
      legalFollowUp: true,
    })
  }
  if (!s.endDate || notice || state.swap) return null
  if (renewal?.signed) return renewal.startDate <= today ? yield* applyRenewal(s, state) : null
  if (s.endDate < today && assured(s)) return yield* rollover(s, state, today)
  if (stage === "renewing" || s.serviceLevel === "let_only") return null
  const threshold = C.expiryDays.findLast((n) => !!s.endDate && days(s.endDate, -n) <= today)
  if (!threshold || (state.expiryAlert && state.expiryAlert <= threshold)) return null
  yield* prompt(
    s,
    "expiry",
    "Confirm landlord instructions for the term ending " + s.endDate,
    today,
    threshold === C.expiryDays[1],
  )
  return change(state, "tenancy.expiring", { stage: "expiring", expiryAlert: threshold })
})

const Rows = S.Array(
  S.Struct({ id: S.String, organisation_id: OrganisationId, branch_id: BranchId }),
)
export const sweepTenancy = Effect.fn("Tenancy.sweepOne")(function* (
  actor: StaffActor,
  id: string,
) {
  const { source: s, state } = yield* load(actor, id, true)
  const at = yield* now
  const step = yield* timedChange(s, state, londonDate(at))
  const next = yield* handOff(actor, s, step?.state ?? state)
  if (!step && next.maintenanceDue === state.maintenanceDue && !next.rentSyncDue) return false
  if (state.maintenanceDue && !next.maintenanceDue) yield* cancelPrompts(s, ["repair"])
  const result = step ?? change(state, "tenancy.handoff_confirmed", {})
  const key = ["wf05", s.tenancyId, s.version, result.topic].join(":")
  yield* persist(
    s,
    { ...result, state: next },
    {
      actor: C.workerId,
      userId: null,
      idempotencyKey: key,
      fingerprint: digest(key),
      command: { _tag: "sweep", date: londonDate(at) },
    },
    at,
    actor,
  )
  return true
}, atomic)

export const runLifecycleSweep = Effect.fn("Tenancy.sweep")(function* () {
  const sql = (yield* Database).$client
  const today = londonDate(yield* now)
  let cursor = ""
  let count = 0
  while (true) {
    const rows = yield* sql`SELECT t.id,t.organisation_id,t.branch_id FROM tenancies t
     LEFT JOIN tenancy_lifecycles l ON l.tenancy_id=t.id AND l.organisation_id=t.organisation_id
     WHERE t.id>${cursor} AND t.archived_at IS NULL AND t.activated_at IS NOT NULL AND
     (l.next_action_on<=${today} OR (l.tenancy_id IS NULL AND t.status='active' AND t.end_date<=${days(today, C.expiryDays[0])} AND
      (t.service_level<>'let_only' OR t.tenancy_type IN ('assured_shorthold','assured_periodic') AND t.end_date<${today})))
     ORDER BY t.id LIMIT ${C.batchSize}`.pipe(
      Effect.flatMap(S.decodeUnknownEffect(Rows)),
      Effect.orDie,
    )
    for (const row of rows) {
      cursor = row.id
      const actor: StaffActor = {
        userId: UserId.make(C.workerId),
        role: "manager",
        organisationId: row.organisation_id,
        branchIds: [row.branch_id],
        permissions: [],
      }
      const processed = yield* sweepTenancy(actor, row.id).pipe(
        Effect.catchCause(() =>
          Effect.logError("WF05 sweep failed for tenancy", row.id).pipe(Effect.as(false)),
        ),
      )
      if (processed) count++
    }
    if (rows.length < C.batchSize) break
  }
  return count
})
export const LIFECYCLE_JOBS = [
  { name: "wf05-tenancy-lifecycle", intervalMs: C.sweepIntervalMs, run: runLifecycleSweep() },
] as const
