import { createFileRoute, useNavigate } from "@tanstack/react-router"

import { VisitCaptureScreen } from "../../../../screens/valuations/visit-capture"

export const Route = createFileRoute("/_workspace/valuations/$valuationId/visit")({
  component: VisitCaptureRoute,
})

function VisitCaptureRoute() {
  const { valuationId } = Route.useParams()
  const navigate = useNavigate()
  return (
    <VisitCaptureScreen
      onBack={() => void navigate({ to: "/valuations/$valuationId", params: { valuationId } })}
      valuationId={valuationId}
    />
  )
}
