import { createFileRoute } from "@tanstack/react-router"

import { TenancyDetailRouteView } from "../../../screens/workspace"

export const Route = createFileRoute("/_workspace/tenancies/$tenancyId")({
  component: TenancyDetailRoute,
})

function TenancyDetailRoute() {
  const { tenancyId } = Route.useParams()
  return <TenancyDetailRouteView tenancyId={tenancyId} />
}
