import { Schema } from "effect"

import * as E from "./enums"

export class NotFound extends Schema.TaggedError<NotFound>()("NotFound", {
  entity: Schema.String,
  id: Schema.String,
}) {}

export class Forbidden extends Schema.TaggedError<Forbidden>()("Forbidden", {
  reason: Schema.String,
}) {}

export class Unauthenticated extends Schema.TaggedError<Unauthenticated>()("Unauthenticated", {}) {}

export const ConflictCode = Schema.Literals([
  "LEG_ALREADY_INSTRUCTED",
  "LEG_ALREADY_EXISTS",
  "VISIT_VERSION_CONFLICT",
  "VALUATION_VERSION_CONFLICT",
  "DUPLICATE_PARTY",
  "DUPLICATE_PROPERTY",
  "WORKSPACE_EXISTS",
  "COMPLIANCE_CONFLICT",
])
export type ConflictCode = typeof ConflictCode.Type

export class Conflict extends Schema.TaggedError<Conflict>()("Conflict", {
  code: ConflictCode,
  message: Schema.String,
  existingId: Schema.NullOr(Schema.String),
}) {}

export const PreconditionCode = Schema.Literals([
  "PACK_NOT_SENDABLE",
  "NO_SHOW_TOO_EARLY",
  "REPORT_LEG_INCOMPLETE",
  "REPORT_APPROVAL_REQUIRED",
  "COMPLIANCE_HOLD_ACTIVE",
  "INVALID_TRANSITION",
  "LAUNCH_GATES_FAILED",
  "PROPERTY_ARCHIVED",
])
export type PreconditionCode = typeof PreconditionCode.Type

export class PreconditionFailed extends Schema.TaggedError<PreconditionFailed>()(
  "PreconditionFailed",
  {
    code: PreconditionCode,
    message: Schema.String,
    details: Schema.Array(Schema.String),
    gates: Schema.Array(E.LaunchGateCode),
    riskCodes: Schema.Array(E.ProposalRiskCode),
  },
) {}

export class TokenInactive extends Schema.TaggedError<TokenInactive>()("TokenInactive", {
  kind: Schema.Literals(["pack", "report"]),
  redirectToken: Schema.NullOr(Schema.String),
  branchPhone: Schema.NullOr(Schema.String),
  branchEmail: Schema.NullOr(Schema.String),
}) {}

export class ProviderUnavailable extends Schema.TaggedError<ProviderUnavailable>()(
  "ProviderUnavailable",
  {
    provider: Schema.String,
    reason: Schema.Literals(["not_configured", "failing", "not_certified"]),
  },
) {}

export const AgencyError = Schema.Union([
  NotFound,
  Forbidden,
  Unauthenticated,
  Conflict,
  PreconditionFailed,
  ProviderUnavailable,
])
export type AgencyError = typeof AgencyError.Type

export const PublicError = Schema.Union([NotFound, TokenInactive, PreconditionFailed])
export type PublicError = typeof PublicError.Type
