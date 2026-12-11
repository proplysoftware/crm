import { createFileRoute } from "@tanstack/react-router"

import { TaskDetailRouteView } from "../../../screens/workspace"

export const Route = createFileRoute("/_workspace/tasks/$taskId")({
  component: TaskDetailRoute,
})

function TaskDetailRoute() {
  const { taskId } = Route.useParams()
  return <TaskDetailRouteView taskId={taskId} />
}
