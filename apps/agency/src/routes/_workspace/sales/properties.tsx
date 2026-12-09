import { createFileRoute } from "@tanstack/react-router"

import { PropertiesRouteView } from "../../../screens/workspace"

export const Route = createFileRoute("/_workspace/sales/properties")({
  component: () => <PropertiesRouteView mode="sale" />,
})
