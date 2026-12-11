import { createFileRoute } from "@tanstack/react-router"

import { LettingsApplicantDetailRouteView } from "../../../../screens/workspace"

export const Route = createFileRoute("/_workspace/lettings/applicants/$applicantId")({
  component: LettingsApplicantDetailRoute,
})

function LettingsApplicantDetailRoute() {
  const { applicantId } = Route.useParams()
  return <LettingsApplicantDetailRouteView applicantId={applicantId} />
}
