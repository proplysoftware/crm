import { Context, Effect, Layer, Option } from "effect"
import type { StaffActor } from "@proply/contracts/appraisal"
import type { PermanentDecantSurrender } from "@proply/contracts/tenancy"
import type { Database } from "@proply/db"
import type { Audit, Ids, Outbox, References, Tasks, Transaction } from "../platform"
import type { OutboundMessaging } from "../integrations"
import { RentReviewBillingLive } from "../rent-increases"
import { LifecycleDependencies, permanentDecantSurrender } from "../tenancy"
import { fail } from "./rules"

export type SurrenderInput = PermanentDecantSurrender
type Dependencies =
  | Database
  | Audit
  | Ids
  | Outbox
  | References
  | Tasks
  | Transaction
  | OutboundMessaging
type Operation = (
  actor: StaffActor,
  input: SurrenderInput,
) => Effect.Effect<
  { version: number; topic: string },
  { readonly _tag: string; readonly message?: string },
  Dependencies
>
class DecantSurrender extends Context.Service<DecantSurrender, Operation>()(
  "@proply/core/decants/surrender",
) {}
export const bindDecantSurrender = (operation: Operation) =>
  Layer.succeed(DecantSurrender, operation)
export const DecantSurrenderLive = bindDecantSurrender((actor, input) =>
  permanentDecantSurrender(actor, input).pipe(
    Effect.provide([LifecycleDependencies.live, RentReviewBillingLive]),
  ),
)
export const settleOriginal = Effect.fn("Decants.settleOriginal")(function* (
  actor: StaffActor,
  input: SurrenderInput,
) {
  const provider = yield* Effect.serviceOption(DecantSurrender)
  if (Option.isNone(provider))
    return yield* fail(
      "DEPENDENCY_UNAVAILABLE",
      "The tenancy lifecycle service is required for permanent rehousing.",
    )
  const receipt = yield* provider
    .value(actor, input)
    .pipe(
      Effect.mapError((e) =>
        fail("LEDGER_BLOCKED", e.message || "Resolve the tenancy settlement before rehousing."),
      ),
    )
  if (receipt.topic !== "tenancy.terminated")
    return yield* fail("LEDGER_BLOCKED", "Tenancy termination was not confirmed.")
})
