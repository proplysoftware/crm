import type { StaffMember, UserId, Workspace } from "@proply/contracts/appraisal"
import { queryOptions, useQuery } from "@tanstack/react-query"

import { rpc } from "../../../lib/rpc"
import { QUERY_TIMING } from "./config"

export const workspaceQuery = queryOptions({
  queryKey: ["workspace"],
  queryFn: () => rpc.agency((client) => client.WorkspaceGet({})),
  staleTime: QUERY_TIMING.workspaceStaleMs,
})

export interface StaffAccess {
  readonly workspace: Workspace | undefined
  readonly me: StaffMember | undefined
  readonly isNominatedOfficer: boolean
  readonly canApprove: boolean
  readonly isManager: boolean
  readonly staffName: (userId: UserId | null | undefined) => string
}

export function useStaffAccess(): StaffAccess {
  const { data } = useQuery(workspaceQuery)
  const me = data?.me
  const isManager = me?.role === "manager" || me?.role === "admin"
  return {
    workspace: data,
    me,
    isNominatedOfficer: me?.permissions.includes("nominated_officer") ?? false,
    canApprove: isManager || (me?.permissions.includes("approve_proposals") ?? false),
    isManager,
    staffName: (userId) => {
      if (!userId) return "Unassigned"
      return data?.staff.find((member) => member.userId === userId)?.name ?? "Staff member"
    },
  }
}
