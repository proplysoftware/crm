import { createFileRoute } from "@tanstack/react-router"

import { PropertiesRouteView } from "../../../screens/workspace"

export const Route = createFileRoute("/_workspace/properties/")({
  component: () => <PropertiesRouteView mode="all" />,
})
