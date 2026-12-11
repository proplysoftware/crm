import { Effect, Layer } from "effect"
import { RpcServer } from "effect/rpc"
import { AuthenticatedUser } from "@proply/contracts/appraisal"
import { PayoutRpcs, OwnerPayoutRpcs } from "@proply/contracts/payouts"
import { StaffSessionLive, SignedInSessionLive } from "@proply/core/platform"
import {
  payoutDesk,
  payoutAction,
  payoutFile,
  myStatements,
  myTopUps,
  myStatementPdf,
} from "@proply/core/payouts"
import { API } from "../config"
import { withActor } from "./shared"

const staff = PayoutRpcs.toLayer({
  PayoutDesk: ({ branchId }) => withActor((actor) => payoutDesk(actor, branchId)),
  PayoutAction: (input) => withActor((actor) => payoutAction(actor, input)),
  PayoutFile: (input) => withActor((actor) => payoutFile(actor, input)),
})
const owners = OwnerPayoutRpcs.toLayer({
  MyTopUps: () => Effect.flatMap(AuthenticatedUser, (user) => myTopUps(user.userId)),
  MyStatements: () => Effect.flatMap(AuthenticatedUser, (user) => myStatements(user.userId)),
  MyStatementPdf: ({ statementId, kind }) =>
    Effect.flatMap(AuthenticatedUser, (user) => myStatementPdf(user.userId, statementId, kind)),
})

export const PayoutRpcLive = Layer.merge(
  RpcServer.layerHttp({ group: PayoutRpcs, path: API.rpcPaths.payouts, protocol: "http" }).pipe(
    Layer.provide(staff),
    Layer.provide(StaffSessionLive),
  ),
  RpcServer.layerHttp({
    group: OwnerPayoutRpcs,
    path: API.rpcPaths.ownerPayouts,
    protocol: "http",
  }).pipe(Layer.provide(owners), Layer.provide(SignedInSessionLive)),
)
