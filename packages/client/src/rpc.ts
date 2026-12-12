import { Context, Effect, Layer, ManagedRuntime } from "effect"
import { FetchHttpClient } from "effect/http"
import { RpcClient, RpcSerialization } from "effect/rpc"
import type { RpcClientError } from "effect/rpc/RpcClientError"

import {
  AgencyAppraisalRpcs,
  PublicAppraisalRpcs,
  WorkspaceSetupRpcs,
} from "@proply/contracts/appraisal"
import { ComplianceRpcs, CompliancePortalRpcs } from "@proply/contracts/compliance"
import { DecantRpcs } from "@proply/contracts/decants"
import { LettingsRpcs } from "@proply/contracts/lettings"
import { PayoutRpcs, OwnerPayoutRpcs } from "@proply/contracts/payouts"
import { PublicRentIncreaseRpcs, RentIncreaseRpcs } from "@proply/contracts/rent-increases"
import { SalesRpcs } from "@proply/contracts/sales"
import { TenancyRpcs, tenancyRpcPath } from "@proply/contracts/tenancy"
import { ViewingRpcs, PublicViewingRpcs } from "@proply/contracts/viewing"

type ComplianceClient = RpcClient.FromGroup<typeof ComplianceRpcs, RpcClientError>
type PortalClient = RpcClient.FromGroup<typeof CompliancePortalRpcs, RpcClientError>
class Compliance extends Context.Service<Compliance, ComplianceClient>()(
  "@proply/client/Compliance",
) {}
class CompliancePortal extends Context.Service<CompliancePortal, PortalClient>()(
  "@proply/client/CompliancePortal",
) {}

export type DecantClient = RpcClient.FromGroup<typeof DecantRpcs, RpcClientError>
class Decants extends Context.Service<Decants, DecantClient>()("@proply/client/Decants") {}

export type SalesClient = RpcClient.FromGroup<typeof SalesRpcs, RpcClientError>
class Sales extends Context.Service<Sales, SalesClient>()("@proply/client/Sales") {}

const AgencyGroup = AgencyAppraisalRpcs.merge(ViewingRpcs, LettingsRpcs)
const PublicGroup = PublicAppraisalRpcs.merge(PublicViewingRpcs)

export type TenancyClient = RpcClient.FromGroup<typeof TenancyRpcs, RpcClientError>
class Tenancy extends Context.Service<Tenancy, TenancyClient>()("@proply/client/Tenancy") {}

export type ReviewClient = RpcClient.FromGroup<typeof RentIncreaseRpcs, RpcClientError>
export type ReviewPortalClient = RpcClient.FromGroup<typeof PublicRentIncreaseRpcs, RpcClientError>

class Reviews extends Context.Service<Reviews, ReviewClient>()("@proply/client/RentReviews") {}
class ReviewPortal extends Context.Service<ReviewPortal, ReviewPortalClient>()(
  "@proply/client/RentPortal",
) {}
export type AgencyClient = RpcClient.FromGroup<typeof AgencyGroup, RpcClientError>
export type SetupClient = RpcClient.FromGroup<typeof WorkspaceSetupRpcs, RpcClientError>
export type PublicClient = RpcClient.FromGroup<typeof PublicGroup, RpcClientError>

type PayoutsClient = RpcClient.FromGroup<typeof PayoutRpcs, RpcClientError>
class Payouts extends Context.Service<Payouts, PayoutsClient>()("@proply/client/Payouts") {}
type OwnerPayoutsClient = RpcClient.FromGroup<typeof OwnerPayoutRpcs, RpcClientError>
class OwnerPayouts extends Context.Service<OwnerPayouts, OwnerPayoutsClient>()(
  "@proply/client/OwnerPayouts",
) {}
class Agency extends Context.Service<Agency, AgencyClient>()("@proply/client/Agency") {}
class Setup extends Context.Service<Setup, SetupClient>()("@proply/client/Setup") {}
class Public extends Context.Service<Public, PublicClient>()("@proply/client/Public") {}

export const rpcProtocol = (url: string) =>
  RpcClient.layerProtocolHttp({ url }).pipe(
    Layer.provide(FetchHttpClient.layer),
    Layer.provide(Layer.succeed(FetchHttpClient.RequestInit, { credentials: "include" })),
    Layer.provide(RpcSerialization.layerJson),
  )

export interface RpcRunners {
  readonly tenancy: <A, E>(run: (client: TenancyClient) => Effect.Effect<A, E>) => Promise<A>
  readonly rentReviews: <A, E>(run: (client: ReviewClient) => Effect.Effect<A, E>) => Promise<A>
  readonly rentPortal: <A, E>(
    run: (client: ReviewPortalClient) => Effect.Effect<A, E>,
  ) => Promise<A>
  readonly sales: <A, E>(run: (client: SalesClient) => Effect.Effect<A, E>) => Promise<A>
  readonly payouts: <A, E>(run: (client: PayoutsClient) => Effect.Effect<A, E>) => Promise<A>
  readonly ownerPayouts: <A, E>(
    run: (client: OwnerPayoutsClient) => Effect.Effect<A, E>,
  ) => Promise<A>
  readonly decants: <A, E>(run: (client: DecantClient) => Effect.Effect<A, E>) => Promise<A>
  readonly compliance: <A, E>(run: (client: ComplianceClient) => Effect.Effect<A, E>) => Promise<A>
  readonly compliancePortal: <A, E>(
    run: (client: PortalClient) => Effect.Effect<A, E>,
  ) => Promise<A>
  readonly agency: <A, E>(run: (client: AgencyClient) => Effect.Effect<A, E>) => Promise<A>
  readonly setup: <A, E>(run: (client: SetupClient) => Effect.Effect<A, E>) => Promise<A>
  readonly publicApi: <A, E>(run: (client: PublicClient) => Effect.Effect<A, E>) => Promise<A>
}

export const makeRpcRunners = (apiOrigin: string): RpcRunners => {
  const tenancyRuntime = ManagedRuntime.make(
    Layer.effect(Tenancy, RpcClient.make(TenancyRpcs)).pipe(
      Layer.provide(rpcProtocol(apiOrigin + tenancyRpcPath)),
    ),
  )
  const salesRuntime = ManagedRuntime.make(
    Layer.effect(Sales, RpcClient.make(SalesRpcs)).pipe(
      Layer.provide(rpcProtocol(`${apiOrigin}/rpc/sales`)),
    ),
  )
  const payoutsRuntime = ManagedRuntime.make(
    Layer.effect(Payouts, RpcClient.make(PayoutRpcs)).pipe(
      Layer.provide(rpcProtocol(`${apiOrigin}/rpc/payouts`)),
    ),
  )
  const ownerPayoutsRuntime = ManagedRuntime.make(
    Layer.effect(OwnerPayouts, RpcClient.make(OwnerPayoutRpcs)).pipe(
      Layer.provide(rpcProtocol(`${apiOrigin}/rpc/owner-payouts`)),
    ),
  )
  const decantRuntime = ManagedRuntime.make(
    Layer.effect(Decants, RpcClient.make(DecantRpcs)).pipe(
      Layer.provide(rpcProtocol(`${apiOrigin}/rpc/decants`)),
    ),
  )
  const complianceRuntime = ManagedRuntime.make(
    Layer.effect(Compliance, RpcClient.make(ComplianceRpcs)).pipe(
      Layer.provide(rpcProtocol(`${apiOrigin}/rpc/compliance`)),
    ),
  )
  const compliancePortalRuntime = ManagedRuntime.make(
    Layer.effect(CompliancePortal, RpcClient.make(CompliancePortalRpcs)).pipe(
      Layer.provide(rpcProtocol(`${apiOrigin}/rpc/compliance-portal`)),
    ),
  )
  const agencyRuntime = ManagedRuntime.make(
    Layer.effect(Agency, RpcClient.make(AgencyGroup)).pipe(
      Layer.provide(rpcProtocol(`${apiOrigin}/rpc/agency`)),
    ),
  )
  const setupRuntime = ManagedRuntime.make(
    Layer.effect(Setup, RpcClient.make(WorkspaceSetupRpcs)).pipe(
      Layer.provide(rpcProtocol(`${apiOrigin}/rpc/setup`)),
    ),
  )
  const publicRuntime = ManagedRuntime.make(
    Layer.effect(Public, RpcClient.make(PublicGroup)).pipe(
      Layer.provide(rpcProtocol(`${apiOrigin}/rpc/public`)),
    ),
  )
  const reviewRuntime = ManagedRuntime.make(
    Layer.effect(Reviews, RpcClient.make(RentIncreaseRpcs)).pipe(
      Layer.provide(rpcProtocol(`${apiOrigin}/rpc/rent-increases`)),
    ),
  )
  const portalRuntime = ManagedRuntime.make(
    Layer.effect(ReviewPortal, RpcClient.make(PublicRentIncreaseRpcs)).pipe(
      Layer.provide(rpcProtocol(`${apiOrigin}/rpc/public/rent-increases`)),
    ),
  )
  return {
    tenancy: (run) => tenancyRuntime.runPromise(Effect.flatMap(Tenancy, run)),
    rentReviews: (run) => reviewRuntime.runPromise(Effect.flatMap(Reviews, run)),
    rentPortal: (run) => portalRuntime.runPromise(Effect.flatMap(ReviewPortal, run)),
    sales: (run) => salesRuntime.runPromise(Effect.flatMap(Sales, run)),
    payouts: (run) => payoutsRuntime.runPromise(Effect.flatMap(Payouts, run)),
    ownerPayouts: (run) => ownerPayoutsRuntime.runPromise(Effect.flatMap(OwnerPayouts, run)),
    decants: (run) => decantRuntime.runPromise(Effect.flatMap(Decants, run)),
    compliance: (run) => complianceRuntime.runPromise(Effect.flatMap(Compliance, run)),
    compliancePortal: (run) =>
      compliancePortalRuntime.runPromise(Effect.flatMap(CompliancePortal, run)),
    agency: (run) => agencyRuntime.runPromise(Effect.flatMap(Agency, run)),
    setup: (run) => setupRuntime.runPromise(Effect.flatMap(Setup, run)),
    publicApi: (run) => publicRuntime.runPromise(Effect.flatMap(Public, run)),
  }
}
