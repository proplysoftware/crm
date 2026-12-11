import { Layer } from "effect"
import { RpcServer } from "effect/rpc"

import { PublicViewingRpcs } from "@proply/contracts/viewing"
import { publicViewingHandlers } from "./handlers/viewings"
import { PublicAppraisalRpcs } from "@proply/contracts/appraisal"
import {
  publicPackGet,
  publicPackRequestRebook,
  publicPackSubmitQuestionnaire,
  publicPackTrackSection,
} from "@proply/core/appraisal/services/packs"
import { publicReportGet, publicReportRespond } from "@proply/core/appraisal/services/reports"

import { API } from "../config"
import type { PublicHandlers } from "./shared"

const publicHandlers = {
  PublicPackGet: ({ token }) => publicPackGet(token),
  PublicPackTrackSection: ({ token, section }) => publicPackTrackSection(token, section),
  PublicPackSubmitQuestionnaire: ({ token, answers, documentNames }) =>
    publicPackSubmitQuestionnaire(token, answers, documentNames),
  PublicPackRequestRebook: ({ token, preferredTimes }) =>
    publicPackRequestRebook(token, preferredTimes),
  PublicReportGet: ({ token }) => publicReportGet(token),
  PublicReportRespond: (input) => publicReportRespond(input),
} satisfies PublicHandlers

const PublicGroup = PublicAppraisalRpcs.merge(PublicViewingRpcs)
const PublicHandlersLive = PublicGroup.toLayer({ ...publicHandlers, ...publicViewingHandlers })

export const PublicRpcLive = RpcServer.layerHttp({
  group: PublicGroup,
  path: API.rpcPaths.public,
  protocol: "http",
}).pipe(Layer.provide(PublicHandlersLive))
