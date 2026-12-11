import { Effect, Layer, Schema, Stream } from "effect"
import { HttpMiddleware, HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http"

import { auth } from "@proply/auth"
import type { HealthResponse } from "@proply/contracts"
import { VerificationProviderName } from "@proply/contracts/appraisal"
import type { DomainEvent } from "@proply/contracts/events"
import {
  eventVisibleTo,
  type Memberships,
  nowIso,
  REALTIME,
  resolveStaffActor,
  type Sessions,
  toWebHeaders,
} from "@proply/core/platform"
import {
  processVerificationWebhook,
  type WebhookOutcome,
} from "@proply/core/appraisal/services/verifications"
import { EventBus } from "@proply/core/realtime"

import { trustedOrigins } from "./config"

const HTTP_STATUS = {
  ok: 200,
  unauthorized: 401,
  notFound: 404,
  unavailable: 503,
} as const

export const HealthRoute = HttpRouter.add(
  "GET",
  "/health",
  Effect.map(nowIso, (timestamp) => {
    const body: HealthResponse = { status: "ok", service: "@proply/api", timestamp }
    return HttpServerResponse.jsonUnsafe(body)
  }),
)

export const AuthRoute = HttpRouter.add("*", "/api/auth/*", (request) =>
  HttpServerRequest.toWeb(request).pipe(
    Effect.flatMap((webRequest) => Effect.promise(() => auth.handler(webRequest))),
    Effect.map(HttpServerResponse.fromWeb),
  ),
)

const encoder = new TextEncoder()
const frame = (event: DomainEvent): Uint8Array =>
  encoder.encode(`data: ${JSON.stringify(event)}\n\n`)

const heartbeats: Stream.Stream<DomainEvent> = Stream.tick(REALTIME.heartbeatMs).pipe(
  Stream.mapEffect(() => Effect.map(nowIso, (at): DomainEvent => ({ kind: "heartbeat", at }))),
)

const unauthenticated = HttpServerResponse.jsonUnsafe(
  { error: "Unauthenticated" },
  { status: HTTP_STATUS.unauthorized },
)

const streamEvents = Effect.fn("Events.stream")(
  function* (request: HttpServerRequest.HttpServerRequest) {
    const actor = yield* resolveStaffActor(toWebHeaders(request.headers))
    const bus = yield* EventBus
    const visible = bus.subscribe.pipe(Stream.filter((event) => eventVisibleTo(actor, event)))
    return HttpServerResponse.stream(Stream.merge(heartbeats, visible).pipe(Stream.map(frame)), {
      contentType: "text/event-stream",
      headers: { "cache-control": "no-cache", "x-accel-buffering": "no" },
    })
  },
  Effect.catchTag("Unauthenticated", () => Effect.succeed(unauthenticated)),
)

export const EventsRoute = HttpRouter.use((router) =>
  Effect.gen(function* () {
    const context = yield* Effect.context<Sessions | Memberships | EventBus>()
    yield* router.add("GET", "/events", (request) =>
      streamEvents(request).pipe(Effect.provideContext(context)),
    )
  }),
)

const WebhookParams = Schema.Struct({ provider: VerificationProviderName })

const webhookStatus = (outcome: WebhookOutcome): number => {
  switch (outcome) {
    case "accepted":
      return HTTP_STATUS.ok
    case "rejected":
      return HTTP_STATUS.unauthorized
    case "not_configured":
      return HTTP_STATUS.unavailable
  }
}

type WebhookServices = Effect.Services<ReturnType<typeof processVerificationWebhook>>

export const VerificationWebhookRoute = HttpRouter.use((router) =>
  Effect.gen(function* () {
    const context = yield* Effect.context<WebhookServices>()
    yield* router.add("POST", "/public/v1/webhooks/verification/:provider", (request) =>
      Effect.gen(function* () {
        const params = yield* HttpRouter.schemaPathParams(WebhookParams)
        const rawBody = new Uint8Array(yield* request.arrayBuffer)
        const outcome = yield* processVerificationWebhook({
          provider: params.provider,
          headers: toWebHeaders(request.headers),
          rawBody,
        }).pipe(Effect.provideContext(context))
        return HttpServerResponse.jsonUnsafe({ outcome }, { status: webhookStatus(outcome) })
      }).pipe(
        Effect.catchTag("SchemaError", () =>
          Effect.succeed(
            HttpServerResponse.jsonUnsafe(
              { error: "Unknown provider" },
              { status: HTTP_STATUS.notFound },
            ),
          ),
        ),
      ),
    )
  }),
)

export const CorsLive = Layer.unwrap(
  Effect.map(trustedOrigins, (origins) =>
    HttpRouter.middleware(
      HttpMiddleware.cors({
        allowedOrigins: (origin) => origins.includes(origin),
        allowedMethods: ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"],
        credentials: true,
      }),
      { global: true },
    ),
  ),
)
