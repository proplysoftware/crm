import { assert, describe, it } from "@effect/vitest"
import { Effect, Predicate } from "effect"

import { envLayer } from "../testing"
import { OutboundMessaging } from "./index"

const email = {
  to: "owner@example.com",
  subject: "Your valuation pack",
  text: "Open your pack",
  html: null,
  fromName: null,
  replyTo: null,
}

describe("OutboundMessaging", () => {
  it.effect("is disabled by default and fails without throwing", () =>
    Effect.gen(function* () {
      const messaging = yield* OutboundMessaging
      assert.isFalse(messaging.isEmailEnabled)
      assert.isFalse(messaging.isSmsEnabled)
      const error = yield* Effect.flip(messaging.sendEmail(email))
      assert.isTrue(Predicate.isTagged(error, "ProviderUnavailable"))
      const sms = yield* Effect.flip(messaging.sendSms({ to: "+447700900123", body: "Hi" }))
      assert.isTrue(Predicate.isTagged(sms, "ProviderUnavailable"))
    }).pipe(Effect.provide(OutboundMessaging.layer), Effect.provide(envLayer({}))),
  )

  it.effect("logs messages in log mode", () =>
    Effect.gen(function* () {
      const messaging = yield* OutboundMessaging
      assert.strictEqual(messaging.mode, "log")
      assert.isTrue(messaging.isEmailEnabled)
      const receipt = yield* messaging.sendEmail(email)
      const smsReceipt = yield* messaging.sendSms({ to: "+447700900123", body: "Hi" })
      assert.deepStrictEqual(receipt, { provider: "log", messageId: null })
      assert.deepStrictEqual(smsReceipt, { provider: "log", messageId: null })
    }).pipe(
      Effect.provide(OutboundMessaging.layer),
      Effect.provide(envLayer({ MESSAGING_MODE: "LOG" })),
    ),
  )

  it.effect("ignores unknown modes", () =>
    Effect.gen(function* () {
      const messaging = yield* OutboundMessaging
      assert.strictEqual(messaging.mode, "disabled")
    }).pipe(
      Effect.provide(OutboundMessaging.layer),
      Effect.provide(envLayer({ MESSAGING_MODE: "smtp" })),
    ),
  )
})
