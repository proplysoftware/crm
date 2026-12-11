import {
  valuationGetPrep,
  valuationGetVisit,
  valuationSaveVisit,
} from "@proply/core/appraisal/services/visits"

import { type AgencyHandlers, withActor } from "../shared"

export const visitHandlers = {
  ValuationGetPrep: ({ valuationId }) => withActor((actor) => valuationGetPrep(actor, valuationId)),
  ValuationGetVisit: ({ valuationId }) =>
    withActor((actor) => valuationGetVisit(actor, valuationId)),
  ValuationSaveVisit: ({ valuationId, expectedVersion, visit }) =>
    withActor((actor) => valuationSaveVisit(actor, valuationId, expectedVersion, visit)),
} satisfies Pick<AgencyHandlers, "ValuationGetPrep" | "ValuationGetVisit" | "ValuationSaveVisit">
