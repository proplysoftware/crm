import { Layer } from "effect"
import { RpcSerialization } from "effect/rpc"

import { DecantRoutes } from "./decants"
import { ServicesLive } from "./layers"
import { OutboxRelayLive } from "./relay"
import { AuthRoute, CorsLive, EventsRoute, HealthRoute, VerificationWebhookRoute } from "./routes"
import { DecantRpcLive } from "./rpc/decants"
import { AgencyRpcLive } from "./rpc/agency"
import { PublicRpcLive } from "./rpc/public"
import { SetupRpcLive } from "./rpc/setup"

export const AppLive = Layer.mergeAll(
  HealthRoute,
  AuthRoute,
  EventsRoute,
  VerificationWebhookRoute,
  AgencyRpcLive,
  DecantRpcLive,
  DecantRoutes,
  SetupRpcLive,
  PublicRpcLive,
  CorsLive,
  OutboxRelayLive,
).pipe(Layer.provide(RpcSerialization.layerJson), Layer.provide(ServicesLive))
