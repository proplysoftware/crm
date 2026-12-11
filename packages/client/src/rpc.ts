import { Context, Effect, Layer, ManagedRuntime } from "effect"
import { FetchHttpClient } from "effect/http"
import { RpcClient, RpcSerialization } from "effect/rpc"
import type { RpcClientError } from "effect/rpc/RpcClientError"

import {
  AgencyAppraisalRpcs,
  PublicAppraisalRpcs,
  WorkspaceSetupRpcs,
} from "@proply/contracts/appraisal"

import { TenancyRpcs, tenancyRpcPath } from "@proply/contracts/tenancy"
export type TenancyClient = RpcClient.FromGroup<typeof TenancyRpcs, RpcClientError>
class Tenancy extends Context.Service<Tenancy, TenancyClient>()("@proply/client/Tenancy") {}
export type AgencyClient = RpcClient.FromGroup<typeof AgencyAppraisalRpcs, RpcClientError>
export type SetupClient = RpcClient.FromGroup<typeof WorkspaceSetupRpcs, RpcClientError>
export type PublicClient = RpcClient.FromGroup<typeof PublicAppraisalRpcs, RpcClientError>

class Agency extends Context.Service<Agency, AgencyClient>()("@proply/client/Agency") {}
class Setup extends Context.Service<Setup, SetupClient>()("@proply/client/Setup") {}
class Public extends Context.Service<Public, PublicClient>()("@proply/client/Public") {}

const protocol = (url: string) =>
  RpcClient.layerProtocolHttp({ url }).pipe(
    Layer.provide(FetchHttpClient.layer),
    Layer.provide(Layer.succeed(FetchHttpClient.RequestInit, { credentials: "include" })),
    Layer.provide(RpcSerialization.layerJson),
  )

export interface RpcRunners {
  readonly tenancy: <A, E>(run: (client: TenancyClient) => Effect.Effect<A, E>) => Promise<A>
  readonly agency: <A, E>(run: (client: AgencyClient) => Effect.Effect<A, E>) => Promise<A>
  readonly setup: <A, E>(run: (client: SetupClient) => Effect.Effect<A, E>) => Promise<A>
  readonly publicApi: <A, E>(run: (client: PublicClient) => Effect.Effect<A, E>) => Promise<A>
}

export const makeRpcRunners = (apiOrigin: string): RpcRunners => {
  const tenancyRuntime = ManagedRuntime.make(
    Layer.effect(Tenancy, RpcClient.make(TenancyRpcs)).pipe(
      Layer.provide(protocol(apiOrigin + tenancyRpcPath)),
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
    tenancy: (run) => tenancyRuntime.runPromise(Effect.flatMap(Tenancy, run)),
    agency: (run) => agencyRuntime.runPromise(Effect.flatMap(Agency, run)),
    setup: (run) => setupRuntime.runPromise(Effect.flatMap(Setup, run)),
    publicApi: (run) => publicRuntime.runPromise(Effect.flatMap(Public, run)),
  }
}
