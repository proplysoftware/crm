import { Effect, Schema } from "effect"
import { HttpMiddleware, HttpRouter, HttpServerResponse, type HttpServerRequest } from "effect/http"
import {
  CaseFilter,
  CasePage,
  Change,
  Create,
  DecantError,
  Detail,
  ExpenseRecord,
  LinkRequest,
  Policy,
  PublicView,
  Ref,
  Reply,
  ResidentExpense,
  ResidentOffer,
  ResidentView,
  type ActionName,
} from "@proply/contracts/decants"
import {
  createCase,
  execute,
  getCase,
  issueLink,
  listCases,
  publicReply,
  publicView,
  residentCases,
  residentChange,
} from "@proply/core/decants"
import { resolveSignedInUser, resolveStaffActor, toWebHeaders } from "@proply/core/platform"

const paths = new Map<string, ActionName>([
  ["PATCH ", "update"],
  ["POST request-authorisation", "requestAuthorisation"],
  ["POST authorise", "recordAuthorisation"],
  ["POST emergency-override", "authoriseEmergencyOverride"],
  ["POST mandate", "recordMandate"],
  ["POST ratify", "ratify"],
  ["POST cancel", "cancelCase"],
  ["POST start-sourcing", "startSourcing"],
  ["POST suitability-offers", "recordSuitabilityOffer"],
  ["POST suitability-offers/reply", "respondToOffer"],
  ["POST self-source", "electSelfSource"],
  ["POST agreement/send", "sendDecantAgreement"],
  ["POST agreement/signed", "recordAgreement"],
  ["POST place", "confirmPlacement"],
  ["POST keys/return", "returnKeys"],
  ["POST extensions", "requestExtension"],
  ["POST extensions/:id/decide", "decideExtension"],
  ["POST extensions/:id/transfer", "transferAccommodation"],
  ["POST transfer/confirm", "confirmTransfer"],
  ["POST ready-for-return", "markReadyForReturn"],
  ["POST complete-insitu-works", "completeInsituWorks"],
  ["POST habitability-signoff/start", "startHabitabilitySignOff"],
  ["POST habitability-signoff/pass", "completeReturn"],
  ["POST habitability-signoff/fail", "failHabitabilitySignOff"],
  ["POST initiate-permanent", "initiatePermanentRehousing"],
  ["POST escalate-permanent", "escalateToPermanent"],
  ["POST complete-permanent-rehousing", "completePermanentRehousing"],
  ["POST expenses", "logExpense"],
  ["PATCH expenses/:id", "approveExpense"],
  ["POST expenses/:id/reject", "rejectExpense"],
  ["POST expenses/:id/reimburse", "reimburse"],
  ["PUT insurer-claim", "upsertInsurerClaim"],
  ["POST insurer-claim/settle", "settleInsurerClaim"],
  ["POST liability", "recordLiability"],
  ["POST inspections", "recordInspection"],
  ["POST complaint", "setComplaint"],
  ["POST reconcile", "startCostReconciliation"],
  ["POST close", "closeCase"],
])
const json = (data: unknown, status = 200) =>
  HttpServerResponse.jsonUnsafe(data, {
    status,
    headers: { "cache-control": "no-store", "referrer-policy": "no-referrer" },
  })
const invalid = () =>
  new DecantError({
    code: "INVALID_INPUT",
    message: "Check the request, expectedVersion and Idempotency-Key.",
  })
const absent = () => new DecantError({ code: "NOT_FOUND", message: "Unknown decant operation." })
const statuses: Partial<Record<DecantError["code"], number>> = {
  INVALID_INPUT: 422,
  NOT_FOUND: 404,
  ACCESS_DENIED: 403,
  LINK_INACTIVE: 410,
  OPEN_CASE: 409,
  IDEMPOTENCY_CONFLICT: 409,
  VERSION_CONFLICT: 409,
  DEPENDENCY_UNAVAILABLE: 503,
}
const bodyOf = (req: HttpServerRequest.HttpServerRequest) =>
  Effect.gen(function* () {
    if (!req.headers["content-type"]?.toLowerCase().startsWith("application/json"))
      return yield* invalid()
    const body = yield* req.json.pipe(Effect.mapError(invalid))
    if (!body || typeof body !== "object" || Array.isArray(body)) return yield* invalid()
    return body
  })
const decode = <A>(schema: Schema.Decoder<A>, v: unknown) =>
  Schema.decodeUnknownEffect(schema)(v).pipe(Effect.mapError(invalid))
const dispatch = Effect.fn("Decants.rest")(function* (req: HttpServerRequest.HttpServerRequest) {
  const url = new URL(req.url, "http://localhost")
  const method = req.method
  const segments = url.pathname.split("/").slice(1)
  const headers = toWebHeaders(req.headers)
  const idempotencyKey = req.headers["idempotency-key"]
  if (segments[0] === "public") {
    const token = yield* decode(Ref, segments[3])
    if (method === "GET") return json(Schema.encodeSync(PublicView)(yield* publicView(token)))
    if (method === "POST")
      return json(yield* publicReply(token, yield* decode(Reply, yield* bodyOf(req))))
    return yield* absent()
  }
  if (segments[2] === "resident-portal") {
    const user = yield* resolveSignedInUser(headers)
    if (method === "GET" && segments.length === 4)
      return json(Schema.encodeSync(Schema.Array(ResidentView))(yield* residentCases(user)))
    if (method !== "POST") return yield* absent()
    const input = { ...(yield* bodyOf(req)), idempotencyKey }
    const path = segments.slice(4).join("/")
    if (path === "expenses/submit")
      return json(yield* residentChange(user, yield* decode(ResidentExpense, input)))
    if (path === "offers/reply")
      return json(yield* residentChange(user, yield* decode(ResidentOffer, input)))
    return yield* absent()
  }
  const actor = yield* resolveStaffActor(headers)
  if (segments.length === 3) {
    if (method === "GET") {
      const params = Object.fromEntries(url.searchParams)
      const filter = yield* decode(CaseFilter, {
        ...params,
        ...(params.active !== undefined
          ? { active: params.active === "true" ? true : params.active === "false" ? false : null }
          : {}),
      })
      return json(Schema.encodeSync(CasePage)(yield* listCases(actor, filter)))
    }
    if (method === "POST")
      return json(
        yield* createCase(
          actor,
          yield* decode(Create, { idempotencyKey, intake: yield* bodyOf(req) }),
        ),
        201,
      )
    return yield* absent()
  }
  const id = yield* decode(Ref, segments[3])
  const route = segments.slice(4)
  const path = route.join("/")
  if (method === "GET") {
    const detail = yield* getCase(actor, id)
    if (!path) return json(Schema.encodeSync(Detail)(detail))
    if (path === "expenses")
      return json(Schema.encodeSync(Schema.Array(ExpenseRecord))(detail.item.expenses))
    if (path === "insurer-claim")
      return json(Schema.encodeSync(Schema.NullOr(Policy))(detail.item.policy))
    return yield* absent()
  }
  const body = yield* bodyOf(req)
  if (path === "links" && method === "POST")
    return json(yield* issueLink(actor, yield* decode(LinkRequest, { ...body, id })))
  const ext = route[0] === "extensions" && route[1]
  const expense = route[0] === "expenses" && route[1]
  if (ext || expense) route[1] = ":id"
  const name = paths.get(method + " " + route.join("/"))
  if (!name) return yield* absent()
  const input = yield* decode(Change, {
    id,
    idempotencyKey,
    expectedVersion: "expectedVersion" in body ? body.expectedVersion : null,
    action: {
      ...body,
      _tag: name,
      ...(ext ? { extensionId: ext } : {}),
      ...(expense ? { expenseId: expense } : {}),
    },
  })
  return json(yield* execute(actor, input))
})
export const DecantRoutes = HttpRouter.use((router) =>
  Effect.gen(function* () {
    const context = yield* Effect.context<Effect.Services<ReturnType<typeof dispatch>>>()
    const handler = (request: HttpServerRequest.HttpServerRequest) =>
      dispatch(request).pipe(
        Effect.provideContext(context),
        Effect.catchTag("Unauthenticated", () =>
          Effect.succeed(json({ code: "UNAUTHENTICATED" }, 401)),
        ),
        Effect.catchTag("DecantError", (err) =>
          Effect.succeed(json({ code: err.code, detail: err.message }, statuses[err.code] ?? 412)),
        ),
      )
    for (const path of [
      "/api/v1/decants/*",
      "/api/v1/resident-portal/decants/*",
      "/public/v1/decants/:token",
    ] as const)
      yield* router.add(
        "*",
        path,
        path.startsWith("/public")
          ? (request) => HttpMiddleware.withLoggerDisabled(handler(request))
          : handler,
      )
  }),
)
