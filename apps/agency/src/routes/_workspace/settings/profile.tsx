import { createFileRoute } from "@tanstack/react-router"

import { SettingsRouteView } from "../../../screens/workspace"

export const Route = createFileRoute("/_workspace/settings/profile")({
  component: () => <SettingsRouteView section="profile" />,
})
