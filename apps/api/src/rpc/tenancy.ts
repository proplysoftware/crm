import { VaultLive } from "@proply/core/accounting"
import { Effect, Layer, Schema as S } from "effect"
import { HttpRouter, HttpServerResponse } from "effect/http"
import { RpcServer } from "effect/rpc"

import {
  Id,
  Request,
  TenancyRpcs,
  tenancyRpcPath,
  type Command,
  LifecycleView,
} from "@proply/contracts/tenancy"
import { resolveStaffActor, StaffSessionLive, toWebHeaders } from "@proply/core/platform"
import {
  LifecycleDependencies,
  depositRespond,
  depositReview,
  executeLifecycle,
  loadLifecycle,
  lifecyclePack,
} from "@proply/core/tenancy"
import { withActor } from "./shared"

const handlers = TenancyRpcs.toLayer({
  TenancyPack: (input) => withActor((actor) => lifecyclePack(actor, input)),
  TenancyLifecycle: ({ tenancyId }) => withActor((actor) => loadLifecycle(actor, tenancyId)),
  TenancyAction: (input) => withActor((actor) => executeLifecycle(actor, input)),
  DepositReview: ({ token }) => depositReview(token),
  DepositRespond: depositRespond,
})
const rpc = RpcServer.layerHttp({
  group: TenancyRpcs,
  path: tenancyRpcPath,
  protocol: "http",
}).pipe(Layer.provide(handlers), Layer.provide(StaffSessionLive), Layer.provide(VaultLive))
const actions = [
  ["renew", "renew"],
  ["renew/commit", "commitRenewal"],
  ["renew/cancel", "cancelRenewal"],
  ["roll-periodic", "rollPeriodic"],
  ["handover", "setup"],
  ["sharer-swap", "sharerSwap"],
  ["sharer-swap/cancel", "cancelSwap"],
  ["parties", "completeSwap"],
  ["prescribed-information", "servePI"],
  ["notice", "notice"],
  ["notice/withdraw", "withdrawNotice"],
  ["move-out", "moveOut"],
  ["holdover", "holdover"],
  ["possession", "possession"],
  ["death", "recordDeath"],
  ["checkout", "checkout"],
  ["deposit/settlement", "propose"],
  ["deposit/link", "reviewLink"],
  ["deposit/agree", "recordResponse"],
  ["deposit/dispute", "recordResponse"],
  ["deposit/file", "disputeFiled"],
  ["deposit/adjudicate", "adjudicate"],
  ["deposit/release", "release"],
  ["terminate", "terminate"],
] as const satisfies ReadonlyArray<readonly [string, Command["_tag"]]>
const path = S.Struct({ id: Id })
const error = (status: number, code: string, message: string) =>
  HttpServerResponse.jsonUnsafe(
    { status, code, detail: message },
    { status, headers: { "cache-control": "no-store" } },
  )
const invalid = () =>
  error(422, "INVALID_INPUT", "Check the action, version, Idempotency-Key and required fields.")
const fail = (
  e:
    | Effect.Error<ReturnType<typeof executeLifecycle>>
    | Effect.Error<ReturnType<typeof resolveStaffActor>>,
) => {
  switch (e["_tag"]) {
    case "Unauthenticated":
      return error(401, "UNAUTHENTICATED", "Sign in to continue.")
    case "Forbidden":
      return error(403, "FORBIDDEN", e.reason)
    case "LifecycleError": {
      const status =
        e.code === "NOT_FOUND"
          ? 404
          : e.code === "UNAVAILABLE"
            ? 503
            : e.code === "STALE_VERSION" ||
                e.code === "REPLACEMENT_TENANCY_EXISTS" ||
                e.code === "IDEMPOTENCY_CONFLICT"
              ? 409
              : e.code === "INVALID_INPUT"
                ? 422
                : 412
      return error(status, e.code, e.message)
    }
  }
}
type Services =
  | Effect.Services<ReturnType<typeof executeLifecycle>>
  | Effect.Services<ReturnType<typeof resolveStaffActor>>
const rest = HttpRouter.use((router) =>
  Effect.gen(function* () {
    const ctx = yield* Effect.context<Services>()
    yield* router.add("GET", "/api/v1/tenancies/:id/lifecycle", (req) =>
      Effect.gen(function* () {
        const actor = yield* resolveStaffActor(toWebHeaders(req.headers))
        const { id } = yield* HttpRouter.schemaPathParams(path)
        const view = yield* loadLifecycle(actor, id)
        const body = yield* S.encodeEffect(LifecycleView)(view)
        return HttpServerResponse.jsonUnsafe(body, { headers: { "cache-control": "no-store" } })
      }).pipe(
        Effect.provideContext(ctx),
        Effect.catch((e) => Effect.succeed(e["_tag"] === "SchemaError" ? invalid() : fail(e))),
      ),
    )
    for (const [segment, tag] of actions) {
      yield* router.add(
        tag === "completeSwap" ? "PUT" : "POST",
        `/api/v1/tenancies/:id/${segment}`,
        (req) =>
          Effect.gen(function* () {
            const actor = yield* resolveStaffActor(toWebHeaders(req.headers))
            const { id } = yield* HttpRouter.schemaPathParams(path)
            const json = yield* req.json
            if (!json || typeof json !== "object" || Array.isArray(json)) return invalid()
            const input = yield* S.decodeUnknownEffect(Request)({
              tenancyId: id,
              version: Reflect.get(json, "version"),
              idempotencyKey: req.headers["idempotency-key"],
              command: { ...json, _tag: tag },
            })
            if (
              input.command["_tag"] === "recordResponse" &&
              (segment === "deposit/dispute") !== input.command.disputed.length > 0
            )
              return invalid()
            if (tag === "renew" && "mode" in json && json.mode !== "fixed") return invalid()
            const result = yield* executeLifecycle(actor, input)
            return HttpServerResponse.jsonUnsafe(result, {
              headers: { "cache-control": "no-store" },
            })
          }).pipe(
            Effect.provideContext(ctx),
            Effect.catch((e) =>
              Effect.succeed(
                e["_tag"] === "SchemaError" || e["_tag"] === "HttpServerError"
                  ? invalid()
                  : fail(e),
              ),
            ),
          ),
      )
    }
  }),
)
export const TenancyLive = Layer.merge(rpc, rest).pipe(Layer.provide(LifecycleDependencies.live))
