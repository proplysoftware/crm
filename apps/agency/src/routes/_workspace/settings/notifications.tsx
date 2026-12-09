import { createFileRoute } from "@tanstack/react-router"

import { SettingsRouteView } from "../../../screens/workspace"

export const Route = createFileRoute("/_workspace/settings/notifications")({
  component: () => <SettingsRouteView section="notifications" />,
})
