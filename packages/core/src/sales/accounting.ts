import { Effect } from "effect"
import type { AccountingError, SalesCharge } from "@proply/contracts/accounting"
import { Forbidden } from "@proply/contracts/appraisal"
import { SalesError, type FeeTotal, type PropertySale } from "@proply/contracts/sales"
import { Database } from "@proply/db"
import { postSalesCharge, updateSalesDueDate } from "../accounting"
import { fail } from "./domain"
import type { SalesContext } from "./context"

export const accountingFailure = (e: AccountingError) =>
  e.status === 403
    ? new Forbidden({ reason: e.message })
    : new SalesError({
        code: e.code,
        status: e.status === 503 ? 503 : e.status === 422 ? 422 : 409,
        message: e.message,
        warnings: [],
      })
const outstanding = Effect.fn("Sales.outstanding")(function* (
  ctx: SalesContext,
  sale: PropertySale,
) {
  const db = yield* Database
  return yield* db.query.lettingInvoices
    .findMany({
      where: {
        ...ctx.scope,
        propertyId: sale.propertyId,
        linkedId: sale.id,
        kind: { in: ["sales_commission", "sales_adjustment"] },
        balancePence: { gt: 0n },
      },
      orderBy: { createdAt: "desc" },
    })
    .pipe(Effect.orDie)
})
export const postFee = Effect.fn("Sales.postFee")(function* (
  ctx: SalesContext,
  sale: PropertySale,
  kind: (typeof SalesCharge.Type)["kind"],
  amount: FeeTotal,
  dueDate: string,
) {
  if (!amount.grossPence) return null
  if (sale.currencyCode !== "GBP")
    return yield* fail(
      "LEDGER_CURRENCY_UNSUPPORTED",
      "The office ledger only accepts GBP. No entry has been posted.",
      412,
    )
  const partyId =
    kind === "auction_reservation_fee" ? sale.buyerPartyId : ctx.instruction.ownerPartyIds[0]
  if (!partyId) return yield* fail("VENDOR_REQUIRED", "Assign a vendor before invoicing.")
  const reference = `${sale.id}:${kind}:${sale.version}`
  const posting = {
    ...ctx.scope,
    propertySaleId: sale.id,
    propertyId: sale.propertyId,
    partyId,
    kind,
    currencyCode: sale.currencyCode,
    dueDate,
    reference,
    idempotencyKey: reference,
  } as const
  let netPence = BigInt(amount.netPence)
  let vatPence = BigInt(amount.vatPence)
  if (kind !== "sales_credit")
    return (yield* postSalesCharge(ctx.actor, { ...posting, netPence, vatPence }).pipe(
      Effect.mapError(accountingFailure),
    )).id
  const db = yield* Database
  const bills = yield* outstanding(ctx, sale)
  const entries: string[] = []
  for (const bill of bills) {
    const adjustments = yield* db.query.accountingAdjustments
      .findMany({ where: { ...ctx.scope, invoiceId: bill.id, kind: "sales_credit" } })
      .pipe(Effect.orDie)
    const journalIds = adjustments.flatMap((a) => (a.journalEntryId ? [a.journalEntryId] : []))
    const lines = journalIds.length
      ? yield* db.query.journalLines
          .findMany({ where: { journalEntryId: { in: journalIds }, account: "vat_control" } })
          .pipe(Effect.orDie)
      : []
    const availableVat = bill.vatPence - lines.reduce((a, l) => a + l.debitPence, 0n)
    const availableNet = bill.balancePence - availableVat
    const net = availableNet < netPence ? availableNet : netPence
    const vat = availableVat < vatPence ? availableVat : vatPence
    if (net < 0n || vat < 0n || net + vat === 0n) continue
    const entry = yield* postSalesCharge(ctx.actor, {
      ...posting,
      netPence: net,
      vatPence: vat,
      originalChargeId: bill.id,
      idempotencyKey: reference + ":" + bill.id,
    }).pipe(Effect.mapError(accountingFailure))
    entries.push(entry.id)
    netPence -= net
    vatPence -= vat
    if (netPence + vatPence === 0n) return entries.join(", ")
  }
  return yield* fail(
    "CREDIT_REQUIRES_REVIEW",
    "The credit exceeds outstanding commission. Review payments in accounts.",
  )
})
export const updateDue = Effect.fn("Sales.updateDue")(function* (
  ctx: SalesContext,
  sale: PropertySale,
  dueDate: string,
) {
  if (!sale.progression.chargeId) return
  for (const bill of yield* outstanding(ctx, sale)) {
    if (bill.dueDate === dueDate) continue
    yield* updateSalesDueDate(ctx.actor, {
      ...ctx.scope,
      propertySaleId: sale.id,
      chargeId: bill.id,
      dueDate,
      idempotencyKey: `${sale.id}:due:${sale.version}:${bill.id}`,
    }).pipe(Effect.mapError(accountingFailure))
  }
})
