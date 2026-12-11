import { createFileRoute } from "@tanstack/react-router"

import { ValuationsHubRouteView } from "../../../screens/workspace"

export const Route = createFileRoute("/_workspace/valuations/")({
  component: ValuationsHubRouteView,
})
