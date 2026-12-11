import { Layer } from "effect"
import { RpcServer } from "effect/rpc"

import { PublicRentIncreaseRpcs, RentIncreaseRpcs } from "@proply/contracts/rent-increases"
import { StaffSessionLive } from "@proply/core/platform"
import {
  changeReview,
  configureReview,
  createReview,
  getReview,
  listReviews,
  portalDocument,
  portalReview,
  previewReview,
  respondReview,
  reviewLink,
  staffDocument,
} from "@proply/core/rent-increases"
import { withActor } from "./shared"

const staff = RentIncreaseRpcs.toLayer({
  RentIncreaseList: (input) => withActor((a) => listReviews(a, input)),
  RentIncreaseGet: ({ caseId }) => withActor((a) => getReview(a, caseId)),
  RentIncreaseConfigure: (input) => withActor((a) => configureReview(a, input)),
  RentIncreaseCreate: (input) => withActor((a) => createReview(a, input)),
  RentIncreasePreviewDates: (input) => withActor((a) => previewReview(a, input)),
  RentIncreaseChange: (input) => withActor((a) => changeReview(a, input)),
  RentIncreaseLink: (input) => withActor((a) => reviewLink(a, input)),
  RentIncreaseDocument: ({ caseId, documentId }) =>
    withActor((a) => staffDocument(a, caseId, documentId)),
})
const portal = PublicRentIncreaseRpcs.toLayer({
  PublicRentIncreaseGet: ({ token }) => portalReview(token),
  PublicRentIncreaseRespond: (input) => respondReview(input),
  PublicRentIncreaseDocument: ({ token, documentId }) => portalDocument(token, documentId),
})
export const RentIncreaseRpcLive = Layer.merge(
  RpcServer.layerHttp({
    group: RentIncreaseRpcs,
    path: "/rpc/rent-increases",
    protocol: "http",
  }).pipe(Layer.provide(staff), Layer.provide(StaffSessionLive)),
  RpcServer.layerHttp({
    group: PublicRentIncreaseRpcs,
    path: "/rpc/public/rent-increases",
    protocol: "http",
  }).pipe(Layer.provide(portal)),
)
