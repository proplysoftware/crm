import { Layer } from "effect"
import { HttpMiddleware } from "effect/http"
import { RpcSerialization } from "effect/rpc"

import { DecantRoutes } from "./decants"
import { ServicesLive } from "./layers"
import { OutboxRelayLive } from "./relay"
import { AuthRoute, CorsLive, EventsRoute, HealthRoute, VerificationWebhookRoute } from "./routes"
import { DecantRpcLive } from "./rpc/decants"
import { AgencyRpcLive } from "./rpc/agency"
import { MaintenanceLive } from "./rpc/maintenance"
import { PublicRpcLive } from "./rpc/public"
import { RentIncreaseRpcLive } from "./rpc/rent-increases"
import { SetupRpcLive } from "./rpc/setup"
import { TenancyLive } from "./rpc/tenancy"
import { ViewingRoutes } from "./viewings"

export const AppLive = Layer.mergeAll(
  Layer.succeed(HttpMiddleware.TracerDisabledWhen)((request) =>
    request.url.startsWith("/public/v1/viewings/"),
  ),
  HealthRoute,
  AuthRoute,
  EventsRoute,
  VerificationWebhookRoute,
  AgencyRpcLive,
  ViewingRoutes,
  MaintenanceLive,
  RentIncreaseRpcLive,
  DecantRpcLive,
  DecantRoutes,
  SetupRpcLive,
  TenancyLive,
  PublicRpcLive,
  CorsLive,
  OutboxRelayLive,
).pipe(Layer.provide(RpcSerialization.layerJson), Layer.provide(ServicesLive))
