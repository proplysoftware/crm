import { createFileRoute } from "@tanstack/react-router"

import { ComplaintsRouteView } from "../../../screens/workspace"

export const Route = createFileRoute("/_workspace/complaints/")({
  component: ComplaintsRouteView,
})
