import { Effect } from "effect"
import type { Command, PropertySale } from "@proply/contracts/sales"
import { Database, bankPayments, paymentAllocations, and, eq, inArray } from "@proply/db"
import { access, id, once, locked, fail, missing } from "../accounting/shared"
import { cash, post, credit, mirror } from "../accounting/ledger"
import { invoice, setBalance, type Invoice } from "../accounting/invoices"
import { record, type SalesContext } from "./context"
import { accountingFailure } from "./accounting"

const forCase = (ctx: SalesContext, sale: PropertySale, bill: Invoice) =>
  bill.propertyId === sale.propertyId &&
  bill.tenancyId === null &&
  ((bill.linkedId === sale.id &&
    ["sales_commission", "sales_adjustment", "auction_reservation_fee"].includes(bill.kind)) ||
    (bill.kind === "sales_upfront_fee" && bill.linkedId === ctx.instruction.id))

export const salesInvoices = Effect.fn("Sales.invoices")(function* (
  ctx: SalesContext,
  sale: PropertySale,
) {
  const db = yield* Database
  const invoices = (yield* db.query.lettingInvoices
    .findMany({
      where: {
        ...ctx.scope,
        propertyId: sale.propertyId,
        linkedId: { in: [sale.id, ctx.instruction.id] },
      },
      orderBy: { createdAt: "desc" },
    })
    .pipe(Effect.orDie)).filter((b) => forCase(ctx, sale, b))
  if (!invoices.length) return []
  const allocations = yield* db
    .select({ invoiceId: paymentAllocations.invoiceId, payment: bankPayments })
    .from(paymentAllocations)
    .innerJoin(bankPayments, eq(bankPayments.id, paymentAllocations.bankPaymentId))
    .where(
      and(
        eq(bankPayments.organisationId, ctx.scope.organisationId),
        eq(bankPayments.branchId, ctx.scope.branchId),
        eq(bankPayments.propertyId, sale.propertyId),
        eq(bankPayments.kind, "sales_receipt"),
        inArray(
          paymentAllocations.invoiceId,
          invoices.map((b) => b.id),
        ),
      ),
    )
    .pipe(Effect.orDie)
  const reversals = allocations.length
    ? yield* db.query.bankPayments
        .findMany({
          where: { ...ctx.scope, originalReceiptId: { in: allocations.map((a) => a.payment.id) } },
          columns: { originalReceiptId: true },
        })
        .pipe(Effect.orDie)
    : []
  return invoices.map((b) => ({
    id: b.id,
    invoiceNumber: b.invoiceNumber,
    kind: b.kind,
    dueDate: b.dueDate,
    totalPence: Number(b.totalPence),
    balancePence: Number(b.balancePence),
    status: b.status,
    receipts: allocations
      .filter((a) => a.invoiceId === b.id)
      .map(({ payment: p }) => ({
        id: p.id,
        amountPence: Number(p.amountPence),
        paymentDate: p.paymentDate,
        reference: p.reference,
        reconciled: !!p.reconciliationId,
        reversed: reversals.some((r) => r.originalReceiptId === p.id),
      })),
  }))
})
export const salesReceipt = Effect.fn("Sales.receipt")(function* (
  ctx: SalesContext,
  sale: PropertySale,
  c: Command<"recordSalesReceipt" | "reverseSalesReceipt">,
) {
  const db = yield* Database
  const scope = yield* access(ctx.actor, ctx.scope.branchId)
  if (c["_tag"] === "reverseSalesReceipt") {
    const original = yield* db.query.bankPayments
      .findFirst({
        where: {
          ...ctx.scope,
          id: c.paymentId,
          propertyId: sale.propertyId,
          kind: "sales_receipt",
          direction: "in",
        },
      })
      .pipe(Effect.orDie)
    const allocation = original
      ? yield* db.query.paymentAllocations
          .findFirst({
            where: { bankPaymentId: original.id, journalEntryId: original.journalEntryId },
          })
          .pipe(Effect.orDie)
      : undefined
    if (!original || !allocation) return yield* missing("Sales receipt")
    const bill = yield* invoice(scope, allocation.invoiceId)
    if (!forCase(ctx, sale, bill)) return yield* missing("Sales charge")
    const reversal = yield* mirror(scope, original.journalEntryId, c.reason)
    yield* setBalance(bill, bill.balancePence + allocation.amountPence)
    yield* record(ctx, "sale", sale.id, "sales.receipt.reversed", JSON.stringify(c))
    return { id: reversal }
  }
  if (c.paymentDate > ctx.today) return yield* fail("Only cleared payments can be recorded.")
  return yield* once(
    scope,
    "sales:receipt:" + c.bankTransactionId,
    "sales_receipt",
    c,
    Effect.gen(function* () {
      const bill = yield* invoice(scope, c.chargeId)
      if (!forCase(ctx, sale, bill) || !bill.partyId) return yield* missing("Sales charge")
      const amount = BigInt(c.amountPence)
      if (amount > bill.balancePence || bill.status === "cancelled")
        return yield* locked("Payment exceeds the open balance.")
      const paymentId = id()
      const journalEntryId = yield* post(scope, {
        propertyId: sale.propertyId,
        tenancyId: null,
        entryDate: c.paymentDate,
        sourceId: paymentId,
        paymentId,
        sourceType: "sales_receipt",
        description: c.reference,
        lines: [
          cash("office_account", amount),
          credit("sales_receivable", amount, undefined, bill.partyId),
        ],
      })
      yield* db
        .insert(paymentAllocations)
        .values({
          id: id(),
          bankPaymentId: paymentId,
          invoiceId: bill.id,
          amountPence: amount,
          journalEntryId,
        })
        .pipe(Effect.orDie)
      yield* setBalance(bill, bill.balancePence - amount)
      yield* record(
        ctx,
        "sale",
        sale.id,
        "sales.receipt.recorded",
        JSON.stringify({ ...c, paymentId }),
      )
      return paymentId
    }),
  )
}, Effect.mapError(accountingFailure))
