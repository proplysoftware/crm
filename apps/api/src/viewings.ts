import { Effect, Schema } from "effect"
import { HttpMiddleware, HttpRouter, HttpServerResponse } from "effect/http"
import type { Forbidden, NotFound, StaffActor, Unauthenticated } from "@proply/contracts/appraisal"
import * as M from "@proply/contracts/viewing"
import * as V from "@proply/core/viewing"
import {
  type Memberships,
  type Sessions,
  resolveStaffActor,
  toWebHeaders,
} from "@proply/core/platform"

const headers = { "cache-control": "private, no-store", "referrer-policy": "no-referrer" }
const json = (value: unknown, status = 200) =>
  HttpServerResponse.jsonUnsafe(value, { status, headers })
type Services =
  | Sessions
  | Memberships
  | Effect.Services<ReturnType<typeof V.book>>
  | Effect.Services<ReturnType<typeof V.convertToOffer>>
  | Effect.Services<ReturnType<typeof V.publicViewingRespond>>
type Failure = M.ViewingError | Unauthenticated | NotFound | Forbidden
const problem = (error: Failure) => {
  switch (error["_tag"]) {
    case "ViewingError":
      return json(
        { code: error.code, message: error.message, details: error.details },
        error.status,
      )
    case "NotFound":
      return json({ message: "Record not found." }, 404)
    case "Unauthenticated":
      return json({ message: "Sign in to continue." }, 401)
    case "Forbidden":
      return json({ message: error.reason }, 403)
  }
}
const invalid = () =>
  new M.ViewingError({
    status: 422,
    code: "VALIDATION_ERROR",
    message: "Check the supplied fields.",
    details: [],
  })
const decode = <S extends Schema.Decoder<unknown>>(schema: S, value: unknown) =>
  Schema.decodeUnknownEffect(schema, { onExcessProperty: "error" })(value).pipe(
    Effect.mapError(invalid),
  )
export const ViewingRoutes = HttpRouter.use((router) =>
  Effect.gen(function* () {
    const services = yield* Effect.context<Services>()
    const staff = <S extends Schema.Decoder<unknown>, A>(
      method: "GET" | "POST" | "PATCH",
      path: `/${string}`,
      schema: S,
      run: (actor: StaffActor, input: S["Type"]) => Effect.Effect<A, Failure, Services>,
    ) =>
      router.add(method, path, (request) =>
        Effect.gen(function* () {
          const actor = yield* resolveStaffActor(toWebHeaders(request.headers)).pipe(
            Effect.provideContext(services),
          )
          const params = yield* HttpRouter.params
          const body =
            method === "GET"
              ? Object.fromEntries(new URL(request.url, "http://localhost").searchParams)
              : yield* request.json.pipe(Effect.mapError(invalid))
          if (typeof body !== "object" || body === null || Array.isArray(body))
            return yield* invalid()
          if (
            method !== "GET" &&
            !request.headers["content-type"]?.toLowerCase().startsWith("application/json")
          )
            return yield* invalid()
          const input = yield* decode(schema, { ...body, ...params })
          return json(yield* run(actor, input).pipe(Effect.provideContext(services)))
        }).pipe(Effect.catch((e) => Effect.succeed(problem(e)))),
      )
    yield* staff("GET", "/api/v1/listings/:listingId/viewings", M.ByListing, V.listForListing)
    yield* staff("GET", "/api/v1/listings/:listingId/viewing-demand", M.ByListing, V.listDemand)
    yield* staff("POST", "/api/v1/listings/:listingId/enquiries", M.Enquiry, V.recordEnquiry)
    yield* staff(
      "POST",
      "/api/v1/enquiries/:enquiryId/convert",
      M.EnquiryConversion,
      V.convertEnquiry,
    )
    yield* staff("POST", "/api/v1/listings/:listingId/viewings", M.Booking, V.book)
    yield* staff(
      "GET",
      "/api/v1/listings/:listingId/viewing-summary",
      M.ByListing,
      V.listingSummary,
    )
    yield* staff("PATCH", "/api/v1/listings/:listingId/viewing-defaults", M.Defaults, V.setDefaults)
    yield* staff("POST", "/api/v1/listings/:listingId/keys", M.RegisterKey, V.registerKey)
    yield* staff("GET", "/api/v1/viewings/:viewingId", M.ByViewing, V.getViewing)
    yield* staff("PATCH", "/api/v1/viewings/:viewingId", M.Update, V.updateViewing)
    yield* staff("POST", "/api/v1/viewings/:viewingId/reschedule", M.Reschedule, V.reschedule)
    yield* staff("POST", "/api/v1/viewings/:viewingId/confirm", M.Confirm, V.confirmParty)
    yield* staff("POST", "/api/v1/viewings/:viewingId/cancel", M.Cancel, V.cancel)
    yield* staff("POST", "/api/v1/viewings/:viewingId/attend", M.Attendance, (a, i) =>
      V.attendance(a, i, true),
    )
    yield* staff("POST", "/api/v1/viewings/:viewingId/no-show", M.Attendance, (a, i) =>
      V.attendance(a, i, false),
    )
    yield* staff("POST", "/api/v1/viewings/:viewingId/feedback", M.RecordFeedback, V.recordFeedback)
    yield* staff(
      "POST",
      "/api/v1/viewings/:viewingId/feedback/share-with-owner",
      M.ShareFeedback,
      V.shareFeedback,
    )
    yield* staff(
      "POST",
      "/api/v1/viewings/:viewingId/book-second-viewing",
      M.FollowOn,
      V.bookFollowOn,
    )
    yield* staff(
      "POST",
      "/api/v1/viewings/:viewingId/convert-to-offer",
      M.Convert,
      V.convertToOffer,
    )
    yield* staff("POST", "/api/v1/viewings/:viewingId/links", M.IssueLink, V.issueLink)
    yield* staff("POST", "/api/v1/keys/:keySetId/checkout", M.Custody, (a, i) =>
      V.custody(a, i, "checkout"),
    )
    yield* staff("POST", "/api/v1/keys/:keySetId/checkin", M.Custody, (a, i) =>
      V.custody(a, i, "checkin"),
    )
    yield* staff("POST", "/api/v1/keys/:keySetId/mark-lost", M.Custody, (a, i) =>
      V.custody(a, i, "lost"),
    )
    yield* staff("GET", "/api/v1/follow-ups", M.FollowUpQuery, (actor, input) =>
      V.listFollowUps(actor, {
        ...input,
        allUsers: input.allUsers === "true",
        dashboard: input.dashboard === "true",
      }),
    )
    for (const method of ["GET", "POST"] as const)
      yield* router.add(method, "/public/v1/viewings/:token", (request) =>
        Effect.gen(function* () {
          const { token } = yield* HttpRouter.params
          if (!token) return yield* invalid()
          if (method === "GET")
            return json(yield* V.publicViewingGet(token).pipe(Effect.provideContext(services)))
          const action = yield* decode(
            M.PublicAction,
            yield* request.json.pipe(Effect.mapError(invalid)),
          )
          return json({
            ok: yield* V.publicViewingRespond(token, action).pipe(Effect.provideContext(services)),
          })
        }).pipe(
          Effect.catch((e) => Effect.succeed(problem(e))),
          HttpMiddleware.withLoggerDisabled,
        ),
      )
  }),
)
