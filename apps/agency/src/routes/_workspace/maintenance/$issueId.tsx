import { createFileRoute } from "@tanstack/react-router"

import { MaintenanceDetailRouteView } from "../../../screens/workspace"

export const Route = createFileRoute("/_workspace/maintenance/$issueId")({
  component: MaintenanceDetailRoute,
})

function MaintenanceDetailRoute() {
  const { issueId } = Route.useParams()
  return <MaintenanceDetailRouteView issueId={issueId} />
}
