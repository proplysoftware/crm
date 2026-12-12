import { Effect, Layer } from "effect"
import { RpcServer } from "effect/rpc"
import { AuthenticatedUser } from "@proply/contracts/appraisal"
import { MaintenanceRpcs, RepairAccountRpcs, RepairLinkRpcs } from "@proply/contracts/maintenance"
import {
  getDesk,
  renewalLink,
  openRenewal,
  submitRenewal,
  renewalDocument,
  maintenanceCommand,
  myRepairLinks,
  portalCommand,
  portalDocument,
  portalView,
  repairLink,
  saveRepairLink,
  staffDocument,
} from "@proply/core/maintenance"
import { SignedInSessionLive, StaffSessionLive } from "@proply/core/platform"
import { withActor } from "./shared"

const staff = MaintenanceRpcs.toLayer({
  RenewalLink: (input) => withActor((actor) => renewalLink(actor, input)),
  RenewalDocument: ({ branchId, id }) => withActor((actor) => renewalDocument(actor, branchId, id)),
  RepairDesk: (q) => withActor((actor) => getDesk(actor, q)),
  RepairCommand: (input) => withActor((actor) => maintenanceCommand(actor, input)),
  RepairLink: (input) => withActor((actor) => repairLink(actor, input)),
  RepairDocument: (input) =>
    withActor((actor) => staffDocument(actor, input.issueId, input.documentId)),
})
const link = RepairLinkRpcs.toLayer({
  OpenRenewal: ({ token }) => openRenewal(token),
  SubmitRenewal: ({ token, submission }) => submitRenewal(token, submission),
  OpenRepair: ({ token }) => portalView({ token }),
  UpdateRepair: ({ token, ...input }) => portalCommand({ token }, input),
  LinkDocument: ({ token, documentId }) => portalDocument({ token }, documentId),
})
const asUser = <A, E, R>(f: (id: string) => Effect.Effect<A, E, R>) =>
  Effect.flatMap(AuthenticatedUser, (u) => f(u.userId))
const account = RepairAccountRpcs.toLayer({
  MyRepairLinks: () => asUser(myRepairLinks),
  SaveRepairLink: ({ token }) => asUser((id) => saveRepairLink(id, token)),
  MyRepair: ({ grantId }) => asUser((userId) => portalView({ userId, grantId })),
  UpdateMyRepair: ({ grantId, ...input }) =>
    asUser((userId) => portalCommand({ userId, grantId }, input)),
  MyRepairDocument: ({ grantId, documentId }) =>
    asUser((userId) => portalDocument({ userId, grantId }, documentId)),
})
export const MaintenanceLive = Layer.mergeAll(
  RpcServer.layerHttp({ group: MaintenanceRpcs, path: "/rpc/maintenance", protocol: "http" }).pipe(
    Layer.provide(staff),
    Layer.provide(StaffSessionLive),
  ),
  RpcServer.layerHttp({ group: RepairLinkRpcs, path: "/rpc/repair-link", protocol: "http" }).pipe(
    Layer.provide(link),
  ),
  RpcServer.layerHttp({ group: RepairAccountRpcs, path: "/rpc/my-repairs", protocol: "http" }).pipe(
    Layer.provide(account),
    Layer.provide(SignedInSessionLive),
  ),
)
