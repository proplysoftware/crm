import {
  reportApprove,
  reportListVersions,
  reportPublish,
  reportRequestApproval,
  reportReturn,
  reportRevoke,
  reportSaveDraft,
} from "@proply/core/appraisal/services/reports"

import { type AgencyHandlers, withActor } from "../shared"

export const reportHandlers = {
  ReportSaveDraft: ({ valuationId, mode, marketingPlanCopy }) =>
    withActor((actor) =>
      reportSaveDraft(actor, {
        valuationId,
        mode,
        ...(marketingPlanCopy === undefined ? {} : { marketingPlanCopy }),
      }),
    ),
  ReportListVersions: ({ valuationId }) =>
    withActor((actor) => reportListVersions(actor, valuationId)),
  ReportRequestApproval: ({ reportVersionId }) =>
    withActor((actor) => reportRequestApproval(actor, reportVersionId)),
  ReportApprove: ({ reportVersionId }) =>
    withActor((actor) => reportApprove(actor, reportVersionId)),
  ReportReturn: ({ reportVersionId, comment }) =>
    withActor((actor) => reportReturn(actor, { reportVersionId, comment })),
  ReportPublish: ({ reportVersionId, channels }) =>
    withActor((actor) => reportPublish(actor, { reportVersionId, channels })),
  ReportRevoke: ({ reportVersionId, reason }) =>
    withActor((actor) => reportRevoke(actor, { reportVersionId, reason })),
} satisfies Pick<
  AgencyHandlers,
  | "ReportSaveDraft"
  | "ReportListVersions"
  | "ReportRequestApproval"
  | "ReportApprove"
  | "ReportReturn"
  | "ReportPublish"
  | "ReportRevoke"
>
