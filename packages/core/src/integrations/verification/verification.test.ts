import { createHmac } from "node:crypto"

import { assert, describe, it } from "@effect/vitest"
import { Array as Arr, Effect, Layer, Option, Order, Predicate, Redacted, Schema } from "effect"
import { Headers } from "effect/http"

import { envLayer, scriptedHttpClient } from "../testing"
import type { RecordedCall } from "../testing"
import {
  DiditDecision,
  DiditSessionResponse,
  makeDiditProvider,
  toDiditDecision,
  verifyDiditWebhook,
} from "./didit"
import {
  diditApproved,
  diditDeclinedIdentity,
  diditInProgress,
  diditPepInReview,
  diditSanctionsHit,
  diditSessionCreated,
  diditWebhookBody,
  trustIdContainer,
  trustIdGuestLink,
  trustIdLogin,
  trustIdResultCallback,
} from "./fixtures"
import { providerStates, resolveDefaultProvider, VerificationProviders } from "./index"
import { manualProvider } from "./manual"
import { canonicalJson } from "./signing"
import {
  callbackToken,
  makeTrustIdProvider,
  toTrustIdDecision,
  TrustIdCallback,
  TrustIdContainerResponse,
  verifyTrustIdCallback,
} from "./trustid"

const decideDidit = (input: unknown) =>
  Schema.decodeUnknownEffect(DiditDecision)(input).pipe(Effect.map(toDiditDecision))

const decideTrustId = (input: unknown) =>
  Schema.decodeUnknownEffect(TrustIdContainerResponse)(input).pipe(
    Effect.flatMap((response) =>
      response.Container === undefined || response.Container === null
        ? Effect.die("missing container")
        : Effect.succeed(toTrustIdDecision(response.Container)),
    ),
  )

const outcome = (decision: {
  readonly identity: string
  readonly sanctions: string
  readonly pepFlag: boolean
  readonly state: string
}) => ({
  identity: decision.identity,
  sanctions: decision.sanctions,
  pepFlag: decision.pepFlag,
  state: decision.state,
})

describe("Didit decisions", () => {
  it.effect("maps an approved session", () =>
    Effect.gen(function* () {
      const decision = yield* decideDidit(diditApproved)
      assert.deepStrictEqual(outcome(decision), {
        identity: "passed",
        sanctions: "clear",
        pepFlag: false,
        state: "decided",
      })
      assert.strictEqual(decision.providerReference, diditApproved.session_id)
      assert.include(decision.summary, "Identity checks approved: 3 of 3.")
    }),
  )

  it.effect("flags a PEP hit for enhanced due diligence", () =>
    Effect.gen(function* () {
      assert.deepStrictEqual(outcome(yield* decideDidit(diditPepInReview)), {
        identity: "passed",
        sanctions: "clear",
        pepFlag: true,
        state: "decided",
      })
    }),
  )

  it.effect("treats sanctions hits by review status", () =>
    Effect.gen(function* () {
      const unreviewed = yield* decideDidit(diditSanctionsHit("Unreviewed"))
      const confirmed = yield* decideDidit(diditSanctionsHit("Confirmed Match"))
      const falsePositive = yield* decideDidit(diditSanctionsHit("False Positive"))
      assert.strictEqual(unreviewed.sanctions, "possible_match")
      assert.strictEqual(unreviewed.identity, "passed")
      assert.strictEqual(confirmed.sanctions, "confirmed_match")
      assert.strictEqual(falsePositive.sanctions, "clear")
    }),
  )

  it.effect("fails identity when the document is declined", () =>
    Effect.gen(function* () {
      const decision = yield* decideDidit(diditDeclinedIdentity)
      assert.strictEqual(decision.identity, "failed")
      assert.strictEqual(decision.sanctions, "clear")
    }),
  )

  it.effect("keeps open sessions pending", () =>
    Effect.gen(function* () {
      assert.deepStrictEqual(outcome(yield* decideDidit(diditInProgress)), {
        identity: "pending",
        sanctions: "pending",
        pepFlag: false,
        state: "open",
      })
      const expired = yield* decideDidit({ ...diditInProgress, status: "Expired" })
      assert.strictEqual(expired.state, "expired")
      const kycExpired = yield* decideDidit({ ...diditApproved, status: "Kyc Expired" })
      assert.strictEqual(kycExpired.identity, "refer")
    }),
  )

  it.effect("decodes the session response", () =>
    Effect.gen(function* () {
      const session = yield* Schema.decodeUnknownEffect(DiditSessionResponse)(diditSessionCreated)
      assert.strictEqual(session.url, diditSessionCreated.url)
    }),
  )
})

const referenceSortKeys = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(referenceSortKeys)
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(
      Arr.sort(Object.keys(value), Order.String).map((key) => [
        key,
        referenceSortKeys(Reflect.get(value, key)),
      ]),
    )
  }
  return value
}

const signDidit = (secret: string, body: string): string =>
  createHmac("sha256", secret)
    .update(JSON.stringify(referenceSortKeys(JSON.parse(body))), "utf8")
    .digest("hex")

const signedHeaders = (signature: string) =>
  Headers.fromInput({
    "X-Signature-V2": signature,
    "X-Timestamp": String(diditWebhookBody.timestamp),
  })

describe("Didit webhooks", () => {
  const secret = "whsec_test"
  const body = JSON.stringify(diditWebhookBody)
  const receivedAt = new Date(diditWebhookBody.timestamp * 1_000 + 30_000)
  const headers = signedHeaders

  it("canonicalises with sorted keys and unescaped unicode", () => {
    assert.strictEqual(
      canonicalJson('{"b":1,"a":{"d":"Café","c":[2,1.5,null]}}'),
      '{"a":{"c":[2,1.5,null],"d":"Café"},"b":1}',
    )
    assert.isNull(canonicalJson("{not json"))
  })

  it.effect("accepts a valid X-Signature-V2 and returns the session", () =>
    Effect.gen(function* () {
      const signal = yield* verifyDiditWebhook(secret, {
        headers: headers(signDidit(secret, body)),
        body,
        receivedAt,
      })
      assert.deepStrictEqual(signal, {
        provider: "didit",
        providerReference: diditWebhookBody.session_id,
        verificationId: "ver_123",
        attempt: null,
        final: true,
      })
    }),
  )

  it.effect("accepts the previous signature during secret rotation", () =>
    Effect.gen(function* () {
      const signal = yield* verifyDiditWebhook(secret, {
        headers: Headers.fromInput({
          "X-Signature-V2": "0".repeat(64),
          "X-Signature-V2-Previous": signDidit(secret, body),
          "X-Timestamp": String(diditWebhookBody.timestamp),
        }),
        body,
        receivedAt,
      })
      assert.strictEqual(signal.providerReference, diditWebhookBody.session_id)
    }),
  )

  it.effect("rejects tampered, stale and unsigned requests", () =>
    Effect.gen(function* () {
      const tampered = yield* Effect.flip(
        verifyDiditWebhook(secret, {
          headers: headers(signDidit(secret, body)),
          body: body.replace("Approved", "Declined"),
          receivedAt,
        }),
      )
      const stale = yield* Effect.flip(
        verifyDiditWebhook(secret, {
          headers: headers(signDidit(secret, body)),
          body,
          receivedAt: new Date(diditWebhookBody.timestamp * 1_000 + 10 * 60_000),
        }),
      )
      const unsigned = yield* Effect.flip(
        verifyDiditWebhook(secret, { headers: Headers.empty, body, receivedAt }),
      )
      assert.strictEqual(tampered.reason, "invalid_signature")
      assert.strictEqual(stale.reason, "stale_timestamp")
      assert.strictEqual(unsigned.reason, "missing_signature")
    }),
  )

  it.effect("creates sessions with vendor_data and fetches decisions", () => {
    const calls: Array<RecordedCall> = []
    const client = scriptedHttpClient(
      (call) =>
        call.method === "POST"
          ? { status: 201, json: diditSessionCreated }
          : { status: 200, json: diditApproved },
      calls,
    )
    return Effect.gen(function* () {
      const didit = yield* makeDiditProvider({
        apiKey: Redacted.make("didit-key"),
        workflowId: "wf-1",
        webhookSecret: Option.none(),
        baseUrl: "https://didit.example",
      })
      const session = yield* didit.createSession({
        verificationId: "ver_123",
        attempt: 1,
        use: "owner_aml",
        fullName: "Alex Sample",
        email: null,
        callbackUrl: null,
        returnUrl: null,
      })
      const decision = yield* didit.fetchDecision(session.providerReference ?? "")
      const webhook = yield* Effect.flip(
        didit.verifyWebhook({ headers: Headers.empty, body, receivedAt }),
      )
      assert.strictEqual(session.url, diditSessionCreated.url)
      assert.strictEqual(calls[0]?.url.pathname, "/v3/session/")
      assert.strictEqual(calls[0]?.headers["x-api-key"], "didit-key")
      assert.deepStrictEqual(JSON.parse(calls[0]?.body ?? "{}"), {
        workflow_id: "wf-1",
        vendor_data: "ver_123",
      })
      assert.strictEqual(
        calls[1]?.url.pathname,
        `/v3/session/${diditSessionCreated.session_id}/decision/`,
      )
      assert.strictEqual(decision.identity, "passed")
      assert.strictEqual(webhook.reason, "unsupported")
    }).pipe(Effect.provide(client))
  })
})

describe("TrustID", () => {
  it.effect("maps accepted documents with a clear screening", () =>
    Effect.gen(function* () {
      assert.deepStrictEqual(outcome(yield* decideTrustId(trustIdContainer({}))), {
        identity: "passed",
        sanctions: "clear",
        pepFlag: false,
        state: "decided",
      })
    }),
  )

  it.effect("maps PEP and sanctions detail conservatively", () =>
    Effect.gen(function* () {
      const pep = yield* decideTrustId(
        trustIdContainer({
          pepAndSanctions: { DetailedResult: "PEP Match", ValidationOutcome: 1025 },
        }),
      )
      const sanctions = yield* decideTrustId(
        trustIdContainer({
          pepAndSanctions: { DetailedResult: "Sanctions Match", ValidationOutcome: 3 },
        }),
      )
      const unclear = yield* decideTrustId(
        trustIdContainer({ pepAndSanctions: { DetailedResult: "Check", ValidationOutcome: 2 } }),
      )
      const missing = yield* decideTrustId(trustIdContainer({ pepAndSanctions: null }))
      assert.deepStrictEqual([pep.sanctions, pep.pepFlag], ["clear", true])
      assert.deepStrictEqual([sanctions.sanctions, sanctions.pepFlag], ["possible_match", false])
      assert.strictEqual(unclear.sanctions, "possible_match")
      assert.strictEqual(missing.sanctions, "pending")
    }),
  )

  it.effect("maps document and liveness statuses", () =>
    Effect.gen(function* () {
      const failed = yield* decideTrustId(
        trustIdContainer({ documentStatuses: [{ OperatorStatus: 1, AuditorStatus: 3 }] }),
      )
      const referred = yield* decideTrustId(
        trustIdContainer({ documentStatuses: [{ OperatorStatus: 2, AuditorStatus: 0 }] }),
      )
      const notLive = yield* decideTrustId(trustIdContainer({ LivenessTestResult: 0 }))
      const alert = yield* decideTrustId(
        trustIdContainer({ OverallStatus: "Alert", documentStatuses: [] }),
      )
      assert.strictEqual(failed.identity, "failed")
      assert.strictEqual(referred.identity, "refer")
      assert.strictEqual(notLive.identity, "failed")
      assert.strictEqual(alert.identity, "refer")
    }),
  )

  it.effect("reads the attempt from an attempt-scoped client reference", () =>
    Effect.gen(function* () {
      const body = JSON.stringify(trustIdResultCallback("ver_456~2"))
      const signal = yield* verifyTrustIdCallback("tid-key", {
        headers: Headers.fromInput({ Authorization: callbackToken("tid-key", "ver_456~2") }),
        body,
        receivedAt: new Date(),
      })
      assert.strictEqual(signal.verificationId, "ver_456")
      assert.strictEqual(signal.attempt, 2)
      const replayed = yield* Effect.flip(
        verifyTrustIdCallback("tid-key", {
          headers: Headers.fromInput({ Authorization: callbackToken("tid-key", "ver_456~1") }),
          body,
          receivedAt: new Date(),
        }),
      )
      assert.strictEqual(replayed.reason, "invalid_signature")
    }),
  )

  it.effect("verifies callbacks with the per-link authorization token", () =>
    Effect.gen(function* () {
      const body = JSON.stringify(trustIdResultCallback("ver_456"))
      const signal = yield* verifyTrustIdCallback("tid-key", {
        headers: Headers.fromInput({ Authorization: callbackToken("tid-key", "ver_456") }),
        body,
        receivedAt: new Date(),
      })
      assert.deepStrictEqual(signal, {
        provider: "trustid",
        providerReference: "54eaaf9a-40a0-4e46-a156-d28299f3b6f3",
        verificationId: "ver_456",
        attempt: null,
        final: true,
      })
      const forged = yield* Effect.flip(
        verifyTrustIdCallback("tid-key", {
          headers: Headers.fromInput({ Authorization: callbackToken("other", "ver_456") }),
          body,
          receivedAt: new Date(),
        }),
      )
      const anonymous = yield* Effect.flip(
        verifyTrustIdCallback("tid-key", {
          headers: Headers.empty,
          body: JSON.stringify(trustIdResultCallback(null)),
          receivedAt: new Date(),
        }),
      )
      assert.strictEqual(forged.reason, "invalid_signature")
      assert.strictEqual(anonymous.reason, "missing_signature")
      const decoded = yield* Schema.decodeUnknownEffect(TrustIdCallback)(trustIdResultCallback("x"))
      assert.strictEqual(decoded.Callback.WorkflowState, "Stop")
    }),
  )

  it.effect("logs in, creates a guest link without email and logs out", () => {
    const calls: Array<RecordedCall> = []
    const client = scriptedHttpClient((call) => {
      if (call.url.pathname.endsWith("/session/login/")) return { status: 200, json: trustIdLogin }
      if (call.url.pathname.endsWith("/createGuestLink/")) {
        return { status: 200, json: trustIdGuestLink }
      }
      if (call.url.pathname.endsWith("/retrieveDocumentContainer/")) {
        return { status: 200, json: trustIdContainer({}) }
      }
      return { status: 200, json: { Success: true, Message: "ok" } }
    }, calls)
    return Effect.gen(function* () {
      const trustId = yield* makeTrustIdProvider({
        baseUrl: "https://tid.example",
        apiKey: Redacted.make("tid-key"),
        username: "api-user",
        password: Redacted.make("secret"),
        branchId: "branch-1",
      })
      const session = yield* trustId.createSession({
        verificationId: "ver_456",
        attempt: 1,
        use: "right_to_rent",
        fullName: "Alex Sample",
        email: "alex.sample@example.com",
        callbackUrl: "https://proply.example/public/v1/webhooks/verification/trustid",
        returnUrl: null,
      })
      const noEmail = yield* Effect.flip(
        trustId.createSession({
          verificationId: "ver_789",
          attempt: 1,
          use: "owner_aml",
          fullName: "No Email",
          email: null,
          callbackUrl: null,
          returnUrl: null,
        }),
      )
      const decision = yield* trustId.fetchDecision("54eaaf9a-40a0-4e46-a156-d28299f3b6f3")
      assert.strictEqual(session.url, trustIdGuestLink.LinkUrl)
      assert.isNull(session.providerReference)
      assert.deepStrictEqual(
        calls.map((call) => call.url.pathname),
        [
          "/VPE/session/login/",
          "/VPE/guestLink/createGuestLink/",
          "/VPE/session/logout/",
          "/VPE/session/login/",
          "/VPE/dataAccess/retrieveDocumentContainer/",
          "/VPE/session/logout/",
        ],
      )
      const guestBody = JSON.parse(calls[1]?.body ?? "{}")
      assert.strictEqual(calls[1]?.headers["tid-api-key"], "tid-key")
      assert.strictEqual(guestBody.SendEmail, false)
      assert.strictEqual(guestBody.ClientApplicationReference, "ver_456~1")
      assert.strictEqual(guestBody.SessionId, "session-abc")
      assert.strictEqual(guestBody.BranchId, "branch-1")
      assert.deepStrictEqual(guestBody.ContainerEventCallbackHeaders, [
        { Header: "Authorization", Value: callbackToken("tid-key", "ver_456~1") },
      ])
      assert.isTrue(Predicate.isTagged(noEmail, "IntegrationFailure"))
      assert.strictEqual(decision.identity, "passed")
    }).pipe(Effect.provide(client))
  })
})

describe("verification providers", () => {
  it("falls back to manual when the requested default is unavailable", () => {
    assert.strictEqual(resolveDefaultProvider("didit", new Set(["manual"])), "manual")
    assert.strictEqual(resolveDefaultProvider("trustid", new Set(["manual", "trustid"])), "trustid")
  })

  it("lists every provider with its certified uses", () => {
    assert.deepStrictEqual(providerStates([manualProvider]), [
      { provider: "manual", enabled: true, certifiedFor: ["owner_aml", "right_to_rent"] },
      { provider: "didit", enabled: false, certifiedFor: ["owner_aml"] },
      { provider: "trustid", enabled: false, certifiedFor: ["owner_aml", "right_to_rent"] },
    ])
  })

  it.effect("builds from env and refuses uncertified uses", () =>
    Effect.gen(function* () {
      const providers = yield* VerificationProviders
      assert.strictEqual(providers.defaultProvider, "didit")
      assert.isTrue(providers.monitoringEnabled)
      const aml = yield* providers.forUse("owner_aml", null)
      assert.strictEqual(aml.name, "didit")
      const rtr = yield* Effect.flip(providers.forUse("right_to_rent", null))
      assert.strictEqual(rtr.reason, "not_certified")
      const trustId = yield* Effect.flip(providers.get("trustid"))
      assert.strictEqual(trustId.reason, "not_configured")
      const manual = yield* providers.forUse("right_to_rent", "manual")
      assert.strictEqual(manual.name, "manual")
    }).pipe(
      Effect.provide(
        VerificationProviders.layer.pipe(
          Layer.provide(
            Layer.merge(
              envLayer({
                DIDIT_API_KEY: "key",
                DIDIT_WORKFLOW_ID: "wf",
                DIDIT_AML_MONITORING_ENABLED: "true",
                VERIFICATION_DEFAULT_PROVIDER: "DIDIT",
                TRUSTID_BASE_URL: "not a url",
                TRUSTID_API_KEY: "k",
                TRUSTID_USERNAME: "u",
                TRUSTID_PASSWORD: "p",
              }),
              scriptedHttpClient(() => ({ status: 500, json: {} })),
            ),
          ),
        ),
      ),
    ),
  )

  it.effect("defaults to manual only with an empty env", () =>
    Effect.gen(function* () {
      const providers = yield* VerificationProviders
      assert.strictEqual(providers.defaultProvider, "manual")
      assert.isFalse(providers.monitoringEnabled)
      assert.isFalse(yield* providers.setOngoingMonitoring(["ver_1"], true))
      const manual = yield* providers.forUse("owner_aml", null)
      const session = yield* manual.createSession({
        verificationId: "ver_1",
        attempt: 1,
        use: "owner_aml",
        fullName: "Alex Sample",
        email: null,
        callbackUrl: null,
        returnUrl: null,
      })
      assert.deepStrictEqual(session, { provider: "manual", providerReference: "ver_1", url: null })
    }).pipe(
      Effect.provide(
        VerificationProviders.layer.pipe(
          Layer.provide(
            Layer.merge(
              envLayer({}),
              scriptedHttpClient(() => ({ status: 500, json: {} })),
            ),
          ),
        ),
      ),
    ),
  )
})
