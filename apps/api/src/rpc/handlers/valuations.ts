import {
  valuationAddLeg,
  valuationBook,
  valuationCancel,
  valuationCancelLeg,
  valuationCheckIn,
  valuationCheckOut,
  valuationComplete,
  valuationConfirm,
  valuationConvertToInstructions,
  valuationDeferLeg,
  valuationGet,
  valuationList,
  valuationMarkLegLost,
  valuationRebook,
  valuationRecordNoShow,
  valuationReschedule,
  valuationUpdateLettingsLeg,
  valuationUpdateSalesLeg,
  valuationUpsertCompetitorListing,
} from "@proply/core/appraisal/services/valuations"

import { type AgencyHandlers, withActor } from "../shared"

export const valuationHandlers = {
  ValuationList: (filter) => withActor((actor) => valuationList(actor, filter)),
  ValuationGet: ({ valuationId }) => withActor((actor) => valuationGet(actor, valuationId)),
  ValuationBook: (input) => withActor((actor) => valuationBook(actor, input)),
  ValuationConfirm: ({ valuationId, expectedVersion }) =>
    withActor((actor) => valuationConfirm(actor, valuationId, expectedVersion)),
  ValuationReschedule: ({ valuationId, expectedVersion, slot }) =>
    withActor((actor) => valuationReschedule(actor, valuationId, expectedVersion, slot)),
  ValuationCancel: (input) => withActor((actor) => valuationCancel(actor, input)),
  ValuationCheckIn: ({ valuationId }) => withActor((actor) => valuationCheckIn(actor, valuationId)),
  ValuationCheckOut: ({ valuationId }) =>
    withActor((actor) => valuationCheckOut(actor, valuationId)),
  ValuationRecordNoShow: ({ valuationId, expectedVersion, reason }) =>
    withActor((actor) => valuationRecordNoShow(actor, valuationId, expectedVersion, reason)),
  ValuationRebook: ({ valuationId, expectedVersion, slot }) =>
    withActor((actor) => valuationRebook(actor, valuationId, expectedVersion, slot)),
  ValuationComplete: ({ valuationId, expectedVersion }) =>
    withActor((actor) => valuationComplete(actor, valuationId, expectedVersion)),
  ValuationAddLeg: (input) => withActor((actor) => valuationAddLeg(actor, input)),
  ValuationCancelLeg: (input) => withActor((actor) => valuationCancelLeg(actor, input)),
  ValuationUpdateSalesLeg: (input) => withActor((actor) => valuationUpdateSalesLeg(actor, input)),
  ValuationUpdateLettingsLeg: (input) =>
    withActor((actor) => valuationUpdateLettingsLeg(actor, input)),
  ValuationDeferLeg: (input) => withActor((actor) => valuationDeferLeg(actor, input)),
  ValuationMarkLegLost: (input) => withActor((actor) => valuationMarkLegLost(actor, input)),
  ValuationUpsertCompetitorListing: (input) =>
    withActor((actor) => valuationUpsertCompetitorListing(actor, input)),
  ValuationConvertToInstructions: (input) =>
    withActor((actor) => valuationConvertToInstructions(actor, input)),
} satisfies Pick<
  AgencyHandlers,
  | "ValuationList"
  | "ValuationGet"
  | "ValuationBook"
  | "ValuationConfirm"
  | "ValuationReschedule"
  | "ValuationCancel"
  | "ValuationCheckIn"
  | "ValuationCheckOut"
  | "ValuationRecordNoShow"
  | "ValuationRebook"
  | "ValuationComplete"
  | "ValuationAddLeg"
  | "ValuationCancelLeg"
  | "ValuationUpdateSalesLeg"
  | "ValuationUpdateLettingsLeg"
  | "ValuationDeferLeg"
  | "ValuationMarkLegLost"
  | "ValuationUpsertCompetitorListing"
  | "ValuationConvertToInstructions"
>
