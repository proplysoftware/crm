import { Layer } from "effect"
import { FetchHttpClient } from "effect/http"

import { MarketData } from "./market"
import { OutboundMessaging } from "./messaging"
import { VerificationProviders } from "./verification"

export * from "./config"
export * from "./errors"
export * from "./market"
export * from "./messaging"
export * from "./verification"

export const IntegrationsLayer = Layer.mergeAll(
  MarketData.layer,
  VerificationProviders.layer,
  OutboundMessaging.layer,
)

export const IntegrationsLive = IntegrationsLayer.pipe(Layer.provide(FetchHttpClient.layer))
