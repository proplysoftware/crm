import { Context, Effect, Layer, ManagedRuntime } from "effect"
import { FetchHttpClient } from "effect/http"
import { RpcClient, RpcSerialization } from "effect/rpc"
import type { RpcClientError } from "effect/rpc/RpcClientError"

import {
  AgencyAppraisalRpcs,
  PublicAppraisalRpcs,
  WorkspaceSetupRpcs,
} from "@proply/contracts/appraisal"

import { DecantRpcs } from "@proply/contracts/decants"
export type DecantClient = RpcClient.FromGroup<typeof DecantRpcs, RpcClientError>
class Decants extends Context.Service<Decants, DecantClient>()("@proply/client/Decants") {}

export type AgencyClient = RpcClient.FromGroup<typeof AgencyAppraisalRpcs, RpcClientError>
export type SetupClient = RpcClient.FromGroup<typeof WorkspaceSetupRpcs, RpcClientError>
export type PublicClient = RpcClient.FromGroup<typeof PublicAppraisalRpcs, RpcClientError>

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
  readonly decants: <A, E>(run: (client: DecantClient) => Effect.Effect<A, E>) => Promise<A>
  readonly agency: <A, E>(run: (client: AgencyClient) => Effect.Effect<A, E>) => Promise<A>
  readonly setup: <A, E>(run: (client: SetupClient) => Effect.Effect<A, E>) => Promise<A>
  readonly publicApi: <A, E>(run: (client: PublicClient) => Effect.Effect<A, E>) => Promise<A>
}

export const makeRpcRunners = (apiOrigin: string): RpcRunners => {
  const decantRuntime = ManagedRuntime.make(
    Layer.effect(Decants, RpcClient.make(DecantRpcs)).pipe(
      Layer.provide(protocol(`${apiOrigin}/rpc/decants`)),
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
    decants: (run) => decantRuntime.runPromise(Effect.flatMap(Decants, run)),
    agency: (run) => agencyRuntime.runPromise(Effect.flatMap(Agency, run)),
    setup: (run) => setupRuntime.runPromise(Effect.flatMap(Setup, run)),
    publicApi: (run) => publicRuntime.runPromise(Effect.flatMap(Public, run)),
  }
}
