import { Effect, Predicate, Schema } from "effect"
import { HttpClient } from "effect/http"
import type { HttpClientRequest, HttpClientResponse } from "effect/http"

import { IntegrationFailure } from "./errors"

export const timedClient = (
  timeoutMs: number,
): Effect.Effect<HttpClient.HttpClient, never, HttpClient.HttpClient> =>
  Effect.map(HttpClient.HttpClient, HttpClient.timeout(timeoutMs))

export interface CallContext {
  readonly provider: string
  readonly operation: string
}

export const describeCause = (cause: unknown): string =>
  Predicate.isError(cause) ? cause.message : String(cause)

export const failure = (context: CallContext, message: string): IntegrationFailure =>
  new IntegrationFailure({ provider: context.provider, operation: context.operation, message })

const toFailure =
  (context: CallContext) =>
  (cause: unknown): IntegrationFailure =>
    cause instanceof IntegrationFailure ? cause : failure(context, describeCause(cause))

const decodeBody = <A>(
  response: HttpClientResponse.HttpClientResponse,
  schema: Schema.Decoder<A>,
  context: CallContext,
): Effect.Effect<A, IntegrationFailure> =>
  response.json.pipe(
    Effect.flatMap((body) => Schema.decodeUnknownEffect(schema)(body)),
    Effect.mapError(toFailure(context)),
  )

const statusFailure = (
  response: HttpClientResponse.HttpClientResponse,
  context: CallContext,
): IntegrationFailure => failure(context, `HTTP ${response.status}`)

const isOk = (status: number): boolean => status >= 200 && status < 300

export const executeJson = <A>(
  client: HttpClient.HttpClient,
  request: HttpClientRequest.HttpClientRequest,
  schema: Schema.Decoder<A>,
  context: CallContext,
): Effect.Effect<A, IntegrationFailure> =>
  client.execute(request).pipe(
    Effect.mapError(toFailure(context)),
    Effect.flatMap((response) =>
      isOk(response.status)
        ? decodeBody(response, schema, context)
        : Effect.fail(statusFailure(response, context)),
    ),
  )

export const executeJsonOrNull = <A>(
  client: HttpClient.HttpClient,
  request: HttpClientRequest.HttpClientRequest,
  schema: Schema.Decoder<A>,
  context: CallContext,
): Effect.Effect<A | null, IntegrationFailure> =>
  client.execute(request).pipe(
    Effect.mapError(toFailure(context)),
    Effect.flatMap((response): Effect.Effect<A | null, IntegrationFailure> => {
      if (response.status === 404) return Effect.succeed(null)
      return isOk(response.status)
        ? decodeBody(response, schema, context)
        : Effect.fail(statusFailure(response, context))
    }),
  )
