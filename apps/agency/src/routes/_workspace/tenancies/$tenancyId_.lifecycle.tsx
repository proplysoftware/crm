import { createFileRoute } from "@tanstack/react-router"
import { SectionPanel } from "../../../screens/workspace"
import { TenancyLifecycleScreen } from "../../../screens/tenancy-lifecycle"
export const Route = createFileRoute("/_workspace/tenancies/$tenancyId_/lifecycle")({
  component: function TenancyLifecycleRoute() {
    const { tenancyId } = Route.useParams()
    return (
      <>
        <SectionPanel />
        <TenancyLifecycleScreen key={tenancyId} tenancyId={tenancyId} />
      </>
    )
  },
})
