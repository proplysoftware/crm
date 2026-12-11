import { Layer } from "effect"
import { RpcServer } from "effect/rpc"
import { ComplianceRpcs, CompliancePortalRpcs } from "@proply/contracts/compliance"
import {
  bindProgramme,
  changeProgramme,
  createBlock,
  confirmDownload,
  createLink,
  getComplianceReadiness,
  getEvidencePack,
  getFile,
  getProgramme,
  listRegister,
  portalFile,
  portalInfo,
  portalSubmit,
  setDefinition,
} from "@proply/core/compliance"
import { StaffSessionLive } from "@proply/core/platform"
import { API } from "../config"
import { withActor } from "./shared"

const handlers = ComplianceRpcs.toLayer({
  ComplianceRegister: () => withActor(listRegister),
  ComplianceGet: ({ programmeId }) => withActor((actor) => getProgramme(actor, programmeId)),
  ComplianceReadiness: (input) => withActor((actor) => getComplianceReadiness(actor, input)),
  ComplianceBind: (input) => withActor((actor) => bindProgramme(actor, input)),
  ComplianceChange: (input) => withActor((actor) => changeProgramme(actor, input)),
  ComplianceSetDefinition: (input) => withActor((actor) => setDefinition(actor, input)),
  ComplianceCreateBlock: (input) => withActor((actor) => createBlock(actor, input)),
  ComplianceLink: (input) => withActor((actor) => createLink(actor, input)),
  ComplianceFile: (input) => withActor((actor) => getFile(actor, input)),
  ComplianceEvidencePack: (input) => withActor((actor) => getEvidencePack(actor, input)),
})

export const ComplianceRpcLive = RpcServer.layerHttp({
  group: ComplianceRpcs,
  path: API.rpcPaths.compliance,
  protocol: "http",
}).pipe(Layer.provide(handlers), Layer.provide(StaffSessionLive))

export const CompliancePortalRpcLive = RpcServer.layerHttp({
  group: CompliancePortalRpcs,
  path: API.rpcPaths.compliancePortal,
  protocol: "http",
}).pipe(
  Layer.provide(
    CompliancePortalRpcs.toLayer({
      CompliancePortal: ({ token }) => portalInfo(token),
      ComplianceConfirmDownload: ({ token, checksum }) => confirmDownload(token, checksum),
      CompliancePortalFile: ({ token }) => portalFile(token),
      CompliancePortalSubmit: ({ token, action }) => portalSubmit(token, action),
    }),
  ),
)
