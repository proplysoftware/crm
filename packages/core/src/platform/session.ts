import { Context, Effect, Layer, Option, Schema } from "effect"
import type { Headers as RpcHeaders } from "effect/http/Headers"

import {
  AuthenticatedUser,
  BranchId,
  CurrentActor,
  OrganisationId,
  SignedInSession,
  StaffPermission,
  StaffRole,
  StaffSession,
  type StaffActor,
  Unauthenticated,
  UserId,
} from "@proply/contracts/appraisal"
import { Database, type staffMemberships } from "@proply/db"

import { decodeStored } from "./stored"

export interface SessionUser {
  readonly userId: string
  readonly email: string
  readonly name: string
}

export type MembershipRow = Pick<
  typeof staffMemberships.$inferSelect,
  "userId" | "organisationId" | "role" | "branchIds" | "permissions"
>

export class Sessions extends Context.Service<
  Sessions,
  {
    readonly current: (headers: Headers) => Effect.Effect<Option.Option<SessionUser>>
  }
>()("@proply/core/platform/Sessions") {}

export class Memberships extends Context.Service<
  Memberships,
  {
    readonly forUser: (userId: string) => Effect.Effect<Option.Option<MembershipRow>>
  }
>()("@proply/core/platform/Memberships") {
  static readonly layer = Layer.effect(
    Memberships,
    Effect.gen(function* () {
      const db = yield* Database
      return Memberships.of({
        forUser: (userId) =>
          db.query.staffMemberships
            .findFirst({ where: { userId }, orderBy: { createdAt: "asc" } })
            .pipe(Effect.map(Option.fromNullishOr), Effect.orDie),
      })
    }),
  )
}

const StaffActorFromRow = Schema.Struct({
  userId: UserId,
  organisationId: OrganisationId,
  role: StaffRole,
  branchIds: Schema.Array(BranchId),
  permissions: Schema.Array(StaffPermission),
})

const AuthenticatedUserFromSession = Schema.Struct({
  userId: UserId,
  email: Schema.String,
  name: Schema.String,
})

export const toStaffActor = (row: MembershipRow): Effect.Effect<StaffActor> =>
  decodeStored(StaffActorFromRow, { table: "staff_memberships", rowId: row.userId })({
    userId: row.userId,
    organisationId: row.organisationId,
    role: row.role,
    branchIds: row.branchIds,
    permissions: row.permissions,
  }).pipe(Effect.orDie)

export const toWebHeaders = (headers: RpcHeaders): Headers => {
  const web = new Headers()
  for (const [key, value] of Object.entries(headers)) web.set(key, value)
  return web
}

export const resolveSignedInUser = Effect.fn("Session.resolveSignedInUser")(function* (
  headers: Headers,
) {
  const sessions = yield* Sessions
  const user = yield* sessions.current(headers)
  if (Option.isNone(user)) return yield* new Unauthenticated()
  return yield* Schema.decodeUnknownEffect(AuthenticatedUserFromSession)(user.value).pipe(
    Effect.mapError(() => new Unauthenticated()),
  )
})

export const resolveStaffActor = Effect.fn("Session.resolveStaffActor")(function* (
  headers: Headers,
) {
  const user = yield* resolveSignedInUser(headers)
  const memberships = yield* Memberships
  const membership = yield* memberships.forUser(user.userId)
  if (Option.isNone(membership)) return yield* new Unauthenticated()
  return yield* toStaffActor(membership.value)
})

export const StaffSessionLive = Layer.effect(
  StaffSession,
  Effect.gen(function* () {
    const context = yield* Effect.context<Sessions | Memberships>()
    return StaffSession.of((effect, { headers }) =>
      resolveStaffActor(toWebHeaders(headers)).pipe(
        Effect.provideContext(context),
        Effect.flatMap((actor) => Effect.provideService(effect, CurrentActor, actor)),
      ),
    )
  }),
)

export const SignedInSessionLive = Layer.effect(
  SignedInSession,
  Effect.gen(function* () {
    const context = yield* Effect.context<Sessions>()
    return SignedInSession.of((effect, { headers }) =>
      resolveSignedInUser(toWebHeaders(headers)).pipe(
        Effect.provideContext(context),
        Effect.flatMap((user) => Effect.provideService(effect, AuthenticatedUser, user)),
      ),
    )
  }),
)
