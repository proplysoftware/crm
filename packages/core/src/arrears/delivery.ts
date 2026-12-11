import { randomUUID } from "node:crypto"
import { Effect, Option, Redacted, Result, Schema } from "effect"
import { GatewayReceipt, type Delivery, type Party } from "@proply/contracts/arrears"
import { and, arrearsDeliveries, Database, eq, inArray, lte, ne } from "@proply/db"
import { OutboundMessaging } from "../integrations/messaging"
import { optionalSecret, optionalText } from "../integrations/env"
import { now } from "../platform"
import { londonDate } from "../appraisal/domain/dates"
import { ARREARS_CONFIG as C } from "./arrears-config"
import { sendWindow } from "./calendar"
import { activePlan, beneficiaries, blockers, overdue, principal, tenants } from "./rules"
import { blocked, digest, event, lockCase, task, transaction } from "./store"
import { readPosition, type Review } from "./position"

type Row = typeof arrearsDeliveries.$inferSelect
type Purpose =
  | "reminder"
  | "stage"
  | "plan"
  | "breach"
  | "progress"
  | "receipt"
  | "clear"
  | "retract"
const smsConfig = Effect.gen(function* () {
  const [url, secret] = yield* Effect.all([
    optionalText("ARREARS_SMS_URL"),
    optionalSecret("ARREARS_SMS_TOKEN"),
  ])
  if (
    Option.isNone(url) ||
    Option.isNone(secret) ||
    !URL.canParse(url.value) ||
    new URL(url.value).protocol !== "https:"
  )
    return null
  return { url: url.value, secret: secret.value }
})
const sendSms = Effect.fn("Arrears.sendSms")(function* (row: Row) {
  const config = yield* smsConfig
  if (!config) return yield* blocked("SMS disabled.")
  const response = yield* Effect.tryPromise({
    try: async (signal) => {
      const result = await fetch(config.url, {
        method: "POST",
        signal,
        redirect: "error",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + Redacted.value(config.secret),
          "Idempotency-Key": row.id,
        },
        body: JSON.stringify({ to: row.destination, body: row.body }),
      })
      if (!result.ok) return null
      const data: unknown = await result.json()
      return data
    },
    catch: () => blocked("SMS gateway unavailable."),
  })
  return yield* Schema.decodeUnknownEffect(GatewayReceipt)(response)
})
export const money = (p: bigint) =>
  "£" + (p / 100n).toLocaleString("en-GB") + "." + (p % 100n).toString().padStart(2, "0")
const messageSubject = (purpose: Purpose, stage: number, role: Party["role"]) => {
  switch (purpose) {
    case "reminder":
      return "Upcoming rent payment"
    case "receipt":
      return "Part payment received"
    case "clear":
      return "Overdue rent cleared"
    case "retract":
      return "Correction to our rent reminder"
    case "progress":
      return "Repayment instalment received"
    case "plan":
      return "Agreed rent repayment plan"
    case "breach":
      return "Missed repayment plan instalment"
    case "stage":
      if (role === "landlord")
        return stage >= 4 ? "Instructions needed on overdue rent" : "Rent arrears update"
      if (role === "guarantor")
        return stage === 2 ? "Guarantor early warning" : "Guarantor rent demand"
      return (
        (
          [
            "Rent account",
            "Rent reminder",
            "Formal rent arrears notice",
            "Overdue rent demand",
            "Final demand before review",
            "Legal review",
          ] as const
        )[stage] ?? "Rent account"
      )
  }
}
const stamp = (review: Review, person: Party, purpose: string) => {
  const {
    position: p,
    account: { state: s, policy },
    today,
  } = review
  return digest([
    s.cycleId,
    s.stage,
    s.plans.at(-1)?.id,
    s.plans.at(-1)?.status,
    person.id,
    person.name,
    person.role,
    purpose === "stage" || purpose === "breach"
      ? tenants(p, today)
          .toSorted((a, b) => a.id.localeCompare(b.id))
          .map((t) => [t.id, t.name])
      : null,
    p.reference,
    p.paymentReference,
    p.address,
    policy.bankInstructions,
    policy.guarantees,
    purpose,
    overdue(p, today).map((x) => [x.id, x.balancePence]),
    purpose === "reminder"
      ? p.demands.find((d) => d.dueDate === s.lastReminded)?.balancePence
      : null,
  ])
}
const compose = (review: Review, person: Party, purpose: Purpose) => {
  const {
    today,
    position: p,
    account: { policy, state: s },
  } = review
  const due = overdue(p, today)
  const subject = messageSubject(purpose, s.stage, person.role)
  const amount = principal(due)
  const cap = policy.guarantees.find((g) => g.partyId === person.id)?.limitPence
  const guarantor = person.role === "guarantor"
  const landlord = person.role === "landlord"
  const limited = guarantor && cap != null
  const wording = () => {
    if (purpose === "retract")
      return "We received your payment on time. We are sorry. Please disregard our earlier reminder."
    if (purpose === "clear") return "Thank you. There is no overdue rent on this account."
    if (purpose === "reminder") {
      const next = p.demands.find((d) => d.dueDate === s.lastReminded)
      return "Rent of " + money(next?.balancePence ?? 0n) + " is due on " + s.lastReminded + "."
    }
    const text = [
      subject + ".",
      limited
        ? "Please contact the branch to review your guarantee."
        : "Rent outstanding: " + money(amount) + ".",
    ]
    if (!limited)
      for (const d of due)
        text.push(d.dueDate + "  " + d.invoiceNumber + "  " + money(d.balancePence))
    if (purpose === "plan" && !limited)
      for (const item of activePlan(s)?.instalments ?? [])
        text.push(
          item.dueDate +
            "  Rent " +
            money(item.ongoingRentPence) +
            "  Repayment " +
            money(item.arrearsPence),
        )
    if (landlord && s.stage >= 4)
      text.push("Please give written instructions before any legal referral.")
    if (guarantor && s.stage === 2)
      text.push("This is an early warning. No payment is requested at this stage.")
    if (!landlord && !guarantor && ["stage", "breach"].includes(purpose))
      text.push(
        "Please pay the overdue rent or contact us to discuss support or a repayment plan. If you have paid, please give us your payment date and reference.",
      )
    if (!landlord && !guarantor && s.stage === 4 && purpose === "stage")
      text.push("The landlord can seek legal advice about possession proceedings.")
    return text.join("\n")
  }
  const body = ["Dear " + person.name + ",", p.reference + "  " + p.address]
  const liable = tenants(p, today)
  if (!landlord && !guarantor && liable.length > 1 && ["stage", "breach"].includes(purpose))
    body.push("Joint tenants: " + liable.map((x) => x.name).join(", "))
  body.push(wording())
  if (!guarantor && !landlord && ["stage", "reminder", "plan", "breach"].includes(purpose))
    body.push(
      policy.bankInstructions ?? "Use your agreed rent payment details.",
      "Payment reference: " + p.paymentReference,
    )
  return { subject, body: body.join("\n\n") }
}
export const cancelPending = (id: string) =>
  Effect.flatMap(Database, (db) =>
    db
      .update(arrearsDeliveries)
      .set({ status: "cancelled" })
      .where(and(eq(arrearsDeliveries.caseId, id), eq(arrearsDeliveries.status, "pending")))
      .pipe(Effect.orDie),
  )
const eligible = (review: Review, row: Row) => {
  const {
    account: { state: s, policy },
    today,
    position: p,
    at,
  } = review
  const person = p.parties.find((x) => x.id === row.partyId)
  if (!person || person.movedOutDate || stamp(review, person, row.purpose) !== row.fingerprint)
    return false
  if (
    row.channel === "email" &&
    (policy.blockedEmails.includes(person.id) || person.email !== row.destination)
  )
    return false
  if (row.channel === "sms" && person.phone !== row.destination) return false
  if (
    !["landlord", "guarantor"].includes(person.role) &&
    !tenants(p, today).some((t) => t.id === person.id)
  )
    return false
  if (blockers(p, s, today, at, policy.region).length > 0) return false
  if (row.purpose === "reminder" && (!s.lastReminded || s.lastReminded <= today)) return false
  if (
    ["stage", "breach"].includes(row.purpose) &&
    (activePlan(s) ||
      !overdue(p, today).length ||
      s.notice ||
      review.life?.notice?.kind === "section_8")
  )
    return false
  return true
}
const allowed = (review: Review, row: Row) =>
  sendWindow(review.at) &&
  (review.gate === "verified" ||
    (["clear", "retract", "receipt", "progress", "plan"].includes(row.purpose) &&
      review.gate !== "non_working_day"))
export const printableLetter = Effect.fn("Arrears.printableLetter")(function* (
  review: Review,
  id: string,
) {
  const db = yield* Database
  const row = yield* db.query.arrearsDeliveries
    .findFirst({ where: { caseId: review.account.id, id, status: "pending", channel: "post" } })
    .pipe(Effect.orDie)
  if (!row || !eligible(review, row) || !allowed(review, row))
    return yield* blocked("This letter is no longer ready for posting.")
  return row
})
const stakeholder = Effect.fn("Arrears.stakeholder")(function* (review: Review, row: Row) {
  if (!["stage", "breach"].includes(row.purpose)) return
  const role = review.position.parties.find((p) => p.id === row.partyId)?.role
  const a = review.account
  if (role === "landlord") yield* event(a, a.id, null, "arrears.landlord.briefed", row.id)
  if (role === "guarantor")
    yield* event(
      a,
      a.id,
      null,
      a.state.stage === 2 ? "arrears.guarantor.warned" : "arrears.guarantor.demanded",
      row.id,
    )
})
export const confirmPost = Effect.fn("Arrears.confirmPost")(function* (
  review: Review,
  id: string,
  evidence: string,
  userId: string,
) {
  const db = yield* Database
  const posted = yield* printableLetter(review, id)
  yield* db
    .update(arrearsDeliveries)
    .set({ status: "posted", receipt: evidence, deliveredAt: review.at })
    .where(eq(arrearsDeliveries.id, id))
    .pipe(Effect.orDie)
  yield* event(review.account, review.account.id, userId, "arrears.letter.posted", evidence)
  yield* stakeholder(review, posted)
})
const hasMobile = (person: Party) => !!person.phone && /^\+?[\d ]{7,18}$/.test(person.phone)
const canEmail = (review: Review, person: Party) =>
  !!person.email &&
  /^[^\s@,;<>]+@[^\s@,;<>]+$/.test(person.email) &&
  !review.account.policy.blockedEmails.includes(person.id)
const requiresPost = (review: Review, person: Party, stage: boolean) =>
  !canEmail(review, person) || !hasMobile(person) || (stage && review.account.state.stage === 4)
const countsForStage = (review: Review, person: Party, row: Row) =>
  row.channel === "post" || (row.channel === "email" && !requiresPost(review, person, true))
export const lastStageDelivery = Effect.fn("Arrears.lastDelivery")(function* (review: Review) {
  const { account, position: p, today } = review
  const db = yield* Database
  const rows = yield* db.query.arrearsDeliveries
    .findMany({
      where: {
        caseId: account.id,
        purpose: { in: ["stage", "breach"] },
        status: { in: ["posted", "sent"] },
      },
    })
    .pipe(Effect.orDie)
  let latest = ""
  for (const person of tenants(p, today)) {
    const row = rows
      .filter(
        (x) =>
          x.partyId === person.id &&
          countsForStage(review, person, x) &&
          x.dedupeKey.startsWith(account.state.cycleId + ":" + account.state.stage + ":") &&
          x.deliveredAt,
      )
      .toSorted((a, b) => (a.deliveredAt?.valueOf() ?? 0) - (b.deliveredAt?.valueOf() ?? 0))[0]
    if (!row?.deliveredAt) return null
    const sent = londonDate(row.deliveredAt)
    if (sent > latest) latest = sent
  }
  return latest || null
})
export const queue = Effect.fn("Arrears.queue")(function* (
  review: Review,
  purpose: Purpose,
  key: string,
) {
  const { account, position: p, today, at } = review
  const { state: s, policy } = account
  if (blockers(p, s, today, at, policy.region).length > 0) return
  const messaging = yield* OutboundMessaging
  const sms = yield* smsConfig
  const db = yield* Database
  const stage = purpose === "stage" || purpose === "breach"
  const prior = stage
    ? yield* db.query.arrearsDeliveries
        .findMany({
          where: {
            caseId: account.id,
            purpose: { in: ["stage", "breach"] },
          },
        })
        .pipe(Effect.orDie)
    : []
  const notices = prior.filter((x) => x.status !== "cancelled")
  const obsolete = notices
    .filter((x) => x.status === "pending" && !eligible(review, x))
    .map((x) => x.id)
  if (obsolete.length)
    yield* db
      .update(arrearsDeliveries)
      .set({ status: "cancelled" })
      .where(and(inArray(arrearsDeliveries.id, obsolete), eq(arrearsDeliveries.status, "pending")))
      .pipe(Effect.orDie)
  const people = beneficiaries(
    p,
    policy,
    today,
    (stage && s.stage >= 2) || purpose === "plan",
    stage
      ? s.stage >= 3 || purpose === "breach"
      : !["reminder", "receipt", "retract"].includes(purpose),
  )
  for (const person of people) {
    const history = notices.filter(
      (x) =>
        !obsolete.includes(x.id) &&
        x.partyId === person.id &&
        x.dedupeKey.startsWith(s.cycleId + ":" + s.stage + ":"),
    )
    if (history.some((x) => x.status !== "failed" && countsForStage(review, person, x))) continue
    const letter = compose(review, person, purpose)
    const channels: Delivery["channel"][] = []
    const email = messaging.mode === "smtp" && messaging.isEmailEnabled && canEmail(review, person)
    if (email && !history.length) channels.push("email")
    if (
      !history.length &&
      sms &&
      hasMobile(person) &&
      person.role !== "landlord" &&
      person.role !== "guarantor"
    )
      channels.push("sms")
    if (history.length || !email || requiresPost(review, person, stage)) channels.push("post")
    for (const channel of channels) {
      const dedupeKey = [
        s.cycleId,
        s.stage,
        purpose,
        key,
        prior.length - notices.length + obsolete.length,
        person.id,
        channel,
      ].join(":")
      const [created] = yield* db
        .insert(arrearsDeliveries)
        .values({
          id: randomUUID(),
          caseId: account.id,
          dedupeKey,
          partyId: person.id,
          ...letter,
          channel,
          day: today,
          purpose,
          body:
            channel === "sms"
              ? letter.subject + ". Please contact the branch about " + p.reference + "."
              : letter.body,
          destination: channel === "email" ? person.email : channel === "sms" ? person.phone : null,
          fingerprint: stamp(review, person, purpose),
          createdAt: at,
          nextAttemptAt: at,
        })
        .onConflictDoNothing()
        .returning()
        .pipe(Effect.orDie)
      if (!created) continue
      if (channel === "post")
        yield* task(
          account,
          dedupeKey,
          "Review and post " + letter.subject.toLowerCase() + " for " + p.reference,
          at,
        )
      yield* event(account, account.id, null, "arrears.delivery.queued", created.id)
    }
  }
})
const fallback = Effect.fn("Arrears.postFallback")(function* (delivery: Row, review: Review) {
  const db = yield* Database
  const at = review.at
  const dedupeKey = delivery.dedupeKey.slice(0, delivery.dedupeKey.lastIndexOf(":")) + ":post"
  const [letter] = yield* db
    .insert(arrearsDeliveries)
    .values({
      ...delivery,
      id: randomUUID(),
      channel: "post",
      destination: null,
      dedupeKey,
      createdAt: at,
      day: review.today,
      status: "pending",
      attempts: 0,
      nextAttemptAt: at,
    })
    .onConflictDoNothing()
    .returning()
    .pipe(Effect.orDie)
  if (letter)
    yield* event(review.account, review.account.id, null, "arrears.delivery.queued", letter.id)
})
const dispatchClaimed = Effect.fn("Arrears.dispatchClaimed")(function* (
  id: string,
  at: Date,
  interrupted: boolean,
) {
  const db = yield* Database
  const item = yield* db.query.arrearsDeliveries
    .findFirst({ where: { id, status: "sending" } })
    .pipe(Effect.orDie)
  if (!item || item.channel === "post") return 0
  const row = yield* db.query.arrearsCases
    .findFirst({ where: { id: item.caseId } })
    .pipe(Effect.orDie)
  if (!row) return 0
  const account = yield* lockCase(row.id, row)
  const delivery = yield* db.query.arrearsDeliveries
    .findFirst({ where: { id, status: "sending" } })
    .pipe(Effect.orDie)
  if (!delivery) return 0
  const review = yield* readPosition(account, at, true)
  const update = (patch: Partial<typeof arrearsDeliveries.$inferInsert>) =>
    db.update(arrearsDeliveries).set(patch).where(eq(arrearsDeliveries.id, id)).pipe(Effect.orDie)
  if (!eligible(review, delivery)) {
    yield* update({ status: "cancelled" })
    yield* event(account, account.id, null, "arrears.delivery.cancelled", id)
    return 0
  }
  if (!interrupted && !allowed(review, delivery)) {
    yield* update({ status: "pending", nextAttemptAt: new Date(at.valueOf() + C.retryMs) })
    return 0
  }
  const messaging = yield* OutboundMessaging
  const send = Effect.gen(function* () {
    if (interrupted) return yield* blocked("Delivery outcome is unknown. Verify with the provider.")
    if (delivery.channel === "sms") return yield* sendSms(delivery)
    if (messaging.mode !== "smtp" || !delivery.destination)
      return yield* blocked("No email provider.")
    return yield* messaging.sendEmail({
      to: delivery.destination,
      subject: delivery.subject,
      text: delivery.body,
      html: null,
      fromName: null,
      replyTo: null,
    })
  })
  const result = yield* Effect.result(send.pipe(Effect.timeout(C.gatewayTimeout)))
  if (Result.isFailure(result) || !result.success.messageId) {
    const attempts = delivery.attempts + 1
    const failed = delivery.channel === "email" || attempts >= C.maxAttempts
    yield* update({
      attempts,
      status: failed ? "failed" : "pending",
      nextAttemptAt: new Date(at.valueOf() + C.retryMs),
    })
    if (failed) {
      if (delivery.channel === "email") yield* fallback(delivery, review)
      yield* task(
        account,
        "delivery:" + id,
        "Verify provider outcome before posting for " + review.position.reference,
        at,
      )
      yield* event(account, account.id, null, "arrears.delivery.failed", id)
    }
    return 0
  }
  yield* update({ status: "sent", receipt: result.success.messageId, deliveredAt: at })
  yield* event(account, account.id, null, "arrears.delivery.sent", id)
  yield* stakeholder(review, delivery)
  return 1
})
export const dispatchOne = Effect.fn("Arrears.dispatchOne")(function* (id: string, when?: Date) {
  const at = when ?? (yield* now)
  const db = yield* Database
  const [row] = yield* db
    .update(arrearsDeliveries)
    .set({ status: "sending", nextAttemptAt: new Date(at.getTime() + C.retryMs) })
    .where(
      and(
        eq(arrearsDeliveries.id, id),
        eq(arrearsDeliveries.status, "pending"),
        ne(arrearsDeliveries.channel, "post"),
        lte(arrearsDeliveries.nextAttemptAt, at),
      ),
    )
    .returning()
    .pipe(Effect.orDie)
  if (row) return yield* transaction(dispatchClaimed(id, at, false))
  const [expired] = yield* db
    .update(arrearsDeliveries)
    .set({ nextAttemptAt: new Date(at.getTime() + C.retryMs) })
    .where(
      and(
        eq(arrearsDeliveries.id, id),
        eq(arrearsDeliveries.status, "sending"),
        lte(arrearsDeliveries.nextAttemptAt, at),
      ),
    )
    .returning()
    .pipe(Effect.orDie)
  if (!expired) return 0
  return yield* transaction(dispatchClaimed(id, at, expired.channel === "email"))
})
export const dispatchArrears = Effect.gen(function* () {
  const db = yield* Database
  const at = yield* now
  if (!sendWindow(at)) return 0
  const rows = yield* db
    .select({ id: arrearsDeliveries.id })
    .from(arrearsDeliveries)
    .where(
      and(
        inArray(arrearsDeliveries.status, ["pending", "sending"]),
        ne(arrearsDeliveries.channel, "post"),
        lte(arrearsDeliveries.nextAttemptAt, at),
      ),
    )
    .orderBy(arrearsDeliveries.nextAttemptAt)
    .limit(C.batchSize)
    .pipe(Effect.orDie)
  let count = 0
  for (const row of rows)
    count += yield* dispatchOne(row.id).pipe(
      Effect.catchCause(() =>
        Effect.logError("Arrears delivery requires review", row.id).pipe(Effect.as(0)),
      ),
    )
  return count
})
