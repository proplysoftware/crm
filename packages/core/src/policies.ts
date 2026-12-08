import { Effect, Schema } from "effect"

export class Forbidden extends Schema.TaggedError<Forbidden>()("Forbidden", {
  reason: Schema.String,
}) {}

export type Role =
  | "admin"
  | "manager"
  | "negotiator"
  | "accounts"
  | "contractor"
  | "tenant"
  | "landlord"

export interface Actor {
  readonly userId: string
  readonly role: Role
  readonly branchIds: ReadonlyArray<string>
}

export const requireRole = (
  actor: Actor,
  allowed: ReadonlyArray<Role>,
): Effect.Effect<Actor, Forbidden> =>
  allowed.includes(actor.role)
    ? Effect.succeed(actor)
    : Effect.fail(new Forbidden({ reason: `Role '${actor.role}' is not permitted` }))
