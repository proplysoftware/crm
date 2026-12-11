import { Layer } from "effect"
import { HttpMiddleware } from "effect/http"
import { RpcSerialization } from "effect/rpc"

import { ViewingRoutes } from "./viewings"
import { ServicesLive } from "./layers"
import { OutboxRelayLive } from "./relay"
import { AuthRoute, CorsLive, EventsRoute, HealthRoute, VerificationWebhookRoute } from "./routes"
import { AgencyRpcLive } from "./rpc/agency"
import { PublicRpcLive } from "./rpc/public"
import { SetupRpcLive } from "./rpc/setup"

export const AppLive = Layer.mergeAll(
  Layer.succeed(HttpMiddleware.TracerDisabledWhen)((request) =>
    request.url.startsWith("/public/v1/viewings/"),
  ),
  HealthRoute,
  ViewingRoutes,
  AuthRoute,
  EventsRoute,
  VerificationWebhookRoute,
  AgencyRpcLive,
  SetupRpcLive,
  PublicRpcLive,
  CorsLive,
  OutboxRelayLive,
).pipe(Layer.provide(RpcSerialization.layerJson), Layer.provide(ServicesLive))
