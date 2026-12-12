import { Effect } from "effect"
import type { StaffActor } from "@proply/contracts/appraisal"
import type { Recipient, ReviewLink } from "@proply/contracts/rent-increases"
import { and, Database, eq, isNull, rentIncreaseLinks as links } from "@proply/db"

import { londonDate } from "../appraisal/domain/dates"
import { Ids, now } from "../platform"
import { occupiedOn } from "./source"
import { REVIEW } from "./config"
import { forbidden, inactive, missing } from "./errors"
import { isManager, atomic, readCase, record, sha256, staffAccess, type ReviewCase } from "./store"

export const revokeLinks = Effect.fn("RentIncrease.revokeLinks")(function* (
  caseId: string,
  at: Date,
  partyId?: string,
) {
  const db = yield* Database
  yield* db
    .update(links)
    .set({ revokedAt: at })
    .where(
      and(
        eq(links.caseId, caseId),
        isNull(links.revokedAt),
        partyId ? eq(links.partyId, partyId) : undefined,
      ),
    )
    .pipe(Effect.orDie)
})
const audienceFor = (review: ReviewCase, id: string) => {
  if (
    review.source.owners.some((c) => c.id === id) &&
    review.state.proposal &&
    review.state.status !== "DraftProposed"
  )
    return "landlord"
  if (review.state.service && review.source.tenants.some((c) => c.id === id)) return "tenant"
  return null
}
export const issueLink = Effect.fn("RentIncrease.issueLink")(function* (
  review: ReviewCase,
  partyId: string,
  actorId: string | null,
) {
  const audience = audienceFor(review, partyId)
  if (!audience) return yield* inactive()
  const db = yield* Database
  const ids = yield* Ids
  const token = yield* ids.token
  const at = yield* now
  const expiresAt = new Date(at.getTime() + REVIEW.linkLifeMs)
  yield* revokeLinks(review.id, at, partyId)
  yield* db
    .insert(links)
    .values({ tokenHash: sha256(token), caseId: review.id, partyId, audience, expiresAt })
    .pipe(Effect.orDie)
  yield* record({ ...review, updatedAt: at }, "link_issued", actorId, partyId)
  return { token, expiresAt: expiresAt.toISOString() }
})
export const reviewLink = (actor: StaffActor, input: ReviewLink) =>
  atomic(
    Effect.gen(function* () {
      yield* staffAccess(actor, true)
      if (!isManager(actor)) return yield* forbidden()
      const review = yield* readCase(input.caseId, actor, true)
      const at = yield* now
      if (!input.revoke) return yield* issueLink(review, input.partyId, actor.userId)
      if (!audienceFor(review, input.partyId)) return yield* missing()
      yield* revokeLinks(review.id, at, input.partyId)
      yield* record({ ...review, updatedAt: at }, "link_revoked", actor.userId, input.partyId)
      return null
    }),
  )

export const resolveLink = Effect.fn("RentIncrease.resolveLink")(function* (
  token: string,
  lock = false,
) {
  const db = yield* Database
  const hash = sha256(token)
  const link = yield* db.query.rentIncreaseLinks
    .findFirst({ where: { tokenHash: hash } })
    .pipe(Effect.orDie)
  const at = yield* now
  if (!link || link.revokedAt || link.expiresAt <= at) return yield* inactive()
  const review = yield* readCase(link.caseId, null, lock)
  const current = lock
    ? yield* db.query.rentIncreaseLinks.findFirst({ where: { tokenHash: hash } }).pipe(Effect.orDie)
    : link
  if (!current || current.revokedAt || current.expiresAt <= at) return yield* inactive()
  const audience = audienceFor(review, current.partyId)
  if (!audience || audience !== current.audience) return yield* inactive()
  const recipient: Recipient | undefined = (
    audience === "tenant" ? review.source.tenants : review.source.owners
  ).find((c) => c.id === current.partyId)
  if (!recipient) return yield* inactive()
  const live = yield* db.query.parties
    .findFirst({ where: { id: recipient.id, organisationId: review.source.organisationId } })
    .pipe(Effect.orDie)
  if (!live || live.email !== recipient.email || live.displayName !== recipient.name)
    return yield* inactive()
  if (audience === "tenant") {
    const tenant = yield* db.query.tenancyParties
      .findFirst({ where: { tenancyId: review.source.tenancyId, partyId: recipient.id } })
      .pipe(Effect.orDie)
    if (
      !tenant ||
      !occupiedOn(tenant, londonDate(at)) ||
      !["lead_tenant", "tenant"].includes(tenant.role)
    )
      return yield* inactive()
  } else {
    const instruction = yield* db.query.instructions
      .findFirst({
        where: { id: review.source.instructionId, organisationId: review.source.organisationId },
      })
      .pipe(Effect.orDie)
    if (!instruction || instruction.revokedAt || !instruction.ownerPartyIds.includes(recipient.id))
      return yield* inactive()
  }
  return { review, link: current, recipient, audience }
})
