import { createFileRoute } from "@tanstack/react-router"

import { ComplianceDetailRouteView } from "../../../screens/workspace"

export const Route = createFileRoute("/_workspace/compliance/$complianceId")({
  component: ComplianceDetailRoute,
})

function ComplianceDetailRoute() {
  const { complianceId } = Route.useParams()
  return <ComplianceDetailRouteView complianceId={complianceId} />
}
