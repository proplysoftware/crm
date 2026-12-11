import { createFileRoute } from "@tanstack/react-router"

import { LandlordPayoutsRouteView } from "../../../screens/workspace"

export const Route = createFileRoute("/_workspace/accounts/payouts")({
  component: LandlordPayoutsRouteView,
})
