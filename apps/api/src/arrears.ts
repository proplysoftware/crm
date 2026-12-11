import { Effect, Schema } from "effect"
import { HttpRouter, HttpServerResponse, type HttpServerRequest } from "effect/http"
import {
  type ArrearsError,
  BankCheck,
  CaseCommand,
  CaseDetail,
  Key,
  ListInput,
  RateInput,
  Worklist,
  type Action,
} from "@proply/contracts/arrears"
import {
  claimPack,
  letterPdf,
  confirmMorningBankFeed,
  executeArrears,
  getArrearsCase,
  listArrears,
  listRates,
  recordRate,
} from "@proply/core/arrears"
import { resolveStaffActor, toWebHeaders } from "@proply/core/platform"

const actions = [
  ["escalate", "escalate"],
  ["hold", "hold"],
  ["release-hold", "release"],
  ["payment-plans", "plan"],
  ["interest/accrue", "accrue"],
  ["interest/waive", "waive"],
  ["rgi/notify", "notify"],
  ["rgi/claim", "claim"],
  ["rgi/payout", "payout"],
  ["rgi/reimburse", "reimburse"],
  ["section-8", "notice"],
  ["possession", "possession"],
  ["write-off", "write_off"],
  ["transfer-debt-recovery", "transfer"],
  ["configure", "configure"],
  ["benefits", "benefit"],
  ["sweep", "sweep"],
  ["post", "post"],
  ["link", "link"],
] as const satisfies ReadonlyArray<readonly [string, Action["kind"]]>
const json = (data: unknown, status = 200) =>
  HttpServerResponse.jsonUnsafe(data, { status, headers: { "cache-control": "private, no-store" } })
const failure = (error: ArrearsError) => {
  switch (error.code) {
    case "SOURCE_UNAVAILABLE":
    case "LEDGER_UNAVAILABLE":
      return 503
    case "IDEMPOTENCY_CONFLICT":
    case "VERSION_CONFLICT":
      return 409
    case "INVALID_INPUT":
    case "TFA_PROHIBITED_LATE_FEE":
      return 422
    default:
      return 412
  }
}
const actorFor = (request: HttpServerRequest.HttpServerRequest) =>
  resolveStaffActor(toWebHeaders(request.headers))
const get = Effect.fn("Arrears.http.get")(function* (request: HttpServerRequest.HttpServerRequest) {
  const actor = yield* actorFor(request)
  const params = yield* HttpRouter.params
  const url = new URL(request.url, "http://localhost")
  if (params.id && (params.deliveryId || url.pathname.endsWith("/claim-pack"))) {
    const id = yield* Schema.decodeUnknownEffect(Key)(params.id)
    const file = params.deliveryId
      ? yield* letterPdf(actor, id, yield* Schema.decodeUnknownEffect(Key)(params.deliveryId))
      : yield* claimPack(actor, id)
    return HttpServerResponse.uint8Array(file, {
      contentType: "application/pdf",
      headers: {
        "cache-control": "private, no-store",
        "content-disposition": params.deliveryId
          ? 'attachment; filename="letter.pdf"'
          : 'attachment; filename="claim-pack.pdf"',
      },
    })
  }
  if (params.id) {
    const details = Schema.encodeSync(CaseDetail)(
      yield* getArrearsCase(actor, yield* Schema.decodeUnknownEffect(Key)(params.id)),
    )
    if (url.pathname.endsWith("/section-8-readiness")) return json(details.readiness)
    if (url.pathname.endsWith("/payment-plans")) return json(details.state.plans)
    return json(details)
  }
  const query = Object.fromEntries(url.searchParams)
  if (url.pathname.endsWith("/boe-base-rates"))
    return json(yield* listRates(actor, yield* Schema.decodeUnknownEffect(Key)(query.branchId)))
  return json(
    Schema.encodeSync(Worklist)(
      yield* listArrears(actor, yield* Schema.decodeUnknownEffect(ListInput)(query)),
    ),
  )
})
const post = Effect.fn("Arrears.http.post")(function* (
  request: HttpServerRequest.HttpServerRequest,
  kind: Action["kind"] | "bank" | "rate",
) {
  const actor = yield* actorFor(request)
  const params = yield* HttpRouter.params
  const idempotencyKey = yield* Schema.decodeUnknownEffect(Key)(request.headers["idempotency-key"])
  if (request.headers["content-type"]?.split(";")[0]?.trim() !== "application/json")
    return json({ error: "Expected JSON" }, 415)
  const body = yield* request.json
  if (!body || typeof body !== "object" || Array.isArray(body))
    return json({ error: "Invalid request" }, 400)
  if (kind === "bank")
    return json(
      yield* confirmMorningBankFeed(
        actor,
        yield* Schema.decodeUnknownEffect(BankCheck)({
          ...body,
          bankAccountId: params.bankAccountId,
          idempotencyKey,
        }),
      ),
    )
  if (kind === "rate")
    return json(
      yield* recordRate(
        actor,
        yield* Schema.decodeUnknownEffect(RateInput)({ ...body, idempotencyKey }),
      ),
    )
  const version = "version" in body ? body.version : undefined
  const action =
    kind === "plan" ? { ...body, kind, replaceId: params.planId ?? null } : { ...body, kind }
  const command = yield* Schema.decodeUnknownEffect(CaseCommand)({
    id: params.id,
    idempotencyKey,
    version,
    action,
  })
  return json(yield* executeArrears(actor, command))
})
type RequestEffect = ReturnType<typeof get> | ReturnType<typeof post>
type Services = Exclude<Effect.Services<RequestEffect>, HttpRouter.Provided>
const handle = (
  effect: Effect.Effect<
    HttpServerResponse.HttpServerResponse,
    Effect.Error<RequestEffect>,
    Effect.Services<RequestEffect>
  >,
) =>
  effect.pipe(
    Effect.catchTags({
      Unauthenticated: () => Effect.succeed(json({ error: "Unauthenticated" }, 401)),
      Forbidden: () => Effect.succeed(json({ error: "Forbidden" }, 403)),
      NotFound: () => Effect.succeed(json({ error: "Not found" }, 404)),
      ArrearsError: (e) => Effect.succeed(json({ code: e.code, message: e.message }, failure(e))),
    }),
    Effect.catch(() => Effect.succeed(json({ error: "Invalid request" }, 400))),
  )
export const ArrearsRestLive = HttpRouter.use((router) =>
  Effect.gen(function* () {
    const context = yield* Effect.context<Services>()
    for (const path of [
      "/api/v1/arrears",
      "/api/v1/arrears/:id",
      "/api/v1/arrears/:id/payment-plans",
      "/api/v1/arrears/:id/letters/:deliveryId",
      "/api/v1/arrears/:id/claim-pack",
      "/api/v1/arrears/:id/section-8-readiness",
      "/api/v1/accounts/boe-base-rates",
    ] as const) {
      yield* router.add("GET", path, (request) =>
        handle(get(request)).pipe(Effect.provideContext(context)),
      )
    }
    for (const [path, kind] of actions)
      yield* router.add("POST", `/api/v1/arrears/:id/${path}`, (request) =>
        handle(post(request, kind)).pipe(Effect.provideContext(context)),
      )
    yield* router.add("PATCH", "/api/v1/arrears/:id/payment-plans/:planId", (request) =>
      handle(post(request, "plan")).pipe(Effect.provideContext(context)),
    )
    yield* router.add(
      "POST",
      "/api/v1/accounts/bank-feeds/:bankAccountId/confirm-cleared",
      (request) => handle(post(request, "bank")).pipe(Effect.provideContext(context)),
    )
    yield* router.add("POST", "/api/v1/accounts/boe-base-rates", (request) =>
      handle(post(request, "rate")).pipe(Effect.provideContext(context)),
    )
  }),
)
