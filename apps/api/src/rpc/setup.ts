import { Effect, Layer } from "effect"
import { RpcServer } from "effect/rpc"

import { AuthenticatedUser, WorkspaceSetupRpcs } from "@proply/contracts/appraisal"
import { workspaceBootstrap, workspaceStatus } from "@proply/core/appraisal/services/workspace"
import { SignedInSessionLive } from "@proply/core/platform"

import { API } from "../config"

const withUser = <A, E, R>(run: (user: AuthenticatedUser["Service"]) => Effect.Effect<A, E, R>) =>
  Effect.flatMap(Effect.service(AuthenticatedUser), run)

const SetupHandlersLive = WorkspaceSetupRpcs.toLayer({
  WorkspaceStatus: () => withUser(workspaceStatus),
  WorkspaceBootstrap: (input) => withUser((user) => workspaceBootstrap(user, input)),
})

export const SetupRpcLive = RpcServer.layerHttp({
  group: WorkspaceSetupRpcs,
  path: API.rpcPaths.setup,
  protocol: "http",
}).pipe(Layer.provide(SetupHandlersLive), Layer.provide(SignedInSessionLive))
