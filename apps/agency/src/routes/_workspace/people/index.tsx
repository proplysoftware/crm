import { createFileRoute } from "@tanstack/react-router"

import { PeopleRouteView } from "../../../screens/workspace"

export const Route = createFileRoute("/_workspace/people/")({
  component: PeopleRouteView,
})
