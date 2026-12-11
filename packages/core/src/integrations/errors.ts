import { ProviderUnavailable } from "@proply/contracts/appraisal"
import { Schema } from "effect"

export class IntegrationFailure extends Schema.TaggedError<IntegrationFailure>()(
  "IntegrationFailure",
  {
    provider: Schema.String,
    operation: Schema.String,
    message: Schema.String,
  },
) {}

export const WebhookRejectionReason = Schema.Literals([
  "missing_signature",
  "invalid_signature",
  "stale_timestamp",
  "malformed_body",
  "unsupported",
])
export type WebhookRejectionReason = typeof WebhookRejectionReason.Type

export class WebhookRejected extends Schema.TaggedError<WebhookRejected>()("WebhookRejected", {
  provider: Schema.String,
  reason: WebhookRejectionReason,
}) {}

export const notConfigured = (provider: string): ProviderUnavailable =>
  new ProviderUnavailable({ provider, reason: "not_configured" })

export const toProviderUnavailable = (
  error: IntegrationFailure | ProviderUnavailable,
): ProviderUnavailable =>
  error instanceof ProviderUnavailable
    ? error
    : new ProviderUnavailable({ provider: error.provider, reason: "failing" })
