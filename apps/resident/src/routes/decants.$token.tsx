import { createFileRoute } from "@tanstack/react-router"
import { DecantReplyScreen } from "../screens/decants"
export const Route = createFileRoute("/decants/$token")({
  component: function DecantReplyRoute() {
    const { token } = Route.useParams()
    return <DecantReplyScreen key={token} token={token} />
  },
})
