import { Effect } from "effect"
import type { StaffActor } from "@proply/contracts/appraisal"
import { Database } from "@proply/db"
import { getTenancy } from "../lettings"
import { Transaction } from "../platform"
import { missing, sum } from "./domain"
import { PayoutLedger, type PropertyScope } from "./ledger"
import { decodeItems } from "./shared"

interface ClosingQuery extends PropertyScope {
  readonly tenancyId: string
}
const abs = (n: bigint) => (n < 0n ? -n : n)
export const getClosingStatus = Effect.fn("Payout.getClosingStatus")(function* (
  actor: StaffActor,
  input: ClosingQuery,
) {
  const db = yield* Database
  const ledger = yield* PayoutLedger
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
      const cycles = yield* db.query.payoutCycles
        .findMany({ where: { ...scope, lockedAt: { isNotNull: true } } })
        .pipe(Effect.orDie)
      const settled = yield* db.query.payoutItems
        .findMany({
          where: { ...scope, entryId: { isNotNull: true }, kind: { in: ["contractor", "fee"] } },
        })
        .pipe(Effect.orDie)
      const paid = new Set(settled.map((s) => s.sourceId))
      let outstanding = 0n
      for (const cycle of cycles) {
        for (const item of yield* decodeItems(cycle)) {
          if (
            (item.kind === "contractor" || item.kind === "fee") &&
            !item.paid &&
            !paid.has(item.id)
          )
            outstanding += item.amountPence
        }
      }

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
