import { createFileRoute } from "@tanstack/react-router"

import { DecantsHubRouteView } from "../../../screens/workspace"

export const Route = createFileRoute("/_workspace/tenancies/decants")({
  component: DecantsHubRouteView,
})
