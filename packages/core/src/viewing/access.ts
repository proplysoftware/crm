import { Effect } from "effect"
import type { StaffActor } from "@proply/contracts/appraisal"
import type { Attendance, Cancel, Confirm, Custody } from "@proply/contracts/viewing"
import {
  and,
  count,
  Database,
  diaryEvents,
  eq,
  fileNotes,
  gte,
  viewingSiteVisits,
} from "@proply/db"
import { blocked, invalid, isTerminal, parseInstant, shortNotice } from "./domain"
import { changeCustody } from "./keys"
import { notify, requests, revoke } from "./links"
import { getViewing } from "./queries"
import {
  checkCurrentAccess,
  event,
  keyScope,
  loadState,
  note,
  requireAccess,
  requirePending,
  siblings,
  type State,
  syncDiary,
  task,
  transaction,
  updateRow,
} from "./state"
import { VIEWING_CONFIG as C } from "./viewing.config"

type Staff = StaffActor | null
type Response = typeof Confirm.Type & { waiveNotice?: boolean }
const saveVisit = Effect.fn("Viewing.saveVisit")(function* (
  id: string,
  changes: Partial<typeof viewingSiteVisits.$inferInsert>,
) {
  const db = yield* Database
  yield* db
    .update(viewingSiteVisits)
    .set(changes)
    .where(eq(viewingSiteVisits.id, id))
    .pipe(Effect.orDie)
})
const current = (actor: Staff, state: State) => loadState(actor, { viewingId: state.v.id })
const refresh = Effect.fn("Viewing.refresh")(function* (
  actor: Staff,
  state: State,
  onlyApplicant: boolean,
) {
  const { s, a, d } = state
  const rows = onlyApplicant ? [state.v] : yield* siblings(d.id)
  let notified = false
  for (const row of rows) {
    if (isTerminal(row.status) || row.provisional) continue
    const ok =
      (s.agentConfirmedAt !== null || a.viewingArrangements === "unaccompanied") &&
      !!row.applicantConfirmedAt &&
      !row.rescheduleRequest &&
      (a.occupantType === "vacant" || !!s.occupantConfirmedAt) &&
      !s.occupantAccessRefused &&
      !s.rescheduleRequest &&
      !d.accessBlockedReason &&
      (a.occupantType !== "tenants" ||
        (!!s.occupantNoticeSentAt &&
          (!shortNotice(d.startAt, s.occupantNoticeSentAt, a.occupantNoticeRequiredHours) ||
            s.affectedOccupierPartyIds.every((id) => s.noticeWaiverPartyIds.includes(id)))))
    const v = yield* updateRow(row.id, { status: ok ? "confirmed" : "awaiting_confirmation" })
    if (ok && row.status !== "confirmed") {
      yield* event(actor, v, "viewing.confirmed")
      yield* notify({ ...state, v }, "applicant", "Your viewing is confirmed")
      if (!notified) {
        yield* notify({ ...state, v }, "owner", "Your viewing is confirmed")
        if (s.tenancyId) yield* notify({ ...state, v }, "tenant", "The viewing is confirmed")
        notified = true
      }
    }
  }
  yield* syncDiary(d.id)
})

export const cancelState = Effect.fn("Viewing.cancelState")(function* (
  actor: Staff,
  state: State,
  input: typeof Cancel.Type,
) {
  const { s, v, d, m } = state
  yield* requirePending(v)
  const group = s.viewingMode !== "individual"
  if (group && !input.scope) return yield* invalid("Choose one slot or the whole visit.")
  if (input.scope === "all_slots" && input.cancelledBy === "applicant")
    return yield* invalid("An applicant can only cancel their own slot.")
  const all = input.scope === "all_slots" || !group
  const rows = yield* siblings(d.id)
  const pending = rows.filter((r) => !isTerminal(r.status))
  const cancelling = all ? pending : [v]
  const last = pending.length === cancelling.length
  const keep = group && !all && (s.viewingMode === "open_house" || !!input.keepSiteVisitOpen)
  for (const row of cancelling) {
    const saved = yield* updateRow(row.id, {
      status: "cancelled",
      cancelledAt: m.at,
      cancelledBy: input.cancelledBy,
      cancellationReason: input.cancellationReason,
      followUpDueAt: null,
    })
    yield* revoke(row.id, ["applicant", "feedback"])
    yield* event(
      actor,
      saved,
      "viewing.cancelled",
      JSON.stringify({
        by: input.cancelledBy,
        reason: input.cancellationReason,
        scope: input.scope,
      }),
    )
    yield* note(
      actor,
      saved,
      "property",
      m.propertyId,
      "viewing_cancelled",
      input.cancellationReason,
    )
    if (input.cancelledBy !== "applicant")
      yield* notify({ ...state, v: saved }, "applicant", "Your viewing has been cancelled")
  }
  if (last && !keep) {
    for (const row of rows) yield* revoke(row.id, ["owner", "tenant"])
    if (input.cancelledBy !== "owner")
      yield* notify(state, "owner", "The viewing has been cancelled")
    if (s.tenancyId && input.cancelledBy !== "tenant")
      yield* notify(state, "tenant", "The viewing has been cancelled")
  }
  yield* syncDiary(d.id, keep)
})
export const cancel = (actor: StaffActor, input: typeof Cancel.Type) =>
  transaction(
    Effect.gen(function* () {
      yield* requireAccess(actor)
      const state = yield* loadState(actor, input)
      if (
        state.s.tenancyId &&
        input.cancelledBy === "tenant" &&
        input.cancellationReason === "tenant_refused_access"
      ) {
        yield* refusal(actor, state)
      } else yield* cancelState(actor, state, input)
      return yield* getViewing(actor, { viewingId: input.viewingId })
    }),
  )
const refusal = Effect.fn("Viewing.refusal")(function* (
  actor: Staff,
  state: State,
  alternative?: string,
) {
  const { m, d, s, v } = state
  const db = yield* Database
  if (s.occupantAccessRefused)
    return yield* blocked(
      "TENANT_ACCESS_REFUSED",
      "Reschedule the visit before recording a new response.",
    )
  if (!s.tenancyId) return yield* invalid("There is no tenant access request.")
  yield* saveVisit(s.id, {
    occupantConfirmedAt: null,
    occupantConfirmedBy: null,
    occupantAccessMode: null,
    occupantAccessRefused: true,
    rescheduleRequest: alternative ?? null,
  })
  yield* db
    .update(diaryEvents)
    .set({ accessBlockedReason: "tenant_refused_access" })
    .where(eq(diaryEvents.id, d.id))
    .pipe(Effect.orDie)
  for (const [entityType, entityId] of [
    ["listing", m.listingId],
    ["tenancy", s.tenancyId],
  ] as const)
    yield* note(
      actor,
      v,
      entityType,
      entityId,
      "tenant_refused_access",
      alternative ?? "Access refused",
    )
  yield* event(actor, v, "viewing.access_refused", alternative)
  if (!alternative) {
    yield* cancelState(actor, state, {
      viewingId: v.id,
      scope: "all_slots",
      cancelledBy: "tenant",
      cancellationReason: "tenant_refused_access",
    })
  } else {
    for (const row of yield* siblings(d.id)) {
      if (isTerminal(row.status)) continue
      yield* updateRow(row.id, { status: "awaiting_confirmation" })
      yield* notify(
        { ...state, v: row },
        "applicant",
        "The branch will contact you to rearrange your viewing",
      )
    }
    yield* syncDiary(d.id)
    yield* task(
      m,
      d.assignedUserId,
      "viewing_access",
      "Rearrange viewing with tenant",
      d.id,
      m.at,
      true,
    )
  }
  const [total] = yield* db
    .select({ n: count() })
    .from(fileNotes)
    .where(
      and(
        eq(fileNotes.organisationId, m.organisationId),
        eq(fileNotes.entityType, "tenancy"),
        eq(fileNotes.entityId, s.tenancyId),
        eq(fileNotes.kind, "tenant_refused_access"),
        gte(fileNotes.createdAt, new Date(+m.at - C.refusalHistoryMs)),
      ),
    )
    .pipe(Effect.orDie)
  if (
    (total?.n ?? 0) >= C.refusalThreshold &&
    (m.kind === "sale" || m.listing.status === "let_marketing")
  ) {
    const managers = yield* db.query.staffMemberships
      .findMany({
        where: {
          organisationId: m.organisationId,
          role: { in: ["property_manager", "manager", "admin"] },
        },
      })
      .pipe(Effect.orDie)
    yield* task(
      m,
      managers.find((r) => r.role === "property_manager" && r.branchIds.includes(m.branchId))
        ?.userId ??
        managers.find((r) => r.branchIds.includes(m.branchId))?.userId ??
        null,
      "viewing_access",
      "Review repeated tenant access refusals",
      s.tenancyId,
      m.at,
      true,
    )
  }
})

export const respond = Effect.fn("Viewing.respond")(function* (
  actor: Staff,
  state: State,
  input: Response,
) {
  const { m, d, a, s, v } = state
  yield* requirePending(v)
  if (v.provisional)
    return yield* blocked("PROVISIONAL", "Promote the viewing before requesting confirmation.")
  if (
    input.action === "refuse_access" ||
    (input.action === "request_reschedule" &&
      input.partyId &&
      s.affectedOccupierPartyIds.includes(input.partyId))
  ) {
    if (input.action === "request_reschedule" && !input.evidence)
      return yield* invalid("Give the requested time.")
    return yield* refusal(
      actor,
      state,
      input.action === "request_reschedule" ? input.evidence : undefined,
    )
  }
  if (input.action === "request_reschedule") {
    if (!input.evidence) return yield* invalid("Give the requested time.")
    const shared = input.partyId !== v.applicantPartyId
    if (shared)
      yield* saveVisit(d.id, { rescheduleRequest: input.evidence, occupantConfirmedAt: null })
    for (const row of shared ? yield* siblings(d.id) : [v]) {
      if (!isTerminal(row.status))
        yield* updateRow(row.id, {
          status: "awaiting_confirmation",
          ...(!shared
            ? {
                rescheduleRequest: input.evidence,
                applicantConfirmedAt: null,
                applicantConfirmedBy: null,
              }
            : {}),
        })
    }
    yield* syncDiary(d.id)
    yield* task(
      m,
      d.assignedUserId,
      "viewing_access",
      "Review a change of viewing time",
      v.id,
      m.at,
    )
    return yield* event(actor, v, "viewing.reschedule_requested", input.evidence)
  }
  yield* checkCurrentAccess(actor, state)
  if (input.action === "serve_occupant_notice") {
    if (
      !actor ||
      v.status !== "awaiting_tenant_notice" ||
      !s.tenancyId ||
      !input.evidence ||
      !input.noticeChannel
    )
      return yield* invalid(
        "Record the written notice channel and proof of delivery to every adult occupier.",
      )
    yield* saveVisit(d.id, {
      occupantNoticeSentAt: m.at,
      occupantNoticeChannel: input.noticeChannel,
      noticeProof: input.evidence,
    })
    const detail = JSON.stringify({
      channel: input.noticeChannel,
      proof: input.evidence,
      recipients: s.affectedOccupierPartyIds,
      startAt: d.startAt,
      endAt: d.endAt,
    })
    yield* note(actor, v, "tenancy", s.tenancyId, "viewing_notice", detail)
    yield* note(actor, v, "property", m.propertyId, "viewing_notice", detail)
    let first = true
    for (const row of yield* siblings(d.id)) {
      if (row.status !== "awaiting_tenant_notice") continue
      const saved = yield* updateRow(row.id, { status: "awaiting_confirmation" })
      yield* event(actor, saved, "viewing.occupant_notice_sent", detail)
      yield* requests({ ...state, v: saved }, first)
      first = false
    }
    return
  }
  if (v.status === "awaiting_tenant_notice" || v.rescheduleRequest)
    return yield* blocked("ACCESS_PENDING", "Resolve notice or rescheduling before confirming.")
  const who = actor?.userId ?? input.partyId
  if (!who) return yield* invalid("Identify the responding party.")
  switch (input.action) {
    case "agent":
      if (!actor) return yield* invalid("Only staff can confirm logistics.")
      yield* saveVisit(s.id, { agentConfirmedAt: m.at, agentConfirmedBy: who })
      break
    case "applicant":
      yield* updateRow(v.id, { applicantConfirmedAt: m.at, applicantConfirmedBy: who })
      break
    case "owner":
      if (a.occupantType !== "owner" || !m.owners.length)
        return yield* blocked("OWNER_ACCESS_ONLY", "The owner cannot grant tenant access.")
      yield* saveVisit(s.id, {
        occupantConfirmedAt: m.at,
        occupantConfirmedBy: who,
        occupantAccessMode: "owner_present",
      })
      break
    case "tenant": {
      if (
        !s.tenancyId ||
        !s.occupantNoticeSentAt ||
        !input.partyId ||
        !s.affectedOccupierPartyIds.includes(input.partyId) ||
        (actor && !input.evidence)
      )
        return yield* invalid("Identify the sitting tenant and record their permission.")
      const expected =
        a.accessMethod === "office_keys" ? "permission_to_use_keys" : "tenant_present"
      if (input.occupantAccessMode !== expected)
        return yield* blocked(
          "TENANT_PERMISSION_REQUIRED",
          "The tenant must agree to this access method.",
        )
      const short = shortNotice(d.startAt, s.occupantNoticeSentAt, a.occupantNoticeRequiredHours)
      if (short && (actor || !input.waiveNotice))
        return yield* blocked(
          "SHORT_NOTICE",
          "Each tenant must waive the shorter notice period in writing or choose a later time.",
        )
      const waivers = short ? [...new Set([...s.noticeWaiverPartyIds, input.partyId])] : []
      yield* saveVisit(s.id, {
        occupantConfirmedAt: m.at,
        occupantConfirmedBy: who,
        occupantAccessMode: expected,
        noticeWaiverPartyIds: waivers,
      })
      break
    }
  }
  yield* event(
    actor,
    v,
    "viewing.party_confirmed",
    JSON.stringify({
      role: input.action,
      partyId: input.partyId,
      evidence: input.evidence,
      waiver: input.waiveNotice,
      mode: input.occupantAccessMode,
    }),
  )
  yield* refresh(actor, yield* current(actor, state), input.action === "applicant")
})
export const confirmParty = (actor: StaffActor, input: typeof Confirm.Type) =>
  transaction(
    Effect.gen(function* () {
      yield* requireAccess(actor)
      yield* respond(actor, yield* loadState(actor, input), input)
      return yield* getViewing(actor, { viewingId: input.viewingId })
    }),
  )
export const attendance = (actor: StaffActor, input: typeof Attendance.Type, attended: boolean) =>
  transaction(
    Effect.gen(function* () {
      yield* requireAccess(actor)
      let state = yield* loadState(actor, input)
      if (
        attended &&
        input.walkIn &&
        state.s.viewingMode === "open_house" &&
        state.v.status === "awaiting_confirmation"
      ) {
        yield* respond(actor, state, {
          viewingId: state.v.id,
          action: "applicant",
          evidence: "Walk-in",
        })
        state = yield* current(actor, state)
      }
      const { v, m, d, s } = state
      if (v.status !== "confirmed")
        return yield* blocked("CONFIRM_FIRST", "All required parties must confirm first.")
      if (v.startAt > m.at && (attended || !input.advanceNoShowReason))
        return yield* blocked("TOO_EARLY", "Wait for the start of the viewing.")
      if (attended) yield* checkCurrentAccess(actor, state)
      const saved = yield* updateRow(
        v.id,
        attended
          ? { status: "attended", attendedAt: m.at, recordedByUserId: actor.userId }
          : {
              status: "no_show",
              noShowAt: m.at,
              outcome: "no_show",
              recordedByUserId: actor.userId,
            },
      )
      yield* event(
        actor,
        saved,
        attended ? "viewing.attended" : "viewing.no_show",
        input.advanceNoShowReason,
      )
      yield* revoke(v.id, ["applicant"])
      if (attended) {
        yield* note(actor, v, "property", m.propertyId, "viewing_attended", m.address)
        yield* note(actor, v, "party", v.applicantPartyId, "viewing_attended", m.address)
        yield* notify({ ...state, v: saved }, "feedback", "How was your viewing?", true)
      } else {
        yield* task(
          m,
          d.assignedUserId,
          "viewing_no_show",
          "Follow up viewing no-show",
          v.id,
          new Date(+m.at + C.noShowTaskMs),
        )
        yield* notify(state, "applicant", "We missed you. Contact the branch to rebook.")
        yield* notify(
          state,
          s.tenancyId ? "tenant" : "owner",
          "The applicant did not attend the viewing",
        )
      }
      return yield* getViewing(actor, { viewingId: v.id })
    }),
  )

export const custody = (
  actor: StaffActor,
  input: typeof Custody.Type,
  action: "checkout" | "checkin" | "lost",
) =>
  transaction(
    Effect.gen(function* () {
      yield* requireAccess(actor, "write:keys")
      yield* requireAccess(actor, "read:viewings")
      const state = yield* loadState(actor, input)
      const { m, d, s, v, a } = state
      if (input.keySetId !== d.keySetId || a.accessMethod !== "office_keys")
        return yield* invalid("Use the key set reserved for this visit.")
      if (action === "checkout") {
        yield* checkCurrentAccess(actor, state)
        if (
          v.status !== "confirmed" ||
          (s.tenancyId &&
            (!s.occupantConfirmedAt || s.occupantAccessMode !== "permission_to_use_keys"))
        )
          return yield* blocked(
            "KEY_PERMISSION_REQUIRED",
            "Confirm the viewing and permission to use keys before checkout.",
          )
      }
      const expectedReturnAt = input.expectedReturnAt ? parseInstant(input.expectedReturnAt) : null
      if (action === "checkout" && (!expectedReturnAt || expectedReturnAt < d.endAt))
        return yield* invalid("Choose a return time after the visit.")
      const source = { viewingId: v.id, diaryEventId: d.id, holderUserId: actor.userId }
      yield* changeCustody(
        actor,
        keyScope(m, input.keySetId),
        source,
        action === "checkout"
          ? { expectedReturnAt: expectedReturnAt ?? undefined }
          : { lost: action === "lost", reason: input.incidentNotes ?? "" },
      )
      yield* event(actor, v, "viewing.key_" + action, input.keySetId)
      return yield* getViewing(actor, { viewingId: v.id })
    }),
  )
