import {
  complianceDecide,
  complianceGetVerificationDetail,
  complianceListHolds,
  complianceListSanctionsReviews,
  complianceReportSuspicion,
  complianceReviewSanctions,
} from "@proply/core/appraisal/services/compliance"

import { type AgencyHandlers, withActor } from "../shared"

export const complianceHandlers = {
  ComplianceReportSuspicion: (input) =>
    withActor((actor) => complianceReportSuspicion(actor, input)),
  ComplianceListHolds: ({ status }) => withActor((actor) => complianceListHolds(actor, status)),
  ComplianceDecide: (input) => withActor((actor) => complianceDecide(actor, input)),
  ComplianceReviewSanctions: (input) =>
    withActor((actor) => complianceReviewSanctions(actor, input)),
  ComplianceListSanctionsReviews: () => withActor(complianceListSanctionsReviews),
  ComplianceGetVerificationDetail: ({ verificationId }) =>
    withActor((actor) => complianceGetVerificationDetail(actor, verificationId)),
} satisfies Pick<
  AgencyHandlers,
  | "ComplianceReportSuspicion"
  | "ComplianceListHolds"
  | "ComplianceDecide"
  | "ComplianceReviewSanctions"
  | "ComplianceListSanctionsReviews"
  | "ComplianceGetVerificationDetail"
>
