import { createFileRoute } from "@tanstack/react-router"
import { SectionPanel } from "../../../../screens/workspace"
import { TenancyDetailScreen } from "../../../../screens/tenancy-detail"

export const Route = createFileRoute("/_workspace/lettings/applications/$applicationId")({
  component: Detail,
})
function Detail() {
  const { applicationId } = Route.useParams()
  return (
    <>
      <SectionPanel />
      <TenancyDetailScreen
        key={applicationId}
        target={{ kind: "application", id: applicationId }}
      />
    </>
  )
}
