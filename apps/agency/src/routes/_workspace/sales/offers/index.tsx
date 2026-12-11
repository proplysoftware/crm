import { createFileRoute } from "@tanstack/react-router"

import { SalesOffersRouteView } from "../../../../screens/workspace"

export const Route = createFileRoute("/_workspace/sales/offers/")({
  component: SalesOffersRouteView,
})
