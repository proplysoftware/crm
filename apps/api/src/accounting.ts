import { Effect, Layer, Schema } from "effect"
import { HttpMiddleware, HttpRouter, HttpServerResponse } from "effect/http"
import type { HttpServerRequest } from "effect/http"
import { RpcServer } from "effect/rpc"
import {
  AccountingError,
  AccountingRpcs,
  PublicPath,
  SigningDecision,
} from "@proply/contracts/accounting"
import {
  accountsView,
  invoiceFile,
  publicInvoice,
  financialCommand,
  envelopeCommand,
  envelopeFile,
  listEnvelopes,
  listComplaints,
  complaintCommand,
  complaintPack,
  openSigning,
  decideSigning,
  publicCopy,
} from "@proply/core/accounting"
import { StaffSessionLive } from "@proply/core/platform"
import { withActor } from "./rpc/shared"

const check = (key: string, header: string | undefined) =>
  key === header
    ? Effect.void
    : Effect.fail(
        new AccountingError({
          status: 400,
          code: "IDEMPOTENCY_REQUIRED",
          message: "Supply a matching Idempotency-Key.",
        }),
      )
const handlers = AccountingRpcs.toLayer({
  InvoiceFile: ({ branchId, invoiceId }) => withActor((a) => invoiceFile(a, branchId, invoiceId)),
  AccountsView: ({ branchId }) => withActor((a) => accountsView(a, branchId)),
  AccountsPost: ({ command }, { headers }) =>
    Effect.andThen(
      check(command.input.idempotencyKey, headers["idempotency-key"]),
      withActor((a) => financialCommand(a, command)),
    ),
  EnvelopeList: ({ branchId }) => withActor((a) => listEnvelopes(a, branchId)),
  EnvelopePost: ({ command }, { headers }) =>
    Effect.andThen(
      check(command.idempotencyKey, headers["idempotency-key"]),
      withActor((a) => envelopeCommand(a, command)),
    ),
  EnvelopeFile: ({ branchId, envelopeId, kind }) =>
    withActor((a) => envelopeFile(a, branchId, envelopeId, kind)),
  ComplaintsView: ({ branchId }) => withActor((a) => listComplaints(a, branchId)),
  ComplaintPost: ({ command }, { headers }) =>
    Effect.andThen(
      check(command.idempotencyKey, headers["idempotency-key"]),
      withActor((a) => complaintCommand(a, command)),
    ),
  ComplaintPack: ({ branchId, complaintId }) =>
    withActor((a) => complaintPack(a, branchId, complaintId)),
})
export const AccountingRpcLive = RpcServer.layerHttp({
  group: AccountingRpcs,
  path: "/rpc/accounting",
  protocol: "http",
}).pipe(Layer.provide(handlers), Layer.provide(StaffSessionLive))
const headers = {
  "cache-control": "private, no-store",
  "referrer-policy": "no-referrer",
  "x-content-type-options": "nosniff",
}
const requestFor = (
  request: HttpServerRequest.HttpServerRequest,
  kind: "sign" | "copy" | "submit" | "invoice",
) =>
  Effect.gen(function* () {
    const { token } = yield* HttpRouter.schemaPathParams(PublicPath)
    const evidence = {
      ip: request.headers["x-proply-peer"] ?? "unknown",
      agent: request.headers["user-agent"] ?? "unknown",
    }
    if (kind === "invoice") return yield* publicInvoice(token)
    if (kind === "copy") return yield* publicCopy(token)
    if (kind === "sign") return yield* openSigning(token, evidence)
    const decision = yield* Schema.decodeUnknownEffect(SigningDecision)(yield* request.json)
    return yield* decideSigning(token, request.headers["idempotency-key"] ?? "", decision, evidence)
  }).pipe(
    Effect.map((data) => HttpServerResponse.jsonUnsafe(data, { headers })),
    Effect.catch((error) =>
      Effect.succeed(
        error instanceof AccountingError
          ? HttpServerResponse.jsonUnsafe(
              { message: error.message },
              { status: error.status, headers },
            )
          : HttpServerResponse.jsonUnsafe(
              { message: "Invalid signing request." },
              { status: 422, headers },
            ),
      ),
    ),
    HttpMiddleware.withLoggerDisabled,
  )
export const SigningRoutes = HttpRouter.use((router) =>
  Effect.gen(function* () {
    const ctx = yield* Effect.context<
      | Effect.Services<ReturnType<typeof openSigning>>
      | Effect.Services<ReturnType<typeof decideSigning>>
    >()
    yield* router.add("GET", "/public/v1/sign/:token", (request) =>
      requestFor(request, "sign").pipe(Effect.provideContext(ctx)),
    )
    yield* router.add("POST", "/public/v1/sign/:token", (request) =>
      requestFor(request, "submit").pipe(Effect.provideContext(ctx)),
    )
    yield* router.add("GET", "/public/v1/doc/invoice/:token", (request) =>
      requestFor(request, "invoice").pipe(Effect.provideContext(ctx)),
    )
    yield* router.add("GET", "/public/v1/doc/:token", (request) =>
      requestFor(request, "copy").pipe(Effect.provideContext(ctx)),
    )
  }),
)
