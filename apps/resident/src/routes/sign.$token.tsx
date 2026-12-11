import { createFileRoute } from "@tanstack/react-router"
import { SigningScreen } from "../screens/signing"
export const Route = createFileRoute("/sign/$token")({
  component: function DocumentRoute() {
    const { token } = Route.useParams()
    return <SigningScreen token={token} key={token} copy={false} />
  },
})
