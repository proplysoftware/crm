import { createFileRoute } from "@tanstack/react-router"

import { SalesApplicantsRouteView } from "../../../../screens/workspace"

export const Route = createFileRoute("/_workspace/sales/applicants/")({
  component: SalesApplicantsRouteView,
})
