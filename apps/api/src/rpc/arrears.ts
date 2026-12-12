import { Effect, Layer } from "effect"
import { RpcServer } from "effect/rpc"
import { AuthenticatedUser } from "@proply/contracts/appraisal"
import { ArrearsRpcs, ResidentRentRpcs } from "@proply/contracts/arrears"
import {
  confirmMorningBankFeed,
  executeArrears,
  getArrearsCase,
  listArrears,
  listRates,
  recordRate,
  residentRentAccounts,
} from "@proply/core/arrears"
import { SignedInSessionLive, StaffSessionLive } from "@proply/core/platform"
import { withActor } from "./shared"

const handlers = ArrearsRpcs.toLayer({
  ArrearsListCases: (input) => withActor((actor) => listArrears(actor, input)),
  ArrearsGetCase: ({ id }) => withActor((actor) => getArrearsCase(actor, id)),
  ArrearsExecute: (input) => withActor((actor) => executeArrears(actor, input)),
  ArrearsConfirmMorningBankFeed: (input) =>
    withActor((actor) => confirmMorningBankFeed(actor, input)),
  ArrearsRecordBoeBaseRate: (input) => withActor((actor) => recordRate(actor, input)),
  ArrearsListBoeBaseRates: ({ branchId }) => withActor((actor) => listRates(actor, branchId)),
})
const resident = ResidentRentRpcs.toLayer({
  ResidentRentAccounts: () =>
    Effect.flatMap(Effect.service(AuthenticatedUser), (user) => residentRentAccounts(user.userId)),
})
export const ArrearsRpcLive = Layer.mergeAll(
  RpcServer.layerHttp({ group: ArrearsRpcs, path: "/rpc/arrears", protocol: "http" }).pipe(
    Layer.provide(handlers),
    Layer.provide(StaffSessionLive),
  ),
  RpcServer.layerHttp({
    group: ResidentRentRpcs,
    path: "/rpc/resident-rent",
    protocol: "http",
  }).pipe(Layer.provide(resident), Layer.provide(SignedInSessionLive)),
)
