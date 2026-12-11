import {
  instructionEvaluateGates,
  instructionGet,
  instructionList,
  instructionRecordFinanceSetup,
  instructionRecordOwnershipVerified,
  instructionRecordSigned,
  instructionRevoke,
} from "@proply/core/appraisal/services/instructions"

import { type AgencyHandlers, withActor } from "../shared"

export const instructionHandlers = {
  InstructionList: ({ valuationId, propertyId }) =>
    withActor((actor) =>
      instructionList(actor, {
        ...(valuationId === undefined ? {} : { valuationId }),
        ...(propertyId === undefined ? {} : { propertyId }),
      }),
    ),
  InstructionGet: ({ instructionId }) => withActor((actor) => instructionGet(actor, instructionId)),
  InstructionRecordSigned: (input) => withActor((actor) => instructionRecordSigned(actor, input)),
  InstructionRecordOwnershipVerified: (input) =>
    withActor((actor) => instructionRecordOwnershipVerified(actor, input)),
  InstructionRecordFinanceSetup: (input) =>
    withActor((actor) => instructionRecordFinanceSetup(actor, input)),
  InstructionRevoke: (input) => withActor((actor) => instructionRevoke(actor, input)),
  InstructionEvaluateGates: ({ instructionId }) =>
    withActor((actor) => instructionEvaluateGates(actor, instructionId)),
} satisfies Pick<
  AgencyHandlers,
  | "InstructionList"
  | "InstructionGet"
  | "InstructionRecordSigned"
  | "InstructionRecordOwnershipVerified"
  | "InstructionRecordFinanceSetup"
  | "InstructionRevoke"
  | "InstructionEvaluateGates"
>
