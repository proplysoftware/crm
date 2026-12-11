import { createFileRoute } from "@tanstack/react-router"

import { TasksRouteView } from "../../../screens/workspace"

export const Route = createFileRoute("/_workspace/tasks/")({
  component: TasksRouteView,
})
