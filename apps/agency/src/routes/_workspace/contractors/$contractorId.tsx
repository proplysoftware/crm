import { createFileRoute } from "@tanstack/react-router"

import { ContractorDetailRouteView } from "../../../screens/workspace"

export const Route = createFileRoute("/_workspace/contractors/$contractorId")({
  component: ContractorDetailRoute,
})

function ContractorDetailRoute() {
  const { contractorId } = Route.useParams()
  return <ContractorDetailRouteView contractorId={contractorId} />
}
