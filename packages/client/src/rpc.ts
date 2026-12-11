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

type ComplianceClient = RpcClient.FromGroup<typeof ComplianceRpcs, RpcClientError>
type PortalClient = RpcClient.FromGroup<typeof CompliancePortalRpcs, RpcClientError>
class Compliance extends Context.Service<Compliance, ComplianceClient>()(
  "@proply/client/Compliance",
) {}
class CompliancePortal extends Context.Service<CompliancePortal, PortalClient>()(
  "@proply/client/CompliancePortal",
) {}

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
  readonly compliance: <A, E>(run: (client: ComplianceClient) => Effect.Effect<A, E>) => Promise<A>
  readonly compliancePortal: <A, E>(
    run: (client: PortalClient) => Effect.Effect<A, E>,
  ) => Promise<A>
  readonly agency: <A, E>(run: (client: AgencyClient) => Effect.Effect<A, E>) => Promise<A>
  readonly setup: <A, E>(run: (client: SetupClient) => Effect.Effect<A, E>) => Promise<A>
  readonly publicApi: <A, E>(run: (client: PublicClient) => Effect.Effect<A, E>) => Promise<A>
}

export const makeRpcRunners = (apiOrigin: string): RpcRunners => {
  const complianceRuntime = ManagedRuntime.make(
    Layer.effect(Compliance, RpcClient.make(ComplianceRpcs)).pipe(
      Layer.provide(protocol(`${apiOrigin}/rpc/compliance`)),
    ),
  )
  const compliancePortalRuntime = ManagedRuntime.make(
    Layer.effect(CompliancePortal, RpcClient.make(CompliancePortalRpcs)).pipe(
      Layer.provide(protocol(`${apiOrigin}/rpc/compliance-portal`)),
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
    compliance: (run) => complianceRuntime.runPromise(Effect.flatMap(Compliance, run)),
    compliancePortal: (run) =>
      compliancePortalRuntime.runPromise(Effect.flatMap(CompliancePortal, run)),
    agency: (run) => agencyRuntime.runPromise(Effect.flatMap(Agency, run)),
    setup: (run) => setupRuntime.runPromise(Effect.flatMap(Setup, run)),
    publicApi: (run) => publicRuntime.runPromise(Effect.flatMap(Public, run)),
  }
}
