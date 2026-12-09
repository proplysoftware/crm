import { createFileRoute } from "@tanstack/react-router"

import { SettingsRouteView } from "../../../screens/workspace"

export const Route = createFileRoute("/_workspace/settings/security")({
  component: () => <SettingsRouteView section="security" />,
})
