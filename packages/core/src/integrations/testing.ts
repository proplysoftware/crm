import { ConfigProvider, Effect, Layer } from "effect"
import { HttpBody, HttpClient, HttpClientResponse } from "effect/http"
import type { HttpClientRequest } from "effect/http"

export interface RecordedCall {
  readonly method: string
  readonly url: URL
  readonly headers: HttpClientRequest.HttpClientRequest["headers"]
  readonly body: string | null
}

export interface ScriptedResponse {
  readonly status: number
  readonly json: unknown
}

const bodyText = (request: HttpClientRequest.HttpClientRequest): string | null =>
  request.body instanceof HttpBody.Uint8Array ? new TextDecoder().decode(request.body.body) : null

export const scriptedHttpClient = (
  respond: (call: RecordedCall) => ScriptedResponse,
  calls: Array<RecordedCall> = [],
): Layer.Layer<HttpClient.HttpClient> =>
  Layer.succeed(
    HttpClient.HttpClient,
    HttpClient.make((request, url) =>
      Effect.sync(() => {
        const call = {
          method: request.method,
          url,
          headers: request.headers,
          body: bodyText(request),
        }
        calls.push(call)
        const scripted = respond(call)
        return HttpClientResponse.fromWeb(
          request,
          new Response(JSON.stringify(scripted.json), {
            status: scripted.status,
            headers: { "content-type": "application/json" },
          }),
        )
      }),
    ),
  )

export const envLayer = (env: { readonly [name: string]: string }) =>
  ConfigProvider.layer(ConfigProvider.fromUnknown(env))
