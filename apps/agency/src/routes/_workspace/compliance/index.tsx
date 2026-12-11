import { createFileRoute } from "@tanstack/react-router"

import { ComplianceRouteView } from "../../../screens/workspace"

export const Route = createFileRoute("/_workspace/compliance/")({
  component: ComplianceRouteView,
})
