import { createFileRoute } from "@tanstack/react-router"
import { SectionPanel } from "../../../../screens/workspace"
import { TenanciesScreen } from "../../../../screens/tenancies"

export const Route = createFileRoute("/_workspace/lettings/applications/")({ component: List })
function List() {
  return (
    <>
      <SectionPanel />
      <TenanciesScreen kind="application" />
    </>
  )
}
