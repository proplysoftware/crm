import { createFileRoute } from "@tanstack/react-router"

import { CommsHubRouteView } from "../../../screens/workspace"

export const Route = createFileRoute("/_workspace/comms/")({
  component: CommsHubRouteView,
})
