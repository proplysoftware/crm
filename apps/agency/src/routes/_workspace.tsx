import { useQueryClient } from "@tanstack/react-query"
import { createFileRoute } from "@tanstack/react-router"

import { useRealtimeInvalidation } from "@proply/client/realtime"

import { apiOrigin } from "../lib/rpc"
import { RequireWorkspace } from "../screens/auth"
import { WorkspaceLayout } from "../screens/workspace"

export const Route = createFileRoute("/_workspace")({
  component: GuardedWorkspace,
})

function RealtimeInvalidation() {
  const queryClient = useQueryClient()
  useRealtimeInvalidation(apiOrigin, queryClient)
  return null
}

function GuardedWorkspace() {
  return (
    <RequireWorkspace>
      <RealtimeInvalidation />
      <WorkspaceLayout />
    </RequireWorkspace>
  )
}
