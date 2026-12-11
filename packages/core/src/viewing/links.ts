import { createHash } from "node:crypto"
import { Effect } from "effect"
import type { StaffActor } from "@proply/contracts/appraisal"
import type { IssueLink, TokenRole } from "@proply/contracts/viewing"
import { and, Database, eq, inArray, isNull, parties, viewingTokens } from "@proply/db"
import { publicLinks, queueMessages } from "../appraisal/services/messages"
import { Ids, now } from "../platform"
import { blocked, invalid, isTerminal } from "./domain"
import { event, loadState, requireAccess, type State, transaction } from "./state"
import { VIEWING_CONFIG as C } from "./viewing.config"

export const digest = (value: string) => createHash("sha256").update(value).digest("hex")
export const revoke = Effect.fn("Viewing.revoke")(function* (
  viewingId: string,
  roles?: readonly TokenRole[],
) {
  const db = yield* Database
  yield* db
    .update(viewingTokens)
    .set({ revokedAt: yield* now })
    .where(
      and(
        eq(viewingTokens.viewingId, viewingId),
        isNull(viewingTokens.revokedAt),
        roles ? inArray(viewingTokens.role, roles) : undefined,
      ),
    )
    .pipe(Effect.orDie)
})
export const recipients = (state: State, role: TokenRole) => {
  switch (role) {
    case "report":
      return state.m.owners.map((o) => o.id)
    case "owner":
      return state.a.occupantType === "owner" ? state.m.owners.map((o) => o.id) : []
    case "tenant":
      return state.s.affectedOccupierPartyIds
    default:
      return [state.v.applicantPartyId]
  }
}
export const makeLink = Effect.fn("Viewing.makeLink")(function* (
  state: State,
  role: TokenRole,
  partyId: string,
  onlyRevoke = false,
) {
  const { m, v, d } = state
  const db = yield* Database,
    ids = yield* Ids
  if (!recipients(state, role).includes(partyId))
    return yield* invalid("The recipient is not a party to this appointment.")
  const shared = role === "tenant" || role === "owner"
  yield* db
    .update(viewingTokens)
    .set({ revokedAt: m.at })
    .where(
      and(
        shared ? eq(viewingTokens.diaryEventId, d.id) : eq(viewingTokens.viewingId, v.id),
        eq(viewingTokens.role, role),
        eq(viewingTokens.partyId, partyId),
        isNull(viewingTokens.revokedAt),
      ),
    )
    .pipe(Effect.orDie)
  if (onlyRevoke) return null
  if (role === "report") {
    const report = yield* db.query.viewingFeedback
      .findFirst({ where: { viewingId: v.id } })
      .pipe(Effect.orDie)
    if (!report?.sharedWithOwnerAt)
      return yield* blocked("UNSHARED", "Approve and share an owner summary first.")
  } else if (role === "feedback") {
    if (v.status !== "attended" || v.convertedOfferId)
      return yield* blocked("ATTENDANCE_REQUIRED", "Only attended viewings can receive feedback.")
  } else if (isTerminal(v.status) || v.provisional || v.status === "awaiting_tenant_notice") {
    return yield* blocked("INACTIVE", "Confirm the access arrangements and written notice first.")
  }
  const token = yield* ids.token
  yield* db
    .insert(viewingTokens)
    .values({
      digest: digest(token),
      viewingId: v.id,
      diaryEventId: v.diaryEventId,
      partyId,
      role,
      expiresAt: new Date(m.at.getTime() + C.publicTokenTtlMs),
    })
    .pipe(Effect.orDie)
  return (yield* publicLinks).residentUrl + "/viewing/" + token
})
export const issueLink = (actor: StaffActor, input: typeof IssueLink.Type) =>
  transaction(
    Effect.gen(function* () {
      yield* requireAccess(actor)
      const state = yield* loadState(actor, input)
      const ids = recipients(state, input.role)
      const partyId = input.partyId ?? (ids.length === 1 ? ids[0] : null)
      if (!partyId) return yield* invalid("Choose the recipient.")
      const url = yield* makeLink(state, input.role, partyId, input.revoke)
      yield* event(
        actor,
        state.v,
        input.revoke ? "viewing.link_revoked" : "viewing.link_issued",
        input.role + ":" + partyId,
      )
      return { url }
    }),
  )

const local = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/London",
  dateStyle: "medium",
  timeStyle: "short",
})
export const notify = Effect.fn("Viewing.notify")(function* (
  state: State,
  role: TokenRole,
  subject: string,
  link = false,
) {
  const { m, v, d } = state
  if (
    v.provisional ||
    ((role === "applicant" || role === "feedback") && !v.notifyApplicant) ||
    (role === "owner" && !v.notifyPropertyOwner)
  )
    return
  const db = yield* Database
  const ids = role === "owner" ? m.owners.map((o) => o.id) : recipients(state, role)
  const targets = yield* db
    .select()
    .from(parties)
    .where(and(eq(parties.organisationId, m.organisationId), inArray(parties.id, ids)))
    .pipe(Effect.orDie)
  const window = role === "owner" || role === "tenant" ? d : v
  for (const target of targets) {
    const url = link ? yield* makeLink(state, role, target.id) : null
    const body = [
      subject,
      m.address,
      local.format(window.startAt) + " to " + local.format(window.endAt) + " (UK time)",
      url,
      m.branch.phone,
    ]
      .filter(Boolean)
      .join("\n")
    yield* queueMessages([target], ["email", "sms"], {
      organisationId: m.organisationId,
      template: "viewing_update",
      subject,
      body,
      relatedEntity: "viewing",
      relatedId: v.id,
    })
  }
})
export const requests = Effect.fn("Viewing.requests")(function* (
  state: State,
  includeOccupant = true,
) {
  if (state.v.status !== "awaiting_confirmation") return
  yield* notify(state, "applicant", "Please confirm your viewing", true)
  if (!includeOccupant) return
  if (state.a.occupantType === "tenants")
    yield* notify(state, "tenant", "Please respond to the viewing access request", true)
  yield* notify(
    state,
    "owner",
    state.a.occupantType === "owner" ? "Please confirm viewing access" : "A viewing is scheduled",
    state.a.occupantType === "owner",
  )
})
