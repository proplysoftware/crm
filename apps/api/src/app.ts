import { Layer } from "effect"
import { RpcSerialization } from "effect/rpc"

import { ServicesLive } from "./layers"
import { RentIncreaseRoutes } from "./rent-increases"
import { OutboxRelayLive } from "./relay"
import { AuthRoute, CorsLive, EventsRoute, HealthRoute, VerificationWebhookRoute } from "./routes"
import { AgencyRpcLive } from "./rpc/agency"
import { PublicRpcLive } from "./rpc/public"
import { RentIncreaseRpcLive } from "./rpc/rent-increases"
import { SetupRpcLive } from "./rpc/setup"

export const AppLive = Layer.mergeAll(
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
