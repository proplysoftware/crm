import type {
  IdentityOutcome,
  ProviderUnavailable,
  SanctionsOutcome,
  VerificationProviderName,
  VerificationUse,
} from "@proply/contracts/appraisal"
import type { Effect } from "effect"
import type { Headers } from "effect/http"

import type { IntegrationFailure, WebhookRejected } from "../errors"

export const CERTIFIED_FOR: {
  readonly [K in VerificationProviderName]: ReadonlyArray<VerificationUse>
} = {
  manual: ["owner_aml", "right_to_rent"],
  didit: ["owner_aml"],
  trustid: ["owner_aml", "right_to_rent"],
}

export interface VerificationSubject {
  readonly verificationId: string
  readonly attempt: number
  readonly use: VerificationUse
  readonly fullName: string
  readonly email: string | null
  readonly callbackUrl: string | null
  readonly returnUrl: string | null
}

export interface VerificationSession {
  readonly provider: VerificationProviderName
  readonly providerReference: string | null
  readonly url: string | null
}

export interface VerificationOutcome {
  readonly identity: IdentityOutcome
  readonly sanctions: SanctionsOutcome
  readonly pepFlag: boolean
  readonly summary: string
}

export type ProviderSessionState = "open" | "decided" | "expired"

export interface ProviderDecision extends VerificationOutcome {
  readonly provider: VerificationProviderName
  readonly providerReference: string
  readonly state: ProviderSessionState
}

export interface WebhookRequest {
  readonly headers: Headers.Headers
  readonly body: string
  readonly receivedAt: Date
}

export interface WebhookSignal {
  readonly provider: VerificationProviderName
  readonly providerReference: string
  readonly verificationId: string | null
  readonly attempt: number | null
  readonly final: boolean
}

export type VerificationError = IntegrationFailure | ProviderUnavailable

export interface VerificationProvider {
  readonly name: VerificationProviderName
  readonly enabled: boolean
  readonly certifiedFor: ReadonlyArray<VerificationUse>
  readonly createSession: (
    subject: VerificationSubject,
  ) => Effect.Effect<VerificationSession, VerificationError>
  readonly fetchDecision: (
    providerReference: string,
  ) => Effect.Effect<ProviderDecision, VerificationError>
  readonly verifyWebhook: (
    request: WebhookRequest,
  ) => Effect.Effect<WebhookSignal, WebhookRejected | ProviderUnavailable>
}
