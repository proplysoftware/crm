import { Layer } from "effect"
import { HttpMiddleware } from "effect/http"
import { RpcSerialization } from "effect/rpc"

import { AccountingRpcLive, SigningRoutes } from "./accounting"
import { ArrearsRestLive } from "./arrears"
import { privatePath } from "./config"
import { DecantRoutes } from "./decants"
import { ServicesLive } from "./layers"
import { OutboxRelayLive } from "./relay"
import { RentIncreaseRoutes } from "./rent-increases"
import { AuthRoute, CorsLive, EventsRoute, HealthRoute, VerificationWebhookRoute } from "./routes"
import { AgencyRpcLive } from "./rpc/agency"
import { ArrearsRpcLive } from "./rpc/arrears"
import { ComplianceRpcLive, CompliancePortalRpcLive } from "./rpc/compliance"
import { DecantRpcLive } from "./rpc/decants"
import { MaintenanceLive } from "./rpc/maintenance"
import { PayoutRpcLive } from "./rpc/payouts"
import { PublicRpcLive } from "./rpc/public"
import { RentIncreaseRpcLive } from "./rpc/rent-increases"
import { SalesLive } from "./rpc/sales"
import { SetupRpcLive } from "./rpc/setup"
import { TenancyLive } from "./rpc/tenancy"
import { ViewingRoutes } from "./viewings"

export const AppLive = Layer.mergeAll(
  Layer.succeed(HttpMiddleware.TracerDisabledWhen, (req) => privatePath(req.url)),
  AccountingRpcLive,
  SigningRoutes,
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
  SalesLive,
  RentIncreaseRoutes,
  ArrearsRpcLive,
  ArrearsRestLive,
  ComplianceRpcLive,
  CompliancePortalRpcLive,
  SetupRpcLive,
  TenancyLive,
  PublicRpcLive,
  PayoutRpcLive,
  CorsLive,
  OutboxRelayLive,
).pipe(Layer.provide(RpcSerialization.layerJson), Layer.provide(ServicesLive))
