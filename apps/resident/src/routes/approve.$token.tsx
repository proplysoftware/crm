import { createFileRoute } from "@tanstack/react-router"
import { RepairsScreen } from "../screens/repairs"
export const Route = createFileRoute("/approve/$token")({
  component: function PrivateRepair() {
    const { token } = Route.useParams()
    return <RepairsScreen key={token} token={token} />
  },
})
