import { createFileRoute } from "@tanstack/react-router"

import { OwnerPrivacyMeta } from "../screens/owner-common"
import { OwnerPackScreen } from "../screens/owner-pack"

export const Route = createFileRoute("/pack/$token")({
  component: function PackRoute() {
    const { token } = Route.useParams()
    return (
      <>
        <OwnerPrivacyMeta />
        <OwnerPackScreen key={token} token={token} />
      </>
    )
  },
})
