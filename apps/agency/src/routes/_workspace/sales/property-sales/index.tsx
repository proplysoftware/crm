import { createFileRoute } from "@tanstack/react-router"
import { SalesProgressionRouteView } from "../../../../screens/workspace"

export const Route = createFileRoute("/_workspace/sales/property-sales/")({
  component: SalesRoute,
})
function SalesRoute() {
  return <SalesProgressionRouteView view="progression" />
}
