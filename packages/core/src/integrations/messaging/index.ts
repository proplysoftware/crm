import { ProviderUnavailable } from "@proply/contracts/appraisal"
import { Context, Effect, Layer } from "effect"

import { choice } from "../env"
import type { IntegrationFailure } from "../errors"

export const MESSAGING_MODES = ["disabled", "log"] as const
export type MessagingMode = (typeof MESSAGING_MODES)[number]

export interface OutboundEmail {
  readonly to: string
  readonly subject: string
  readonly text: string
  readonly html: string | null
  readonly fromName: string | null
  readonly replyTo: string | null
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
    Effect.map(choice("MESSAGING_MODE", MESSAGING_MODES, "disabled"), OutboundMessaging.forMode),
  )
}
