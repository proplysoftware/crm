import { createFileRoute } from "@tanstack/react-router"

import { OwnerPrivacyMeta } from "../screens/owner-common"
import { OwnerProposalScreen } from "../screens/owner-proposal"

export const Route = createFileRoute("/proposal/$token")({
  component: function ProposalRoute() {
    const { token } = Route.useParams()
    return (
      <>
        <OwnerPrivacyMeta />
        <OwnerProposalScreen key={token} token={token} />
      </>
    )
  },
})
