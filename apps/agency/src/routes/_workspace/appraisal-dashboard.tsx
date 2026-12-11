import { createFileRoute } from "@tanstack/react-router"

import { AppraisalDashboardScreen } from "../../screens/appraisal-dashboard/dashboard-screen"
import { SectionPanel } from "../../screens/workspace"

export const Route = createFileRoute("/_workspace/appraisal-dashboard")({
  component: AppraisalDashboardRoute,
})

function AppraisalDashboardRoute() {
  return (
    <>
      <SectionPanel />
      <AppraisalDashboardScreen />
    </>
  )
}
