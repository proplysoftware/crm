import {
  Conflict,
  type ConflictCode,
  Forbidden,
  type LaunchGateCode,
  NotFound,
  type PreconditionCode,
  PreconditionFailed,
  type ProposalRiskCode,
  ProviderUnavailable,
  Unauthenticated,
} from "@proply/contracts/appraisal"
import { Schema } from "effect"

import { LAUNCH_GATE_LABELS, RISK_CODE_LABELS } from "./labels"

type ErrorKind =
  | "NotFound"
  | "Forbidden"
  | "Unauthenticated"
  | "Conflict"
  | "ProviderUnavailable"
  | "PreconditionFailed"
  | "Unknown"

export interface ErrorView {
  readonly kind: ErrorKind
  readonly title: string
  readonly message: string
  readonly items: ReadonlyArray<string>
  readonly gates: ReadonlyArray<LaunchGateCode>
  readonly riskCodes: ReadonlyArray<ProposalRiskCode>
}

const isNotFound = Schema.is(NotFound)
const isForbiddenError = Schema.is(Forbidden)
const isUnauthenticatedError = Schema.is(Unauthenticated)
const isConflict = Schema.is(Conflict)
const isProviderUnavailable = Schema.is(ProviderUnavailable)
const isPreconditionFailed = Schema.is(PreconditionFailed)

const CONFLICT_TITLES: Record<ConflictCode, string> = {
  LEG_ALREADY_INSTRUCTED: "Already instructed",
  LEG_ALREADY_EXISTS: "Leg already exists",
  VISIT_VERSION_CONFLICT: "Someone else saved first",
  VALUATION_VERSION_CONFLICT: "Someone else saved first",
  DUPLICATE_PARTY: "Possible duplicate contact",
  DUPLICATE_PROPERTY: "Possible duplicate property",
  WORKSPACE_EXISTS: "Workspace already set up",
  COMPLIANCE_CONFLICT: "Compliance record changed",
}

const PRECONDITION_TITLES: Record<PreconditionCode, string> = {
  PACK_NOT_SENDABLE: "Pack cannot be sent yet",
  NO_SHOW_TOO_EARLY: "Too early to record a no-show",
  REPORT_LEG_INCOMPLETE: "Proposal is incomplete",
  REPORT_APPROVAL_REQUIRED: "Approval needed first",
  COMPLIANCE_HOLD_ACTIVE: "Compliance hold",
  INVALID_TRANSITION: "Not possible from the current status",
  LAUNCH_GATES_FAILED: "Launch checks not met",
  PROPERTY_ARCHIVED: "Property is archived",
}

const PROVIDER_REASONS = {
  not_configured: "is not set up on this server. Record the check manually instead.",
  failing: "is not responding. Try again later or record the check manually.",
  not_certified: "is not certified for this check. Choose another provider.",
} as const

const COMPLIANCE_HOLD_MESSAGE = "This action is paused while a compliance hold is active."

function view(
  kind: ErrorKind,
  title: string,
  message: string,
  extra: Partial<Pick<ErrorView, "items" | "gates" | "riskCodes">> = {},
): ErrorView {
  return {
    kind,
    title,
    message,
    items: extra.items ?? [],
    gates: extra.gates ?? [],
    riskCodes: extra.riskCodes ?? [],
  }
}

function describePrecondition(error: PreconditionFailed): ErrorView {
  if (error.code === "COMPLIANCE_HOLD_ACTIVE") {
    return view("PreconditionFailed", PRECONDITION_TITLES[error.code], COMPLIANCE_HOLD_MESSAGE)
  }
  const gateItems = error.gates.map(
    (gate) => `${LAUNCH_GATE_LABELS[gate].title}. ${LAUNCH_GATE_LABELS[gate].fix}`,
  )
  const riskItems = error.riskCodes.map((code) => RISK_CODE_LABELS[code])
  return view("PreconditionFailed", PRECONDITION_TITLES[error.code], error.message, {
    items: [...gateItems, ...riskItems, ...error.details],
    gates: error.gates,
    riskCodes: error.riskCodes,
  })
}

export function describeError(error: unknown): ErrorView {
  if (isNotFound(error)) {
    return view("NotFound", "Not found", `This ${error.entity} no longer exists.`)
  }
  if (isForbiddenError(error)) {
    return view("Forbidden", "Not allowed", "You do not have permission to do this.")
  }
  if (isUnauthenticatedError(error)) {
    return view("Unauthenticated", "Signed out", "Sign in again to continue.")
  }
  if (isConflict(error)) return view("Conflict", CONFLICT_TITLES[error.code], error.message)
  if (isProviderUnavailable(error)) {
    return view(
      "ProviderUnavailable",
      "Provider unavailable",
      `${error.provider} ${PROVIDER_REASONS[error.reason]}`,
    )
  }
  if (isPreconditionFailed(error)) return describePrecondition(error)
  const message = error instanceof Error && error.message ? error.message : "Try again."
  return view("Unknown", "Something went wrong", message)
}

export function isUnauthenticated(error: unknown): boolean {
  return isUnauthenticatedError(error)
}

export function isForbidden(error: unknown): boolean {
  return isForbiddenError(error)
}
