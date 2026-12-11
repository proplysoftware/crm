import { createFileRoute } from "@tanstack/react-router"

import { TenanciesRouteView } from "../../../screens/workspace"

export const Route = createFileRoute("/_workspace/tenancies/")({
  component: TenanciesRouteView,
})
