import { createFileRoute } from "@tanstack/react-router"

import { PersonDetailRouteView } from "../../../screens/workspace"

export const Route = createFileRoute("/_workspace/people/$personId")({
  component: PersonDetailRoute,
})

function PersonDetailRoute() {
  const { personId } = Route.useParams()
  return <PersonDetailRouteView personId={personId} />
}
