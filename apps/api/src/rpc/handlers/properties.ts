import {
  partySearch,
  propertyCorrectIntelligence,
  propertyRecordEpcStatus,
  propertyRefreshIntelligence,
  propertySearch,
} from "@proply/core/appraisal/services/properties"

import { type AgencyHandlers, withActor } from "../shared"

export const propertyHandlers = {
  PropertySearch: ({ query, limit }) => withActor((actor) => propertySearch(actor, query, limit)),
  PartySearch: ({ query, limit }) => withActor((actor) => partySearch(actor, query, limit)),
  PropertyRefreshIntelligence: ({ propertyId }) =>
    withActor((actor) => propertyRefreshIntelligence(actor, propertyId)),
  PropertyCorrectIntelligence: (correction) =>
    withActor((actor) => propertyCorrectIntelligence(actor, correction)),
  PropertyRecordEpcStatus: (input) => withActor((actor) => propertyRecordEpcStatus(actor, input)),
} satisfies Pick<
  AgencyHandlers,
  | "PropertySearch"
  | "PartySearch"
  | "PropertyRefreshIntelligence"
  | "PropertyCorrectIntelligence"
  | "PropertyRecordEpcStatus"
>
