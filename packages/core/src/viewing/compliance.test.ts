import { assert, describe, layer } from "@effect/vitest"
import { Effect } from "effect"
import { Database, eq, listings } from "@proply/db"
import { hasDatabase } from "../appraisal/services/test-fixtures"
import {
  instruct,
  pricedValuation,
  ScenarioServices,
  withScenarioOrganisation,
} from "../appraisal/services/test-scenarios"
import { runComplianceExpiry } from "../appraisal/services/listings"
import { Transaction } from "../platform"

describe.skipIf(!hasDatabase)("compliance on re-lets", () => {
  layer(ScenarioServices(), { excludeTestServices: true })("listing transitions", (test) => {
    test.effect("suspends expired re-lets once and preserves a concurrently closed listing", () =>
      withScenarioOrganisation((org) =>
        Effect.gen(function* () {
          const db = yield* Database,
            tx = yield* Transaction
          const priced = yield* pricedValuation(org, { valuationType: "lettings" })
          const created = yield* instruct(org, priced, ["lettings"])
          const where = eq(listings.instructionId, created.lettings ?? "")
          const set = (status: string) =>
            db
              .update(listings)
              .set({ status, onMarket: status !== "let" })
              .where(where)
              .pipe(Effect.orDie)
          const read = () =>
            db
              .select()
              .from(listings)
              .where(where)
              .pipe(Effect.map((rows) => rows[0]?.status))
          yield* set("let_marketing")
          yield* runComplianceExpiry(priced.propertyId)
          assert.equal(yield* read(), "suspended")
          yield* set("available")
          yield* runComplianceExpiry(priced.propertyId).pipe(
            Effect.provideService(
              Transaction,
              Transaction.of({ run: (effect) => tx.run(set("let").pipe(Effect.andThen(effect))) }),
            ),
          )
          assert.equal(yield* read(), "let")
        }),
      ),
    )
  })
})
