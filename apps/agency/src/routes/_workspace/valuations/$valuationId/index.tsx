import { createFileRoute, useNavigate } from "@tanstack/react-router"

import { ValuationDetailScreen } from "../../../../screens/valuations/valuation-detail"
import { SectionPanel } from "../../../../screens/workspace"

export const Route = createFileRoute("/_workspace/valuations/$valuationId/")({
  component: ValuationDetailRoute,
})

function ValuationDetailRoute() {
  const { valuationId } = Route.useParams()
  const navigate = useNavigate()
  return (
    <>
      <SectionPanel />
      <ValuationDetailScreen
        onBack={() => void navigate({ to: "/valuations" })}
        onOpenVisit={(id) =>
          void navigate({ to: "/valuations/$valuationId/visit", params: { valuationId: id } })
        }
        valuationId={valuationId}
      />
    </>
  )
}
