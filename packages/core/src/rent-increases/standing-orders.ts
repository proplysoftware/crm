import { Effect } from "effect"
import {
  and,
  bankPayments,
  Database,
  eq,
  inArray,
  lettingInvoices,
  ne,
  paymentAllocations,
  sql,
} from "@proply/db"

import { extendRentGrace } from "../accounting"
import { addLondonDays, londonDate } from "../appraisal/domain/dates"
import { REVIEW } from "./config"
import { addWorkingDays, workingDay } from "./dates"
import { money } from "./documents"
import { billingError } from "./errors"
import { notify } from "./reminders"
import { record, type ReviewCase } from "./store"

export const standingOrderCheck = Effect.fn("RentIncrease.standingOrder")(function* (
  review: ReviewCase,
) {
  const { source: t, state: s } = review
  const outcome = s.outcome
  if (
    s.status !== "EffectiveAndApplied" ||
    !outcome ||
    outcome.rentPence <= t.rentPence ||
    t.paymentMethod !== "standing_order" ||
    t.serviceLevel === "let_only"
  )
    return true
  const dueDate = outcome.effectiveDate
  const until = addLondonDays(dueDate, REVIEW.graceDays)
  if (londonDate(review.updatedAt) > until) return true
  const db = yield* Database
  const invoices = yield* db
    .select({
      id: lettingInvoices.id,
      total: lettingInvoices.totalPence,
      balance: lettingInvoices.balancePence,
    })
    .from(lettingInvoices)
    .where(
      and(
        eq(lettingInvoices.organisationId, t.organisationId),
        eq(lettingInvoices.branchId, t.branchId),
        eq(lettingInvoices.tenancyId, t.tenancyId),
        eq(lettingInvoices.kind, "rent_demand"),
        ne(lettingInvoices.status, "cancelled"),
        eq(lettingInvoices.dueDate, dueDate),
      ),
    )
    .for("update")
    .pipe(Effect.orDie)
  if (!invoices.length) return false
  const shortfall = outcome.rentPence - t.rentPence
  const balance = invoices.reduce((sum, bill) => sum + bill.balance, 0n)
  if (!balance) return true
  if (
    balance !== shortfall ||
    invoices.reduce((sum, bill) => sum + bill.total, 0n) !== outcome.rentPence
  )
    return false
  const payments = yield* db
    .select({ allocation: paymentAllocations.amountPence })
    .from(paymentAllocations)
    .innerJoin(bankPayments, eq(paymentAllocations.bankPaymentId, bankPayments.id))
    .where(
      and(
        inArray(
          paymentAllocations.invoiceId,
          invoices.map((bill) => bill.id),
        ),
        eq(bankPayments.organisationId, t.organisationId),
        eq(bankPayments.branchId, t.branchId),
        eq(bankPayments.tenancyId, t.tenancyId),
        eq(bankPayments.kind, "rent_receipt"),
        eq(bankPayments.amountPence, t.rentPence),
        sql`not exists (select 1 from bank_payments r where r.original_receipt_id=${bankPayments.id})`,
        sql`not exists (select 1 from journal_entries r where r.reverses_entry_id=${paymentAllocations.journalEntryId})`,
      ),
    )
    .pipe(Effect.orDie)
  if (payments.reduce((sum, p) => sum + p.allocation, 0n) !== t.rentPence) return false
  const first = workingDay(dueDate) ? dueDate : addWorkingDays(dueDate, 1)
  let days = 0
  while (addWorkingDays(first, days + 1) <= until) days++
  yield* extendRentGrace({
    organisationId: t.organisationId,
    branchId: t.branchId,
    tenancyId: t.tenancyId,
    dueDate,
    days,
  }).pipe(Effect.mapError(billingError))
  yield* notify(
    review,
    t.tenants,
    "Check your standing order",
    "We received the previous rent of " +
      money(t.rentPence) +
      ". The remaining amount for " +
      dueDate +
      " is " +
      money(shortfall) +
      ". Please check the new amount with your bank and contact us if you need help.",
  )
  yield* record(review, "follow_up", null, null, "STANDING_ORDER_OLD_AMOUNT_DETECTED")
  return true
})
