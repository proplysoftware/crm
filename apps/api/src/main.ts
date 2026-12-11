import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http"
import { Cause, Effect, Exit, Fiber } from "effect"
import { HttpRouter, HttpMiddleware, HttpServerRequest } from "effect/http"

import { COMPLIANCE_BODY_LIMIT } from "@proply/contracts/compliance"
import { RENT_LIMITS } from "@proply/contracts/rent-increases"
import { limits } from "@proply/contracts/accounting"
import { pool as authPool } from "@proply/db/client"

import { AppLive } from "./app"
import { API, apiPort, privatePath } from "./config"

type WebHandler = (request: Request) => Promise<Response>

class BodyTooLarge extends Error {}
async function readBody(req: IncomingMessage, path: string): Promise<Uint8Array<ArrayBuffer>> {
  const chunks: Array<Buffer> = []
  const max =
    privatePath(path) || path.startsWith("/rpc/public/rent-increases")
      ? limits.body
      : path.startsWith("/rpc/rent-increases") || path.startsWith("/api/v1/rent-increases/")
        ? Math.ceil(RENT_LIMITS.evidenceBytes / 3) * 4 + limits.body
        : path === "/rpc/accounting" || path.startsWith("/rpc/accounting/")
          ? limits.pdf + limits.body
          : path.startsWith(API.rpcPaths.compliance)
            ? COMPLIANCE_BODY_LIMIT
            : Infinity
  if (Number(req.headers["content-length"]) > max) throw new BodyTooLarge()
  let length = 0
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    length += chunk.length
    if (length > max) {
      req.resume()
      throw new BodyTooLarge()
    }
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
  }
  const joined = Buffer.concat(chunks)
  const body = new Uint8Array(joined.byteLength)
  body.set(joined)
  return body
}

async function toWebRequest(req: IncomingMessage, port: number, signal: AbortSignal) {
  const url = new URL(req.url ?? "/", `http://${req.headers.host ?? `localhost:${port}`}`)
  const headers = new Headers()
  for (const [key, value] of Object.entries(req.headers)) {
    if (Array.isArray(value)) {
      for (const item of value) headers.append(key, item)
    } else if (value !== undefined) {
      headers.set(key, value)
    }
  }
  headers.set("x-proply-peer", req.socket.remoteAddress ?? "unknown")
  const hasBody = req.method !== "GET" && req.method !== "HEAD"
  return new Request(url, {
    method: req.method,
    headers,
    signal,
    body: hasBody ? await readBody(req, url.pathname) : null,
  })
}

const waitForDrain = (res: ServerResponse) =>
  new Promise<void>((resolve) => {
    res.once("drain", resolve)
    res.once("close", resolve)
  })

async function writeWebResponse(res: ServerResponse, response: Response) {
  res.statusCode = response.status
  response.headers.forEach((value, key) => {
    if (key !== "set-cookie") res.setHeader(key, value)
  })
  const setCookies = response.headers.getSetCookie()
  if (setCookies.length > 0) res.setHeader("set-cookie", setCookies)
  if (response.body === null) {
    res.end()
    return
  }
  res.flushHeaders()
  const reader = response.body.getReader()
  res.once("close", () => {
    reader.cancel().catch(() => undefined)
  })
  for (;;) {
    const chunk = await reader.read()
    if (chunk.done || res.destroyed) break
    if (!res.write(chunk.value)) await waitForDrain(res)
  }
  res.end()
}

async function handle(
  handler: WebHandler,
  port: number,
  req: IncomingMessage,
  res: ServerResponse,
) {
  const controller = new AbortController()
  res.once("close", () => controller.abort())
  try {
    const response = await handler(await toWebRequest(req, port, controller.signal))
    await writeWebResponse(res, response)
  } catch (error) {
    if (error instanceof BodyTooLarge) {
      res.writeHead(413, {
        "content-type": "application/json",
        "cache-control": "no-store",
        connection: "close",
      })
      res.end(JSON.stringify({ message: "Request exceeds the upload limit." }))
      return
    }
    if (res.headersSent) {
      res.destroy()
      return
    }
    res.writeHead(500, { "content-type": "application/json" })
    res.end(JSON.stringify({ error: "Internal server error" }))
  }
}

const listen = (handler: WebHandler, port: number) =>
  Effect.acquireRelease(
    Effect.callback<Server>((resume) => {
      const server = createServer((req, res) => void handle(handler, port, req, res))
      server.listen(port, () => resume(Effect.succeed(server)))
    }),
    (server) =>
      Effect.callback<void>((resume) => {
        server.closeAllConnections()
        server.close(() => resume(Effect.void))
      }),
  )

const program = Effect.gen(function* () {
  const port = yield* apiPort
  yield* Effect.addFinalizer(() => Effect.promise(() => authPool.end()))
  const app = yield* Effect.acquireRelease(
    Effect.sync(() =>
      HttpRouter.toWebHandler(AppLive, {
        disableLogger: true,
        middleware: (effect) =>
          Effect.flatMap(HttpServerRequest.HttpServerRequest, (request) =>
            privatePath(request.url) ? effect : HttpMiddleware.logger(effect),
          ),
      }),
    ),
    (built) => Effect.promise(() => built.dispose()),
  )
  const handler: WebHandler = (request) => app.handler(request)
  yield* listen(handler, port)
  yield* Effect.log(`@proply/api listening on http://localhost:${port}`)
  return yield* Effect.never
}).pipe(Effect.scoped)

const fiber = Effect.runFork(program)

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    Effect.runFork(Fiber.interrupt(fiber))
  })
}

fiber.addObserver((exit) => {
  if (Exit.isFailure(exit) && !Cause.hasInterruptsOnly(exit.cause)) process.exitCode = 1
})
