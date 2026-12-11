import { Effect } from "effect"

import { WebhookRejected } from "../errors"
import { CERTIFIED_FOR } from "./types"
import type { VerificationProvider } from "./types"

export const manualProvider: VerificationProvider = {
  name: "manual",
  enabled: true,
  certifiedFor: CERTIFIED_FOR.manual,
  createSession: (subject) =>
    Effect.succeed({ provider: "manual", providerReference: subject.verificationId, url: null }),
  fetchDecision: (providerReference) =>
    Effect.succeed({
      provider: "manual",
      providerReference,
      state: "open",
      identity: "pending",
      sanctions: "pending",
      pepFlag: false,
      summary: "Awaiting staff review of uploaded evidence.",
    }),
  verifyWebhook: () =>
    Effect.fail(new WebhookRejected({ provider: "manual", reason: "unsupported" })),
}
