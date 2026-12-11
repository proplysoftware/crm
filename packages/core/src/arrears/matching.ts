import { Effect } from "effect"
import {
  and,
  bankPayments,
  Database,
  eq,
  gt,
  inArray,
  isNull,
  lettingInvoices,
  lte,
  sql,
} from "@proply/db"
import { allocate, suggest } from "../accounting/receipts"
import { activeStatus, normal } from "./rules"
import { readPosition, type Review } from "./position"
import { lockCase, event, scope, sourceError, task } from "./store"

export const matchRentReceipts = Effect.fn("Arrears.matchRentReceipts")(function* (review: Review) {
  const { position: p, account: a, today, at } = review
  const reference = normal(p.paymentReference)
  if (
    !reference ||
    !activeStatus(p.status) ||
    !p.suspense.some((s) => normal(s.narrative) === reference)
  )
    return review
  const db = yield* Database
  const payments = yield* db
    .select()
    .from(bankPayments)
    .where(
      and(
        eq(bankPayments.organisationId, p.organisationId),
        eq(bankPayments.branchId, p.branchId),
        eq(bankPayments.tenancyId, p.tenancyId),
        eq(bankPayments.bankAccountId, p.bankAccountId),
        eq(bankPayments.propertyId, p.propertyId),
        eq(bankPayments.kind, "rent_receipt"),
        eq(bankPayments.direction, "in"),
        gt(bankPayments.unallocatedPence, 0n),
        eq(bankPayments.amountPence, bankPayments.unallocatedPence),
        isNull(bankPayments.reconciliationId),
        isNull(bankPayments.originalReceiptId),
        lte(bankPayments.paymentDate, today),
        sql`NOT EXISTS(SELECT 1 FROM bank_payments c WHERE c.original_receipt_id=${bankPayments.id})`,
        sql`NOT EXISTS(SELECT 1 FROM payment_allocations c WHERE c.bank_payment_id=${bankPayments.id})`,
      ),
    )
    .orderBy(bankPayments.paymentDate, bankPayments.id)
    .for("update", { skipLocked: true })
    .pipe(Effect.orDie)
  let changed = false
  for (const payment of payments) {
    if (normal(payment.reference) !== reference) continue
    const bills = yield* db
      .select()
      .from(lettingInvoices)
      .where(
        and(
          eq(lettingInvoices.organisationId, p.organisationId),
          eq(lettingInvoices.branchId, p.branchId),
          eq(lettingInvoices.tenancyId, p.tenancyId),
          eq(lettingInvoices.propertyId, p.propertyId),
          eq(lettingInvoices.kind, "rent_demand"),
          eq(lettingInvoices.excludeFromArrears, false),
          inArray(lettingInvoices.status, ["unpaid", "part_paid"]),
          lte(lettingInvoices.dueDate, today),
        ),
      )
      .pipe(Effect.orDie)
    const splits = suggest(false, payment.unallocatedPence, bills)
    if (!splits.length) continue
    yield* allocate({ ...scope(a), userId: null }, payment.id, splits).pipe(
      Effect.mapError(sourceError),
    )
    yield* event(a, a.id, null, "arrears.receipt.matched", payment.id)
    if (splits.reduce((n, x) => n + x.amountPence, 0n) < payment.unallocatedPence)
      yield* task(a, "overpayment:" + payment.id, "Review excess rent for " + p.reference, at)
    changed = true
  }
  return changed ? yield* readPosition(yield* lockCase(a.id, a), at, true) : review
})
