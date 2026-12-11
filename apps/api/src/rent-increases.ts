import { Effect, Layer, Schema } from "effect"
import { HttpMiddleware, HttpRouter, HttpServerResponse, type HttpServerRequest } from "effect/http"
import {
  DatePreview,
  DateRequest,
  Identifier,
  OperationPath,
  PortalReview,
  RentForecast,
  RentReviewError,
  ReviewFilter,
  ReviewList,
  ReviewPath,
  ReviewResult,
  ReviewWorkspace,
  TenancyPath,
  TokenPath,
  parseReviewWrite,
} from "@proply/contracts/rent-increases"
import { resolveStaffActor, toWebHeaders } from "@proply/core/platform"
import {
  changeReview,
  createReview,
  getReview,
  rentForecast,
  listReviews,
  portalReview,
  previewReview,
  respondReview,
} from "@proply/core/rent-increases"
import { trustedOrigins } from "./config"

type Request = HttpServerRequest.HttpServerRequest
const headers = {
  "cache-control": "private, no-store",
  "referrer-policy": "no-referrer",
  "x-content-type-options": "nosniff",
}
const error = (
  status: number,
  code: string,
  detail: string,
  earliestValidEffectiveDate: string | null = null,
) =>
  HttpServerResponse.jsonUnsafe(
    { type: "about:blank", title: code, status, detail, code, earliestValidEffectiveDate },
    { status, headers: { ...headers, "content-type": "application/problem+json" } },
  )

const json = <A, I>(codec: Schema.Codec<A, I>, value: A) =>
  Schema.encodeEffect(codec)(value).pipe(
    Effect.map((body) => HttpServerResponse.jsonUnsafe(body, { headers })),
  )
const actorFor = (request: Request) => resolveStaffActor(toWebHeaders(request.headers))
const requestError = (message: string) =>
  new RentReviewError({
    code: "INVALID_INPUT",
    message,
    status: 400,
    earliestValidEffectiveDate: null,
  })
const checkWrite = Effect.fn("Reviews.request")(function* (request: Request) {
  const origin = request.headers.origin
  if (origin && !(yield* trustedOrigins).includes(origin))
    return yield* new RentReviewError({
      code: "FORBIDDEN",
      status: 403,
      message: "Untrusted origin.",
      earliestValidEffectiveDate: null,
    })
  if (request.headers["content-type"]?.split(";")[0]?.trim() !== "application/json")
    return yield* requestError("Send a JSON request.")
})
const key = (request: Request) =>
  Schema.decodeUnknownEffect(Identifier)(request.headers["idempotency-key"]).pipe(
    Effect.mapError(() => requestError("Supply a valid Idempotency-Key header.")),
  )
const bodyOf = (request: Request) =>
  request.json.pipe(Effect.mapError(() => requestError("Invalid JSON.")))

const handler = Effect.fn("Reviews.http")(
  function* (
    request: Request,
    route:
      | "forecast"
      | "list"
      | "create"
      | "tenancy"
      | "get"
      | "change"
      | "preview"
      | "accept"
      | "public",
  ) {
    if (route === "public" || route === "accept") {
      const { token } = yield* HttpRouter.schemaPathParams(TokenPath)
      if (route === "public") return yield* json(PortalReview, yield* portalReview(token))
      yield* checkWrite(request)
      const idempotencyKey = yield* key(request)
      return yield* json(
        ReviewResult,
        yield* respondReview({ token, idempotencyKey, action: { type: "tenant-accept" } }),
      )
    }
    const actor = yield* actorFor(request)
    if (route === "forecast")
      return yield* json(
        RentForecast,
        yield* rentForecast(actor, yield* HttpRouter.schemaParams(ReviewFilter)),
      )
    if (route === "list" || route === "tenancy") {
      const filter = yield* HttpRouter.schemaParams(ReviewFilter)
      const path = route === "tenancy" ? yield* HttpRouter.schemaPathParams(TenancyPath) : {}
      const page = yield* listReviews(actor, { ...filter, ...path })
      const { items, nextCursor } = yield* Schema.encodeEffect(ReviewList)(page)
      return HttpServerResponse.jsonUnsafe(
        { items, meta: { nextCursor, count: items.length } },
        { headers },
      )
    }
    if (route === "get") {
      const { caseId } = yield* HttpRouter.schemaPathParams(ReviewPath)
      return yield* json(ReviewWorkspace, yield* getReview(actor, caseId))
    }
    yield* checkWrite(request)
    if (route === "preview") {
      const { caseId } = yield* HttpRouter.schemaPathParams(ReviewPath)
      const { tenancyId } = yield* getReview(actor, caseId)
      const input = yield* Schema.decodeUnknownEffect(DateRequest)(yield* bodyOf(request))
      return yield* json(DatePreview, yield* previewReview(actor, { tenancyId, ...input }))
    }
    const idempotencyKey = yield* key(request)
    if (route === "create") {
      const { tenancyId } = yield* HttpRouter.schemaPathParams(TenancyPath)
      return yield* json(ReviewResult, yield* createReview(actor, { tenancyId, idempotencyKey }))
    }
    const { caseId, operation } = yield* HttpRouter.schemaPathParams(OperationPath)
    if ((operation === "proposal") !== (request.method === "PATCH"))
      return error(405, "METHOD_NOT_ALLOWED", "Check the method for this action.")
    const command = yield* parseReviewWrite(
      caseId,
      operation,
      idempotencyKey,
      yield* bodyOf(request),
    )
    return yield* json(ReviewResult, yield* changeReview(actor, command))
  },
  Effect.catchTag("RentReviewError", (e) =>
    Effect.succeed(error(e.status, e.code, e.message, e.earliestValidEffectiveDate)),
  ),
  Effect.catchTag("Unauthenticated", () =>
    Effect.succeed(error(401, "UNAUTHENTICATED", "Sign in with a staff account.")),
  ),
  Effect.catchTag("SchemaError", () =>
    Effect.succeed(
      error(400, "INVALID_INPUT", "Check the path, command fields and money strings."),
    ),
  ),
)
const reviews = "/api/v1/rent-increases"
const tenancy = "/api/v1/tenancies/:tenancyId/rent-increases"
const portal = "/public/v1/rent-increases/:token"
type ReviewServices = Exclude<Effect.Services<ReturnType<typeof handler>>, HttpRouter.Provided>
const routes = HttpRouter.use((router) =>
  Effect.gen(function* () {
    const services = yield* Effect.context<ReviewServices>()
    const serve = (route: Parameters<typeof handler>[1]) => (req: Request) =>
      handler(req, route).pipe(Effect.provideContext(services))
    yield* router.add("GET", "/api/v1/reports/lettings", serve("forecast"))
    yield* router.add("GET", reviews, serve("list"))
    yield* router.add("GET", tenancy, serve("tenancy"))
    yield* router.add("POST", tenancy, serve("create"))
    yield* router.add("GET", `${reviews}/:caseId`, serve("get"))
    yield* router.add("POST", `${reviews}/:caseId/preview-dates`, serve("preview"))
    yield* router.add("PATCH", `${reviews}/:caseId/:operation`, serve("change"))
    yield* router.add("POST", `${reviews}/:caseId/:operation`, serve("change"))
    yield* router.add("GET", portal, (req) =>
      HttpMiddleware.withLoggerDisabled(serve("public")(req)),
    )
    yield* router.add("POST", `${portal}/accept`, (req) =>
      HttpMiddleware.withLoggerDisabled(serve("accept")(req)),
    )
  }),
)
export const RentIncreaseRoutes = Layer.merge(
  routes,
  Layer.succeed(HttpMiddleware.TracerDisabledWhen)((req) =>
    req.url.startsWith("/public/v1/rent-increases/"),
  ),
)
