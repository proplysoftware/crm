import { Effect, Schema } from "effect"

import type { StaffActor } from "@proply/contracts/appraisal"
import {
  PortalReview,
  RentChange,
  ReviewWorkspace,
  RentForecast,
  type ReviewAction,
  ReviewDocument,
  ReviewList,
  type ReviewFilter,
} from "@proply/contracts/rent-increases"
import {
  and,
  gt,
  gte,
  or,
  lte,
  Database,
  desc,
  eq,
  inArray,
  isNull,
  lt,
  properties,
  rentIncreaseCases as cases,
  rentIncreaseDocuments as docs,
  rentIncreaseSettings as settings,
  tenancies,
  tenancyParties,
  parties,
} from "@proply/db"

import { londonDate } from "../appraisal/domain/dates"
import { now } from "../platform"
import { project } from "./billing"
import { REVIEW } from "./config"
import { addressLine, readDocument } from "./documents"
import { forbidden, inactive } from "./errors"
import { resolveLink } from "./links"
import { decodeCase, isManager, readCase, staffAccess, stored, type ReviewCase } from "./store"

const summary = (r: ReviewCase) => ({
  caseId: r.id,
  tenancyId: r.source.tenancyId,
  branchId: r.source.branchId,
  reference: r.source.reference,
  address: addressLine(r.source.address),
  status: r.state.status,
  currentRentPence: r.source.rentPence,
  proposedRentPence: r.state.proposal?.proposedRentPence ?? null,
  frequency: r.source.frequency,
  version: r.version,
  effectiveDate: r.state.outcome?.effectiveDate ?? r.state.proposal?.effectiveDate ?? null,
  updatedAt: r.updatedAt.toISOString(),
})
const projection = (r: ReviewCase) => {
  const s = r.state
  if (r.source.serviceLevel === "let_only" || !s.proposal) return null
  const hold = [
    "Invalidated",
    "ChallengedAtTribunal",
    "LandlordDeclined",
    "WithdrawnByLandlord",
  ].includes(s.status)
  return project(
    r.source,
    hold ? r.source.rentPence : (s.outcome?.rentPence ?? s.proposal.proposedRentPence),
  )
}
const scopedRows = Effect.fn("RentIncrease.scopedRows")(function* (
  actor: StaffActor,
  filter: ReviewFilter,
  forecast = false,
) {
  yield* staffAccess(actor)
  if (filter.branchId && !actor.branchIds.some((b) => b === filter.branchId))
    return yield* forbidden()
  const branches = filter.branchId ? [filter.branchId] : [...actor.branchIds]
  const db = yield* Database
  const rows = yield* db
    .select()
    .from(cases)
    .where(
      and(
        eq(cases.organisationId, actor.organisationId),
        forecast ? eq(cases.status, "ScheduledForEffectiveDate") : undefined,
        inArray(cases.branchId, branches),
        filter.tenancyId ? eq(cases.tenancyId, filter.tenancyId) : undefined,
        filter.cursor ? lt(cases.id, filter.cursor) : undefined,
      ),
    )
    .orderBy(desc(cases.id))
    .limit(REVIEW.batchSize + 1)
    .pipe(Effect.orDie)
  return { branches, rows }
})
export const rentForecast = Effect.fn("RentIncrease.forecast")(function* (
  actor: StaffActor,
  filter: ReviewFilter,
) {
  const { rows } = yield* scopedRows(actor, filter, true)
  const scoped = rows.slice(0, REVIEW.batchSize)
  const reviews = yield* Effect.forEach(scoped, decodeCase)
  const items = reviews.flatMap((review) => {
    const amounts = projection(review)
    const outcome = review.state.outcome
    return amounts && outcome
      ? [
          {
            caseId: review.id,
            tenancyId: review.source.tenancyId,
            branchId: review.source.branchId,
            frequency: review.source.frequency,
            effectiveDate: outcome.effectiveDate,
            ...amounts,
          },
        ]
      : []
  })
  return yield* stored(Schema.toType(RentForecast), {
    items,
    meta: {
      count: items.length,
      nextCursor: rows.length > scoped.length ? scoped.at(-1)?.id : null,
    },
  })
})
export const listReviews = Effect.fn("RentIncrease.list")(function* (
  actor: StaffActor,
  filter: ReviewFilter,
) {
  const db = yield* Database
  const { branches, rows } = yield* scopedRows(actor, filter)
  const items = yield* Effect.forEach(rows.slice(0, REVIEW.batchSize), (row) =>
    Effect.map(decodeCase(row), summary),
  )
  const today = londonDate(yield* now)
  const page = yield* db
    .select({
      tenancyId: tenancies.id,
      reference: tenancies.reference,
      branchId: tenancies.branchId,
      line1: properties.line1,
      postcode: properties.postcode,
      room: tenancies.roomId,
      anchor: tenancies.originalTermStartDate,
      lastIncrease: tenancies.lastRentIncreaseEffectiveDate,
      setup: settings.tenancyId,
      nextReview: settings.nextReview,
    })
    .from(tenancies)
    .innerJoin(
      properties,
      and(
        eq(tenancies.propertyId, properties.id),
        eq(properties.organisationId, actor.organisationId),
        eq(properties.branchId, tenancies.branchId),
      ),
    )
    .leftJoin(
      settings,
      and(
        eq(settings.tenancyId, tenancies.id),
        eq(settings.branchId, tenancies.branchId),
        eq(settings.organisationId, actor.organisationId),
      ),
    )
    .where(
      and(
        eq(tenancies.organisationId, actor.organisationId),
        inArray(tenancies.branchId, branches),
        eq(tenancies.status, "active"),
        filter.candidateCursor ? gt(tenancies.id, filter.candidateCursor) : undefined,
        eq(tenancies.jurisdiction, "england"),
        inArray(tenancies.tenancyType, ["assured_periodic", "assured_shorthold"]),
        isNull(tenancies.archivedAt),
        filter.tenancyId ? eq(tenancies.id, filter.tenancyId) : undefined,
      ),
    )
    .orderBy(tenancies.id)
    .limit(REVIEW.batchSize + 1)
    .pipe(Effect.orDie)
  const live = page.slice(0, REVIEW.batchSize)
  const people = yield* db
    .select({ tenancyId: tenancyParties.tenancyId, id: parties.id, name: parties.displayName })
    .from(tenancyParties)
    .innerJoin(
      parties,
      and(eq(parties.id, tenancyParties.partyId), eq(parties.organisationId, actor.organisationId)),
    )
    .where(
      and(
        inArray(
          tenancyParties.tenancyId,
          live.map((t) => t.tenancyId),
        ),
        inArray(tenancyParties.role, ["lead_tenant", "tenant"]),
        or(isNull(tenancyParties.movedInDate), lte(tenancyParties.movedInDate, today)),
        or(isNull(tenancyParties.movedOutDate), gte(tenancyParties.movedOutDate, today)),
      ),
    )
    .pipe(Effect.orDie)
  const candidates = live.map((t) => ({
    ...t,
    address: [t.room, t.line1, t.postcode].filter(Boolean).join(", "),
    configured: !!t.setup,
    tenants: people.filter((p) => p.tenancyId === t.tenancyId),
  }))
  return yield* stored(Schema.toType(ReviewList), {
    items,
    candidates,
    today: londonDate(yield* now),
    manager: isManager(actor),
    available: true,
    canCreate: actor.role !== "accounts",
    nextCandidateCursor: page.length > REVIEW.batchSize ? live.at(-1)?.tenancyId : null,
    nextCursor: rows.length > REVIEW.batchSize ? items.at(-1)?.caseId : null,
  })
})
const documents = Effect.fn("RentIncrease.documents")(function* (caseId: string) {
  const db = yield* Database
  const rows = yield* db
    .select({
      id: docs.id,
      kind: docs.kind,
      hash: docs.hash,
      createdAt: docs.createdAt,
      voided: docs.voided,
    })
    .from(docs)
    .where(eq(docs.caseId, caseId))
    .orderBy(desc(docs.createdAt))
    .pipe(Effect.orDie)
  return yield* stored(
    Schema.Array(ReviewDocument),
    rows.map((d) => ({ ...d, createdAt: d.createdAt.toISOString() })),
  )
})

const actions = (actor: StaffActor, r: ReviewCase, today: string) => {
  const s = r.state
  const manager = isManager(actor)
  const active = s.status
  const due = s.outcome?.effectiveDate ?? s.proposal?.effectiveDate
  const result: ReviewAction["type"][] = []
  if (
    active === "ScheduledForEffectiveDate" &&
    due &&
    today >= due &&
    (manager || actor.role === "accounts")
  )
    result.push("apply")
  if (actor.role === "accounts") return result
  if (active === "ReviewDue" || active === "DraftProposed") result.push("proposal")
  if (active === "DraftProposed") result.push("request-approval")
  if (active === "AwaitingLandlordApproval" && manager) result.push("landlord-decision")
  if (active === "NoticeReady" && manager) result.push(s.signedAt ? "serve" : "sign")
  if (active === "AwaitingLandlordApproval" || active === "NoticeReady") result.push("reopen")
  if (active === "Invalidated") return ["clone-reserve"] as const
  if (active === "WithdrawnByLandlord" || active === "LandlordDeclined") return result
  if (active === "NoticeServed" && manager && due && today < due) result.push("tenant-accept")
  if (
    s.service &&
    !s.referral &&
    s.outcome?.basis !== "negotiated_lower" &&
    (active !== "EffectiveAndApplied" || manager)
  )
    result.push("tribunal-referral")
  if (!manager) return result
  if (active === "EffectiveAndApplied") {
    result.push("remediate-invalid-applied")
    return result
  }
  if (active === "ChallengedAtTribunal") result.push("tribunal-determination", "tribunal-withdraw")
  if (
    (active === "NoticeServed" ||
      active === "ChallengedAtTribunal" ||
      s.outcome?.basis === "explicit_tenant_consent") &&
    due &&
    today < due
  )
    result.push("negotiate-lower")
  if (s.service) result.push("invalidate")
  if (!s.service || !due || today < due || active === "ChallengedAtTribunal")
    result.push("withdraw")
  return result
}
export const getReview = Effect.fn("RentIncrease.detail")(function* (
  actor: StaffActor,
  id: string,
) {
  const r = yield* readCase(id, actor)
  const db = yield* Database
  const history = yield* db.query.rentIncreaseHistory
    .findMany({
      where: { caseId: id },
      columns: { actor: true, createdAt: true, event: true, note: true },
      orderBy: { id: "desc" },
    })
    .pipe(Effect.orDie)
  const changes = yield* db.query.rentIncreaseRevisions
    .findMany({ where: { caseId: id }, orderBy: { version: "asc" } })
    .pipe(Effect.orDie)
  const revisions = yield* stored(
    Schema.Array(RentChange),
    changes.map((row) => row.change),
  )
  const files = yield* documents(id)
  const today = londonDate(yield* now)
  return yield* stored(Schema.toType(ReviewWorkspace), {
    actions: actions(actor, r, today),
    ...summary(r),
    state: r.state,
    source: r.source,
    today: londonDate(yield* now),
    documents: files,
    projection: projection(r),
    history: history.map((h) => ({ ...h, at: h.createdAt.toISOString() })),
    revisions,
  })
})

export const staffDocument = Effect.fn("RentIncrease.staffDocument")(function* (
  actor: StaffActor,
  caseId: string,
  documentId: string,
) {
  yield* readCase(caseId, actor)
  return yield* readDocument(caseId, documentId)
})

const visibleFiles = Effect.fn("RentIncrease.visibleFiles")(function* (
  review: ReviewCase,
  audience: string,
) {
  const files = yield* documents(review.id)
  return files.filter(
    (f) =>
      !f.voided &&
      ((f.kind === "market_review" && audience === "landlord") ||
        (f.kind === "signed_form_4a" && !!review.state.service) ||
        f.kind === "confirmation" ||
        (f.kind === "payment_notice" && audience === "tenant") ||
        f.kind === "withdrawal" ||
        f.kind === "correction"),
  )
})
export const portalDocument = Effect.fn("RentIncrease.portalDocument")(function* (
  token: string,
  documentId: string,
) {
  const { review, audience } = yield* resolveLink(token)
  const files = yield* visibleFiles(review, audience)
  if (!files.some((f) => f.id === documentId)) return yield* inactive()
  return yield* readDocument(review.id, documentId)
})
export const portalReview = Effect.fn("RentIncrease.portal")(function* (token: string) {
  const { review, link, audience, recipient } = yield* resolveLink(token)
  const { source: t, state: s } = review
  const p = s.proposal
  if (!p) return yield* inactive()
  const today = londonDate(yield* now)
  const landlord = audience === "landlord"
  const canRespond =
    !link.respondedAt &&
    (landlord
      ? s.status === "AwaitingLandlordApproval" && !s.approvedBy.includes(recipient.id)
      : s.status === "NoticeServed" &&
        today < p.effectiveDate &&
        !s.acceptances.includes(recipient.id))
  return yield* stored(Schema.toType(PortalReview), {
    audience,
    recipient: recipient.name,
    status: s.status,
    address: addressLine(t.address),
    currentRentPence: t.rentPence,
    proposedRentPence: p.proposedRentPence,
    frequency: t.frequency,
    effectiveDate: p.effectiveDate,
    challengeDeadline: s.service?.challengeDeadline ?? null,
    outcome: s.status === "Invalidated" || s.status === "WithdrawnByLandlord" ? null : s.outcome,
    projection: landlord ? projection(review) : null,
    comparables: landlord ? p.comparables : [],
    documents: yield* visibleFiles(review, audience),
    canRespond,
    contact: t.agentEmail,
    today,
  })
})
