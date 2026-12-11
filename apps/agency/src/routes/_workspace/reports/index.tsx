import { createFileRoute } from "@tanstack/react-router"

import { ReportsAnalyticsRouteView } from "../../../screens/workspace"

export const Route = createFileRoute("/_workspace/reports/")({
  component: ReportsAnalyticsRouteView,
})
