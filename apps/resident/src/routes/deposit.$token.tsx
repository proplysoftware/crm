import { createFileRoute } from "@tanstack/react-router"
import { OwnerPrivacyMeta } from "../screens/owner-common"
import { DepositReviewScreen } from "../screens/deposit-review"

export const Route = createFileRoute("/deposit/$token")({
  component: function DepositReviewRoute() {
    const { token } = Route.useParams()
    return (
      <>
        <OwnerPrivacyMeta />
        <DepositReviewScreen key={token} token={token} />
      </>
    )
  },
})
