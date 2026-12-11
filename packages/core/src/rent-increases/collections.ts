import { Effect, Option, Redacted, Schema } from "effect"
import { FetchHttpClient, HttpClient, HttpClientRequest } from "effect/http"
import {
  CollectionEndpoint,
  MandateCommand,
  MandateReceipt,
  RentAccounts,
  type RentReviewSource,
} from "@proply/contracts/rent-increases"
import {
  and,
  asc,
  Database,
  eq,
  inArray,
  isNull,
  lte,
  or,
  sql,
  rentIncreaseRequests as requests,
} from "@proply/db"
import { londonDate } from "../appraisal/domain/dates"
import { optionalSecret, optionalText } from "../integrations/env"
import { now } from "../platform"
import { REVIEW } from "./config"
import { addWorkingDays, covered, later, workingDay } from "./dates"
import { billingError } from "./errors"
import { atomic, encode, readCase, record, stored, type ReviewCase } from "./store"
import { reviewTask } from "./tasks"

export const paymentAccount = Effect.fn("RentIncrease.paymentAccount")(function* (
  source: RentReviewSource,
) {
  const input = yield* optionalSecret("RENT_REVIEW_CLIENT_ACCOUNTS")
  if (Option.isNone(input)) return null
  const decoded = Schema.decodeUnknownOption(RentAccounts)(Redacted.value(input.value))
  if (Option.isNone(decoded)) return null
  const accounts = decoded.value.filter(
    (a) => a.organisationId === source.organisationId && a.branchId === source.branchId,
  )
  return accounts.length === 1 ? (accounts[0] ?? null) : null
})

const provider = Effect.fn("RentIncrease.provider")(function* (organisationId: string) {
  const org = yield* optionalText("RENT_REVIEW_MANDATE_ORG")
  const url = yield* optionalText("RENT_REVIEW_MANDATE_URL")
  const secret = yield* optionalSecret("RENT_REVIEW_MANDATE_SECRET")
  if (
    Option.isNone(org) ||
    org.value !== organisationId ||
    Option.isNone(url) ||
    !Schema.is(CollectionEndpoint)(url.value) ||
    Option.isNone(secret)
  )
    return null
  return { url: url.value, secret: secret.value }
})

export const firstCollection = (due: string, today: string) => {
  const first = workingDay(due) ? due : addWorkingDays(due, 1)
  return later(first, addWorkingDays(today, REVIEW.debitLead))
}

const statuses = { prepare: "prepared", activate: "active", cancel: "cancelled" } as const
export const acceptedReceipt = (command: MandateCommand, ack: MandateReceipt) => {
  if (
    ack.requestId !== command.requestId ||
    ack.action !== command.action ||
    ack.status !== statuses[command.action] ||
    ack.caseId !== command.caseId ||
    ack.version !== command.version ||
    ack.tenancyId !== command.tenancyId ||
    ack.organisationId !== command.organisationId ||
    ack.branchId !== command.branchId ||
    ack.amountPence !== command.amountPence ||
    ack.frequency !== command.frequency ||
    ack.effectiveDate !== command.effectiveDate
  )
    return false
  if (command.action === "cancel") return !ack.collectionDate
  return !!(
    ack.noticeReference &&
    ack.collectionDate &&
    command.earliestCollection &&
    covered(ack.collectionDate) &&
    workingDay(ack.collectionDate) &&
    ack.collectionDate >= command.earliestCollection
  )
}

export const enqueueMandate = Effect.fn("RentIncrease.queueMandate")(function* (
  review: ReviewCase,
  action: MandateCommand["action"],
) {
  const { source: t, state: s } = review
  if (
    t.paymentMethod !== "direct_debit" ||
    t.serviceLevel === "let_only" ||
    !s.service ||
    !s.proposal
  )
    return
  const db = yield* Database
  const active = yield* provider(t.organisationId)
  const previous = yield* db.query.rentIncreaseRequests
    .findFirst({ where: { caseId: review.id, kind: "dd_prepare" }, orderBy: { version: "desc" } })
    .pipe(Effect.orDie)
  if (
    (!active && (!previous || action !== "cancel")) ||
    (action === "activate" && (!previous || previous.cancelledAt))
  ) {
    yield* reviewTask(
      review,
      "Check Direct Debit with accounts and " +
        (action === "cancel" ? "cancel the change" : "confirm collection instructions"),
      true,
    )
    return
  }
  const day = londonDate(review.updatedAt)
  const effectiveDate = s.outcome?.effectiveDate ?? s.proposal.effectiveDate
  const amountPence =
    action === "cancel" ? t.rentPence : (s.outcome?.rentPence ?? s.proposal.proposedRentPence)
  const requestId = [review.id, review.version, "dd", action].join(":")
  const preparation =
    previous && action === "activate" ? yield* stored(MandateCommand, previous.payload) : null
  if (
    preparation &&
    (preparation.effectiveDate !== effectiveDate || preparation.amountPence !== amountPence)
  )
    return yield* billingError()
  const command: MandateCommand = {
    action,
    caseId: review.id,
    version: review.version,
    requestId,
    organisationId: t.organisationId,
    branchId: t.branchId,
    tenancyId: t.tenancyId,
    currencyCode: "GBP",
    frequency: t.frequency,
    effectiveDate,
    amountPence,
    preparationId: preparation?.requestId ?? null,
    earliestCollection:
      action === "cancel"
        ? null
        : (preparation?.earliestCollection ?? firstCollection(effectiveDate, day)),
  }
  yield* db
    .insert(requests)
    .values({
      id: requestId,
      caseId: review.id,
      version: review.version,
      kind: "dd_" + action,
      due: day,
      payload: yield* encode(MandateCommand, command),
    })
    .onConflictDoNothing()
    .pipe(Effect.orDie)
})

export const sendMandate = Effect.fn("RentIncrease.sendMandate")(function* (
  command: MandateCommand,
) {
  const target = yield* provider(command.organisationId)
  if (!target) return yield* billingError()
  const body = yield* encode(MandateCommand, command)
  const request = HttpClientRequest.post(target.url).pipe(
    HttpClientRequest.bearerToken(target.secret),
    HttpClientRequest.setHeader("Idempotency-Key", command.requestId),
    HttpClientRequest.bodyJsonUnsafe(body),
  )
  const raw = yield* HttpClient.execute(request).pipe(
    Effect.flatMap((response) =>
      response.status === 200
        ? response.json.pipe(Effect.mapError(billingError))
        : Effect.fail(billingError()),
    ),
    Effect.provideService(FetchHttpClient.RequestInit, { redirect: "error" }),
    Effect.timeout(REVIEW.providerTimeoutMs),
    Effect.mapError(billingError),
  )
  const receipt = yield* Schema.decodeUnknownEffect(MandateReceipt)(raw).pipe(
    Effect.mapError(billingError),
  )
  if (!acceptedReceipt(command, receipt)) return yield* billingError()
  return receipt
})

const processMandate = Effect.fn("RentIncrease.processMandate")(function* (
  row: typeof requests.$inferSelect,
) {
  const db = yield* Database
  const command = yield* stored(MandateCommand, row.payload)
  const review = yield* readCase(row.caseId, null)
  if (
    command.caseId !== review.id ||
    command.requestId !== row.id ||
    command.version !== row.version ||
    command.organisationId !== review.source.organisationId ||
    command.branchId !== review.source.branchId ||
    command.tenancyId !== review.source.tenancyId ||
    row.kind !== "dd_" + command.action
  )
    return yield* billingError()
  if (command.action === "activate") {
    const prepared = yield* db.query.rentIncreaseRequests
      .findFirst({
        where: { id: command.preparationId ?? "", caseId: row.caseId, kind: "dd_prepare" },
      })
      .pipe(Effect.orDie)
    if (
      !prepared?.acknowledgedAt ||
      prepared.cancelledAt ||
      review.state.status !== "EffectiveAndApplied"
    )
      return yield* billingError()
  }
  const fresh = yield* db.query.rentIncreaseRequests
    .findFirst({ where: { id: row.id } })
    .pipe(Effect.orDie)
  if (!fresh || fresh.acknowledgedAt || fresh.cancelledAt) return 0
  const receipt = yield* sendMandate(command)
  return yield* atomic(
    Effect.gen(function* () {
      const locked = yield* readCase(row.caseId, null, true)
      const at = yield* now
      const updated = yield* db
        .update(requests)
        .set({
          acknowledgedAt: at,
          payload: {
            ...(yield* encode(MandateCommand, command)),
            receipt: yield* encode(MandateReceipt, receipt),
          },
        })
        .where(
          and(
            eq(requests.id, row.id),
            isNull(requests.acknowledgedAt),
            isNull(requests.cancelledAt),
          ),
        )
        .returning({ id: requests.id })
        .pipe(Effect.orDie)
      if (!updated.length) return 0
      yield* record(
        { ...locked, updatedAt: at },
        receipt.status === "active"
          ? "mandate_active"
          : receipt.status === "prepared"
            ? "mandate_prepared"
            : "mandate_cancelled",
        null,
        null,
        receipt.receiptId,
      )
      return 1
    }),
  )
})

export const processMandates = Effect.fn("RentIncrease.mandates")(function* () {
  const db = yield* Database
  const at = yield* now
  const rows = yield* db
    .select()
    .from(requests)
    .where(
      and(
        inArray(requests.kind, ["dd_prepare", "dd_activate", "dd_cancel"]),
        isNull(requests.cancelledAt),
        isNull(requests.acknowledgedAt),
        or(isNull(requests.retryAt), lte(requests.retryAt, at)),
        lte(requests.due, londonDate(at)),
      ),
    )
    .orderBy(asc(requests.attempts), asc(requests.due), asc(requests.version))
    .limit(REVIEW.batchSize)
    .pipe(Effect.orDie)
  let count = 0
  for (const row of rows) {
    count += yield* processMandate(row).pipe(
      Effect.catch(() =>
        atomic(
          Effect.gen(function* () {
            const review = yield* readCase(row.caseId, null, true)
            const retryAt = new Date(at.getTime() + REVIEW.providerRetryMs)
            const updated = yield* db
              .update(requests)
              .set({ attempts: sql`${requests.attempts}+1`, retryAt })
              .where(
                and(
                  eq(requests.id, row.id),
                  isNull(requests.acknowledgedAt),
                  isNull(requests.cancelledAt),
                ),
              )
              .returning({ id: requests.id })
              .pipe(Effect.orDie)
            if (updated.length)
              yield* reviewTask(
                { ...review, updatedAt: at },
                "Direct Debit change unconfirmed. Check with accounts",
                true,
              )
            return 0
          }),
        ),
      ),
    )
  }
  return count
})
