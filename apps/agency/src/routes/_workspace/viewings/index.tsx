import { createFileRoute } from "@tanstack/react-router"

import { ViewingsHubRouteView } from "../../../screens/workspace"

export const Route = createFileRoute("/_workspace/viewings/")({
  component: ViewingsHubRouteView,
})
