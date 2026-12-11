import { Layer } from "effect"
import { RpcSerialization } from "effect/rpc"

import { ServicesLive } from "./layers"
import { OutboxRelayLive } from "./relay"
import { AuthRoute, CorsLive, EventsRoute, HealthRoute, VerificationWebhookRoute } from "./routes"
import { AgencyRpcLive } from "./rpc/agency"
import { PayoutRpcLive } from "./rpc/payouts"
import { PublicRpcLive } from "./rpc/public"
import { SetupRpcLive } from "./rpc/setup"

export const AppLive = Layer.mergeAll(
  HealthRoute,
  AuthRoute,
  EventsRoute,
  VerificationWebhookRoute,
  AgencyRpcLive,
  SetupRpcLive,
  PublicRpcLive,
  PayoutRpcLive,
  CorsLive,
  OutboxRelayLive,
).pipe(Layer.provide(RpcSerialization.layerJson), Layer.provide(ServicesLive))
