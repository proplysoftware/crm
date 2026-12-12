import { Effect } from "effect"
import type { StatementItem } from "@proply/contracts/payouts"
import { type Desk, decodeItems, decodeSnapshot } from "./shared"
import { insufficient, sum, conflict } from "./domain"

export const unpaidCosts = Effect.fn("Payout.unpaidCosts")(function* (
  ctx: Pick<Desk, "db" | "scope">,
  propertyId: string,
) {
  const where = { ...ctx.scope, propertyId }
  const cycles = yield* ctx.db.query.payoutCycles
    .findMany({ where: { ...where, lockedAt: { isNotNull: true } }, orderBy: { cutoff: "asc" } })
    .pipe(Effect.orDie)
  const claims = yield* ctx.db.query.payoutItems
    .findMany({
      where: { ...where, kind: { in: ["contractor", "fee"] }, releasedAt: { isNull: true } },
    })
    .pipe(Effect.orDie)
  const bySource = new Map(claims.map((c) => [c.sourceId, c]))
  const unpaid: { item: StatementItem; claimed: boolean; cycleId: string; closed: boolean }[] = []
  for (const cycle of cycles) {
    for (const item of yield* decodeItems(cycle)) {
      const claim = bySource.get(item.id)
      if (
        (item.kind === "contractor" || item.kind === "fee") &&
        item.amountPence > 0n &&
        !item.paid &&
        !claim?.entryId
      ) {
        unpaid.push({ item, claimed: !!claim, cycleId: cycle.id, closed: !!cycle.closedAt })
      }
    }
  }
  if (!unpaid.length) return []
  const bills = yield* ctx.db.query.lettingInvoices
    .findMany({
      where: { ...where, id: { in: unpaid.map((c) => c.item.id) } },
      columns: { id: true, status: true, balancePence: true },
    })
    .pipe(Effect.orDie)
  const byId = new Map(bills.map((bill) => [bill.id, bill]))
  for (const { item } of unpaid) {
    const bill = byId.get(item.id)
    if (
      !bill ||
      (bill.status !== "cancelled" &&
        bill.status !== "paid" &&
        bill.balancePence < item.amountPence)
    )
      return yield* conflict("Review the ledger balance on the invoice before disbursement.")
  }
  return unpaid.filter(({ item }) => {
    const bill = byId.get(item.id)
    return bill && bill.status !== "cancelled" && bill.status !== "paid"
  })
})

export const requireCash = Effect.fn("Payout.requireCash")(function* (
  ctx: Desk,
  propertyId: string,
) {
  const funds = yield* ctx.ledger.balance(ctx.actor, { branchId: ctx.scope.branchId, propertyId })
  const where = { ...ctx.scope, propertyId }
  const owners = yield* ctx.db.query.payoutOwners.findMany({ where }).pipe(Effect.orDie)
  const liabilities = yield* ctx.db.query.payoutStatements
    .findMany({ where: { ...where, status: { in: ["finalized", "returned", "draft", "held"] } } })
    .pipe(Effect.orDie)
  const costs = yield* unpaidCosts(ctx, propertyId)
  const pending = yield* ctx.db.query.payoutCycles
    .findFirst({ where: { ...where, closedAt: { isNull: true }, lockedAt: { isNotNull: true } } })
    .pipe(Effect.orDie)
  let reserved =
    sum(costs.map((c) => c.item.amountPence)) +
    sum(liabilities.filter((s) => s.finalizedAt).map((s) => s.payout))
  let float = 0n
  for (const owner of owners) {
    const unsettled = liabilities.find(
      (s) => !s.finalizedAt && s.cycleId === pending?.id && s.ownerId === owner.partyId,
    )
    if (unsettled) {
      const x = (yield* decodeSnapshot(unsettled)).breakdown
      float += x.float
      reserved += x.retention + x.tax + x.payout + (x.carry > 0n ? x.carry : 0n)
    } else {
      float += owner.heldFloat
      reserved += owner.heldRetention + (owner.carry > 0n ? owner.carry : 0n)
    }
  }
  if (funds.clearedPence < reserved + float || funds.availablePence < reserved)
    return yield* insufficient()
  return funds
})
