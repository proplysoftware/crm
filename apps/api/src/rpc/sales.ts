import { Effect, Layer, Schema } from "effect"
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http"
import { RpcServer } from "effect/rpc"
import {
  Forbidden,
  NotFound,
  PreconditionFailed,
  ProviderUnavailable,
  Unauthenticated,
} from "@proply/contracts/appraisal"
import { SalesError, SalesFilter, SalesRpcs } from "@proply/contracts/sales"
import {
  decodeSalesHttp,
  SalesParams,
  SalesRoutes,
  SalesSearch,
} from "@proply/contracts/sales/http"
import {
  type Memberships,
  resolveStaffActor,
  type Sessions,
  StaffSessionLive,
  toWebHeaders,
} from "@proply/core/platform"
import {
  executeSales,
  listOffers,
  listProgression,
  salesCatalog,
  salesDetail,
  salesDocument,
  salesOfferDetail,
  salesReports,
} from "@proply/core/sales"
import { withActor } from "./shared"

const handlers = SalesRpcs.toLayer({
  SalesCatalog: (f) => withActor((a) => salesCatalog(a, f)),
  SalesListOffers: (f) => withActor((a) => listOffers(a, f)),
  SalesGetOffer: ({ offerId }) => withActor((a) => salesOfferDetail(a, offerId)),
  SalesListProgression: (f) => withActor((a) => listProgression(a, f)),
  SalesGetProgression: ({ saleId }) => withActor((a) => salesDetail(a, saleId)),
  SalesReports: (f) => withActor((a) => salesReports(a, f)),
  SalesDocument: ({ documentId }) => withActor((a) => salesDocument(a, documentId)),
  SalesExecute: (r) => withActor((a) => executeSales(a, r)),
})
const rpc = RpcServer.layerHttp({ group: SalesRpcs, path: "/rpc/sales", protocol: "http" }).pipe(
  Layer.provide(handlers),
  Layer.provide(StaffSessionLive),
)

const headers = { "cache-control": "private, no-store" }
const json = (data: unknown, status = 200) =>
  HttpServerResponse.jsonUnsafe(data, { status, headers })
const errorResponse = (error: unknown) => {
  if (error instanceof SalesError)
    return json(
      { code: error.code, message: error.message, warnings: error.warnings },
      error.status,
    )
  if (error instanceof Forbidden) return json({ code: "FORBIDDEN", message: error.reason }, 403)
  if (error instanceof NotFound) return json({ code: "NOT_FOUND" }, 404)
  if (error instanceof Unauthenticated) return json({ code: "UNAUTHENTICATED" }, 401)
  if (error instanceof ProviderUnavailable)
    return json({ code: "PROVIDER_UNAVAILABLE", message: "The provider is unavailable." }, 503)
  if (error instanceof PreconditionFailed)
    return json({ code: error.code, message: error.message }, 412)
  return json(
    { code: "INVALID_INPUT", message: "Check the request fields, dates and amounts." },
    422,
  )
}
type Services = Sessions | Memberships | Effect.Services<ReturnType<typeof executeSales>>
const reads = [
  ["/api/v1/sales/offers", "offers"],
  ["/api/v1/sales/offers/:offerId", "offer"],
  ["/api/v1/sales/progression", "sales"],
  ["/api/v1/sales/progression/:saleId", "sale"],
  ["/api/v1/sales/progression/:saleId/chain", "chain"],
  ["/api/v1/sales/reports", "reports"],
  ["/api/v1/sales/documents/:documentId", "document"],
  ["/api/v1/solicitors", "solicitors"],
] as const
const http = HttpRouter.use((router) =>
  Effect.gen(function* () {
    const context = yield* Effect.context<Services>()
    for (const [method, path, tag] of SalesRoutes) {
      yield* router.add(method, path, (request) =>
        Effect.gen(function* () {
          const actor = yield* resolveStaffActor(toWebHeaders(request.headers))
          const params = yield* HttpRouter.schemaPathParams(SalesParams)
          const empty = method === "DELETE" || request.headers["content-length"] === "0"
          if (
            !empty &&
            request.headers["content-type"]?.split(";")[0]?.trim() !== "application/json"
          )
            return json({ code: "JSON_REQUIRED" }, 415)
          const data = empty ? {} : yield* request.json
          const decoded = yield* decodeSalesHttp(
            tag,
            params,
            data,
            request.headers["idempotency-key"],
            request.headers["if-match"],
          )
          return json(yield* executeSales(actor, decoded))
        }).pipe(
          Effect.provideContext(context),
          Effect.catch((e) => Effect.succeed(errorResponse(e))),
        ),
      )
    }
    for (const [path, action] of reads) {
      yield* router.add("GET", path, (request) =>
        Effect.gen(function* () {
          const actor = yield* resolveStaffActor(toWebHeaders(request.headers))
          const params = yield* HttpRouter.schemaPathParams(SalesParams)
          const filter = yield* Schema.decodeUnknownEffect(SalesFilter)(
            yield* HttpServerRequest.schemaSearchParams(SalesSearch),
          )
          switch (action) {
            case "offers":
              return json(yield* listOffers(actor, filter))
            case "sales":
              return json(yield* listProgression(actor, filter))
            case "reports":
              return json(yield* salesReports(actor, filter))
            case "offer":
              return json(yield* salesOfferDetail(actor, params.offerId ?? ""))
            case "sale":
              return json(yield* salesDetail(actor, params.saleId ?? ""))
            case "chain":
              return json((yield* salesDetail(actor, params.saleId ?? "")).chain)
            case "solicitors":
              return json((yield* salesCatalog(actor, filter)).solicitors)
            case "document": {
              const file = yield* salesDocument(actor, params.documentId ?? "")
              return HttpServerResponse.uint8Array(Buffer.from(file.pdf, "base64"), {
                contentType: "application/pdf",
                headers: {
                  ...headers,
                  "content-disposition": `attachment; filename="${file.name}"`,
                },
              })
            }
          }
        }).pipe(
          Effect.provideContext(context),
          Effect.catch((e) => Effect.succeed(errorResponse(e))),
        ),
      )
    }
  }),
)
export const SalesLive = Layer.merge(rpc, http)
