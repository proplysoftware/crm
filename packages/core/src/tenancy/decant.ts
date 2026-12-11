import { Effect, Schema } from "effect"
import type { StaffActor } from "@proply/contracts/appraisal"
import { PermanentDecantSurrender } from "@proply/contracts/tenancy"
import { and, Database, eq, isNull, tenancyParties } from "@proply/db"
import { addLondonDays, londonDate } from "../appraisal/domain/dates"
import { now, requireRole } from "../platform"
import { checkAgreement } from "./agreements"
import { TENANCY_LIFECYCLE_CONFIG as C } from "./lifecycle-config"
import { issuedKeys } from "./move"
import { readBalances } from "./ports"
import { failure, invalid, zeroBalanceProblem } from "./rules"
import { atomic, persist, replay } from "./service"
import { cancelPrompts, digest, load, missing, prompt } from "./store"
import { change } from "./transitions"

export const permanentDecantSurrender = Effect.fn("Tenancy.permanentDecantSurrender")(function* (
  actor: StaffActor,
  input: PermanentDecantSurrender,
) {
  yield* requireRole(actor, ["admin", "manager"])
  if (!Schema.is(PermanentDecantSurrender)(input))
    return yield* failure("INVALID_INPUT", "Provide the completed deed and deposit decision.")
  const { source: s, state } = yield* load(actor, input.tenancyId, true)
  if (s.branchId !== input.branchId) return yield* missing()
  const command = {
    _tag: "permanentDecantSurrender",
    ...Schema.encodeSync(PermanentDecantSurrender)(input),
  }
  const event = {
    actor: actor.userId,
    userId: actor.userId,
    idempotencyKey: "wf12:" + digest(input.decantId),
    fingerprint: digest(JSON.stringify(command)),
    command,
  }
  const prior = yield* replay(s, event)
  if (prior) return prior
  const at = yield* now
  const on = input.vacateDate
  if (
    on > londonDate(at) ||
    on < s.startDate ||
    state.stage === "terminated" ||
    state.notice ||
    state.swap ||
    state.renewal ||
    state.checkout ||
    state.settlement ||
    state.deceased ||
    state.piDue ||
    state.maintenanceDue ||
    state.possession
  )
    return yield* invalid("Resolve any open lifecycle changes before permanent rehousing.")
  yield* checkAgreement(actor, s, input.envelopeId, "mutual_surrender", input.decantId)
  if ((yield* issuedKeys(actor, s.tenancyId)).length)
    return yield* invalid("Return the original tenancy keys before rehousing.")
  const problem = zeroBalanceProblem(yield* readBalances(actor, s))
  if (problem) return yield* failure("BALANCE_OUTSTANDING", problem)
  const db = yield* Database
  yield* db
    .update(tenancyParties)
    .set({ movedOutDate: on })
    .where(and(eq(tenancyParties.tenancyId, s.tenancyId), isNull(tenancyParties.movedOutDate)))
    .pipe(Effect.orDie)
  yield* cancelPrompts(s, [
    "renew",
    "expiry",
    "move",
    "checkout",
    "legal",
    "viewings",
    "right-to-rent",
    "portal",
  ])
  yield* prompt(
    s,
    "utility",
    "Verify utility and council tax handover for permanent rehousing",
    on,
    true,
  )
  return yield* persist(
    s,
    change(state, "tenancy.terminated", {
      stage: "terminated",
      permanentDecant: input,
      assignedUserId: actor.userId,
      rentSyncDue: true,
      voidDue: s.serviceLevel === "fully_managed" ? addLondonDays(on, C.voidAfterDays) : null,
    }),
    event,
    at,
    actor,
  )
}, atomic)
