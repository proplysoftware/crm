import { createFileRoute } from "@tanstack/react-router"
import { SigningScreen } from "../screens/signing"
export const Route = createFileRoute("/doc/$token")({
  component: function DocumentRoute() {
    const { token } = Route.useParams()
    return <SigningScreen token={token} key={token} copy={true} />
  },
})
