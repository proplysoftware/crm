import { Layer } from "effect"
import { HttpMiddleware } from "effect/http"
import { RpcSerialization } from "effect/rpc"

import { AccountingRpcLive, SigningRoutes } from "./accounting"
import { privatePath } from "./config"
import { ServicesLive } from "./layers"
import { RentIncreaseRoutes } from "./rent-increases"
import { OutboxRelayLive } from "./relay"
import { AuthRoute, CorsLive, EventsRoute, HealthRoute, VerificationWebhookRoute } from "./routes"
import { AgencyRpcLive } from "./rpc/agency"
import { PublicRpcLive } from "./rpc/public"
import { RentIncreaseRpcLive } from "./rpc/rent-increases"
import { SetupRpcLive } from "./rpc/setup"

export const AppLive = Layer.mergeAll(
  Layer.succeed(HttpMiddleware.TracerDisabledWhen, (req) => privatePath(req.url)),
  AccountingRpcLive,
  SigningRoutes,
  HealthRoute,
  AuthRoute,
  EventsRoute,
  VerificationWebhookRoute,
  AgencyRpcLive,
  RentIncreaseRpcLive,
  RentIncreaseRoutes,
  SetupRpcLive,
  PublicRpcLive,
  CorsLive,
  OutboxRelayLive,
).pipe(Layer.provide(RpcSerialization.layerJson), Layer.provide(ServicesLive))
