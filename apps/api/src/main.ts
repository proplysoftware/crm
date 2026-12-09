import { createServer, type IncomingMessage, type ServerResponse } from "node:http"
import { Readable } from "node:stream"
import { Effect, ManagedRuntime, Stream } from "effect"

import { auth } from "@proply/auth"
import type { HealthResponse } from "@proply/contracts"
import { EventBus } from "@proply/core/realtime"

const runtime = ManagedRuntime.make(EventBus.layer)
const port = Number(process.env.API_PORT ?? 4000)

function toWebRequest(req: IncomingMessage): Request {
  const origin = `http://${req.headers.host ?? `localhost:${port}`}`
  const url = new URL(req.url ?? "/", origin)
  const headers = new Headers()
  for (const [key, value] of Object.entries(req.headers)) {
    if (Array.isArray(value)) {
      for (const v of value) headers.append(key, v)
    } else if (value !== undefined) {
      headers.set(key, value)
    }
  }
  const hasBody = req.method !== "GET" && req.method !== "HEAD"
  return new Request(url, {
    method: req.method,
    headers,
    ...(hasBody ? { body: Readable.toWeb(req), duplex: "half" } : {}),
  } as RequestInit)
}

async function writeWebResponse(res: ServerResponse, response: Response) {
  res.statusCode = response.status
  response.headers.forEach((value, key) => {
    if (key.toLowerCase() !== "set-cookie") {
      res.setHeader(key, value)
    }
  })
  const setCookies = response.headers.getSetCookie()
  if (setCookies.length > 0) {
    res.setHeader("set-cookie", setCookies)
  }
  const buffer = Buffer.from(await response.arrayBuffer())
  res.end(buffer)
}

async function handleRequest(req: IncomingMessage, res: ServerResponse) {
  let url: URL
  try {
    url = new URL(req.url ?? "/", `http://localhost:${port}`)
  } catch {
    res.writeHead(400, { "content-type": "application/json" })
    res.end(JSON.stringify({ error: "Invalid request URL" }))
    return
  }

  // Health endpoint
  if (url.pathname === "/health" && req.method === "GET") {
    const body: HealthResponse = {
      status: "ok",
      service: "@proply/api",
      timestamp: new Date().toISOString(),
    }
    res.writeHead(200, { "content-type": "application/json" })
    res.end(JSON.stringify(body))
    return
  }

  // Better Auth endpoints (/api/auth/*)
  if (url.pathname.startsWith("/api/auth/")) {
    const response = await auth.handler(toWebRequest(req))
    await writeWebResponse(res, response)
    return
  }

  // Realtime event stream (/events) backed by Effect EventBus
  if (url.pathname === "/events" && req.method === "GET") {
    res.writeHead(200, {
      "content-type": "text/event-stream",
      "cache-control": "no-cache",
      connection: "keep-alive",
    })
    res.write(`data: ${JSON.stringify({ kind: "heartbeat", at: new Date().toISOString() })}\n\n`)

    const controller = new AbortController()
    req.on("close", () => controller.abort())

    void runtime
      .runPromise(
        Effect.gen(function* () {
          const bus = yield* EventBus
          yield* Stream.runForEach(bus.subscribe, (event) =>
            Effect.sync(() => {
              if (!res.writableEnded) {
                res.write(`data: ${JSON.stringify(event)}\n\n`)
              }
            }),
          )
        }),
        { signal: controller.signal },
      )
      .catch(() => {})
    return
  }

  res.writeHead(404, { "content-type": "application/json" })
  res.end(JSON.stringify({ error: "Not found" }))
}

const server = createServer((req, res) => {
  void handleRequest(req, res).catch(() => {
    if (res.headersSent) {
      res.destroy()
      return
    }
    for (const name of res.getHeaderNames()) res.removeHeader(name)
    res.writeHead(500, { "content-type": "application/json" })
    res.end(JSON.stringify({ error: "Internal server error" }))
  })
})

server.listen(port, () => {
  console.log(`@proply/api listening on http://localhost:${port}`)
})
