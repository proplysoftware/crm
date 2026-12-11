import { Layer } from "effect"
import { HttpMiddleware } from "effect/http"
import { RpcSerialization } from "effect/rpc"

import { ArrearsRestLive } from "./arrears"
import { ArrearsRpcLive } from "./rpc/arrears"
import { AccountingRpcLive, SigningRoutes } from "./accounting"
import { ServicesLive } from "./layers"
import { OutboxRelayLive } from "./relay"
import { AuthRoute, CorsLive, EventsRoute, HealthRoute, VerificationWebhookRoute } from "./routes"
import { AgencyRpcLive } from "./rpc/agency"
import { PublicRpcLive } from "./rpc/public"
import { SetupRpcLive } from "./rpc/setup"

export const AppLive = Layer.mergeAll(
  Layer.succeed(
    HttpMiddleware.TracerDisabledWhen,
    (req) => req.url.startsWith("/public/v1/sign/") || req.url.startsWith("/public/v1/doc/"),
  ),
  AccountingRpcLive,
  SigningRoutes,
  HealthRoute,
  AuthRoute,
  EventsRoute,
  VerificationWebhookRoute,
  AgencyRpcLive,
  ArrearsRpcLive,
  ArrearsRestLive,
  SetupRpcLive,
  PublicRpcLive,
  CorsLive,
  OutboxRelayLive,
).pipe(Layer.provide(RpcSerialization.layerJson), Layer.provide(ServicesLive))
