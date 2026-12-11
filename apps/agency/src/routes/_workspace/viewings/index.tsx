import { Schema } from "effect"
import { ShortText } from "@proply/contracts/appraisal"
import { createFileRoute } from "@tanstack/react-router"

import { ViewingsHubRouteView } from "../../../screens/workspace"

export const Route = createFileRoute("/_workspace/viewings/")({
  validateSearch: Schema.decodeUnknownSync(
    Schema.Struct({
      postcode: Schema.optionalKey(ShortText),
      tab: Schema.optionalKey(Schema.Literals(["follow", "diary"])),
    }),
  ),
  component: function ViewingsRoute() {
    const { tab, postcode } = Route.useSearch()
    return <ViewingsHubRouteView start={tab} postcode={postcode} />
  },
})
