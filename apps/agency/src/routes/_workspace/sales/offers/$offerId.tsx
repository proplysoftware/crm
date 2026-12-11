import { createFileRoute } from "@tanstack/react-router"

import { SalesOfferDetailRouteView } from "../../../../screens/workspace"

export const Route = createFileRoute("/_workspace/sales/offers/$offerId")({
  component: SalesOfferDetailRoute,
})

function SalesOfferDetailRoute() {
  const { offerId } = Route.useParams()
  return <SalesOfferDetailRouteView offerId={offerId} />
}
