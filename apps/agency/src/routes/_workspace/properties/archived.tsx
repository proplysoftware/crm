import { createFileRoute } from "@tanstack/react-router"

import { PropertiesRouteView } from "../../../screens/workspace"

export const Route = createFileRoute("/_workspace/properties/archived")({
  component: () => <PropertiesRouteView mode="archived" />,
})
