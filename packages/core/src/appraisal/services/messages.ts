import { Effect, Option, Result } from "effect"

import type { DeliveryChannel } from "@proply/contracts/appraisal"
import { and, Database, eq, lt, outboundMessages } from "@proply/db"

import { optionalText } from "../../integrations/env"
import { IntegrationFailure } from "../../integrations/errors"
import { type MessagingError, OutboundMessaging } from "../../integrations/messaging"
import { Ids } from "../../platform/ids"
import { now } from "../../platform/time"
import { JOBS, PUBLIC_LINKS } from "../config"

export interface PublicLinks {
  readonly residentUrl: string
  readonly apiUrl: string
}

const baseUrl = (name: string, fallback: string) =>
  Effect.map(optionalText(name), (value) =>
    Option.getOrElse(
      Option.filter(value, (text) => URL.canParse(text)),
      () => fallback,
    ).replace(/\/+$/, ""),
  )

export const publicLinks: Effect.Effect<PublicLinks> = Effect.all({
  residentUrl: baseUrl(PUBLIC_LINKS.residentUrlEnv, PUBLIC_LINKS.defaultResidentUrl),
  apiUrl: baseUrl(PUBLIC_LINKS.apiUrlEnv, PUBLIC_LINKS.defaultApiUrl),
})

export const proposalUrl = (links: PublicLinks, token: string) =>
  `${links.residentUrl}${PUBLIC_LINKS.proposalPath}/${token}`

export const packUrl = (links: PublicLinks, token: string) =>
  `${links.residentUrl}${PUBLIC_LINKS.packPath}/${token}`

export const verificationWebhookUrl = (links: PublicLinks, provider: string) =>
  `${links.apiUrl}${PUBLIC_LINKS.verificationWebhookPath}/${provider}`

export type MessageTemplate =
  | "maintenance_update"
  | "viewing_update"
  | "proposal_published"
  | "pack_reminder"
  | "verification_link"
  | "verification_reminder"
  | "instruction_declined"
  | "lettings"
  | "compliance"
  | "signing_invite"
  | "signed_copy"
  | "invoice_link"
  | "complaint_notice"
  | "accounts_notice"
  | "rent_review"
  | "decant_notice"

export interface MessageRecipient {
  readonly email: string | null
  readonly phone: string | null
}

export interface MessageContent {
  readonly organisationId: string
  readonly template: MessageTemplate
  readonly subject: string
  readonly body: string
  readonly relatedEntity: string
  readonly relatedId: string
}

export const queueMessages = Effect.fn("Messages.queue")(function* (
  recipients: ReadonlyArray<MessageRecipient>,
  channels: ReadonlyArray<DeliveryChannel>,
  content: MessageContent,
) {
  const messaging = yield* OutboundMessaging
  const db = yield* Database
  const ids = yield* Ids
  const wanted = new Set(channels)
  const rows: Array<typeof outboundMessages.$inferInsert> = []
  for (const recipient of recipients) {
    const targets: ReadonlyArray<readonly ["email" | "sms", string | null, boolean]> = [
      ["email", recipient.email, messaging.isEmailEnabled],
      ["sms", recipient.phone, messaging.isSmsEnabled],
    ]
    for (const [channel, address, enabled] of targets) {
      if (!wanted.has(channel) || !enabled || address === null || address.trim() === "") continue
      rows.push({
        id: yield* ids.make("message"),
        organisationId: content.organisationId,
        channel,
        toAddress: address.trim(),
        template: content.template,
        subject: channel === "email" ? content.subject : null,
        body: content.body,
        relatedEntity: content.relatedEntity,
        relatedId: content.relatedId,
      })
    }
  }
  if (rows.length > 0) yield* db.insert(outboundMessages).values(rows).pipe(Effect.orDie)
  return rows.length
})

const CLAIMED_STATUS = "sending"

const describeFailure = (error: MessagingError): string =>
  error instanceof IntegrationFailure ? error.message : `${error.provider} ${error.reason}`

export const dispatchQueuedMessages = Effect.fn("Messages.dispatch")(function* () {
  const db = yield* Database
  const messaging = yield* OutboundMessaging
  const started = yield* now
  yield* db
    .update(outboundMessages)
    .set({ status: "queued" })
    .where(
      and(
        eq(outboundMessages.status, CLAIMED_STATUS),
        lt(outboundMessages.createdAt, new Date(started.getTime() - JOBS.messageSendingStaleMs)),
      ),
    )
    .pipe(Effect.orDie)
  const queued = yield* db.query.outboundMessages
    .findMany({
      where: { status: "queued" },
      orderBy: { createdAt: "asc" },
      limit: JOBS.outboundBatchSize,
    })
    .pipe(Effect.orDie)
  let sent = 0
  for (const message of queued) {
    const claimed = yield* db
      .update(outboundMessages)
      .set({ status: CLAIMED_STATUS })
      .where(and(eq(outboundMessages.id, message.id), eq(outboundMessages.status, "queued")))
      .returning({ id: outboundMessages.id })
      .pipe(Effect.orDie)
    if (claimed.length === 0) continue
    const attempt =
      message.channel === "email"
        ? messaging.sendEmail({
            to: message.toAddress,
            subject: message.subject ?? "",
            text: message.body,
            html: null,
            fromName: null,
            replyTo: null,
          })
        : messaging.sendSms({ to: message.toAddress, body: message.body })
    const result = yield* Effect.result(attempt)
    const at = yield* now
    const changes = Result.isSuccess(result)
      ? { status: "sent", sentAt: at, lastError: null }
      : { status: "failed", lastError: describeFailure(result.failure) }
    yield* db
      .update(outboundMessages)
      .set(
        message.relatedEntity === "esign_signer" ||
          message.relatedEntity === "rent_increase" ||
          message.template === "invoice_link"
          ? { ...changes, body: "Private link removed" }
          : changes,
      )
      .where(eq(outboundMessages.id, message.id))
      .pipe(Effect.orDie)
    if (Result.isSuccess(result)) sent += 1
  }
  return sent
})
