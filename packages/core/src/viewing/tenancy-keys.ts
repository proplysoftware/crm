import { Effect } from "effect"
import { NotFound, type StaffActor } from "@proply/contracts/appraisal"
import {
  Database,
  and,
  asc,
  eq,
  isNull,
  keyCheckouts,
  keySets,
  parties,
  properties,
  tenancies,
  tenancyParties,
} from "@proply/db"
import { now, requireBranchAccess, Transaction } from "../platform"
import { blocked } from "./domain"
import { changeCustody } from "./keys"
import { VIEWING_CONFIG } from "./viewing.config"

interface PropertyScope {
  branchId: string
  propertyId: string
}
interface TenancyScope extends PropertyScope {
  blockId: null
  keySetId: string
  tenancyId: string
  holderPartyId: string
}
export const listPropertyKeys = Effect.fn("Keys.property")(function* (
  actor: StaffActor,
  scope: PropertyScope,
) {
  yield* requireBranchAccess(actor, scope.branchId)
  const db = yield* Database
  const p = yield* db.query.properties
    .findFirst({ where: { id: scope.propertyId, organisationId: actor.organisationId } })
    .pipe(Effect.orDie)
  if (!p) return yield* new NotFound({ entity: "property", id: scope.propertyId })
  yield* requireBranchAccess(actor, p.branchId)
  return yield* db
    .select({ keySetId: keySets.id, tag: keySets.tag, status: keySets.status })
    .from(keySets)
    .where(
      and(
        eq(keySets.organisationId, actor.organisationId),
        eq(keySets.branchId, scope.branchId),
        eq(keySets.propertyId, p.id),
      ),
    )
    .orderBy(asc(keySets.tag))
    .pipe(Effect.orDie)
})
const tenancyFor = Effect.fn("Keys.tenancy")(function* (
  actor: StaffActor,
  tenancyId: string,
  lock: boolean,
) {
  const db = yield* Database
  const query = db
    .select({ t: tenancies, propertyBranch: properties.branchId })
    .from(tenancies)
    .innerJoin(properties, eq(tenancies.propertyId, properties.id))
    .where(
      and(
        eq(tenancies.id, tenancyId),
        eq(tenancies.organisationId, actor.organisationId),
        eq(properties.organisationId, actor.organisationId),
        isNull(tenancies.archivedAt),
      ),
    )
  const [row] = yield* (lock ? query.for("update", { of: tenancies }) : query).pipe(Effect.orDie)
  if (!row) return yield* new NotFound({ entity: "tenancy", id: tenancyId })
  yield* requireBranchAccess(actor, row.t.branchId)
  yield* requireBranchAccess(actor, row.propertyBranch)
  return row.t
})
export const listTenancyKeys = Effect.fn("Keys.tenancyList")(function* (
  actor: StaffActor,
  tenancyId: string,
) {
  const t = yield* tenancyFor(actor, tenancyId, false)
  const db = yield* Database
  const rows = yield* db
    .select({
      keySetId: keySets.id,
      tag: keySets.tag,
      status: keySets.status,
      holderPartyId: keyCheckouts.holderPartyId,
      checkoutId: keyCheckouts.id,
    })
    .from(keyCheckouts)
    .innerJoin(keySets, eq(keySets.id, keyCheckouts.keySetId))
    .where(
      and(
        eq(keySets.organisationId, actor.organisationId),
        eq(keySets.propertyId, t.propertyId),
        eq(keySets.branchId, t.branchId),
        eq(keyCheckouts.tenancyId, t.id),
        isNull(keyCheckouts.closedAt),
      ),
    )
    .orderBy(asc(keySets.tag))
    .pipe(Effect.orDie)
  return rows.flatMap((r) =>
    r.holderPartyId
      ? [{ ...r, holderPartyId: r.holderPartyId, propertyId: t.propertyId, branchId: t.branchId }]
      : [],
  )
})
type Close = { lost: boolean; reason: string }
const change = (
  actor: StaffActor,
  input: TenancyScope,
  action: Close | { expectedReturnAt?: Date },
) =>
  Effect.flatMap(Effect.service(Transaction), (tx) =>
    tx.run(
      Effect.gen(function* () {
        const db = yield* Database
        const t = yield* tenancyFor(actor, input.tenancyId, true)
        if (t.branchId !== input.branchId || t.propertyId !== input.propertyId)
          return yield* new NotFound({ entity: "tenancy", id: input.tenancyId })
        if (!("lost" in action)) {
          const [holder] = yield* db
            .select({ role: tenancyParties.role })
            .from(tenancyParties)
            .innerJoin(parties, eq(tenancyParties.partyId, parties.id))
            .where(
              and(
                eq(tenancyParties.tenancyId, t.id),
                eq(parties.id, input.holderPartyId),
                eq(parties.organisationId, actor.organisationId),
                isNull(tenancyParties.movedOutDate),
              ),
            )
            .pipe(Effect.orDie)
          if (
            !["open", "active", "ending"].includes(t.status) ||
            !holder ||
            !["tenant", "lead_tenant", "permitted_occupier"].includes(holder.role)
          )
            return yield* blocked("INVALID_KEY_HOLDER", "Choose a current tenant or occupier.")
        }
        return yield* changeCustody(
          actor,
          input,
          { tenancyId: t.id, holderPartyId: input.holderPartyId },
          "lost" in action
            ? action
            : {
                expectedReturnAt:
                  action.expectedReturnAt ??
                  new Date((yield* now).getTime() + VIEWING_CONFIG.tenancyKeyReviewMs),
              },
        )
      }),
    ),
  )
export const checkoutTenancyKeys = (
  actor: StaffActor,
  input: TenancyScope & { expectedReturnAt?: Date },
) => change(actor, input, { expectedReturnAt: input.expectedReturnAt })
export const returnTenancyKeys = (actor: StaffActor, input: TenancyScope & Close) =>
  change(actor, input, { lost: input.lost, reason: input.reason })
