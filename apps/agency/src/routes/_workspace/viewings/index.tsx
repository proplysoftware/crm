import { Schema } from "effect"
import { createFileRoute } from "@tanstack/react-router"

import { ViewingsHubRouteView } from "../../../screens/workspace"

export const Route = createFileRoute("/_workspace/viewings/")({
  validateSearch: Schema.decodeUnknownSync(
    Schema.Struct({ tab: Schema.optionalKey(Schema.Literals(["follow", "diary"])) }),
  ),
  component: function ViewingsRoute() {
    const { tab } = Route.useSearch()
    return <ViewingsHubRouteView start={tab} />
  },
})
