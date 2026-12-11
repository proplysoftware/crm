import { createFileRoute } from "@tanstack/react-router"

import { ContractorsRouteView } from "../../../screens/workspace"

export const Route = createFileRoute("/_workspace/contractors/")({
  component: ContractorsRouteView,
})
