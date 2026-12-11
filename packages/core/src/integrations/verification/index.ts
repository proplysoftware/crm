import { ProviderUnavailable, VerificationProviderName } from "@proply/contracts/appraisal"
import type { VerificationProviderState, VerificationUse } from "@proply/contracts/appraisal"
import { Context, Effect, Layer, Option } from "effect"
import type { HttpClient } from "effect/http"

import { choice, flag, optionalSecret, optionalText, urlOr } from "../env"
import { DIDIT_DEFAULT_BASE_URL, makeDiditProvider } from "./didit"
import type { DiditProvider } from "./didit"
import { manualProvider } from "./manual"
import { makeTrustIdProvider } from "./trustid"
import { CERTIFIED_FOR } from "./types"
import type { VerificationError, VerificationProvider } from "./types"

export * from "./types"
export {
  DiditDecision,
  DiditSessionResponse,
  DiditWebhookEnvelope,
  toDiditDecision,
  verifyDiditWebhook,
} from "./didit"
export { manualProvider } from "./manual"
export {
  callbackToken as trustIdCallbackToken,
  toTrustIdDecision,
  TrustIdCallback,
  TrustIdContainerResponse,
  TrustIdGuestLinkResponse,
  TrustIdLoginResponse,
  verifyTrustIdCallback,
} from "./trustid"
export { canonicalJson, hmacSha256Hex } from "./signing"

const PROVIDER_NAMES = VerificationProviderName.literals

export const resolveDefaultProvider = (
  requested: VerificationProviderName,
  enabled: ReadonlySet<VerificationProviderName>,
): VerificationProviderName => (enabled.has(requested) ? requested : "manual")

export const providerStates = (
  providers: ReadonlyArray<VerificationProvider>,
): ReadonlyArray<VerificationProviderState> =>
  PROVIDER_NAMES.map((name) => ({
    provider: name,
    enabled: providers.some((provider) => provider.name === name && provider.enabled),
    certifiedFor: CERTIFIED_FOR[name],
  }))

export class VerificationProviders extends Context.Service<
  VerificationProviders,
  {
    readonly defaultProvider: VerificationProviderName
    readonly states: ReadonlyArray<VerificationProviderState>
    readonly monitoringEnabled: boolean
    readonly get: (
      name: VerificationProviderName,
    ) => Effect.Effect<VerificationProvider, ProviderUnavailable>
    readonly forUse: (
      use: VerificationUse,
      preferred: VerificationProviderName | null,
    ) => Effect.Effect<VerificationProvider, ProviderUnavailable>
    readonly setOngoingMonitoring: (
      verificationIds: ReadonlyArray<string>,
      enabled: boolean,
    ) => Effect.Effect<boolean, VerificationError>
  }
>()("@proply/core/integrations/VerificationProviders") {
  static readonly fromProviders = (
    providers: ReadonlyArray<VerificationProvider>,
    requestedDefault: VerificationProviderName,
    didit: DiditProvider | null,
    monitoringRequested: boolean,
  ): VerificationProviders["Service"] => {
    const byName = new Map(
      [manualProvider, ...providers].map((provider) => [provider.name, provider] as const),
    )
    const enabled = new Set(
      [...byName.values()].filter((provider) => provider.enabled).map((provider) => provider.name),
    )
    const defaultProvider = resolveDefaultProvider(requestedDefault, enabled)
    const monitoringEnabled = monitoringRequested && didit !== null

    const get = (
      name: VerificationProviderName,
    ): Effect.Effect<VerificationProvider, ProviderUnavailable> => {
      const provider = byName.get(name)
      return provider !== undefined && provider.enabled
        ? Effect.succeed(provider)
        : Effect.fail(new ProviderUnavailable({ provider: name, reason: "not_configured" }))
    }

    const forUse = (use: VerificationUse, preferred: VerificationProviderName | null) =>
      get(preferred ?? defaultProvider).pipe(
        Effect.flatMap((provider) =>
          provider.certifiedFor.includes(use)
            ? Effect.succeed(provider)
            : Effect.fail(
                new ProviderUnavailable({ provider: provider.name, reason: "not_certified" }),
              ),
        ),
      )

    const setOngoingMonitoring = (verificationIds: ReadonlyArray<string>, on: boolean) =>
      monitoringEnabled && didit !== null
        ? Effect.as(didit.setOngoingMonitoring(verificationIds, on), true)
        : Effect.succeed(false)

    return VerificationProviders.of({
      defaultProvider,
      states: providerStates([...byName.values()]),
      monitoringEnabled,
      get,
      forUse,
      setOngoingMonitoring,
    })
  }

  static readonly make: Effect.Effect<
    VerificationProviders["Service"],
    never,
    HttpClient.HttpClient
  > = Effect.gen(function* () {
    const diditKey = yield* optionalSecret("DIDIT_API_KEY")
    const diditWorkflow = yield* optionalText("DIDIT_WORKFLOW_ID")
    const diditSecret = yield* optionalSecret("DIDIT_WEBHOOK_SECRET")
    const didit =
      Option.isSome(diditKey) && Option.isSome(diditWorkflow)
        ? yield* makeDiditProvider({
            apiKey: diditKey.value,
            workflowId: diditWorkflow.value,
            webhookSecret: diditSecret,
            baseUrl: DIDIT_DEFAULT_BASE_URL,
          })
        : null

    const trustIdBaseUrl = yield* urlOr("TRUSTID_BASE_URL", "")
    const trustIdKey = yield* optionalSecret("TRUSTID_API_KEY")
    const trustIdUser = yield* optionalText("TRUSTID_USERNAME")
    const trustIdPassword = yield* optionalSecret("TRUSTID_PASSWORD")
    const trustIdBranch = yield* optionalText("TRUSTID_BRANCH_ID")
    const trustId =
      trustIdBaseUrl !== "" &&
      Option.isSome(trustIdKey) &&
      Option.isSome(trustIdUser) &&
      Option.isSome(trustIdPassword)
        ? yield* makeTrustIdProvider({
            baseUrl: trustIdBaseUrl,
            apiKey: trustIdKey.value,
            username: trustIdUser.value,
            password: trustIdPassword.value,
            branchId: Option.getOrNull(trustIdBranch),
          })
        : null

    const requestedDefault = yield* choice(
      "VERIFICATION_DEFAULT_PROVIDER",
      PROVIDER_NAMES,
      "manual",
    )
    const monitoringRequested = yield* flag("DIDIT_AML_MONITORING_ENABLED", false)
    const providers = [didit, trustId].filter(
      (provider): provider is VerificationProvider => provider !== null,
    )
    return VerificationProviders.fromProviders(
      providers,
      requestedDefault,
      didit,
      monitoringRequested,
    )
  })

  static readonly layer = Layer.effect(VerificationProviders, VerificationProviders.make)
}
