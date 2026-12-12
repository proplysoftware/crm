import { strict as assert } from "node:assert"
import { test } from "node:test"
import { Layer, Logger, References } from "effect"
import { HttpRouter } from "effect/http"
import { limits } from "@proply/contracts/accounting"
import { COMPLIANCE_BODY_LIMIT } from "@proply/contracts/compliance"
import { attachmentBase64Limit } from "@proply/contracts/decants"
import { RENT_LIMITS } from "@proply/contracts/rent-increases"
import { privatePath, requestBodyLimit } from "./config"

const tokenRoutes = ["sign", "doc", "doc/invoice", "viewings", "decants", "rent-increases"] as const

test("private links bypass request logging and tracing", () => {
  for (const route of tokenRoutes) assert.ok(privatePath("/public/v1/" + route + "/token"))
  assert.equal(privatePath("/public/v1/webhooks/verification/provider"), false)
})

test("every workflow enforces its own request size limit", () => {
  for (const path of ["/rpc/compliance", "/rpc/compliance-portal"])
    assert.equal(requestBodyLimit(path), COMPLIANCE_BODY_LIMIT, path)
  for (const path of ["/rpc/rent-increases", "/api/v1/rent-increases/evidence"])
    assert.equal(
      requestBodyLimit(path),
      Math.ceil(RENT_LIMITS.evidenceBytes / 3) * 4 + limits.body,
      path,
    )
  for (const path of [
    "/api/v1/decants",
    "/api/v1/resident-portal/decants/upload",
    "/rpc/public/rent-increases",
    ...tokenRoutes.map((route) => "/public/v1/" + route + "/token"),
  ])
    assert.equal(requestBodyLimit(path), limits.body, path)
  assert.equal(requestBodyLimit("/rpc/decants"), attachmentBase64Limit + limits.body)
  assert.equal(requestBodyLimit("/rpc/accounting"), limits.pdf + limits.body)
})

test(
  "workflow routes mount together and keep token URLs out of HTTP logs",
  { skip: !process.env["DATABASE_URL"] },
  async () => {
    const { AppLive } = await import("./app")
    const { pool } = await import("@proply/db/client")
    const paths: string[] = []
    const logger = Logger.make(({ fiber }) => {
      const path = fiber.getRef(References.CurrentLogAnnotations)["http.url"]
      if (typeof path === "string") paths.push(path)
    })
    const app = HttpRouter.toWebHandler(Layer.merge(AppLive, Logger.layer([logger])))
    const get = async (path: string) => {
      const response = await app.handler(new Request("http://localhost" + path))
      await response.body?.cancel()
      return response.status
    }
    try {
      assert.equal(await get("/health"), 200)
      assert.ok(paths.includes("/health"))
      for (const path of [
        "/api/v1/sales/offers",
        "/api/v1/viewings/viw_test",
        "/api/v1/tenancies/ten_test/lifecycle",
        "/api/v1/rent-increases",
        "/api/v1/arrears",
        "/api/v1/decants",
        "/events",
      ])
        assert.equal(await get(path), 401, path)
      for (const route of tokenRoutes) {
        const path = "/public/v1/" + route + "/invalid-token"
        const status = await get(path)
        assert.ok([400, 410, 422].includes(status), route)
      }
      assert.deepEqual(paths.filter(privatePath), [])
    } finally {
      await app.dispose()
      await pool.end()
    }
  },
)
