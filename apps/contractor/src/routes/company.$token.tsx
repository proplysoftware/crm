import { createFileRoute } from "@tanstack/react-router"
import { RenewalScreen } from "../screens/repairs"
export const Route = createFileRoute("/company/$token")({
  component: function PrivateRenewal() {
    const { token } = Route.useParams()
    return <RenewalScreen key={token} token={token} />
  },
})
