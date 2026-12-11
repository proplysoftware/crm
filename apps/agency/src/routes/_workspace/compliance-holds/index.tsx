import { createFileRoute } from "@tanstack/react-router"

import { ComplianceHoldsScreen } from "../../../screens/compliance-holds/holds-screen"
import { SectionPanel } from "../../../screens/workspace"

export const Route = createFileRoute("/_workspace/compliance-holds/")({
  component: ComplianceHoldsRoute,
})

function ComplianceHoldsRoute() {
  return (
    <>
      <SectionPanel />
      <ComplianceHoldsScreen />
    </>
  )
}
