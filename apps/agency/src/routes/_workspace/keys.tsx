import { createFileRoute } from "@tanstack/react-router"
import { ViewingsHubScreen } from "../../screens/viewings-hub"

export const Route = createFileRoute("/_workspace/keys")({
  component: function KeysRoute() {
    return <ViewingsHubScreen start="keys" />
  },
})
