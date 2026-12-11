import { randomUUID } from "node:crypto"

import type { IdentityOutcome, SanctionsOutcome } from "@proply/contracts/appraisal"
import { Effect, Option, Redacted, Schema } from "effect"
import { Headers, HttpClientRequest } from "effect/http"
import type { HttpClient } from "effect/http"

import { VERIFICATION_HTTP } from "../config"
import { WebhookRejected } from "../errors"
import { executeJson, failure, timedClient } from "../http"
import type { CallContext } from "../http"
import { constantTimeEqual, hmacSha256Hex } from "./signing"
import { CERTIFIED_FOR } from "./types"
import type {
  ProviderDecision,
  VerificationProvider,
  VerificationSubject,
  WebhookRequest,
  WebhookSignal,
} from "./types"

const PROVIDER = "trustid"

const OptionalText = Schema.optionalKey(Schema.NullOr(Schema.String))
const EnumValue = Schema.optionalKey(Schema.NullOr(Schema.Union([Schema.Int, Schema.String])))

const resultFields = {
  Success: Schema.Boolean,
  Message: OptionalText,
}

export const TrustIdLoginResponse = Schema.Struct({ ...resultFields, SessionId: OptionalText })

export const TrustIdGuestLinkResponse = Schema.Struct({ ...resultFields, LinkUrl: OptionalText })

const TrustIdDocument = Schema.Struct({
  OperatorStatus: EnumValue,
  AuditorStatus: EnumValue,
})
type TrustIdDocument = typeof TrustIdDocument.Type

const TrustIdContainerValidation = Schema.Struct({
  Name: Schema.String,
  DetailedResult: OptionalText,
  ValidationOutcome: EnumValue,
})
type TrustIdContainerValidation = typeof TrustIdContainerValidation.Type

export const TrustIdContainer = Schema.Struct({
  Id: Schema.String,
  OverallStatus: EnumValue,
  LivenessTestResult: EnumValue,
  Documents: Schema.optionalKey(Schema.NullOr(Schema.Array(TrustIdDocument))),
  DocumentContainerValidationList: Schema.optionalKey(
    Schema.NullOr(Schema.Array(TrustIdContainerValidation)),
  ),
})
export type TrustIdContainer = typeof TrustIdContainer.Type

export const TrustIdContainerResponse = Schema.Struct({
  ...resultFields,
  Container: Schema.optionalKey(Schema.NullOr(TrustIdContainer)),
})

export const TrustIdCallback = Schema.Struct({
  Callback: Schema.Struct({
    WorkflowName: OptionalText,
    WorkflowState: OptionalText,
    WorkflowStorage: Schema.optionalKey(
      Schema.NullOr(Schema.Array(Schema.Struct({ Key: Schema.String, Value: OptionalText }))),
    ),
  }),
  Response: Schema.optionalKey(Schema.NullOr(Schema.Struct({ ContainerId: OptionalText }))),
})
export type TrustIdCallback = typeof TrustIdCallback.Type

const DOCUMENT_STATUS = ["undefined", "accepted", "referred", "failed", "rejected", "novalidation"]
const OVERALL_STATUS = ["noalert", "alert", "resolved"]
const LIVENESS = [
  "notlive",
  "live",
  "error",
  "poorimagequality",
  "facetooclose",
  "facenotfound",
  "facetoosmall",
  "faceangletoolarge",
  "failedtoreadimage",
  "unknown",
]
const VALIDATION_OUTCOME = ["unknown", "attention", "caution", "failed", "passed", "skipped"]
const WARNING_BIT = 1_024

const enumName = (
  value: number | string | null | undefined,
  names: ReadonlyArray<string>,
): string | null => {
  if (value === null || value === undefined) return null
  if (typeof value === "number") return names[value % WARNING_BIT] ?? null
  const text = value
    .trim()
    .toLowerCase()
    .replace(/withwarning$/, "")
  if (/^\d+$/.test(text)) return names[Number(text) % WARNING_BIT] ?? null
  return names.includes(text) ? text : null
}

const documentStatus = (document: TrustIdDocument): string | null => {
  const auditor = enumName(document.AuditorStatus, DOCUMENT_STATUS)
  return auditor !== null && auditor !== "undefined"
    ? auditor
    : enumName(document.OperatorStatus, DOCUMENT_STATUS)
}

const trustIdIdentity = (container: TrustIdContainer): IdentityOutcome => {
  const statuses = (container.Documents ?? [])
    .map(documentStatus)
    .filter((status): status is string => status !== null && status !== "undefined")
  const liveness = enumName(container.LivenessTestResult, LIVENESS)
  if (statuses.includes("failed") || liveness === "notlive") return "failed"
  if (
    statuses.some((status) => ["referred", "rejected", "novalidation"].includes(status)) ||
    (liveness !== null && liveness !== "live")
  ) {
    return "refer"
  }
  if (statuses.length > 0 && statuses.every((status) => status === "accepted")) return "passed"
  const overall = enumName(container.OverallStatus, OVERALL_STATUS)
  if (overall === "noalert") return "passed"
  return overall === null ? "pending" : "refer"
}

const sanctionsValidation = (container: TrustIdContainer): TrustIdContainerValidation | null =>
  (container.DocumentContainerValidationList ?? []).find(
    (validation) => validation.Name.toLowerCase() === "pepandsanctioncheck",
  ) ?? null

const isNegative = (detail: string): boolean => /^no\b/i.test(detail.trim())

const trustIdSanctions = (container: TrustIdContainer): SanctionsOutcome => {
  const validation = sanctionsValidation(container)
  if (validation === null) return "pending"
  const outcome = enumName(validation.ValidationOutcome, VALIDATION_OUTCOME)
  if (outcome === "passed") return "clear"
  if (outcome === null || outcome === "unknown" || outcome === "skipped") return "pending"
  const detail = validation.DetailedResult ?? ""
  if (isNegative(detail)) return "clear"
  if (/sanction/i.test(detail)) return "possible_match"
  return /pep/i.test(detail) ? "clear" : "possible_match"
}

const trustIdPepFlag = (container: TrustIdContainer): boolean => {
  const validation = sanctionsValidation(container)
  const detail = validation?.DetailedResult ?? ""
  return validation !== null && !isNegative(detail) && /pep/i.test(detail)
}

const trustIdSummary = (container: TrustIdContainer): string => {
  const documents = container.Documents ?? []
  const accepted = documents.filter((document) => documentStatus(document) === "accepted").length
  const overall = enumName(container.OverallStatus, OVERALL_STATUS)
  const validation = sanctionsValidation(container)
  return [
    `TrustID application ${overall === "noalert" ? "has no alerts" : overall === null ? "has no overall result yet" : `is marked ${overall}`}.`,
    `Documents accepted: ${accepted} of ${documents.length}.`,
    validation === null
      ? "No PEP and sanctions check on this account."
      : `PEP and sanctions check: ${validation.DetailedResult ?? "no detail"}.`,
  ].join(" ")
}

export const toTrustIdDecision = (container: TrustIdContainer): ProviderDecision => ({
  provider: "trustid",
  providerReference: container.Id,
  state:
    (container.Documents ?? []).length === 0 && (container.OverallStatus ?? null) === null
      ? "open"
      : "decided",
  identity: trustIdIdentity(container),
  sanctions: trustIdSanctions(container),
  pepFlag: trustIdPepFlag(container),
  summary: trustIdSummary(container),
})

const ATTEMPT_SEPARATOR = "~"

export const clientReference = (verificationId: string, attempt: number): string =>
  `${verificationId}${ATTEMPT_SEPARATOR}${attempt}`

const parseClientReference = (
  reference: string,
): { readonly verificationId: string; readonly attempt: number | null } => {
  const at = reference.lastIndexOf(ATTEMPT_SEPARATOR)
  if (at <= 0) return { verificationId: reference, attempt: null }
  const attempt = Number(reference.slice(at + ATTEMPT_SEPARATOR.length))
  return Number.isInteger(attempt) && attempt > 0
    ? { verificationId: reference.slice(0, at), attempt }
    : { verificationId: reference, attempt: null }
}

export const callbackToken = (apiKey: string, reference: string): string =>
  `Bearer ${hmacSha256Hex(apiKey, `trustid-callback:${reference}`)}`

const storageValue = (callback: TrustIdCallback, key: string): string | null =>
  (callback.Callback.WorkflowStorage ?? []).find((entry) => entry.Key === key)?.Value ?? null

const decodeCallback = Schema.decodeUnknownOption(Schema.fromJsonString(TrustIdCallback))

const reject = (reason: WebhookRejected["reason"]) =>
  Effect.fail(new WebhookRejected({ provider: PROVIDER, reason }))

export const verifyTrustIdCallback = (
  apiKey: string,
  request: WebhookRequest,
): Effect.Effect<WebhookSignal, WebhookRejected> =>
  Option.match(decodeCallback(request.body), {
    onNone: () => reject("malformed_body"),
    onSome: (callback) => {
      const reference = storageValue(callback, "ClientApplicationReference")
      const authorization = Headers.get(request.headers, "authorization")
      if (reference === null || Option.isNone(authorization)) {
        return reject("missing_signature")
      }
      if (!constantTimeEqual(callbackToken(apiKey, reference), authorization.value.trim())) {
        return reject("invalid_signature")
      }
      const { verificationId, attempt } = parseClientReference(reference)
      const containerId = callback.Response?.ContainerId ?? storageValue(callback, "ContainerId")
      if (containerId === null || containerId === "") return reject("malformed_body")
      return Effect.succeed({
        provider: "trustid",
        providerReference: containerId,
        verificationId,
        attempt,
        final: callback.Callback.WorkflowState?.toLowerCase() === "stop",
      })
    },
  })

interface TrustIdSession {
  readonly DeviceId: string
  readonly SessionId: string
}

interface TrustIdLoginBody {
  readonly DeviceId: string
  readonly Username: string
  readonly Password: string
  readonly DesktopClient: boolean
}

interface TrustIdCallbackHeader {
  readonly Header: "Authorization"
  readonly Value: string
}

interface TrustIdGuestLinkBody extends TrustIdSession {
  readonly Email: string
  readonly Name: string
  readonly SendEmail: false
  readonly ClientApplicationReference: string
  readonly BranchId?: string
  readonly ContainerEventCallbackUrl?: string
  readonly ContainerEventCallbackHeaders?: ReadonlyArray<TrustIdCallbackHeader>
}

interface TrustIdContainerBody extends TrustIdSession {
  readonly ContainerId: string
}

type TrustIdBody = TrustIdSession | TrustIdLoginBody | TrustIdGuestLinkBody | TrustIdContainerBody

export interface TrustIdConfig {
  readonly baseUrl: string
  readonly apiKey: Redacted.Redacted<string>
  readonly username: string
  readonly password: Redacted.Redacted<string>
  readonly branchId: string | null
}

export const makeTrustIdProvider = (
  config: TrustIdConfig,
): Effect.Effect<VerificationProvider, never, HttpClient.HttpClient> =>
  Effect.gen(function* () {
    const client = yield* timedClient(VERIFICATION_HTTP.requestTimeoutMs)

    const call = <A extends { readonly Success: boolean; readonly Message?: string | null }>(
      path: string,
      body: TrustIdBody,
      schema: Schema.Decoder<A>,
      context: CallContext,
    ) =>
      executeJson(
        client,
        HttpClientRequest.post(`${config.baseUrl}/VPE${path}`).pipe(
          HttpClientRequest.acceptJson,
          HttpClientRequest.setHeader("Tid-Api-Key", Redacted.value(config.apiKey)),
          HttpClientRequest.bodyJsonUnsafe(body),
        ),
        schema,
        context,
      ).pipe(
        Effect.flatMap((response) =>
          response.Success
            ? Effect.succeed(response)
            : Effect.fail(failure(context, response.Message ?? "TrustID rejected the request")),
        ),
      )

    const withSession = <A, E, R>(
      operation: string,
      use: (session: TrustIdSession) => Effect.Effect<A, E, R>,
    ) =>
      Effect.gen(function* () {
        const context = { provider: PROVIDER, operation }
        const deviceId = `proply-${yield* Effect.sync(randomUUID)}`
        const login = yield* call(
          "/session/login/",
          {
            DeviceId: deviceId,
            Username: config.username,
            Password: Redacted.value(config.password),
            DesktopClient: false,
          },
          TrustIdLoginResponse,
          context,
        )
        const sessionId = login.SessionId
        if (sessionId === undefined || sessionId === null || sessionId === "") {
          return yield* Effect.fail(failure(context, "TrustID returned no session"))
        }
        const session: TrustIdSession = { DeviceId: deviceId, SessionId: sessionId }
        return yield* use(session).pipe(
          Effect.ensuring(
            call("/session/logout/", session, Schema.Struct(resultFields), context).pipe(
              Effect.ignore,
            ),
          ),
        )
      })

    const createSession = Effect.fn("TrustId.createSession")(function* (
      subject: VerificationSubject,
    ) {
      const context = { provider: PROVIDER, operation: "createSession" }
      const email = subject.email
      if (email === null || email.trim() === "") {
        return yield* Effect.fail(failure(context, "TrustID guest links need an email address"))
      }
      const response = yield* withSession("createSession", (session) =>
        call(
          "/guestLink/createGuestLink/",
          {
            ...session,
            Email: email,
            Name: subject.fullName,
            SendEmail: false,
            ClientApplicationReference: clientReference(subject.verificationId, subject.attempt),
            ...(config.branchId === null ? {} : { BranchId: config.branchId }),
            ...(subject.callbackUrl === null
              ? {}
              : {
                  ContainerEventCallbackUrl: subject.callbackUrl,
                  ContainerEventCallbackHeaders: [
                    {
                      Header: "Authorization",
                      Value: callbackToken(
                        Redacted.value(config.apiKey),
                        clientReference(subject.verificationId, subject.attempt),
                      ),
                    },
                  ],
                }),
          },
          TrustIdGuestLinkResponse,
          context,
        ),
      )
      const url = response.LinkUrl
      if (url === undefined || url === null || url === "") {
        return yield* Effect.fail(failure(context, "TrustID returned no guest link"))
      }
      return { provider: "trustid" as const, providerReference: null, url }
    })

    const fetchDecision = Effect.fn("TrustId.fetchDecision")(function* (containerId: string) {
      const context = { provider: PROVIDER, operation: "fetchDecision" }
      const response = yield* withSession("fetchDecision", (session) =>
        call(
          "/dataAccess/retrieveDocumentContainer/",
          { ...session, ContainerId: containerId },
          TrustIdContainerResponse,
          context,
        ),
      )
      const container = response.Container
      if (container === undefined || container === null) {
        return yield* Effect.fail(failure(context, "TrustID returned no application"))
      }
      return toTrustIdDecision(container)
    })

    return {
      name: "trustid",
      enabled: true,
      certifiedFor: CERTIFIED_FOR.trustid,
      createSession,
      fetchDecision,
      verifyWebhook: (request) => verifyTrustIdCallback(Redacted.value(config.apiKey), request),
    }
  })
