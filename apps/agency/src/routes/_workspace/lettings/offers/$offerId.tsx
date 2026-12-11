import { createFileRoute } from "@tanstack/react-router"
import { SectionPanel } from "../../../../screens/workspace"
import { TenancyDetailScreen } from "../../../../screens/tenancy-detail"

export const Route = createFileRoute("/_workspace/lettings/offers/$offerId")({ component: Detail })
function Detail() {
  const { offerId } = Route.useParams()
  return (
    <>
      <SectionPanel />
      <TenancyDetailScreen key={offerId} target={{ kind: "offer", id: offerId }} />
    </>
  )
}
