import {
  verificationList,
  verificationRecordManual,
  verificationRequest,
  verificationResolve,
} from "@proply/core/appraisal/services/verifications"

import { type AgencyHandlers, withActor } from "../shared"

export const verificationHandlers = {
  VerificationRequest: ({ instructionId, partyId, subjectRole, provider, channels }) =>
    withActor((actor) =>
      verificationRequest(actor, {
        instructionId,
        partyId,
        subjectRole,
        channels,
        ...(provider === undefined ? {} : { provider }),
      }),
    ),
  VerificationList: ({ instructionId }) =>
    withActor((actor) => verificationList(actor, instructionId)),
  VerificationRecordManual: (input) => withActor((actor) => verificationRecordManual(actor, input)),
  VerificationResolve: (input) => withActor((actor) => verificationResolve(actor, input)),
} satisfies Pick<
  AgencyHandlers,
  "VerificationRequest" | "VerificationList" | "VerificationRecordManual" | "VerificationResolve"
>
