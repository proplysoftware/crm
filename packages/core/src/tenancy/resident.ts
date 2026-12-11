import { Effect, Schema as S } from "effect"
import { BranchId, OrganisationId, UserId, type StaffActor } from "@proply/contracts/appraisal"
import { ReviewRequest, type ResidentReview } from "@proply/contracts/tenancy"
import { Database } from "@proply/db"
import { now } from "../platform"
import { failure } from "./rules"
import { atomic, persist, replay } from "./service"
import { respond } from "./settlement"
import { digest, load } from "./store"
import { answer } from "./transitions"

const inactive = () =>
  failure("LINK_INACTIVE", "This link is no longer available. Contact your agent for help.")
const openReview = Effect.fn("Tenancy.review")(function* (token: string, write: boolean) {
  const db = yield* Database
  const tokenHash = digest(token)
  const find = () =>
    db.query.depositReviewLinks.findFirst({ where: { tokenHash } }).pipe(Effect.orDie)
  const link = yield* find()
  if (!link) return yield* inactive()
  const principal: StaffActor = {
    organisationId: OrganisationId.make(link.organisationId),
    branchIds: [BranchId.make(link.branchId)],
    role: "negotiator",
    permissions: [],
    userId: UserId.make("deposit_review"),
  }
  const { source, state } = yield* load(principal, link.tenancyId, write).pipe(
    Effect.mapError(inactive),
  )
  const current = yield* find()
  const at = yield* now
  if (
    state.deceased ||
    !current ||
    source.leadTenantId !== current.partyId ||
    current.expiresAt <= at
  )
    return yield* inactive()
  return { source, state, at, current }
})
export const depositReview = Effect.fn("Tenancy.depositReview")(function* (token: string) {
  const { source, state, current } = yield* openReview(token, false)
  const d = state.settlement
  if (current.consumedAt || d?.stage !== "proposed") return yield* inactive()
  const lines = d.lines.map(({ id, description, amountPence, kind }) => ({
    id,
    description,
    amountPence,
    kind,
  }))
  return {
    reference: source.reference,
    depositPence: source.depositPence,
    lines,
    refundPence: source.depositPence - lines.reduce((n, l) => n + l.amountPence, 0n),
  } satisfies typeof ResidentReview.Type
}, atomic)
export const depositRespond = Effect.fn("Tenancy.depositRespond")(function* (input: ReviewRequest) {
  if (!S.is(ReviewRequest)(input)) return yield* inactive()
  const { source, state, at, current } = yield* openReview(input.token, true)
  const command = { _tag: "resident_response", response: input.response }
  const event = {
    actor: "resident:" + current.partyId,
    userId: null,
    idempotencyKey: "resident:" + input.idempotencyKey,
    command,
    fingerprint: digest(JSON.stringify([current.tokenHash, command])),
  }
  const prior = yield* replay(source, event)
  if (prior) return { accepted: true }
  if (current.consumedAt || state.settlement?.stage !== "proposed") return yield* inactive()
  const next = yield* respond(source, state.settlement, input.response, at)
  yield* persist(source, answer(next, state), event, at)
  return { accepted: true }
}, atomic)
