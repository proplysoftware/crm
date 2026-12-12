import { Effect } from "effect"
import {
  ApplicantFeedback,
  OwnerViewingFeedbackReport,
  type PublicAction,
  PublicViewing,
  TokenRole,
} from "@proply/contracts/viewing"
import { and, Database, eq, gt, isNull, viewingFeedback, viewingTokens } from "@proply/db"
import { now } from "../platform"
import { cancelState, respond } from "./access"
import { inactive, invalid, isTerminal, shortNotice } from "./domain"
import { saveFeedback } from "./feedback"
import { digest, recipients } from "./links"
import { event, loadState, siblings, stored, transaction } from "./state"

const resolve = Effect.fn("Viewing.token")(function* (token: string) {
  const db = yield* Database,
    hash = digest(token)
  const ref = yield* db.query.viewingTokens
    .findFirst({
      where: { digest: hash, revokedAt: { isNull: true }, expiresAt: { gt: yield* now } },
      columns: { viewingId: true },
    })
    .pipe(Effect.orDie)
  if (!ref) return yield* inactive()
  let state = yield* loadState(null, { viewingId: ref.viewingId })
  const [grant] = yield* db
    .select()
    .from(viewingTokens)
    .where(
      and(
        eq(viewingTokens.digest, hash),
        isNull(viewingTokens.revokedAt),
        gt(viewingTokens.expiresAt, yield* now),
        eq(viewingTokens.diaryEventId, state.d.id),
      ),
    )
    .for("update")
    .pipe(Effect.orDie)
  if (!grant) return yield* inactive()
  const role = yield* stored(TokenRole, grant.role)
  if (!recipients(state, role).includes(grant.partyId)) return yield* inactive()
  if (role === "owner" || role === "tenant") {
    if (isTerminal(state.v.status)) {
      const active = (yield* siblings(state.d.id)).find((r) => !isTerminal(r.status))
      if (!active) return yield* inactive()
      state = yield* loadState(null, { viewingId: active.id })
    }
  }
  if (
    role !== "report" &&
    role !== "feedback" &&
    (isTerminal(state.v.status) ||
      state.v.provisional ||
      state.v.status === "awaiting_tenant_notice" ||
      state.s.occupantAccessRefused)
  )
    return yield* inactive()
  if ((role === "feedback" || role === "report") && state.v.status !== "attended")
    return yield* inactive()
  return { state, role, partyId: grant.partyId }
})
export const publicViewingGet = (token: string) =>
  transaction(
    Effect.gen(function* () {
      const { state, role, partyId } = yield* resolve(token)
      const { m, v, d, s, a } = state
      const db = yield* Database
      let report: OwnerViewingFeedbackReport | null = null
      if (role === "report") {
        const feedback = yield* db.query.viewingFeedback
          .findFirst({ where: { viewingId: v.id } })
          .pipe(Effect.orDie)
        if (!feedback?.sharedWithOwnerAt || !feedback.ownerReport) return yield* inactive()
        report = yield* stored(OwnerViewingFeedbackReport, feedback.ownerReport)
        if (!feedback.ownerViewedAt) {
          yield* db
            .update(viewingFeedback)
            .set({ ownerViewedAt: m.at })
            .where(and(eq(viewingFeedback.viewingId, v.id), isNull(viewingFeedback.ownerViewedAt)))
            .pipe(Effect.orDie)
          yield* event(null, v, "viewing.owner_report_viewed", partyId)
        }
      }
      const slot = role === "owner" || role === "tenant" ? d : v
      return yield* stored(PublicViewing, {
        role,
        report,
        calendar:
          v.status === "confirmed" &&
          !m.hold &&
          !d.accessBlockedReason &&
          !s.rescheduleRequest &&
          !v.rescheduleRequest
            ? {
                uid: digest([role, partyId, slot.id].join(":")),
                stampAt: m.at.toISOString(),
              }
            : null,
        address: m.address,
        startAt: slot.startAt.toISOString(),
        endAt: slot.endAt.toISOString(),
        listingKind: m.kind,
        status: v.status,
        requiresKeyPermission: role === "tenant" && a.accessMethod === "office_keys",
        noticeHours: role === "tenant" ? a.occupantNoticeRequiredHours : null,
        shortNotice:
          role === "tenant" &&
          shortNotice(d.startAt, s.occupantNoticeSentAt ?? m.at, a.occupantNoticeRequiredHours),
      })
    }),
  )
export const publicViewingRespond = (token: string, input: PublicAction) =>
  transaction(
    Effect.gen(function* () {
      const { state, role, partyId } = yield* resolve(token)
      const viewingId = state.v.id
      if (role === "report") return yield* inactive()
      if (role === "feedback") {
        if (input.action !== "submit_feedback") return yield* inactive()
        const feedback = yield* stored(ApplicantFeedback, input.feedback)
        if (!Object.keys(feedback).length) return yield* invalid("Add a rating or comment.")
        yield* saveFeedback(null, state, { viewingId, feedback, outcome: "awaiting_follow_up" })
        return true
      }
      switch (input.action) {
        case "confirm":
          yield* respond(null, state, {
            viewingId,
            action: role,
            partyId,
            waiveNotice: input.waiveNotice,
            occupantAccessMode: input.occupantAccessMode,
          })
          break
        case "request_reschedule":
          yield* respond(null, state, {
            viewingId,
            action: "request_reschedule",
            partyId,
            evidence: input.reason,
          })
          break
        case "refuse_access":
          if (role !== "tenant") return yield* inactive()
          yield* respond(null, state, { viewingId, action: "refuse_access", partyId })
          break
        case "cancel":
          if (role === "tenant")
            yield* respond(null, state, { viewingId, action: "refuse_access", partyId })
          else
            yield* cancelState(null, state, {
              viewingId,
              cancelledBy: role,
              cancellationReason: input.reason,
              scope: role === "applicant" ? "single_slot" : "all_slots",
            })
          break
        default:
          return yield* inactive()
      }
      return true
    }),
  )
