import { createFileRoute } from "@tanstack/react-router"
import { PropertySaleRouteView } from "../../../../screens/workspace"

export const Route = createFileRoute("/_workspace/sales/property-sales/$saleId")({
  component: SalesRoute,
})
function SalesRoute() {
  const { saleId } = Route.useParams()
  return <PropertySaleRouteView saleId={saleId} />
}
