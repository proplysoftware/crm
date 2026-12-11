import { Effect, Schema } from "effect"
import type { StaffActor } from "@proply/contracts/appraisal"
import {
  type Convert,
  MarketingReport,
  OfferTerms,
  OwnerViewingFeedbackReport,
  type RecordFeedback,
  type ShareFeedback,
  StaffViewingFeedback,
  ViewingError,
} from "@proply/contracts/viewing"
import { and, asc, Database, eq, gt, isNull, listings, viewingFeedback } from "@proply/db"
import { addLondonDays, londonDate } from "../appraisal/domain"
import { createLettingsOfferFromViewing } from "../lettings"
import { createSalesOfferFromViewing } from "../sales"
import { DAY_MS } from "../units"
import { blocked, conflict, followUpDueAt, invalid, shouldReview } from "./domain"
import { digest, notify, revoke } from "./links"
import { getViewing, rollup } from "./queries"
import {
  ensureOpen,
  event,
  loadMarket,
  loadState,
  type Market,
  note,
  requireAccess,
  type State,
  stored,
  task,
  transaction,
  updateRow,
} from "./state"
import { VIEWING_CONFIG as C } from "./viewing.config"

const review = Effect.fn("Viewing.marketingReview")(function* (m: Market, assignedUserId: string) {
  if (m.hold || m.listing.status !== "available" || !m.onMarket) return false
  const summary = yield* rollup(m.organisationId, m.listingId)
  const days = m.listing.marketFrom
    ? (Date.parse(londonDate(m.at)) - Date.parse(m.listing.marketFrom)) / DAY_MS
    : 0
  if (!shouldReview(summary, days)) return false
  yield* task(
    m,
    assignedUserId,
    "marketing_review",
    "Marketing and price review recommended",
    m.listingId,
    m.at,
    true,
  )
  return true
})
export const runViewingReviews = Effect.fn("Viewing.dailyReview")(function* () {
  const db = yield* Database
  let cursor = "",
    total = 0
  for (;;) {
    const rows = yield* db
      .select({ id: listings.id, organisationId: listings.organisationId })
      .from(listings)
      .where(
        and(
          gt(listings.id, cursor),
          eq(listings.onMarket, true),
          eq(listings.status, "available"),
          isNull(listings.archivedAt),
        ),
      )
      .orderBy(asc(listings.id))
      .limit(C.batch)
      .pipe(Effect.orDie)
    for (const r of rows) {
      cursor = r.id
      const reviewed = yield* transaction(
        Effect.gen(function* () {
          const m = yield* loadMarket(r.organisationId, r.id, null)
          const v = yield* db.query.viewings
            .findFirst({
              where: { listingId: r.id, status: "attended" },
              orderBy: { startAt: "desc" },
            })
            .pipe(Effect.orDie)
          if (!v) return false
          const d = yield* db.query.diaryEvents
            .findFirst({ where: { id: v.diaryEventId } })
            .pipe(Effect.orDie)
          return d ? yield* review(m, d.assignedUserId) : false
        }),
      ).pipe(
        Effect.catch((error) =>
          Effect.logWarning("Viewing review failed", r.id, error.message).pipe(Effect.as(false)),
        ),
      )
      if (reviewed) total++
    }
    if (rows.length < C.batch) break
  }
  return total
})
export const VIEWING_JOBS = [
  { name: "wf02-marketing-review", intervalMs: C.priceReview.intervalMs, run: runViewingReviews() },
] as const

const nextCallback = (at: Date) => {
  let days = 1
  while ([0, 6].includes(new Date(addLondonDays(londonDate(at), days)).getUTCDay())) days++
  return followUpDueAt(at, days) ?? at
}
export const saveFeedback = Effect.fn("Viewing.feedback")(function* (
  actor: StaffActor | null,
  state: State,
  input: typeof RecordFeedback.Type,
) {
  const { v, d, m } = state,
    db = yield* Database
  if (v.status !== "attended" || v.convertedOfferId)
    return yield* blocked(
      "ATTENDANCE_REQUIRED",
      "Record attendance before feedback. Converted visits are closed.",
    )
  if (input.outcome === "no_show")
    return yield* invalid("Use the no-show action to record a missed visit.")
  const prior = yield* db.query.viewingFeedback
    .findFirst({ where: { viewingId: v.id } })
    .pipe(Effect.orDie)
  if (prior?.sharedWithOwnerAt && !actor)
    return yield* blocked("ALREADY_SHARED", "Feedback has already been reviewed.")
  const previous = prior ? yield* stored(StaffViewingFeedback, prior.feedback) : {}
  const feedback = { ...previous, ...input.feedback }
  if (prior?.sharedWithOwnerAt && feedback.vendorSafeSummary !== previous.vendorSafeSummary)
    return yield* blocked("ALREADY_SHARED", "The shared summary cannot be changed.")
  const outcome = actor ? input.outcome : v.outcome
  yield* db
    .insert(viewingFeedback)
    .values({ viewingId: v.id, feedback })
    .onConflictDoUpdate({ target: viewingFeedback.viewingId, set: { feedback } })
    .pipe(Effect.orDie)
  yield* updateRow(v.id, { outcome })
  yield* revoke(v.id, ["feedback"])
  yield* event(actor, v, "viewing.feedback_recorded", outcome)
  if (v.outcome === "awaiting_follow_up" && outcome !== "awaiting_follow_up")
    yield* event(actor, v, "followup.completed")
  yield* note(actor, v, "property", v.propertyId, "viewing_feedback", outcome)
  yield* note(actor, v, "party", v.applicantPartyId, "viewing_feedback", outcome)
  if (
    [
      "left_message",
      "requested_more_info",
      "under_consideration",
      "consulting_with_partner",
    ].includes(outcome)
  ) {
    const due =
      outcome === "left_message"
        ? nextCallback(m.at)
        : new Date(+m.at + (outcome === "requested_more_info" ? DAY_MS : C.callbackMs))
    yield* task(
      m,
      d.assignedUserId,
      "viewing_follow_up",
      outcome === "requested_more_info"
        ? "Send requested property information"
        : "Call the applicant after their viewing",
      v.id + ":" + outcome,
      due,
    )
  }
  yield* review(m, d.assignedUserId)
})
export const recordFeedback = (actor: StaffActor, input: typeof RecordFeedback.Type) =>
  transaction(
    Effect.gen(function* () {
      yield* requireAccess(actor)
      yield* saveFeedback(actor, yield* loadState(actor, input), input)
      return yield* getViewing(actor, { viewingId: input.viewingId })
    }),
  )
export const shareFeedback = (actor: StaffActor, input: typeof ShareFeedback.Type) =>
  transaction(
    Effect.gen(function* () {
      yield* requireAccess(actor)
      const state = yield* loadState(actor, input),
        db = yield* Database
      const { m, v } = state
      const row = yield* db.query.viewingFeedback
        .findFirst({ where: { viewingId: v.id } })
        .pipe(Effect.orDie)
      if (!row || !input.vendorSafeSummary.trim() || !m.owners.length || v.status !== "attended")
        return yield* blocked(
          "SHARE_GUARD",
          "Record feedback, approve a summary and verify active owners before sharing.",
        )
      if (row.sharedWithOwnerAt)
        return yield* conflict("ALREADY_SHARED", "This report has already been shared.")
      const feedback = yield* stored(StaffViewingFeedback, row.feedback)
      const marketing = input.includeMarketing
        ? yield* stored(MarketingReport, yield* rollup(m.organisationId, m.listingId))
        : null
      const report = yield* stored(OwnerViewingFeedbackReport, {
        ...(marketing && { marketing }),
        ...feedback,
        sharedWithOwnerAt: m.at.toISOString(),
        vendorSafeSummary: input.vendorSafeSummary.trim(),
      })
      yield* db
        .update(viewingFeedback)
        .set({
          feedback: { ...feedback, vendorSafeSummary: report.vendorSafeSummary },
          ownerReport: report,
          sharedByUserId: actor.userId,
          sharedWithOwnerAt: m.at,
        })
        .where(eq(viewingFeedback.viewingId, v.id))
        .pipe(Effect.orDie)
      yield* updateRow(v.id, {})
      yield* notify(state, "report", "Your viewing feedback is ready", true)
      yield* note(actor, v, "property", v.propertyId, "vendor_update", report.vendorSafeSummary)
      yield* event(actor, v, "viewing.feedback_shared_with_owner")
      return yield* getViewing(actor, { viewingId: v.id })
    }),
  )

export const convertToOffer = (actor: StaffActor, input: typeof Convert.Type) =>
  transaction(
    Effect.gen(function* () {
      yield* requireAccess(actor)
      const { m, v } = yield* loadState(actor, { viewingId: input.viewingId })
      yield* requireAccess(
        actor,
        m.kind === "sale" ? "write:sales_offers" : "write:lettings_offers",
      )
      const terms = yield* Schema.decodeUnknownEffect(OfferTerms, { onExcessProperty: "error" })(
        input.terms,
      ).pipe(Effect.mapError(() => invalid("Check offer amount, date, currency and terms.")))
      if (terms.listingKind !== m.kind)
        return yield* invalid("Choose terms for the correct listing kind.")
      const fingerprint = digest(
        JSON.stringify(
          terms.listingKind === "sale"
            ? [
                terms.listingKind,
                terms.amountPence,
                terms.currencyCode,
                terms.fundingType,
                terms.conditions ?? null,
                terms.proposedCompletionDate ?? null,
              ]
            : [
                terms.listingKind,
                terms.rentAmountPence,
                terms.desiredMoveInDate,
                terms.termMonths,
                terms.conditions,
                terms.pets,
                terms.smokers,
                terms.roomId,
              ],
        ),
      )
      if (v.convertedOfferId) {
        if (v.conversionFingerprint !== fingerprint)
          return yield* conflict(
            "ALREADY_CONVERTED",
            "The viewing has already been converted using different terms.",
          )
        return { viewingId: v.id, offerId: v.convertedOfferId, listingKind: m.kind }
      }
      if (input.version !== undefined && v.version !== input.version)
        return yield* conflict("STALE_VIEWING", "Reload the viewing before making an offer.")
      yield* ensureOpen(m)
      if (v.status !== "attended" || m.listing.status === "withdrawn")
        return yield* blocked(
          "CANNOT_CONVERT",
          "An attended viewing on an open listing is required.",
        )
      const trusted = {
        organisationId: m.organisationId,
        branchId: m.branchId,
        propertyId: m.propertyId,
        listingId: m.listingId,
        applicantPartyId: v.applicantPartyId,
        viewingId: v.id,
      }
      const { offerId } =
        terms.listingKind === "sale"
          ? yield* createSalesOfferFromViewing(actor, { ...terms, ...trusted }).pipe(
              Effect.catchTag("SalesError", (e) =>
                Effect.fail(
                  new ViewingError({
                    status: e.status,
                    code: e.code,
                    message: e.message,
                    details: [],
                  }),
                ),
              ),
            )
          : yield* createLettingsOfferFromViewing(actor, {
              ...terms,
              ...trusted,
              rentAmountPence: BigInt(terms.rentAmountPence),
            }).pipe(
              Effect.catchTag("LettingsError", (e) =>
                Effect.fail(
                  e.code === "INVALID"
                    ? invalid(e.message)
                    : e.code === "CONFLICT"
                      ? conflict(e.code, e.message)
                      : blocked(e.code, e.message),
                ),
              ),
              Effect.catchTag("PreconditionFailed", (e) => Effect.fail(blocked(e.code, e.message))),
            )
      yield* updateRow(v.id, {
        outcome: "made_offer",
        convertedOfferId: offerId,
        conversionFingerprint: fingerprint,
      })
      yield* revoke(v.id, ["feedback"])
      yield* event(actor, v, "viewing.converted_to_offer", offerId)
      if (v.outcome === "awaiting_follow_up") yield* event(actor, v, "followup.completed")
      return { viewingId: v.id, offerId, listingKind: m.kind }
    }),
  )
