import { assert, describe, layer } from "@effect/vitest"
import { Effect, Result } from "effect"
import { OrganisationId } from "@proply/contracts/appraisal"
import { Database, eq, keyCheckouts, keySets } from "@proply/db"
import { hasDatabase } from "../appraisal/services/test-fixtures"
import {
  pricedValuation,
  ScenarioServices,
  withScenarioOrganisation,
} from "../appraisal/services/test-scenarios"
import {
  checkoutDecantKeys,
  checkoutMaintenanceKeys,
  keySetAvailable,
  returnDecantKeys,
  returnMaintenanceKeys,
} from "./keys"

describe.skipIf(!hasDatabase)("shared key custody", () => {
  layer(ScenarioServices(), { excludeTestServices: true })("scope and locking", (test) => {
    test.effect("serializes two sources, rejects mismatched returns and locks lost keys", () =>
      withScenarioOrganisation((org) =>
        Effect.gen(function* () {
          const db = yield* Database
          const property = yield* pricedValuation(org)
          const scope = {
            branchId: org.branchId,
            propertyId: property.propertyId,
            blockId: null,
            keySetId: "ks_" + org.organisationId,
          }
          const maintenance = { ...scope, workOrderId: "w", contractorId: "c" }
          const decant = { ...scope, decantId: "d", holderPartyId: property.ownerPartyId }
          const actor = org.actor
          yield* db.insert(keySets).values({
            id: scope.keySetId,
            organisationId: org.organisationId,
            branchId: scope.branchId,
            propertyId: scope.propertyId,
            tag: "K1",
          })
          yield* Effect.gen(function* () {
            assert.isTrue(yield* keySetAvailable(actor, scope))
            assert.equal(
              (yield* Effect.flip(
                keySetAvailable({ ...actor, organisationId: OrganisationId.make("other") }, scope),
              ))["_tag"],
              "NotFound",
            )
            assert.equal(
              (yield* Effect.flip(keySetAvailable({ ...actor, branchIds: [] }, scope)))["_tag"],
              "Forbidden",
            )
            assert.equal(
              (yield* Effect.flip(keySetAvailable(actor, { ...scope, propertyId: "wrong" })))[
                "_tag"
              ],
              "NotFound",
            )
            const results = yield* Effect.all(
              [
                Effect.result(checkoutDecantKeys(actor, decant)),
                Effect.result(checkoutMaintenanceKeys(actor, maintenance)),
              ],
              { concurrency: "unbounded" },
            )
            assert.lengthOf(results.filter(Result.isSuccess), 1)
            const won = Result.isSuccess(results[0])
            const closeDecant = returnDecantKeys(actor, { ...decant, lost: true, reason: "Lost" })
            const closeMaintenance = returnMaintenanceKeys(actor, {
              ...maintenance,
              lost: true,
              reason: "Lost",
            })
            yield* Effect.flip(won ? closeMaintenance : closeDecant)
            yield* won ? closeDecant : closeMaintenance
            assert.isFalse(yield* keySetAvailable(actor, scope))
            yield* Effect.flip(checkoutMaintenanceKeys(actor, maintenance))
            yield* Effect.flip(checkoutDecantKeys(actor, decant))
            const rows = yield* db
              .select()
              .from(keyCheckouts)
              .where(eq(keyCheckouts.keySetId, scope.keySetId))
            assert.lengthOf(rows, 1)
            assert.isTrue(rows[0]?.lost)
          }).pipe(
            Effect.ensuring(
              Effect.gen(function* () {
                yield* db.delete(keyCheckouts).where(eq(keyCheckouts.keySetId, scope.keySetId))
                yield* db.delete(keySets).where(eq(keySets.id, scope.keySetId))
              }).pipe(Effect.orDie),
            ),
          )
        }),
      ),
    )
  })
})
