import { Effect } from "effect"
import type { Recipient, ReviewEvent } from "@proply/contracts/rent-increases"
import {
  and,
  Database,
  eq,
  isNull,
  ne,
  lt,
  sql,
  outboundMessages,
  rentIncreaseRequests as requests,
  tasks,
} from "@proply/db"

import { addLondonDays, londonDate } from "../appraisal/domain/dates"
import { publicLinks, queueMessages } from "../appraisal/services/messages"
import { OutboundMessaging } from "../integrations"
import { reviewTask } from "./tasks"
import { enqueueMandate, firstCollection, paymentAccount } from "./collections"
import { REVIEW } from "./config"
import { addWorkingDays, later, workingDay } from "./dates"
import { money, saveDocument } from "./documents"
import { issueLink, revokeLinks } from "./links"
import { record, type ReviewCase } from "./store"

export const notify = Effect.fn("RentIncrease.notify")(function* (
  review: ReviewCase,
  recipients: readonly Recipient[],
  subject: string,
  body: string,
  withLink = false,
) {
  const messaging = yield* OutboundMessaging
  const urls = yield* publicLinks
  let manual = false
  for (const recipient of recipients) {
    if (recipient.doNotEmail || !recipient.email || messaging.mode !== "smtp") {
      manual = true
      continue
    }
    const url = withLink
      ? urls.residentUrl + "/rent-increases/" + (yield* issueLink(review, recipient.id, null)).token
      : null
    yield* queueMessages([{ email: recipient.email, phone: null }], ["email"], {
      organisationId: review.source.organisationId,
      template: "rent_review",
      subject,
      body: body + (url ? "\n\n" + url : ""),
      relatedEntity: "rent_increase",
      relatedId: review.id,
    })
  }
  if (manual) yield* reviewTask(review, "Arrange delivery of " + subject.toLowerCase(), true)
})

export const paymentDates = (
  method: ReviewCase["source"]["paymentMethod"],
  due: string,
  today: string,
) => {
  if (method === "direct_debit") {
    const first = workingDay(due) ? due : addWorkingDays(due, 1)
    const lead = addWorkingDays(first, -REVIEW.debitLead)
    return [{ on: later(today, lead), collection: firstCollection(due, today) }]
  }
  if (method === "standing_order") {
    const dates = new Set(
      REVIEW.standingOrderDays.map((offset) => later(today, addLondonDays(due, -offset))),
    )
    return [...dates].map((on) => ({ on, collection: due }))
  }
  return []
}

const enqueue = Effect.fn("RentIncrease.enqueue")(function* (
  review: ReviewCase,
  kind: string,
  due: string,
  collection: string | null = null,
) {
  const db = yield* Database
  const id = [review.id, review.version, kind, due].join(":")
  yield* db
    .insert(requests)
    .values({ id, kind, caseId: review.id, version: review.version, due, payload: { collection } })
    .onConflictDoNothing()
    .pipe(Effect.orDie)
})
export const cancelRequests = Effect.fn("RentIncrease.cancelRequests")(function* (
  review: ReviewCase,
) {
  const db = yield* Database
  yield* db
    .update(requests)
    .set({ cancelledAt: review.updatedAt })
    .where(
      and(
        eq(requests.caseId, review.id),
        lt(requests.version, review.version),
        ne(requests.kind, "dd_cancel"),
        isNull(requests.cancelledAt),
        isNull(requests.acknowledgedAt),
      ),
    )
    .pipe(Effect.orDie)
  yield* db
    .update(outboundMessages)
    .set({ status: "cancelled", body: "Private link removed" })
    .where(
      and(
        eq(outboundMessages.relatedEntity, "rent_increase"),
        eq(outboundMessages.relatedId, review.id),
        eq(outboundMessages.status, "queued"),
      ),
    )
    .pipe(Effect.orDie)
})

export const updateReminders = Effect.fn("RentIncrease.updateReminders")(function* (
  review: ReviewCase,
  events: ReviewEvent[],
) {
  const { source: t, state: s } = review
  const db = yield* Database
  const p = s.proposal
  const today = londonDate(review.updatedAt)
  const all = [...t.owners, ...t.tenants]
  const end = events.some((event) =>
    ["invalidated", "remediated", "withdrawn", "landlord_declined"].includes(event),
  )
  const replaces = events.some((event) =>
    [
      "reopened",
      "revision_requested",
      "tribunal_referred",
      "negotiated_lower",
      "tribunal_determined",
      "tribunal_withdrawn",
    ].includes(event),
  )
  if (end || replaces || events.includes("notice_ready")) yield* cancelRequests(review)
  if (events.some((event) => !["owner_approved", "tenant_accepted", "signed"].includes(event))) {
    yield* db
      .update(tasks)
      .set({ status: "cancelled" })
      .where(
        and(
          eq(tasks.organisationId, t.organisationId),
          eq(tasks.kind, "rent_review"),
          eq(tasks.status, "open"),
          sql`starts_with(${tasks.dedupeKey}, ${"rent:" + review.id + ":"})`,
          sql`not starts_with(${tasks.dedupeKey}, ${"rent:" + review.id + ":" + review.version + ":"})`,
        ),
      )
      .pipe(Effect.orDie)
  }
  if (
    events.includes("reopened") ||
    events.includes("revision_requested") ||
    events.includes("landlord_declined")
  )
    yield* revokeLinks(review.id, review.updatedAt)
  if (end || events.includes("tribunal_referred")) yield* enqueueMandate(review, "cancel")
  if (events.includes("applied")) {
    yield* enqueueMandate(review, "activate")
    if (
      t.serviceLevel !== "let_only" &&
      t.paymentMethod === "standing_order" &&
      s.outcome &&
      s.outcome.rentPence > t.rentPence
    )
      yield* enqueue(review, "standing_order", s.outcome.effectiveDate)
  }
  if (events.includes("review_due")) {
    if (t.serviceLevel === "fully_managed") yield* reviewTask(review, "Review comparable rents")
    else
      yield* notify(
        review,
        t.owners,
        "Rent review due",
        t.serviceLevel === "let_only"
          ? "Contact the agency to instruct a one-off review."
          : "Please send your written rent instructions.",
      )
  }
  if (events.includes("revision_requested") && p) {
    const max = p.comparables.reduce((v, c) => (c.rentPence > v ? c.rentPence : v), 0n)
    const high =
      max > 0n &&
      p.proposedRentPence * REVIEW.bps > max * (REVIEW.bps + REVIEW.comparableWarningBps)
    yield* reviewTask(
      review,
      high ? "Check revised rent above comparable range" : "Review landlord changes",
      high,
    )
  }
  if (events.includes("approval_requested")) {
    yield* notify(
      review,
      t.owners,
      "Rent review approval",
      "Review the proposed rent and respond using your private link.",
      true,
    )
    for (const offset of REVIEW.reminderDays)
      yield* enqueue(review, "owner", addLondonDays(today, offset))
  }
  if (events.includes("notice_ready"))
    yield* reviewTask(review, "Check, sign and serve Form 4A", true)
  if (events.includes("notice_served") && p) {
    yield* notify(
      review,
      t.tenants,
      "Your rent review",
      "Your agency recorded delivery of Form 4A. Review your copy and response options.",
      true,
    )
    for (const offset of REVIEW.followUpDays)
      yield* enqueue(review, "tenant", addLondonDays(p.effectiveDate, -offset))
  }
  if (events.includes("tribunal_referred")) {
    yield* notify(
      review,
      all,
      "Rent increase on hold",
      "Continue paying " + money(t.rentPence) + ". Cancel any planned change to your payments.",
    )
    yield* reviewTask(review, "Check hearing deadline and file tribunal evidence", true)
  }
  if (events.includes("scheduled") && s.outcome) {
    yield* notify(
      review,
      all,
      "Rent confirmed",
      "The rent is " + money(s.outcome.rentPence) + " from " + s.outcome.effectiveDate + ".",
      true,
    )
  }
  if (
    p &&
    t.serviceLevel !== "let_only" &&
    (events.includes("notice_served") || (events.includes("scheduled") && replaces))
  ) {
    const due = s.outcome?.effectiveDate ?? p.effectiveDate
    yield* enqueueMandate(review, "prepare")
    for (const date of paymentDates(t.paymentMethod, due, today))
      yield* enqueue(review, "payment", date.on, date.collection)
  }
  if (end && s.service) {
    yield* notify(
      review,
      all,
      "Rent change cancelled",
      "The increase no longer applies. Keep paying " +
        money(t.rentPence) +
        " and cancel any scheduled change.",
    )
    if (s.referral) yield* reviewTask(review, "Confirm tribunal closure", true)
  }
  if (events.includes("remediated"))
    yield* reviewTask(review, "Review tenant redress and reconcile credits", true)
})

export const runReminder = Effect.fn("RentIncrease.reminder")(function* (
  review: ReviewCase,
  kind: string,
) {
  const { source: t, state: s } = review
  const today = londonDate(review.updatedAt)
  if (kind === "owner" && s.status === "AwaitingLandlordApproval") {
    yield* notify(
      review,
      t.owners.filter((c) => !s.approvedBy.includes(c.id)),
      "Rent review reminder",
      "Please review the proposed rent.",
      true,
    )
  } else if (
    kind === "tenant" &&
    s.status === "NoticeServed" &&
    s.proposal &&
    today < s.proposal.effectiveDate
  ) {
    yield* notify(
      review,
      t.tenants.filter((c) => !s.acceptances.includes(c.id)),
      "Rent review reminder",
      "Your notice and response options are available.",
      true,
    )
  } else if (
    kind === "payment" &&
    s.proposal &&
    (s.status === "NoticeServed" || s.status === "ScheduledForEffectiveDate")
  ) {
    const due = s.outcome?.effectiveDate ?? s.proposal.effectiveDate
    const amount = s.outcome?.rentPence ?? s.proposal.proposedRentPence
    const dd = t.paymentMethod === "direct_debit"
    const collection = paymentDates(t.paymentMethod, due, today)[0]?.collection ?? due
    const subject = dd ? "Direct Debit payment update" : "Standing order reminder"
    const account = dd ? null : yield* paymentAccount(t)
    const body = [
      subject,
      "Rent from " + due + ": " + money(amount),
      "Payment reference: " + t.paymentReference,
      dd ? "Earliest collection: " + collection : "Update your standing order with your bank.",
      "If you have challenged the notice, contact your agency and keep paying the current amount.",
    ]
    const routing = account
      ? [
          "Payee: " + account.payee,
          "Sort code: " + account.sortCode,
          "Account: " + account.accountNumber,
        ]
      : []
    yield* saveDocument(review, "payment_notice", [...body, ...routing])
    if (!account && !dd)
      yield* reviewTask(review, "Confirm standing order details with the tenant", true)
    yield* notify(
      review,
      t.tenants,
      subject,
      body.join("\n") + "\nReview the payment notice in your private link.",
      true,
    )
    if (dd)
      yield* reviewTask(
        review,
        "Verify advance notice delivery before changing collection on " + collection,
        true,
      )
    yield* record(review, "payment_notice", null, null, collection)
    return
  } else return
  yield* record(review, "follow_up", null, null, kind)
})
