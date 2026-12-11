import {
  listingGet,
  listingSetMarketState,
  listingUpdateMaterialInfo,
} from "@proply/core/appraisal/services/listings"

import { type AgencyHandlers, withActor } from "../shared"

export const listingHandlers = {
  ListingGet: ({ instructionId }) => withActor((actor) => listingGet(actor, instructionId)),
  ListingUpdateMaterialInfo: ({ listingId, materialInfo, primaryPhotoMediaId }) =>
    withActor((actor) =>
      listingUpdateMaterialInfo(actor, {
        listingId,
        materialInfo,
        ...(primaryPhotoMediaId === undefined ? {} : { primaryPhotoMediaId }),
      }),
    ),
  ListingSetMarketState: (input) => withActor((actor) => listingSetMarketState(actor, input)),
} satisfies Pick<
  AgencyHandlers,
  "ListingGet" | "ListingUpdateMaterialInfo" | "ListingSetMarketState"
>
