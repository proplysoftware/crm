import {
  Conflict,
  type ConflictCode,
  Forbidden,
  NotFound,
  PreconditionFailed,
  ProviderUnavailable,
  Unauthenticated,
} from "@proply/contracts/appraisal"
import { toastManager } from "@proply/ui/components/toast"

import { LAUNCH_GATE_LABELS, RISK_CODE_LABELS } from "./labels"

export interface ErrorSummary {
  title: string
  description: string
  details: ReadonlyArray<string>
}

const CONFLICT_TITLES: Record<ConflictCode, string> = {
  LEG_ALREADY_INSTRUCTED: "Leg already instructed",
  LEG_ALREADY_EXISTS: "Leg already exists",
  VISIT_VERSION_CONFLICT: "Visit changed elsewhere",
  VALUATION_VERSION_CONFLICT: "Valuation changed elsewhere",
  DUPLICATE_PARTY: "Possible duplicate owner",
  DUPLICATE_PROPERTY: "Possible duplicate property",
  WORKSPACE_EXISTS: "Workspace already exists",
  COMPLIANCE_CONFLICT: "Compliance record changed",
}

export function isConflict(error: unknown): error is Conflict {
  return error instanceof Conflict
}

export function summariseError(error: unknown): ErrorSummary {
  if (error instanceof PreconditionFailed) {
    return {
      title: "Not allowed yet",
      description: error.message,
      details: [
        ...error.details,
        ...error.gates.map((gate) => LAUNCH_GATE_LABELS[gate]),
        ...error.riskCodes.map((code) => RISK_CODE_LABELS[code]),
      ],
    }
  }
  if (error instanceof Conflict) {
    return {
      title: CONFLICT_TITLES[error.code],
      description:
        error.code === "VALUATION_VERSION_CONFLICT"
          ? "Someone else changed this valuation. The latest copy has been loaded; try again."
          : error.message,
      details: [],
    }
  }
  if (error instanceof Forbidden) {
    return { title: "You do not have access", description: error.reason, details: [] }
  }
  if (error instanceof NotFound) {
    return {
      title: "Not found",
      description: `This ${error.entity} no longer exists.`,
      details: [],
    }
  }
  if (error instanceof Unauthenticated) {
    return { title: "Signed out", description: "Sign in again to continue.", details: [] }
  }
  if (error instanceof ProviderUnavailable) {
    return {
      title: "Service unavailable",
      description:
        error.reason === "not_configured"
          ? `${error.provider} is not set up for this workspace.`
          : `${error.provider} is not responding. Try again later.`,
      details: [],
    }
  }
  if (error instanceof Error && error.message.length > 0) {
    return { title: "Request failed", description: error.message, details: [] }
  }
  return { title: "Request failed", description: "Something went wrong. Try again.", details: [] }
}

export function toastError(error: unknown, fallbackTitle?: string): void {
  const summary = summariseError(error)
  const extra = summary.details.length > 0 ? ` ${summary.details.join(". ")}.` : ""
  toastManager.add({
    title: fallbackTitle && summary.title === "Request failed" ? fallbackTitle : summary.title,
    description: `${summary.description}${extra}`,
    type: "error",
  })
}

export function toastSuccess(title: string, description?: string): void {
  toastManager.add({ title, description, type: "success" })
}
