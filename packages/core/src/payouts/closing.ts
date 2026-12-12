import { Effect } from "effect"
import type { StaffActor } from "@proply/contracts/appraisal"
import { Database } from "@proply/db"
import { getTenancy } from "../lettings"
import { Transaction } from "../platform"
import { missing, sum } from "./domain"
import { ledger, type PropertyScope } from "./ledger"
import { unpaidCosts } from "./funds"

interface ClosingQuery extends PropertyScope {
  readonly tenancyId: string
}
const abs = (n: bigint) => (n < 0n ? -n : n)
export const getClosingStatus = Effect.fn("Payout.getClosingStatus")(function* (
  actor: StaffActor,
  input: ClosingQuery,
) {
  const db = yield* Database
  const tx = yield* Transaction
  return yield* tx.run(
    Effect.gen(function* () {
      const t = yield* getTenancy(actor, input.tenancyId)
      if (t.propertyId !== input.propertyId || t.branchId !== input.branchId)
        return yield* missing()
      const scope = {
        organisationId: actor.organisationId,
        branchId: input.branchId,
        propertyId: input.propertyId,
      }
      const sources = yield* ledger.items(actor, { branchId: t.branchId, propertyId: t.propertyId })
      const owners = yield* db.query.payoutOwners.findMany({ where: scope }).pipe(Effect.orDie)
      const statements = yield* db.query.payoutStatements
        .findMany({
          where: { ...scope, status: { in: ["held", "draft", "finalized", "returned"] } },
        })
        .pipe(Effect.orDie)
      const costs = yield* unpaidCosts({ db, scope }, input.propertyId)
      const outstanding = sum(costs.map((c) => c.item.amountPence))
      return {
        unstatedPence:
          sum(sources.map((s) => abs(s.amountPence))) +
          sum(statements.filter((s) => s.finalizedAt).map((s) => s.payout)) +
          sum(owners.map((o) => abs(o.carry))) +
          outstanding,
        floatPence: sum(owners.map((o) => o.heldFloat + o.heldRetention)),
        draftStatements: statements.filter((s) => !s.finalizedAt).length,
      }
    }),
  )
})
