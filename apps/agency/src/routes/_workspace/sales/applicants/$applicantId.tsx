import { createFileRoute } from "@tanstack/react-router"

import { SalesApplicantDetailRouteView } from "../../../../screens/workspace"

export const Route = createFileRoute("/_workspace/sales/applicants/$applicantId")({
  component: SalesApplicantDetailRoute,
})

function SalesApplicantDetailRoute() {
  const { applicantId } = Route.useParams()
  return <SalesApplicantDetailRouteView applicantId={applicantId} />
}
