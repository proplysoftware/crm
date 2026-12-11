import { Effect } from "effect"

import {
  Forbidden,
  type StaffActor,
  type StaffPermission,
  type StaffRole,
} from "@proply/contracts/appraisal"
import type { DomainEvent } from "@proply/contracts/events"

export const hasBranchAccess = (actor: StaffActor, branchId: string): boolean =>
  actor.branchIds.some((id) => id === branchId)

export const hasPermission = (actor: StaffActor, permission: StaffPermission): boolean =>
  actor.permissions.includes(permission)

export const hasRole = (actor: StaffActor, roles: ReadonlyArray<StaffRole>): boolean =>
  roles.includes(actor.role)

export const requireBranchAccess = (
  actor: StaffActor,
  branchId: string,
): Effect.Effect<void, Forbidden> =>
  hasBranchAccess(actor, branchId)
    ? Effect.void
    : Effect.fail(new Forbidden({ reason: "You do not have access to this branch." }))

export const requirePermission = (
  actor: StaffActor,
  permission: StaffPermission,
): Effect.Effect<void, Forbidden> =>
  hasPermission(actor, permission)
    ? Effect.void
    : Effect.fail(new Forbidden({ reason: `Requires the ${permission} permission.` }))

export const requireRole = (
  actor: StaffActor,
  roles: ReadonlyArray<StaffRole>,
): Effect.Effect<void, Forbidden> =>
  hasRole(actor, roles)
    ? Effect.void
    : Effect.fail(new Forbidden({ reason: `Role ${actor.role} is not permitted.` }))

export const eventVisibleTo = (actor: StaffActor, event: DomainEvent): boolean => {
  switch (event.kind) {
    case "heartbeat":
      return true
    case "chat.message":
      return false
    case "entity.changed": {
      if (event.organisationId !== actor.organisationId) return false
      if (event.entity === "ledger" && !hasRole(actor, ["accounts", "manager", "admin"]))
        return false
      if (event.entity === "complaint" && !hasRole(actor, ["manager", "admin"])) return false
      if (event.audience === "restricted") return hasPermission(actor, "nominated_officer")
      return event.branchId === null || hasBranchAccess(actor, event.branchId)
    }
  }
}

export const Policy = {
  hasBranchAccess,
  hasPermission,
  hasRole,
  requireBranchAccess,
  requirePermission,
  requireRole,
  eventVisibleTo,
} as const
