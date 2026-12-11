import { Effect } from "effect"

import type { Conflict, IsoDate, LegStatus, PreconditionFailed } from "@proply/contracts/appraisal"

import { PROPOSAL } from "../config"
import { DAY_MS, WEEK_MS } from "../../units"
import { addLondonDays, londonDate } from "./dates"
import { conflict, preconditionFailed } from "./failures"

export type LegAction = "update_terms" | "publish" | "instruct" | "defer" | "mark_lost" | "cancel"

const ALLOWED_FROM: { readonly [A in LegAction]: ReadonlyArray<LegStatus> } = {
  update_terms: ["pending", "completed", "awaiting_response", "deferred"],
  publish: ["completed", "awaiting_response"],
  instruct: ["pending", "completed", "awaiting_response", "deferred"],
  defer: ["pending", "completed", "awaiting_response", "deferred", "lost"],
  mark_lost: ["pending", "completed", "awaiting_response", "deferred", "lost"],
  cancel: ["pending", "completed"],
}

export const checkLegAction = (
  legStatus: LegStatus,
  action: LegAction,
): Effect.Effect<void, PreconditionFailed | Conflict> => {
  if (legStatus === "instructed") {
    return conflict("LEG_ALREADY_INSTRUCTED", "This leg has already been instructed.")
  }
  if (ALLOWED_FROM[action].includes(legStatus)) return Effect.void
  if (action === "publish" && legStatus === "pending") {
    return preconditionFailed(
      "REPORT_LEG_INCOMPLETE",
      "Add the recommended figure and terms before publishing.",
    )
  }
  return preconditionFailed(
    "INVALID_TRANSITION",
    "This action is not allowed for the leg's current status.",
    [legStatus, action],
  )
}

export const legStatusAfterTermsUpdate = (
  legStatus: LegStatus,
  hasRecommendedFigure: boolean,
): LegStatus => {
  if (legStatus === "pending" || legStatus === "completed") {
    return hasRecommendedFigure ? "completed" : "pending"
  }
  return legStatus
}

export const competitorLockInEndsOn = (
  lostAt: Date,
  contractLengthWeeks: number | null,
): IsoDate | null => {
  if (contractLengthWeeks === null || contractLengthWeeks < 0) return null
  return addLondonDays(londonDate(lostAt), contractLengthWeeks * (WEEK_MS / DAY_MS))
}

export const reapproachDueOn = (lockInEndsOn: string): IsoDate =>
  addLondonDays(lockInEndsOn, -Math.round(PROPOSAL.reapproachLeadMs / DAY_MS))
