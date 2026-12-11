import { Layer } from "effect"
import { RpcServer } from "effect/rpc"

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

const PublicHandlersLive = PublicAppraisalRpcs.toLayer(publicHandlers)

export const PublicRpcLive = RpcServer.layerHttp({
  group: PublicAppraisalRpcs,
  path: API.rpcPaths.public,
  protocol: "http",
}).pipe(Layer.provide(PublicHandlersLive))
