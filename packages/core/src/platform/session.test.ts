import { assert, describe, it } from "@effect/vitest"
import { Effect, Exit, Layer, Option, Schema } from "effect"
import { Rpc, RpcGroup, RpcTest } from "effect/rpc"

import {
  AuthenticatedUser,
  BranchId,
  CurrentActor,
  OrganisationId,
  SignedInSession,
  StaffPermission,
  StaffRole,
  StaffSession,
  Unauthenticated,
  UserId,
} from "@proply/contracts/appraisal"

import {
  type MembershipRow,
  Memberships,
  resolveStaffActor,
  type SessionUser,
  Sessions,
  SignedInSessionLive,
  StaffSessionLive,
} from "./session"

const users: ReadonlyMap<string, SessionUser> = new Map([
  ["session=ada", { userId: "user_ada", email: "ada@example.com", name: "Ada Lovelace" }],
  ["session=lin", { userId: "user_lin", email: "lin@example.com", name: "Lin Chen" }],
])

const memberships: ReadonlyMap<string, MembershipRow> = new Map([
  [
    "user_ada",
    {
      userId: "user_ada",
      organisationId: "org_1",
      role: "admin",
      branchIds: ["br_north", "br_south"],
      permissions: ["nominated_officer", "approve_proposals"],
    },
  ],
])

const SessionsTest = Layer.succeed(
  Sessions,
  Sessions.of({
    current: (headers) =>
      Effect.succeed(Option.fromNullishOr(users.get(headers.get("cookie") ?? ""))),
  }),
)

const MembershipsTest = Layer.succeed(
  Memberships,
  Memberships.of({
    forUser: (userId) => Effect.succeed(Option.fromNullishOr(memberships.get(userId))),
  }),
)

const ActorResult = Schema.Struct({
  userId: UserId,
  organisationId: OrganisationId,
  role: StaffRole,
  branchIds: Schema.Array(BranchId),
  permissions: Schema.Array(StaffPermission),
})

const UserResult = Schema.Struct({ userId: UserId, email: Schema.String, name: Schema.String })

class StaffProbe extends RpcGroup.make(Rpc.make("WhoAmI", { success: ActorResult })).middleware(
  StaffSession,
) {}

class SignedInProbe extends RpcGroup.make(Rpc.make("Me", { success: UserResult })).middleware(
  SignedInSession,
) {}

const StaffProbeLive = StaffProbe.toLayer({ WhoAmI: () => Effect.service(CurrentActor) })
const SignedInProbeLive = SignedInProbe.toLayer({ Me: () => Effect.service(AuthenticatedUser) })

const TestLayer = Layer.mergeAll(
  StaffProbeLive,
  SignedInProbeLive,
  StaffSessionLive,
  SignedInSessionLive,
).pipe(Layer.provide(Layer.merge(SessionsTest, MembershipsTest)))

describe("resolveStaffActor", () => {
  it.effect("maps the membership row to the current actor", () =>
    Effect.gen(function* () {
      const actor = yield* resolveStaffActor(new Headers({ cookie: "session=ada" }))
      assert.deepStrictEqual(
        actor,
        Schema.decodeUnknownSync(ActorResult)({
          userId: "user_ada",
          organisationId: "org_1",
          role: "admin",
          branchIds: ["br_north", "br_south"],
          permissions: ["nominated_officer", "approve_proposals"],
        }),
      )
    }).pipe(Effect.provide(Layer.merge(SessionsTest, MembershipsTest))),
  )

  it.effect("fails Unauthenticated without a session", () =>
    Effect.gen(function* () {
      const error = yield* Effect.flip(resolveStaffActor(new Headers()))
      assert.instanceOf(error, Unauthenticated)
    }).pipe(Effect.provide(Layer.merge(SessionsTest, MembershipsTest))),
  )

  it.effect("fails Unauthenticated for a signed-in user without a workspace", () =>
    Effect.gen(function* () {
      const error = yield* Effect.flip(resolveStaffActor(new Headers({ cookie: "session=lin" })))
      assert.instanceOf(error, Unauthenticated)
    }).pipe(Effect.provide(Layer.merge(SessionsTest, MembershipsTest))),
  )

  it.effect("dies on a stored role outside the contract", () =>
    Effect.gen(function* () {
      const exit = yield* Effect.exit(resolveStaffActor(new Headers({ cookie: "session=ada" })))
      assert.isTrue(Exit.isFailure(exit))
    }).pipe(
      Effect.provide(
        Layer.merge(
          SessionsTest,
          Layer.succeed(
            Memberships,
            Memberships.of({
              forUser: (userId) =>
                Effect.succeed(
                  Option.some({
                    userId,
                    organisationId: "org_1",
                    role: "owner",
                    branchIds: [],
                    permissions: [],
                  }),
                ),
            }),
          ),
        ),
      ),
    ),
  )
})

describe("session middleware", () => {
  it.effect("provides CurrentActor to staff handlers", () =>
    Effect.gen(function* () {
      const client = yield* RpcTest.makeClient(StaffProbe)
      const actor = yield* client.WhoAmI(undefined, { headers: { cookie: "session=ada" } })
      assert.strictEqual(actor.organisationId, "org_1")
      assert.deepStrictEqual([...actor.branchIds], ["br_north", "br_south"])
      const denied = yield* Effect.flip(
        client.WhoAmI(undefined, { headers: { cookie: "session=lin" } }),
      )
      assert.instanceOf(denied, Unauthenticated)
    }).pipe(Effect.scoped, Effect.provide(TestLayer)),
  )

  it.effect("provides AuthenticatedUser to setup handlers", () =>
    Effect.gen(function* () {
      const client = yield* RpcTest.makeClient(SignedInProbe)
      const user = yield* client.Me(undefined, { headers: { cookie: "session=lin" } })
      assert.deepStrictEqual(
        user,
        Schema.decodeUnknownSync(UserResult)({
          userId: "user_lin",
          email: "lin@example.com",
          name: "Lin Chen",
        }),
      )
      const denied = yield* Effect.flip(client.Me(undefined, { headers: {} }))
      assert.instanceOf(denied, Unauthenticated)
    }).pipe(Effect.scoped, Effect.provide(TestLayer)),
  )
})
