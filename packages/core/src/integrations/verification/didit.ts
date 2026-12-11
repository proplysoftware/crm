import type { IdentityOutcome, SanctionsOutcome } from "@proply/contracts/appraisal"
import { Effect, Option, Redacted, Schema } from "effect"
import { Headers, HttpClientRequest } from "effect/http"
import type { HttpClient } from "effect/http"

import { VERIFICATION_ENDPOINTS, VERIFICATION_HTTP } from "../config"
import { WebhookRejected } from "../errors"
import { executeJson, failure, timedClient } from "../http"
import { canonicalJson, constantTimeEqual, hmacSha256Hex } from "./signing"
import { CERTIFIED_FOR } from "./types"
import type {
  ProviderDecision,
  ProviderSessionState,
  VerificationError,
  VerificationProvider,
  VerificationSubject,
  WebhookRequest,
  WebhookSignal,
} from "./types"

const PROVIDER = "didit"

const OptionalText = Schema.optionalKey(Schema.NullOr(Schema.String))

export const DiditSessionResponse = Schema.Struct({
  session_id: Schema.String,
  url: Schema.NullOr(Schema.String),
  status: OptionalText,
  vendor_data: OptionalText,
})

const DiditCheck = Schema.Struct({ status: Schema.String })

const DiditAmlHit = Schema.Struct({
  match: Schema.optionalKey(Schema.NullOr(Schema.Boolean)),
  datasets: Schema.optionalKey(Schema.NullOr(Schema.Array(Schema.String))),
  review_status: OptionalText,
  pep_matches: Schema.optionalKey(Schema.NullOr(Schema.Array(Schema.Unknown))),
  sanction_matches: Schema.optionalKey(Schema.NullOr(Schema.Array(Schema.Unknown))),
})
type DiditAmlHit = typeof DiditAmlHit.Type

const DiditAmlScreening = Schema.Struct({
  status: Schema.String,
  total_hits: Schema.optionalKey(Schema.NullOr(Schema.Number)),
  hits: Schema.optionalKey(Schema.NullOr(Schema.Array(DiditAmlHit))),
})
type DiditAmlScreening = typeof DiditAmlScreening.Type

const Checks = Schema.optionalKey(Schema.NullOr(Schema.Array(DiditCheck)))

export const DiditDecision = Schema.Struct({
  session_id: Schema.String,
  status: Schema.String,
  vendor_data: OptionalText,
  id_verifications: Checks,
  liveness_checks: Checks,
  face_matches: Checks,
  aml_screenings: Schema.optionalKey(Schema.NullOr(Schema.Array(DiditAmlScreening))),
})
export type DiditDecision = typeof DiditDecision.Type

export const DiditWebhookEnvelope = Schema.Struct({
  webhook_type: Schema.String,
  session_id: Schema.String,
  status: Schema.String,
  vendor_data: OptionalText,
})

const DiditMonitoringResponse = Schema.Struct({ status: Schema.String })

const normalise = (status: string | null | undefined): string =>
  (status ?? "")
    .trim()
    .toLowerCase()
    .replace(/[_\s]+/g, " ")

const DECIDED: ReadonlySet<string> = new Set(["approved", "declined", "in review", "kyc expired"])
const EXPIRED: ReadonlySet<string> = new Set(["expired", "abandoned"])
const NOT_DONE: ReadonlySet<string> = new Set(["", "not started", "in progress"])

const sessionStateOf = (status: string): ProviderSessionState => {
  const value = normalise(status)
  if (DECIDED.has(value)) return "decided"
  return EXPIRED.has(value) ? "expired" : "open"
}

const identityFromChecks = (statuses: ReadonlyArray<string>): IdentityOutcome | null => {
  if (statuses.length === 0) return null
  if (statuses.includes("declined")) return "failed"
  if (statuses.every((status) => status === "approved")) return "passed"
  return statuses.some((status) => status === "in review" || status === "resubmitted")
    ? "refer"
    : "pending"
}

const overallIdentity = (status: string): IdentityOutcome => {
  if (status === "approved") return "passed"
  if (status === "declined") return "failed"
  return status === "in review" ? "refer" : "pending"
}

const diditIdentity = (decision: DiditDecision): IdentityOutcome => {
  const overall = normalise(decision.status)
  if (overall === "kyc expired") return "refer"
  const checks = [
    ...(decision.id_verifications ?? []),
    ...(decision.liveness_checks ?? []),
    ...(decision.face_matches ?? []),
  ].map((check) => normalise(check.status))
  const fromChecks = identityFromChecks(checks)
  if (sessionStateOf(decision.status) !== "decided") return fromChecks ?? "pending"
  return fromChecks === null || fromChecks === "pending" ? overallIdentity(overall) : fromChecks
}

const activeHits = (screenings: ReadonlyArray<DiditAmlScreening>): ReadonlyArray<DiditAmlHit> =>
  screenings
    .flatMap((screening) => screening.hits ?? [])
    .filter((hit) => normalise(hit.review_status) !== "false positive")

const hasDataset = (hit: DiditAmlHit, pattern: RegExp): boolean =>
  (hit.datasets ?? []).some((dataset) => pattern.test(dataset))

const isSanctionsHit = (hit: DiditAmlHit): boolean =>
  hasDataset(hit, /sanction/i) || (hit.sanction_matches ?? []).length > 0

const isPepHit = (hit: DiditAmlHit): boolean =>
  hasDataset(hit, /^pep\b/i) || (hit.pep_matches ?? []).length > 0

const isUnclassified = (hit: DiditAmlHit): boolean =>
  (hit.datasets ?? []).length === 0 &&
  (hit.sanction_matches ?? []).length === 0 &&
  (hit.pep_matches ?? []).length === 0

const diditSanctions = (decision: DiditDecision): SanctionsOutcome => {
  const screenings = decision.aml_screenings ?? []
  if (screenings.length === 0) return "pending"
  const hits = activeHits(screenings)
  const sanctionsHits = hits.filter(isSanctionsHit)
  if (sanctionsHits.some((hit) => normalise(hit.review_status) === "confirmed match")) {
    return "confirmed_match"
  }
  if (sanctionsHits.length > 0 || hits.some(isUnclassified)) return "possible_match"
  return screenings.every((screening) => NOT_DONE.has(normalise(screening.status)))
    ? "pending"
    : "clear"
}

const diditPepFlag = (decision: DiditDecision): boolean =>
  activeHits(decision.aml_screenings ?? []).some(isPepHit)

const plural = (count: number, noun: string): string => `${count} ${noun}${count === 1 ? "" : "s"}`

const diditSummary = (decision: DiditDecision): string => {
  const checks = [
    ...(decision.id_verifications ?? []),
    ...(decision.liveness_checks ?? []),
    ...(decision.face_matches ?? []),
  ]
  const approved = checks.filter((check) => normalise(check.status) === "approved").length
  const screenings = decision.aml_screenings ?? []
  const hits = activeHits(screenings)
  const parts = [
    `Didit session ${decision.status}.`,
    `Identity checks approved: ${approved} of ${checks.length}.`,
    screenings.length === 0
      ? "No AML screening in this workflow."
      : `AML screening: ${plural(hits.length, "open hit")}, ${plural(hits.filter(isPepHit).length, "PEP hit")}.`,
  ]
  return parts.join(" ")
}

export const toDiditDecision = (decision: DiditDecision): ProviderDecision => ({
  provider: "didit",
  providerReference: decision.session_id,
  state: sessionStateOf(decision.status),
  identity: diditIdentity(decision),
  sanctions: diditSanctions(decision),
  pepFlag: diditPepFlag(decision),
  summary: diditSummary(decision),
})

const decodeEnvelope = Schema.decodeUnknownOption(Schema.fromJsonString(DiditWebhookEnvelope))

const reject = (reason: WebhookRejected["reason"]) =>
  Effect.fail(new WebhookRejected({ provider: PROVIDER, reason }))

const headerValues = (headers: Headers.Headers, name: string): ReadonlyArray<string> =>
  [Headers.get(headers, name), Headers.get(headers, `${name}-previous`)].flatMap((value) =>
    Option.isSome(value) ? [value.value] : [],
  )

export const verifyDiditWebhook = (
  secret: string,
  request: WebhookRequest,
): Effect.Effect<WebhookSignal, WebhookRejected> => {
  const signatures = headerValues(request.headers, "x-signature-v2")
  const timestamp = Number(Option.getOrElse(Headers.get(request.headers, "x-timestamp"), () => ""))
  if (signatures.length === 0 || !Number.isFinite(timestamp) || timestamp <= 0) {
    return reject("missing_signature")
  }
  if (
    Math.abs(request.receivedAt.getTime() - timestamp * 1_000) >
    VERIFICATION_HTTP.webhookToleranceMs
  ) {
    return reject("stale_timestamp")
  }
  const canonical = canonicalJson(request.body)
  if (canonical === null) return reject("malformed_body")
  const expected = hmacSha256Hex(secret, canonical)
  if (!signatures.some((signature) => constantTimeEqual(expected, signature.trim()))) {
    return reject("invalid_signature")
  }
  return Option.match(decodeEnvelope(request.body), {
    onNone: () => reject("malformed_body"),
    onSome: (envelope) =>
      Effect.succeed({
        provider: "didit",
        providerReference: envelope.session_id,
        verificationId: envelope.vendor_data ?? null,
        attempt: null,
        final: sessionStateOf(envelope.status) !== "open",
      }),
  })
}

const withApiKey =
  (apiKey: Redacted.Redacted<string>) =>
  (request: HttpClientRequest.HttpClientRequest): HttpClientRequest.HttpClientRequest =>
    request.pipe(
      HttpClientRequest.acceptJson,
      HttpClientRequest.setHeader("x-api-key", Redacted.value(apiKey)),
    )

export interface DiditConfig {
  readonly apiKey: Redacted.Redacted<string>
  readonly workflowId: string
  readonly webhookSecret: Option.Option<Redacted.Redacted<string>>
  readonly baseUrl: string
}

export interface DiditProvider extends VerificationProvider {
  readonly setOngoingMonitoring: (
    verificationIds: ReadonlyArray<string>,
    enabled: boolean,
  ) => Effect.Effect<void, VerificationError>
}

export const makeDiditProvider = (
  config: DiditConfig,
): Effect.Effect<DiditProvider, never, HttpClient.HttpClient> =>
  Effect.gen(function* () {
    const client = yield* timedClient(VERIFICATION_HTTP.requestTimeoutMs)
    const authorised = withApiKey(config.apiKey)

    const createSession = Effect.fn("Didit.createSession")(function* (
      subject: VerificationSubject,
    ) {
      const context = { provider: PROVIDER, operation: "createSession" }
      const session = yield* executeJson(
        client,
        authorised(HttpClientRequest.post(`${config.baseUrl}/v3/session/`)).pipe(
          HttpClientRequest.bodyJsonUnsafe({
            workflow_id: config.workflowId,
            vendor_data: subject.verificationId,
            ...(subject.returnUrl === null ? {} : { callback: subject.returnUrl }),
          }),
        ),
        DiditSessionResponse,
        context,
      )
      if (session.url === null) {
        return yield* Effect.fail(failure(context, "Didit returned no session link"))
      }
      return { provider: "didit" as const, providerReference: session.session_id, url: session.url }
    })

    const fetchDecision = Effect.fn("Didit.fetchDecision")(function* (sessionId: string) {
      const decision = yield* executeJson(
        client,
        authorised(
          HttpClientRequest.get(
            `${config.baseUrl}/v3/session/${encodeURIComponent(sessionId)}/decision/`,
          ),
        ),
        DiditDecision,
        { provider: PROVIDER, operation: "fetchDecision" },
      )
      return toDiditDecision(decision)
    })

    const setOngoingMonitoring = Effect.fn("Didit.setOngoingMonitoring")(function* (
      verificationIds: ReadonlyArray<string>,
      enabled: boolean,
    ) {
      if (verificationIds.length === 0) return
      yield* executeJson(
        client,
        authorised(HttpClientRequest.post(`${config.baseUrl}/v3/users/aml-monitoring/`)).pipe(
          HttpClientRequest.bodyJsonUnsafe({
            is_enabled: enabled,
            vendor_data_list: verificationIds,
          }),
        ),
        DiditMonitoringResponse,
        { provider: PROVIDER, operation: "setOngoingMonitoring" },
      )
    })

    return {
      name: "didit",
      enabled: true,
      certifiedFor: CERTIFIED_FOR.didit,
      createSession,
      fetchDecision,
      verifyWebhook: (request) =>
        Option.match(config.webhookSecret, {
          onNone: () => reject("unsupported"),
          onSome: (secret) => verifyDiditWebhook(Redacted.value(secret), request),
        }),
      setOngoingMonitoring,
    }
  })

export const DIDIT_DEFAULT_BASE_URL = VERIFICATION_ENDPOINTS.didit
