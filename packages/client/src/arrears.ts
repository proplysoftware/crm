import { Context, Effect, Layer, ManagedRuntime } from "effect"
import { RpcClient } from "effect/rpc"
import type { RpcClientError } from "effect/rpc/RpcClientError"
import { ArrearsRpcs, ResidentRentRpcs } from "@proply/contracts/arrears"
import { rpcProtocol } from "./rpc"
export * from "./rent"

type StaffClient = RpcClient.FromGroup<typeof ArrearsRpcs, RpcClientError>
class Collections extends Context.Service<Collections, StaffClient>()(
  "@proply/client/Collections",
) {}
export const arrearsClient = (origin: string) => {
  const runtime = ManagedRuntime.make(
    Layer.effect(Collections, RpcClient.make(ArrearsRpcs)).pipe(
      Layer.provide(rpcProtocol(origin + "/rpc/arrears")),
    ),
  )
  return <A, E>(call: (client: StaffClient) => Effect.Effect<A, E>) =>
    runtime.runPromise(Effect.flatMap(Collections, call))
}

type PortalClient = RpcClient.FromGroup<typeof ResidentRentRpcs, RpcClientError>
class ResidentRent extends Context.Service<ResidentRent, PortalClient>()(
  "@proply/client/ResidentRent",
) {}
export const residentRentClient = (origin: string) => {
  const runtime = ManagedRuntime.make(
    Layer.effect(ResidentRent, RpcClient.make(ResidentRentRpcs)).pipe(
      Layer.provide(rpcProtocol(origin + "/rpc/resident-rent")),
    ),
  )
  return () =>
    runtime.runPromise(Effect.flatMap(ResidentRent, (client) => client.ResidentRentAccounts({})))
}
