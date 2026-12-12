import { createFileRoute } from "@tanstack/react-router"
import { OwnerPrivacyMeta } from "../screens/owner-common"
import { ViewingResponseScreen } from "../screens/viewing-response"

export const Route = createFileRoute("/viewing/$token")({
  component: function ViewingRoute() {
    const { token } = Route.useParams()
    return (
      <>
        <OwnerPrivacyMeta />
        <ViewingResponseScreen token={token} key={token} />
      </>
    )
  },
})
