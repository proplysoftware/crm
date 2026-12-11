import { createFileRoute } from "@tanstack/react-router"

import { AccountsOverviewRouteView } from "../../../screens/workspace"

export const Route = createFileRoute("/_workspace/accounts/")({
  component: AccountsOverviewRouteView,
})
