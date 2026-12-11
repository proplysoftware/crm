import { Effect } from "effect"

import type {
  AppointmentStatus,
  NoShowReason,
  PreconditionFailed,
} from "@proply/contracts/appraisal"

import { APPOINTMENTS } from "../config"
import { addMs, msBetween } from "./dates"
import { preconditionFailed } from "./failures"

const NEXT_STATUSES: { readonly [S in AppointmentStatus]: ReadonlyArray<AppointmentStatus> } = {
  provisional: ["booked", "cancelled"],
  booked: ["completed", "not_attended", "cancelled", "booked"],
  completed: [],
  not_attended: ["booked"],
  cancelled: ["booked"],
}

export const checkAppointmentTransition = (
  from: AppointmentStatus,
  to: AppointmentStatus,
): Effect.Effect<void, PreconditionFailed> =>
  NEXT_STATUSES[from].includes(to)
    ? Effect.void
    : preconditionFailed("INVALID_TRANSITION", "The appointment cannot move to that status.", [
        from,
        to,
      ])

export const noShowAllowedAt = (startAt: Date): Date => addMs(startAt, APPOINTMENTS.noShowWaitMs)

export const checkNoShow = (startAt: Date, now: Date): Effect.Effect<void, PreconditionFailed> =>
  now.getTime() >= noShowAllowedAt(startAt).getTime()
    ? Effect.void
    : preconditionFailed("NO_SHOW_TOO_EARLY", "Wait a little longer before recording a no-show.", [
        noShowAllowedAt(startAt).toISOString(),
      ])

export const noShowCountsTowardEscalation = (reason: NoShowReason): boolean =>
  reason !== "wrong_address_or_time"

export const noShowEscalationDue = (input: {
  readonly noShowCount: number
  readonly lastNoShowAt: Date | null
  readonly hasFutureAppointment: boolean
  readonly now: Date
}): boolean => {
  if (input.noShowCount >= APPOINTMENTS.noShowMaxRebooks) return true
  if (input.lastNoShowAt === null || input.hasFutureAppointment) return false
  return msBetween(input.lastNoShowAt, input.now) >= APPOINTMENTS.noShowRebookWindowMs
}

export const loneWorkerOverdue = (input: {
  readonly endAt: Date
  readonly arrivedAt: Date | null
  readonly departedAt: Date | null
  readonly alertedAt: Date | null
  readonly now: Date
}): boolean =>
  input.arrivedAt !== null &&
  input.departedAt === null &&
  input.alertedAt === null &&
  msBetween(input.endAt, input.now) >= APPOINTMENTS.loneWorkerOverdueMs
