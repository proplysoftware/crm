import {
  valuationListComparables,
  valuationSetComparables,
  valuationSuggestComparables,
} from "@proply/core/appraisal/services/comparables"

import { type AgencyHandlers, withActor } from "../shared"

export const comparableHandlers = {
  ValuationSuggestComparables: ({ valuationId, leg }) =>
    withActor((actor) => valuationSuggestComparables(actor, valuationId, leg)),
  ValuationSetComparables: ({ valuationId, leg, selections }) =>
    withActor((actor) => valuationSetComparables(actor, valuationId, leg, selections)),
  ValuationListComparables: ({ valuationId }) =>
    withActor((actor) => valuationListComparables(actor, valuationId)),
} satisfies Pick<
  AgencyHandlers,
  "ValuationSuggestComparables" | "ValuationSetComparables" | "ValuationListComparables"
>
