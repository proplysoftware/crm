import { Context, Effect, Layer, ManagedRuntime } from "effect"
import { FetchHttpClient } from "effect/http"
import { RpcClient, RpcSerialization } from "effect/rpc"
import type { RpcClientError } from "effect/rpc/RpcClientError"

import {
  AgencyAppraisalRpcs,
  PublicAppraisalRpcs,
  WorkspaceSetupRpcs,
} from "@proply/contracts/appraisal"

import { PayoutRpcs, OwnerPayoutRpcs } from "@proply/contracts/payouts"

export type AgencyClient = RpcClient.FromGroup<typeof AgencyAppraisalRpcs, RpcClientError>
export type SetupClient = RpcClient.FromGroup<typeof WorkspaceSetupRpcs, RpcClientError>
export type PublicClient = RpcClient.FromGroup<typeof PublicAppraisalRpcs, RpcClientError>

type PayoutsClient = RpcClient.FromGroup<typeof PayoutRpcs, RpcClientError>
class Payouts extends Context.Service<Payouts, PayoutsClient>()("@proply/client/Payouts") {}
type OwnerPayoutsClient = RpcClient.FromGroup<typeof OwnerPayoutRpcs, RpcClientError>
class OwnerPayouts extends Context.Service<OwnerPayouts, OwnerPayoutsClient>()(
  "@proply/client/OwnerPayouts",
) {}
class Agency extends Context.Service<Agency, AgencyClient>()("@proply/client/Agency") {}
class Setup extends Context.Service<Setup, SetupClient>()("@proply/client/Setup") {}
class Public extends Context.Service<Public, PublicClient>()("@proply/client/Public") {}

export const protocol = (url: string) =>
  RpcClient.layerProtocolHttp({ url }).pipe(
    Layer.provide(FetchHttpClient.layer),
    Layer.provide(Layer.succeed(FetchHttpClient.RequestInit, { credentials: "include" })),
    Layer.provide(RpcSerialization.layerJson),
  )

export interface RpcRunners {
  readonly payouts: <A, E>(run: (client: PayoutsClient) => Effect.Effect<A, E>) => Promise<A>
  readonly ownerPayouts: <A, E>(
    run: (client: OwnerPayoutsClient) => Effect.Effect<A, E>,
  ) => Promise<A>
  readonly agency: <A, E>(run: (client: AgencyClient) => Effect.Effect<A, E>) => Promise<A>
  readonly setup: <A, E>(run: (client: SetupClient) => Effect.Effect<A, E>) => Promise<A>
  readonly publicApi: <A, E>(run: (client: PublicClient) => Effect.Effect<A, E>) => Promise<A>
}

export const makeRpcRunners = (apiOrigin: string): RpcRunners => {
  const payoutsRuntime = ManagedRuntime.make(
    Layer.effect(Payouts, RpcClient.make(PayoutRpcs)).pipe(
      Layer.provide(protocol(`${apiOrigin}/rpc/payouts`)),
    ),
  )
  const ownerPayoutsRuntime = ManagedRuntime.make(
    Layer.effect(OwnerPayouts, RpcClient.make(OwnerPayoutRpcs)).pipe(
      Layer.provide(protocol(`${apiOrigin}/rpc/owner-payouts`)),
    ),
  )
  const agencyRuntime = ManagedRuntime.make(
    Layer.effect(Agency, RpcClient.make(AgencyAppraisalRpcs)).pipe(
      Layer.provide(protocol(`${apiOrigin}/rpc/agency`)),
    ),
  )
  const setupRuntime = ManagedRuntime.make(
    Layer.effect(Setup, RpcClient.make(WorkspaceSetupRpcs)).pipe(
      Layer.provide(protocol(`${apiOrigin}/rpc/setup`)),
    ),
  )
  const publicRuntime = ManagedRuntime.make(
    Layer.effect(Public, RpcClient.make(PublicAppraisalRpcs)).pipe(
      Layer.provide(protocol(`${apiOrigin}/rpc/public`)),
    ),
  )
  return {
    payouts: (run) => payoutsRuntime.runPromise(Effect.flatMap(Payouts, run)),
    ownerPayouts: (run) => ownerPayoutsRuntime.runPromise(Effect.flatMap(OwnerPayouts, run)),
    agency: (run) => agencyRuntime.runPromise(Effect.flatMap(Agency, run)),
    setup: (run) => setupRuntime.runPromise(Effect.flatMap(Setup, run)),
    publicApi: (run) => publicRuntime.runPromise(Effect.flatMap(Public, run)),
  }
}
