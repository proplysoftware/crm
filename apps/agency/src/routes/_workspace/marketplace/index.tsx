import { createFileRoute } from "@tanstack/react-router"

import { MarketplacePortalsRouteView } from "../../../screens/workspace"

export const Route = createFileRoute("/_workspace/marketplace/")({
  component: MarketplacePortalsRouteView,
})
