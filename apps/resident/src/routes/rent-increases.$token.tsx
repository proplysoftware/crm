import { createFileRoute } from "@tanstack/react-router"
import { OwnerPrivacyMeta } from "../screens/owner-common"
import { RentReviewScreen } from "../screens/rent-review"

export const Route = createFileRoute("/rent-increases/$token")({
  component: function RentReviewRoute() {
    const { token } = Route.useParams()
    return (
      <>
        <OwnerPrivacyMeta />
        <RentReviewScreen key={token} token={token} />
      </>
    )
  },
})
