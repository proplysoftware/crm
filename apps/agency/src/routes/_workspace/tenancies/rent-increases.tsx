import { createFileRoute } from "@tanstack/react-router"

import { RentIncreasesRouteView } from "../../../screens/workspace"

export const Route = createFileRoute("/_workspace/tenancies/rent-increases")({
  component: RentIncreasesRouteView,
})
