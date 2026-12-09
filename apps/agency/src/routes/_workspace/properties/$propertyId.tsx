import { createFileRoute } from "@tanstack/react-router"

import { PropertyDetailRouteView } from "../../../screens/workspace"

export const Route = createFileRoute("/_workspace/properties/$propertyId")({
  component: PropertyDetailRoute,
})

function PropertyDetailRoute() {
  const { propertyId } = Route.useParams()
  return <PropertyDetailRouteView propertyId={propertyId} />
}
