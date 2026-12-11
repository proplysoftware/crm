import { assert, describe, it } from "@effect/vitest"
import { Effect, Layer } from "effect"

import { IntegrationsLive, MarketData, OutboundMessaging, VerificationProviders } from "./index"
import { envLayer } from "./testing"

describe("IntegrationsLive", () => {
  it.effect("builds with an empty env and leaves optional capabilities off", () =>
    Effect.gen(function* () {
      const market = yield* MarketData
      const verification = yield* VerificationProviders
      const messaging = yield* OutboundMessaging
      const enabled = market.capabilities
        .filter((state) => state.enabled)
        .map((state) => state.capability)
      assert.deepStrictEqual(enabled, ["own_market_history", "geocode", "planning_constraints"])
      assert.strictEqual(verification.defaultProvider, "manual")
      assert.deepStrictEqual(
        verification.states.filter((state) => state.enabled).map((state) => state.provider),
        ["manual"],
      )
      assert.isFalse(messaging.isEmailEnabled)
    }).pipe(Effect.provide(IntegrationsLive.pipe(Layer.provide(envLayer({}))))),
  )
})
