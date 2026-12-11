import { Layer } from "effect"
import { RpcServer } from "effect/rpc"

import { AgencyAppraisalRpcs } from "@proply/contracts/appraisal"
import { ViewingRpcs } from "@proply/contracts/viewing"
import { viewingHandlers } from "./handlers/viewings"
import { StaffSessionLive } from "@proply/core/platform"

import { API } from "../config"
import { comparableHandlers } from "./handlers/comparables"
import { complianceHandlers } from "./handlers/compliance"
import { dashboardHandlers } from "./handlers/dashboard"
import { instructionHandlers } from "./handlers/instructions"
import { listingHandlers } from "./handlers/listings"
import { packHandlers } from "./handlers/packs"
import { propertyHandlers } from "./handlers/properties"
import { queueHandlers } from "./handlers/queues"
import { reportHandlers } from "./handlers/reports"
import { settingsHandlers } from "./handlers/settings"
import { valuationHandlers } from "./handlers/valuations"
import { verificationHandlers } from "./handlers/verifications"
import { visitHandlers } from "./handlers/visits"
import { workspaceHandlers } from "./handlers/workspace"

const AgencyGroup = AgencyAppraisalRpcs.merge(ViewingRpcs)
const AgencyHandlersLive = AgencyGroup.toLayer({
  ...viewingHandlers,
  ...workspaceHandlers,
  ...settingsHandlers,
  ...propertyHandlers,
  ...valuationHandlers,
  ...visitHandlers,
  ...comparableHandlers,
  ...packHandlers,
  ...reportHandlers,
  ...queueHandlers,
  ...instructionHandlers,
  ...listingHandlers,
  ...verificationHandlers,
  ...complianceHandlers,
  ...dashboardHandlers,
})

export const AgencyRpcLive = RpcServer.layerHttp({
  group: AgencyGroup,
  path: API.rpcPaths.agency,
  protocol: "http",
}).pipe(Layer.provide(AgencyHandlersLive), Layer.provide(StaffSessionLive))
