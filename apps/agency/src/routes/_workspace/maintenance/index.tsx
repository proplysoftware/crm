import { createFileRoute } from "@tanstack/react-router"

import { MaintenanceRouteView } from "../../../screens/workspace"

export const Route = createFileRoute("/_workspace/maintenance/")({
  component: MaintenanceRouteView,
})
