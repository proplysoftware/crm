import { createFileRoute } from "@tanstack/react-router"

import { WorkspaceLayout } from "../screens/workspace"

export const Route = createFileRoute("/_workspace")({
  component: WorkspaceLayout,
})
