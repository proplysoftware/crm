import { Effect } from "effect"

import type {
  IdentityOutcome,
  PreconditionFailed,
  RentFrequency,
  SanctionsOutcome,
  VerificationProviderName,
  VerificationStatus,
  VerificationUse,
} from "@proply/contracts/appraisal"

import { MONEY, STATUTORY, VERIFICATION } from "../config"
import { DAY_MS } from "../../units"
import { addMs } from "./dates"
import { preconditionFailed } from "./failures"
import { annualRentPence } from "./outcome"

export const verificationStatusFor = (input: {
  readonly identity: IdentityOutcome
  readonly sanctions: SanctionsOutcome
  readonly pepFlag: boolean
}): VerificationStatus => {
  if (input.sanctions === "confirmed_match") return "failed"
  if (input.sanctions === "possible_match") return "sanctions_review"
  if (input.identity === "failed") return "failed"
  if (input.identity === "refer") return "refer"
  if (input.identity === "passed" && input.sanctions === "clear")
    return input.pepFlag ? "edd_required" : "passed"
  return "in_progress"
}

export type ResolveAction = "retry" | "approve_edd" | "reject_edd" | "manual_override" | "decline"

const isRecoverable = (
  status: VerificationStatus,
  outcome: { readonly identity: IdentityOutcome; readonly sanctions: SanctionsOutcome },
): boolean =>
  outcome.sanctions !== "confirmed_match" &&
  outcome.sanctions !== "possible_match" &&
  (status === "refer" || (status === "failed" && outcome.identity === "failed"))

const notAllowed = (status: VerificationStatus, action: ResolveAction) =>
  preconditionFailed("INVALID_TRANSITION", "This check cannot be resolved that way.", [
    status,
    action,
  ])

export const resolveVerification = (
  status: VerificationStatus,
  action: ResolveAction,
  attempts: number,
  outcome: { readonly identity: IdentityOutcome; readonly sanctions: SanctionsOutcome },
): Effect.Effect<VerificationStatus, PreconditionFailed> => {
  switch (action) {
    case "retry":
      return isRecoverable(status, outcome) && attempts < VERIFICATION.maxAttempts
        ? Effect.succeed("pending")
        : notAllowed(status, action)
    case "approve_edd":
      return status === "edd_required" ? Effect.succeed("passed") : notAllowed(status, action)
    case "reject_edd":
      return status === "edd_required" ? Effect.succeed("failed") : notAllowed(status, action)
    case "manual_override":
      return isRecoverable(status, outcome) && attempts >= VERIFICATION.maxAttempts
        ? Effect.succeed("manual_override")
        : notAllowed(status, action)
    case "decline":
      return status === "passed" ? notAllowed(status, action) : Effect.succeed("failed")
  }
}

export const reviewSanctionsMatch = (input: {
  readonly status: VerificationStatus
  readonly confirmed: boolean
  readonly identity: IdentityOutcome
  readonly pepFlag: boolean
}): Effect.Effect<VerificationStatus, PreconditionFailed> => {
  if (input.status !== "sanctions_review") {
    return preconditionFailed(
      "INVALID_TRANSITION",
      "This check is not waiting for a sanctions review.",
      [input.status],
    )
  }
  if (input.confirmed) return Effect.succeed("failed")
  return Effect.succeed(
    verificationStatusFor({ identity: input.identity, sanctions: "clear", pepFlag: input.pepFlag }),
  )
}

const CLEARED_STATUSES: ReadonlySet<VerificationStatus> = new Set(["passed", "manual_override"])

export const ownersCleared = (
  required: ReadonlyArray<{ readonly partyId: string }>,
  verifications: ReadonlyArray<{
    readonly partyId: string
    readonly status: VerificationStatus
    readonly expiresOn: string | null
  }>,
  today: string,
): { readonly cleared: boolean; readonly blockingPartyIds: ReadonlyArray<string> } => {
  const clearedParties = new Set(
    verifications
      .filter(
        (verification) =>
          CLEARED_STATUSES.has(verification.status) &&
          (verification.expiresOn === null || verification.expiresOn > today),
      )
      .map((verification) => verification.partyId),
  )
  const blockingPartyIds = [...new Set(required.map((subject) => subject.partyId))].filter(
    (partyId) => !clearedParties.has(partyId),
  )
  return { cleared: blockingPartyIds.length === 0, blockingPartyIds }
}

export const amlIdentityRequiredForLetting = (input: {
  readonly rentPence: number
  readonly frequency: RentFrequency
  readonly eurGbpRate: number | null
  readonly agencyKycPolicy: boolean
}): boolean => {
  if (input.agencyKycPolicy || input.eurGbpRate === null || input.eurGbpRate <= 0) return true
  const thresholdMonthlyPence = Math.round(
    STATUTORY.highValueLetThresholdEur * input.eurGbpRate * MONEY.pencePerPound,
  )
  return (
    annualRentPence(input.rentPence, input.frequency) >=
    annualRentPence(thresholdMonthlyPence, "monthly")
  )
}

export const providerAllowedFor = (
  provider: VerificationProviderName,
  use: VerificationUse,
): boolean => {
  const uses: ReadonlyArray<VerificationUse> = VERIFICATION.providerUses[provider]
  return uses.includes(use)
}

export const verificationReminderDue = (input: {
  readonly createdAt: Date
  readonly remindersSent: number
  readonly completed: boolean
  readonly now: Date
}): boolean => {
  if (input.completed) return false
  const nextDay = VERIFICATION.reminderDays[input.remindersSent]
  if (nextDay === undefined) return false
  const now = input.now.getTime()
  return (
    now >= addMs(input.createdAt, nextDay * DAY_MS).getTime() &&
    now < addMs(input.createdAt, VERIFICATION.linkTtlMs).getTime()
  )
}
