import { createFileRoute } from "@tanstack/react-router"

import { ComplaintDetailRouteView } from "../../../screens/workspace"

export const Route = createFileRoute("/_workspace/complaints/$complaintId")({
  component: ComplaintDetailRoute,
})

function ComplaintDetailRoute() {
  const { complaintId } = Route.useParams()
  return <ComplaintDetailRouteView complaintId={complaintId} />
}
