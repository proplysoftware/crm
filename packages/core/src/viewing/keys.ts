import { Effect } from "effect"
import { Forbidden, NotFound, type StaffActor } from "@proply/contracts/appraisal"
import {
  and,
  Database,
  diaryEvents,
  eq,
  gt,
  inArray,
  isNull,
  keyCheckouts,
  keySets,
  ne,
  staffMemberships,
} from "@proply/db"
import { Audit, Ids, now, Outbox, requireBranchAccess, Tasks, Transaction } from "../platform"
import { DAY_MS } from "../units"
import { blocked, conflict, invalid } from "./domain"

export interface KeyScope {
  readonly keySetId: string
  readonly branchId: string
  readonly propertyId: string | null
  readonly blockId: string | null
}
type Source =
  | { tenancyId: string; holderPartyId: string }
  | { workOrderId: string; contractorId: string }
  | { decantId: string; holderPartyId: string }
  | { viewingId: string; diaryEventId: string; holderUserId: string }
type Order = KeyScope & { workOrderId: string; contractorId: string }
type Decant = KeyScope & { decantId: string; holderPartyId: string }
type Due = { expectedReturnAt?: Date }
type Return = { lost: boolean; reason: string }

export const lockedKey = Effect.fn("Keys.lock")(function* (actor: StaffActor, scope: KeyScope) {
  yield* requireBranchAccess(actor, scope.branchId)
  const db = yield* Database
  const [key] = yield* db
    .select()
    .from(keySets)
    .where(
      and(
        eq(keySets.id, scope.keySetId),
        eq(keySets.branchId, scope.branchId),
        eq(keySets.organisationId, actor.organisationId),
      ),
    )
    .for("update")
    .pipe(Effect.orDie)
  if (!key || key.propertyId !== scope.propertyId || key.blockId !== scope.blockId)
    return yield* new NotFound({ entity: "key set", id: scope.keySetId })
  return key
})
export const keySetAvailable = Effect.fn("Keys.available")(function* (
  actor: StaffActor,
  scope: KeyScope,
) {
  const key = yield* lockedKey(actor, scope)
  return key.status === "checked_in"
})
export const keyEvent = Effect.fn("Keys.changed")(function* (
  actor: StaffActor,
  scope: KeyScope,
  topic: string,
  detail: string,
) {
  const audit = yield* Audit,
    outbox = yield* Outbox
  const reference = { organisationId: actor.organisationId, entityId: scope.keySetId }
  yield* audit.record({
    ...reference,
    actorUserId: actor.userId,
    entityType: "key_set",
    action: topic,
    detail,
  })
  yield* outbox.enqueue({ ...reference, branchId: scope.branchId, entity: "key_set", topic })
})
const lostIncident = Effect.fn("Keys.lost")(function* (
  actor: StaffActor,
  scope: KeyScope,
  reason: string,
  at: Date,
) {
  const db = yield* Database,
    tasks = yield* Tasks,
    outbox = yield* Outbox
  const affected = yield* db
    .update(diaryEvents)
    .set({ accessBlockedReason: "key_set_lost" })
    .where(
      and(
        eq(diaryEvents.organisationId, actor.organisationId),
        eq(diaryEvents.keySetId, scope.keySetId),
        ne(diaryEvents.status, "cancelled"),
        gt(diaryEvents.endAt, at),
      ),
    )
    .returning()
    .pipe(Effect.orDie)
  for (const event of affected)
    yield* outbox.enqueue({
      organisationId: actor.organisationId,
      branchId: event.branchId,
      entity: "diary",
      entityId: event.id,
      topic: "diary.access_blocked",
    })
  const managers = yield* db
    .select()
    .from(staffMemberships)
    .where(
      and(
        eq(staffMemberships.organisationId, actor.organisationId),
        inArray(staffMemberships.role, ["manager", "admin"]),
      ),
    )
    .pipe(Effect.orDie)
  const manager = managers
    .filter((m) => m.branchIds.includes(scope.branchId))
    .toSorted((a, b) => b.role.localeCompare(a.role))[0]
  yield* tasks.create({
    organisationId: actor.organisationId,
    branchId: scope.branchId,
    kind: "key_security_incident",
    title: "Lost keys — contact owners and occupiers and arrange a locksmith",
    detail: scope.keySetId + " — " + reason,
    dueAt: at,
    urgent: true,
    assigneeUserId: manager?.userId ?? null,
    valuationId: null,
    instructionId: null,
    legKind: null,
    dedupeKey: "key-lost:" + scope.keySetId,
  })
})
const matches = (source: Source, checkout: typeof keyCheckouts.$inferSelect) => {
  if ("viewingId" in source)
    return (
      checkout.viewingId === source.viewingId &&
      checkout.diaryEventId === source.diaryEventId &&
      checkout.holderUserId === source.holderUserId
    )
  if ("tenancyId" in source)
    return (
      checkout.tenancyId === source.tenancyId && checkout.holderPartyId === source.holderPartyId
    )
  if ("workOrderId" in source)
    return (
      checkout.workOrderId === source.workOrderId && checkout.contractorId === source.contractorId
    )
  return checkout.decantId === source.decantId && checkout.holderPartyId === source.holderPartyId
}
export const changeCustody = Effect.fn("Keys.custody")(function* (
  actor: StaffActor,
  scope: KeyScope,
  source: Source,
  action: Due | Return,
) {
  const db = yield* Database,
    ids = yield* Ids,
    at = yield* now
  if (actor.role === "accounts" && !actor.permissions.includes("write:keys"))
    return yield* new Forbidden({ reason: "Key access is required." })
  const key = yield* lockedKey(actor, scope)
  if (key.status === "lost")
    return yield* blocked("KEY_SET_LOST", "This key set was reported lost.")
  if (Object.values(source).some((value) => !value.trim()))
    return yield* invalid("Choose the holder and booking.")
  if (!("lost" in action)) {
    if (key.status !== "checked_in")
      return yield* conflict("KEY_IN_USE", "This key set is already checked out.")
    const expectedReturnAt = action.expectedReturnAt ?? new Date(at.getTime() + DAY_MS)
    if (!(expectedReturnAt > at)) return yield* invalid("Choose a future return time.")
    const checkoutId = yield* ids.make("keyCheckout")
    yield* db
      .insert(keyCheckouts)
      .values({ id: checkoutId, keySetId: key.id, ...source, checkedOutAt: at, expectedReturnAt })
      .pipe(Effect.orDie)
    yield* db
      .update(keySets)
      .set({
        status: "checked_out",
        lastHolderUserId: "holderUserId" in source ? source.holderUserId : null,
      })
      .where(eq(keySets.id, key.id))
      .pipe(Effect.orDie)
    yield* keyEvent(actor, scope, "key.checked_out", checkoutId)
    return { checkoutId }
  }
  const [active] = yield* db
    .select()
    .from(keyCheckouts)
    .where(and(eq(keyCheckouts.keySetId, key.id), isNull(keyCheckouts.closedAt)))
    .for("update")
    .pipe(Effect.orDie)
  if (!active || !matches(source, active) || key.status !== "checked_out")
    return yield* conflict(
      "WRONG_CUSTODY",
      "The keys are not checked out for this booking and holder.",
    )
  if (action.lost && !action.reason.trim())
    return yield* invalid("Give the circumstances of the loss.")
  yield* db
    .update(keyCheckouts)
    .set({ closedAt: at, closedByUserId: actor.userId, lost: action.lost })
    .where(eq(keyCheckouts.id, active.id))
    .pipe(Effect.orDie)
  yield* db
    .update(keySets)
    .set(
      action.lost
        ? {
            status: "lost",
            lostAt: at,
            reportedByUserId: actor.userId,
            incidentViewingId: active.viewingId,
            incidentNotes: action.reason,
          }
        : { status: "checked_in" },
    )
    .where(eq(keySets.id, key.id))
    .pipe(Effect.orDie)
  if (action.lost) yield* lostIncident(actor, scope, action.reason, at)
  yield* keyEvent(
    actor,
    scope,
    action.lost ? "key.marked_lost" : "key.checked_in",
    JSON.stringify({ checkoutId: active.id, reason: action.reason }),
  )
  return { checkoutId: active.id }
})
const change = (actor: StaffActor, input: KeyScope, source: Source, action: Due | Return) =>
  Effect.flatMap(Effect.service(Transaction), (tx) =>
    tx.run(changeCustody(actor, input, source, action)),
  )
export const checkoutMaintenanceKeys = (actor: StaffActor, input: Order & Due) =>
  change(actor, input, { workOrderId: input.workOrderId, contractorId: input.contractorId }, input)
export const returnMaintenanceKeys = (actor: StaffActor, input: Order & Return) =>
  change(actor, input, { workOrderId: input.workOrderId, contractorId: input.contractorId }, input)
export const checkoutDecantKeys = (actor: StaffActor, input: Decant & Due) =>
  change(actor, input, { decantId: input.decantId, holderPartyId: input.holderPartyId }, input)
export const returnDecantKeys = (actor: StaffActor, input: Decant & Return) =>
  change(actor, input, { decantId: input.decantId, holderPartyId: input.holderPartyId }, input)
