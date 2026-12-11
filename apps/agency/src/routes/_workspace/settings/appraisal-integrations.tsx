import { createFileRoute } from "@tanstack/react-router"

import { IntegrationsScreen } from "../../../screens/appraisal-settings/integrations"

export const Route = createFileRoute("/_workspace/settings/appraisal-integrations")({
  component: IntegrationsScreen,
})
