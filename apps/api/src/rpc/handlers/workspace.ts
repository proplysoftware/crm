import { workspaceGet } from "@proply/core/appraisal/services/workspace"

import { type AgencyHandlers, withActor } from "../shared"

export const workspaceHandlers = {
  WorkspaceGet: () => withActor(workspaceGet),
} satisfies Pick<AgencyHandlers, "WorkspaceGet">
