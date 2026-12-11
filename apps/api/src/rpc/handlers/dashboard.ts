import { dashboardStats } from "@proply/core/appraisal/services/dashboard"

import { type AgencyHandlers, withActor } from "../shared"

export const dashboardHandlers = {
  DashboardStats: (input) => withActor((actor) => dashboardStats(actor, input)),
} satisfies Pick<AgencyHandlers, "DashboardStats">
