import { ProviderUnavailable } from "@proply/contracts/appraisal"
import { Context, Effect, Layer } from "effect"

import { createTransport } from "nodemailer"
import { Option, Redacted } from "effect"
import { choice, optionalText, optionalSecret } from "../env"
import type { IntegrationFailure } from "../errors"

export const MESSAGING_MODES = ["disabled", "log", "smtp"] as const
export type MessagingMode = (typeof MESSAGING_MODES)[number]

export interface OutboundEmail {
  readonly to: string
  readonly subject: string
  readonly text: string
  readonly html: string | null
  readonly fromName: string | null
  readonly replyTo: string | null
  readonly pdf?: { readonly name: string; readonly base64: string; readonly deliveryId: string }
}

export interface OutboundSms {
  readonly to: string
  readonly body: string
}

export interface MessageReceipt {
  readonly provider: string
  readonly messageId: string | null
}

export type MessagingError = IntegrationFailure | ProviderUnavailable

const PROVIDER = "messaging"

const unavailable = (channel: "email" | "sms") =>
  Effect.fail(
    new ProviderUnavailable({ provider: `${PROVIDER}:${channel}`, reason: "not_configured" }),
  )

const maskAddress = (address: string): string => {
  const [local, domain] = address.split("@")
  if (domain !== undefined && local !== undefined) return `${local.slice(0, 1)}***@${domain}`
  return address.length > 4 ? `***${address.slice(-4)}` : "***"
}

export class OutboundMessaging extends Context.Service<
  OutboundMessaging,
  {
    readonly mode: MessagingMode
    readonly isEmailEnabled: boolean
    readonly isSmsEnabled: boolean
    readonly sendEmail: (message: OutboundEmail) => Effect.Effect<MessageReceipt, MessagingError>
    readonly sendSms: (message: OutboundSms) => Effect.Effect<MessageReceipt, MessagingError>
  }
>()("@proply/core/integrations/OutboundMessaging") {
  static readonly disabled: OutboundMessaging["Service"] = {
    mode: "disabled",
    isEmailEnabled: false,
    isSmsEnabled: false,
    sendEmail: () => unavailable("email"),
    sendSms: () => unavailable("sms"),
  }

  static readonly logging: OutboundMessaging["Service"] = {
    mode: "log",
    isEmailEnabled: true,
    isSmsEnabled: true,
    sendEmail: (message) =>
      Effect.logInfo("Email not sent (MESSAGING_MODE=log)").pipe(
        Effect.annotateLogs({
          to: maskAddress(message.to),
          subject: message.subject,
          length: message.text.length,
        }),
        Effect.as({ provider: "log", messageId: null }),
      ),
    sendSms: (message) =>
      Effect.logInfo("SMS not sent (MESSAGING_MODE=log)").pipe(
        Effect.annotateLogs({ to: maskAddress(message.to), length: message.body.length }),
        Effect.as({ provider: "log", messageId: null }),
      ),
  }

  static readonly forMode = (mode: MessagingMode): OutboundMessaging["Service"] =>
    mode === "log" ? OutboundMessaging.logging : OutboundMessaging.disabled

  static readonly layer = Layer.effect(
    OutboundMessaging,
    Effect.gen(function* () {
      const mode = yield* choice("MESSAGING_MODE", MESSAGING_MODES, "disabled")
      if (mode !== "smtp") return OutboundMessaging.forMode(mode)
      const url = yield* optionalSecret("SMTP_URL")
      const from = yield* optionalText("SMTP_FROM")
      if (Option.isNone(url) || Option.isNone(from)) return OutboundMessaging.disabled
      const connection = Redacted.value(url.value)
      if (!URL.canParse(connection) || !["smtps:", "smtp:"].includes(new URL(connection).protocol))
        return OutboundMessaging.disabled
      const transport = createTransport(connection, {
        disableFileAccess: true,
        disableUrlAccess: true,
      })
      return OutboundMessaging.of({
        ...OutboundMessaging.disabled,
        mode,
        isEmailEnabled: true,
        sendEmail: (message) =>
          Effect.tryPromise({
            try: async () => {
              const sent = await transport.sendMail({
                from: from.value,
                to: message.to,
                subject: message.subject,
                text: message.text,
                replyTo: message.replyTo ?? undefined,
                ...(message.pdf
                  ? {
                      headers: { "X-Proply-Delivery": message.pdf.deliveryId },
                      attachments: [
                        {
                          filename: message.pdf.name,
                          content: Buffer.from(message.pdf.base64, "base64"),
                          contentType: "application/pdf",
                        },
                      ],
                    }
                  : {}),
              })
              if (sent.rejected.length || !sent.accepted.length)
                throw new Error("No recipient accepted")
              return { provider: "smtp", messageId: sent.messageId }
            },
            catch: () => new ProviderUnavailable({ provider: "smtp", reason: "failing" }),
          }),
      })
    }),
  )
}
