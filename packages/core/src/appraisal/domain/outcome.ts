import type {
  AppointmentStatus,
  LegKind,
  LegStatus,
  OverallOutcome,
  RentFrequency,
} from "@proply/contracts/appraisal"

import { MONEY } from "../config"

export const annualRentPence = (rentPence: number, frequency: RentFrequency): number =>
  rentPence * MONEY.rentPeriodsPerYear[frequency]

export const grossYieldBps = (
  salePence: number | null,
  annualRent: number | null,
): number | null => {
  if (salePence === null || annualRent === null || salePence <= 0) return null
  return Math.round((annualRent * MONEY.basisPointsPerWhole) / salePence)
}

export const deriveOverallOutcome = (
  appointmentStatus: AppointmentStatus,
  legs: ReadonlyArray<{ readonly kind: LegKind; readonly legStatus: LegStatus }>,
): OverallOutcome => {
  const instructed = legs.filter((leg) => leg.legStatus === "instructed")
  const live = legs.filter((leg) => leg.legStatus !== "cancelled")

  if (instructed.length === 0 && appointmentStatus === "cancelled") return "cancelled"
  if (instructed.length >= 2) return "instructed_both"

  const [onlyInstructed] = instructed
  if (onlyInstructed !== undefined) {
    if (live.length >= 2) return "partially_instructed"
    return onlyInstructed.kind === "sales" ? "instructed_sales" : "instructed_lettings"
  }

  if (live.length === 0) return "cancelled"
  if (live.every((leg) => leg.legStatus === "lost")) return "lost"
  if (live.every((leg) => leg.legStatus === "deferred" || leg.legStatus === "lost"))
    return "deferred"
  if (live.some((leg) => leg.legStatus === "awaiting_response")) return "awaiting_response"
  return "open"
}
