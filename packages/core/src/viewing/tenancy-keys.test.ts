import { assert, describe, layer } from "@effect/vitest"
import { Effect } from "effect"
import { hasDatabase } from "../appraisal/services/test-fixtures"
import { ScenarioServices } from "../appraisal/services/test-scenarios"
import { withViewings } from "./fixtures"
import {
  checkoutTenancyKeys,
  listPropertyKeys,
  listTenancyKeys,
  returnTenancyKeys,
} from "./tenancy-keys"

describe.skipIf(!hasDatabase)("tenancy keys", () => {
  layer(ScenarioServices(), { excludeTestServices: true })("custody", (test) => {
    test.effect("scopes move-in, inventory and return to tenancy and holder", () =>
      withViewings((f) =>
        Effect.gen(function* () {
          yield* f.occupy
          const input = {
            branchId: f.branchId,
            propertyId: f.propertyId,
            blockId: null,
            keySetId: f.keySetId,
            tenancyId: f.tenancyId,
            holderPartyId: f.tenant,
          }
          const { actor } = f
          assert.equal((yield* listPropertyKeys(actor, input))[0]?.status, "checked_in")
          yield* Effect.flip(
            checkoutTenancyKeys(actor, { ...input, holderPartyId: f.applicantPartyId }),
          )
          const { checkoutId } = yield* checkoutTenancyKeys(actor, input)
          assert.equal((yield* listTenancyKeys(actor, f.tenancyId))[0]?.checkoutId, checkoutId)
          yield* Effect.flip(listTenancyKeys({ ...actor, branchIds: [] }, f.tenancyId))
          yield* Effect.flip(
            returnTenancyKeys(actor, {
              ...input,
              holderPartyId: f.owner,
              lost: false,
              reason: "Return",
            }),
          )
          yield* returnTenancyKeys(actor, { ...input, lost: false, reason: "Return" })
          assert.isEmpty(yield* listTenancyKeys(actor, f.tenancyId))
        }),
      ),
    )
  })
})
