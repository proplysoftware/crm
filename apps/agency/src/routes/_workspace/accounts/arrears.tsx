import { createFileRoute } from "@tanstack/react-router"

import { RentArrearsRouteView } from "../../../screens/workspace"

export const Route = createFileRoute("/_workspace/accounts/arrears")({
  component: RentArrearsRouteView,
})
