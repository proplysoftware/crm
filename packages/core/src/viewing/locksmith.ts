import { Effect } from "effect"
import type { StaffActor } from "@proply/contracts/appraisal"
import { type Locksmith, ViewingError } from "@proply/contracts/viewing"
import { blocked } from "./domain"
import { lockedKey } from "./keys"
import { keyScope, loadState, requireAccess, transaction } from "./state"

export interface LocksmithRequest {
  readonly branchId: string
  readonly propertyId: string
  readonly blockId: null
  readonly source: "viewing"
  readonly sourceId: string
  readonly priority: "emergency"
  readonly hazard: "structural_security"
  readonly title: "Replace locks after lost viewing keys"
  readonly description: "Arrange an emergency locksmith to replace the affected locks."
}

const unavailable = () =>
  new ViewingError({
    status: 503,
    code: "REPAIR_UNAVAILABLE",
    message:
      "The repair could not be raised. The keys remain lost. Contact the branch manager and retry.",
    details: [],
  })

export const makeRaiseLocksmith =
  <E, R>(
    intake: (
      actor: StaffActor,
      input: LocksmithRequest,
    ) => Effect.Effect<{ readonly issueId: string; readonly workOrderId: string | null }, E, R>,
  ) =>
  (actor: StaffActor, input: typeof Locksmith.Type) =>
    transaction(
      Effect.gen(function* () {
        yield* requireAccess(actor, "read:viewings")
        yield* requireAccess(actor, "write:keys")
        const { m, v } = yield* loadState(actor, { viewingId: input.viewingId })
        const key = yield* lockedKey(actor, keyScope(m, input.keySetId))
        if (
          !key.propertyId ||
          key.incidentViewingId !== v.id ||
          key.status !== "lost" ||
          !key.lostAt
        )
          return yield* blocked("INVALID_KEY_INCIDENT", "Choose the lost set from this viewing.")
        const request: LocksmithRequest = {
          branchId: key.branchId,
          propertyId: key.propertyId,
          blockId: null,
          source: "viewing",
          sourceId: "lost-key:" + key.id,
          title: "Replace locks after lost viewing keys",
          description: "Arrange an emergency locksmith to replace the affected locks.",
          priority: "emergency",
          hazard: "structural_security",
        }
        const repair = yield* intake(actor, request).pipe(Effect.mapError(unavailable))
        if (!repair.issueId || repair.workOrderId !== null) return yield* unavailable()
        return { issueId: repair.issueId, workOrderId: null }
      }),
    )
