import { Cause, Effect } from "effect"
import { FetchHttpClient } from "effect/http"
import {
  and,
  asc,
  Database,
  eq,
  inArray,
  isNull,
  lte,
  or,
  rentIncreaseCases as cases,
  rentIncreaseRequests as requests,
  rentIncreaseSettings as settings,
  sql,
} from "@proply/db"

import { londonDate, londonDayStart } from "../appraisal/domain/dates"
import { now } from "../platform"
import { MINUTE_MS } from "../units"
import { processMandates } from "./collections"
import { REVIEW } from "./config"
import { runReminder } from "./reminders"
import { changeLocked, openReview } from "./service"
import { atomic, lockTenancy, readCase } from "./store"

const attempt = <R, E>(id: string, effect: Effect.Effect<number, E, R>) =>
  atomic(effect).pipe(
    Effect.catchCause((cause) =>
      Cause.hasInterruptsOnly(cause)
        ? Effect.failCause(cause)
        : Effect.logError(
            "Rent review failed",
            id,
            cause.reasons.map((reason) => reason["_tag"]),
          ).pipe(Effect.as(0)),
    ),
  )
export const preAnniversarySweep = Effect.fn("RentIncrease.reviewSweep")(function* () {
  const db = yield* Database
  const at = yield* now
  const today = londonDate(at)
  const due = yield* db
    .select()
    .from(settings)
    .where(lte(settings.nextReview, today))
    .orderBy(asc(settings.updatedAt))
    .limit(REVIEW.batchSize)
    .pipe(Effect.orDie)
  let count = 0
  for (const row of due) {
    count += yield* attempt(
      row.tenancyId,
      Effect.gen(function* () {
        const t = yield* lockTenancy(row.organisationId, [row.branchId], row.tenancyId)
        const fresh = yield* db.query.rentIncreaseSettings
          .findFirst({ where: { organisationId: row.organisationId, tenancyId: t.id } })
          .pipe(Effect.orDie)
        if (!fresh?.nextReview || fresh.nextReview > today) return 0
        yield* openReview(t, null)
        return 1
      }),
    ).pipe(
      Effect.tap((n) =>
        n
          ? Effect.void
          : db
              .update(settings)
              .set({ updatedAt: at })
              .where(
                and(
                  eq(settings.tenancyId, row.tenancyId),
                  eq(settings.organisationId, row.organisationId),
                ),
              )
              .pipe(Effect.orDie),
      ),
    )
  }
  return count
})
export const uncontestedExpirySweep = Effect.fn("RentIncrease.expiry")(function* () {
  const db = yield* Database
  const today = londonDate(yield* now)
  const due = yield* db
    .select({ id: cases.id })
    .from(cases)
    .where(and(eq(cases.status, "NoticeServed"), lte(cases.effectiveDate, today)))
    .orderBy(asc(cases.updatedAt))
    .limit(REVIEW.batchSize)
    .pipe(Effect.orDie)
  let count = 0
  for (const row of due) {
    count += yield* attempt(
      row.id,
      Effect.gen(function* () {
        const review = yield* readCase(row.id, null, true)
        if (review.state.status !== "NoticeServed") return 0
        yield* changeLocked(review, { type: "expire" }, null)
        return 1
      }),
    )
  }
  return count
})
export const processRequests = Effect.fn("RentIncrease.requests")(function* () {
  const db = yield* Database
  const at = yield* now
  const today = londonDate(at)
  const due = yield* db
    .select({ id: requests.id, caseId: requests.caseId })
    .from(requests)
    .where(
      and(
        inArray(requests.kind, ["apply", "tenant", "owner", "payment"]),
        lte(requests.due, today),
        isNull(requests.cancelledAt),
        isNull(requests.acknowledgedAt),
        or(isNull(requests.retryAt), lte(requests.retryAt, at)),
      ),
    )
    .orderBy(asc(requests.attempts), asc(requests.due), asc(requests.createdAt))
    .limit(REVIEW.batchSize)
    .pipe(Effect.orDie)
  let count = 0
  for (const row of due) {
    const changed = yield* attempt(
      row.id,
      Effect.gen(function* () {
        const review = yield* readCase(row.caseId, null, true)
        const [request] = yield* db
          .select()
          .from(requests)
          .where(
            and(
              eq(requests.id, row.id),
              isNull(requests.cancelledAt),
              isNull(requests.acknowledgedAt),
            ),
          )
          .for("update")
          .pipe(Effect.orDie)
        if (!request) return 0
        if (request.kind === "apply") {
          if (at.getTime() < londonDayStart(request.due).getTime() + REVIEW.applyMinute * MINUTE_MS)
            return 0
          yield* changeLocked(review, { type: "apply" }, null)
        } else {
          yield* runReminder({ ...review, updatedAt: at }, request.kind)
          yield* db
            .update(requests)
            .set({ acknowledgedAt: at })
            .where(eq(requests.id, row.id))
            .pipe(Effect.orDie)
        }
        return 1
      }),
    )
    if (!changed)
      yield* db
        .update(requests)
        .set({
          attempts: sql`${requests.attempts} + 1`,
          retryAt: new Date(at.getTime() + REVIEW.tickMs),
        })
        .where(
          and(
            eq(requests.id, row.id),
            isNull(requests.acknowledgedAt),
            isNull(requests.cancelledAt),
          ),
        )
        .pipe(Effect.orDie)
    count += changed
  }
  return count
})

export const RENT_INCREASE_JOBS = [
  { name: "wf09-pre-anniversary", intervalMs: REVIEW.reviewTickMs, run: preAnniversarySweep() },
  { name: "wf09-uncontested-expiry", intervalMs: REVIEW.tickMs, run: uncontestedExpirySweep() },
  {
    name: "wf09-mandate-changes",
    intervalMs: REVIEW.tickMs,
    run: processMandates().pipe(Effect.provide(FetchHttpClient.layer)),
  },
  { name: "wf09-apply-and-notify", intervalMs: REVIEW.tickMs, run: processRequests() },
] as const
