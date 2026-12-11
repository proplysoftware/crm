import { strict as assert } from "node:assert"
import { test } from "node:test"
import { HttpRouter } from "effect/http"
import { AppLive } from "./app"

test("private accounting URLs stay out of the default request logger", async (t) => {
  const log = t.mock.method(console, "log", () => {})
  const info = t.mock.method(console, "info", () => {})
  const token = "tok_" + "a".repeat(52)
  const app = HttpRouter.toWebHandler(AppLive)
  try {
    for (const [method, path] of [
      ["GET", "sign"],
      ["POST", "sign"],
      ["GET", "doc"],
      ["GET", "doc/invoice"],
    ] as const) {
      const response = await app.handler(
        new Request("http://localhost/public/v1/" + path + "/" + token, { method }),
      )
      assert.equal(response.headers.get("cache-control"), "private, no-store")
      assert.ok(response.status >= 400 && response.status < 500)
    }
    const lines = [...log.mock.calls, ...info.mock.calls].flatMap((c) => c.arguments)
    assert.equal(JSON.stringify(lines).includes(token), false)
  } finally {
    await app.dispose()
  }
})
