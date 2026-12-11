import { createFileRoute } from "@tanstack/react-router"

import { LettingsApplicantsRouteView } from "../../../../screens/workspace"

export const Route = createFileRoute("/_workspace/lettings/applicants/")({
  component: LettingsApplicantsRouteView,
})
