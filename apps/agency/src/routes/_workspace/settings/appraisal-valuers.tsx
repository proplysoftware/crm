import { createFileRoute } from "@tanstack/react-router"

import { ValuerProfilesScreen } from "../../../screens/appraisal-settings/valuer-profiles"

export const Route = createFileRoute("/_workspace/settings/appraisal-valuers")({
  component: ValuerProfilesScreen,
})
