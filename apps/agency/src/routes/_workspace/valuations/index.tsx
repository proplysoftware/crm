import { createFileRoute, useNavigate } from "@tanstack/react-router"

import { ValuationsListScreen } from "../../../screens/valuations/valuations-list"
import { SectionPanel } from "../../../screens/workspace"

export const Route = createFileRoute("/_workspace/valuations/")({
  component: ValuationsRoute,
})

function ValuationsRoute() {
  const navigate = useNavigate()
  return (
    <>
      <SectionPanel />
      <ValuationsListScreen
        onOpenValuation={(valuationId) =>
          void navigate({ to: "/valuations/$valuationId", params: { valuationId } })
        }
      />
    </>
  )
}
