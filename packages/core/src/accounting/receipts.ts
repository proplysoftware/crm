import { Effect } from "effect"
import {
  Allocate,
  PostedReceipt,
  type Receipt,
  Refund,
  Reverse,
  type Split,
} from "@proply/contracts/accounting"
import type { StaffActor } from "@proply/contracts/appraisal"
import {
  and,
  eq,
  Database,
  bankPayments,
  paymentAllocations,
  esignEnvelopes,
  documents,
  isNotNull,
  lettingInvoices,
  sql,
  statementItems,
  tenancies,
} from "@proply/db"

import { reconcileRentReceipt } from "../arrears/sweep"
import { addLondonDays } from "../appraisal/domain/dates"
import { LETTINGS } from "../lettings/config"
import {
  adjustment,
  clearedFee,
  reconcilePricing,
  creditFee,
  invoice,
  item,
  setBalance,
  type Invoice,
} from "./invoices"
import { cash, credit, debit, mirror, post } from "./ledger"
import {
  denied,
  emit,
  fail,
  financial,
  id,
  locked,
  manager,
  missing,
  scope,
  tenancy,
  today,
  type Context,
  type Scope,
} from "./shared"

export type Payment = typeof bankPayments.$inferSelect
export const payment = Effect.fn(function* (ctx: Scope, paymentId: string, forReversal = false) {
  const db = yield* Database
  const [row] = yield* db
    .select()
    .from(bankPayments)
    .where(
      and(
        eq(bankPayments.id, paymentId),
        eq(bankPayments.branchId, ctx.branchId),
        eq(bankPayments.organisationId, ctx.organisationId),
      ),
    )
    .for("update")
    .pipe(Effect.orDie)
  if (
    !row ||
    !["rent_receipt", "deposit_receipt", "landlord_receipt"].includes(row.kind) ||
    (!row.tenancyId && !(forReversal && row.kind === "landlord_receipt" && row.propertyId))
  )
    return yield* missing("Receipt")
  if (
    yield* db.query.bankPayments
      .findFirst({ where: { originalReceiptId: paymentId } })
      .pipe(Effect.orDie)
  )
    return yield* locked("Receipt already reversed.")
  if (!forReversal) {
    if (row.reconciliationId)
      return yield* locked("Payment is reconciled.", "PAYMENT_LOCKED_RECONCILED")
    const claims = yield* db
      .select({ id: statementItems.id })
      .from(paymentAllocations)
      .innerJoin(statementItems, eq(statementItems.id, paymentAllocations.id))
      .where(
        and(
          eq(paymentAllocations.bankPaymentId, paymentId),
          sql`${statementItems.statementId} is not null`,
        ),
      )
      .pipe(Effect.orDie)
    if (claims.length)
      return yield* locked("Payment is on a statement.", "PAYMENT_LOCKED_STATEMENT")
  }
  return { ...row, tenancyId: row.tenancyId }
})
const priority = ["rent_demand", "late_interest", "tenant_invoice"]
const eligible = (deposit: boolean, bill: Invoice) =>
  bill.balancePence > 0n &&
  (deposit ? bill.kind === "deposit_invoice" : priority.includes(bill.kind))
export const suggest = (deposit: boolean, amount: bigint, bills: readonly Invoice[]) => {
  const allocations: Split[] = []
  let left = amount
  for (const bill of bills
    .filter((b) => eligible(deposit, b))
    .toSorted(
      (a, b) =>
        priority.indexOf(a.kind) - priority.indexOf(b.kind) ||
        a.dueDate.localeCompare(b.dueDate) ||
        a.invoiceNumber.localeCompare(b.invoiceNumber, undefined, { numeric: true }),
    )) {
    if (left === 0n) break
    const amountPence = left < bill.balancePence ? left : bill.balancePence
    allocations.push({ invoiceId: bill.id, amountPence })
    left -= amountPence
  }
  return allocations
}
export const allocate = Effect.fn("Accounts.allocate")(function* (
  ctx: Context,
  paymentId: string,
  splits?: readonly Split[],
) {
  const db = yield* Database
  const row = yield* payment(ctx, paymentId)
  if (!row.tenancyId) return yield* missing("Tenancy")
  const t = yield* tenancy(ctx, row.tenancyId)
  const deposit = row.kind === "deposit_receipt"
  if (row.kind === "landlord_receipt")
    return yield* fail("This payment already belongs to the landlord.")
  const amounts =
    splits ??
    suggest(
      deposit,
      row.unallocatedPence,
      yield* db.query.lettingInvoices
        .findMany({
          where: {
            ...scope(ctx),
            tenancyId: row.tenancyId,
            status: { in: ["unpaid", "part_paid"] },
          },
        })
        .pipe(Effect.orDie),
    )
  if (new Set(amounts.map((a) => a.invoiceId)).size !== amounts.length)
    return yield* fail("Choose each invoice once.")
  let remaining = row.unallocatedPence
  let rentAffected = false
  for (const split of amounts) {
    const bill = yield* invoice(ctx, split.invoiceId)
    if (bill.kind === "rent_demand") rentAffected = true
    const amount = split.amountPence
    if (
      bill.tenancyId !== row.tenancyId ||
      !eligible(deposit, bill) ||
      amount <= 0n ||
      amount > remaining ||
      amount > bill.balancePence
    )
      return yield* fail(
        "Check the invoice, payment type and remaining balance.",
        "INVALID_ALLOCATION",
        412,
      )
    const allocationId = id()
    const journalEntryId = yield* post(ctx, {
      tenancyId: t.id,
      propertyId: t.propertyId,
      entryDate: row.paymentDate,
      sourceId: allocationId,
      sourceType: "allocation",
      description: bill.invoiceNumber,
      lines: [
        debit("suspense", amount, deposit ? "deposit_receipt" : "unallocated_receipt"),
        credit("tenant_receivable", amount, undefined, t.leadTenantId),
      ],
    })
    yield* db
      .insert(paymentAllocations)
      .values({
        id: allocationId,
        bankPaymentId: paymentId,
        invoiceId: bill.id,
        amountPence: amount,
        journalEntryId,
      })
      .pipe(Effect.orDie)
    yield* setBalance(bill, bill.balancePence - amount)
    if (!deposit) {
      if (!bill.contractorId)
        yield* item(ctx, {
          id: allocationId,
          invoiceId: bill.id,
          tenancyId: t.id,
          propertyId: t.propertyId,
          kind: bill.kind === "rent_demand" ? "rent" : "recharge",
          amountPence: amount,
          vatPence: 0n,
          date: row.paymentDate,
        })
      yield* clearedFee(ctx, bill, amount, allocationId)
    }
    remaining -= amount
    yield* emit(ctx, "ledger", allocationId, "accounts.payment.allocated", bill.invoiceNumber)
  }
  yield* db
    .update(bankPayments)
    .set({ unallocatedPence: remaining })
    .where(eq(bankPayments.id, paymentId))
    .pipe(Effect.orDie)
  if (rentAffected)
    yield* reconcileRentReceipt(ctx, row.tenancyId, false).pipe(
      Effect.mapError((e) => fail(e.message)),
    )
  return paymentId
})
export const record = Effect.fn("Accounts.record")(function* (ctx: Context, input: Receipt) {
  const t = yield* tenancy(ctx, input.tenancyId)
  const { kind, paymentDate, amountPence, reference } = input
  if (paymentDate > (yield* today)) return yield* fail("Only cleared payments can be recorded.")
  if (kind === "rent_receipt" && t.status === "open" && t.applicationId) {
    const db = yield* Database
    const agreement = yield* db
      .select({ id: esignEnvelopes.id })
      .from(esignEnvelopes)
      .innerJoin(documents, eq(documents.id, esignEnvelopes.documentId))
      .where(
        and(
          eq(documents.linkedEntityId, t.id),
          eq(documents.category, "tenancy_agreement_ast"),
          eq(documents.organisationId, ctx.organisationId),
          eq(documents.branchId, ctx.branchId),
          eq(esignEnvelopes.status, "completed"),
          isNotNull(esignEnvelopes.signedKey),
          isNotNull(esignEnvelopes.auditKey),
        ),
      )
      .limit(1)
      .pipe(Effect.orDie)
    if (!agreement.length)
      return yield* fail(
        "Complete the tenancy agreement before receiving rent.",
        "AGREEMENT_REQUIRED",
        412,
      )
  }
  const deposit = kind === "deposit_receipt"
  const landlord = kind === "landlord_receipt"
  const paymentId = id()
  const location = { tenancyId: t.id, propertyId: t.propertyId }
  if (landlord && input.allocations?.length)
    return yield* fail("Landlord payments cannot settle tenant invoices.")
  yield* post(ctx, {
    ...location,
    entryDate: paymentDate,
    sourceId: paymentId,
    paymentId,
    sourceType: kind,
    description: reference,
    unallocated: landlord ? 0n : amountPence,
    lines: [
      cash(deposit ? "deposit_account" : "client_account", amountPence),
      landlord
        ? credit("landlord_payable", amountPence, undefined, t.landlordPartyId)
        : credit("suspense", amountPence, deposit ? "deposit_receipt" : "unallocated_receipt"),
    ],
  })
  if (landlord)
    yield* item(ctx, {
      ...location,
      id: paymentId,
      kind: "landlord_receipt",
      amountPence,
      vatPence: 0n,
      date: paymentDate,
    })
  else yield* allocate(ctx, paymentId, input.allocations)
  if (deposit && !t.depositReceivedAt) {
    yield* (yield* Database)
      .update(tenancies)
      .set({
        depositReceivedAt: new Date(paymentDate),
        tdpDeadlineAt:
          t.tenancyType === "company_let"
            ? null
            : addLondonDays(paymentDate, LETTINGS.protectionDays - 1),
        version: t.version + 1,
      })
      .where(eq(tenancies.id, t.id))
      .pipe(Effect.orDie)
  }
  yield* emit(ctx, "ledger", paymentId, "accounts.receipt.recorded")
  return paymentId
})
export const recordReceipt = (actor: StaffActor, input: typeof PostedReceipt.Type) =>
  financial(actor, PostedReceipt, input, "receive", (ctx) =>
    Effect.gen(function* () {
      if (input.tenancyId !== null) return yield* record(ctx, input)
      if (input.paymentDate > (yield* today))
        return yield* fail("Only cleared payments can be recorded.")
      const paymentId = id()
      const location = { propertyId: input.propertyId, tenancyId: null }
      yield* post(ctx, {
        ...location,
        paymentId,
        sourceId: paymentId,
        sourceType: input.kind,
        entryDate: input.paymentDate,
        description: input.reference,
        lines: [
          cash("client_account", input.amountPence),
          credit("landlord_payable", input.amountPence),
        ],
      })
      yield* item(ctx, {
        ...location,
        id: paymentId,
        kind: "landlord_receipt",
        amountPence: input.amountPence,
        vatPence: 0n,
        date: input.paymentDate,
      })
      yield* emit(ctx, "ledger", paymentId, "accounts.receipt.recorded")
      return paymentId
    }),
  )
export const allocatePayment = (actor: StaffActor, input: typeof Allocate.Type) =>
  financial(actor, Allocate, input, "allocate", (ctx) =>
    allocate(ctx, input.paymentId, input.allocations),
  )
const offsetRentCredit = Effect.fn(function* (
  ctx: Context,
  bill: Invoice,
  amount: bigint,
  sourceId: string,
) {
  if (bill.kind !== "rent_demand") return 0n
  const db = yield* Database
  const root = bill.linkedId ? yield* invoice(ctx, bill.linkedId) : bill
  const credits = yield* db.query.accountingAdjustments
    .findMany({ where: { ...scope(ctx), invoiceId: root.id, kind: "rent_surplus" } })
    .pipe(Effect.orDie)
  const available = credits.reduce((n, r) => n + r.amountPence, 0n)
  if (available <= 0n) return 0n
  const used = amount < available ? amount : available
  const location = { propertyId: root.propertyId, tenancyId: root.tenancyId }
  const journalEntryId = yield* post(ctx, {
    ...location,
    sourceType: "rent_credit",
    sourceId,
    description: "Reverse credit for " + root.invoiceNumber,
    entryDate: yield* today,
    lines: [
      debit("suspense", used, "unallocated_receipt"),
      credit("tenant_receivable", used, undefined, bill.partyId ?? undefined),
    ],
  })
  yield* adjustment(ctx, {
    ...location,
    invoiceId: root.id,
    kind: "rent_surplus",
    sourceId,
    amountPence: -used,
    journalEntryId,
  })
  yield* item(ctx, {
    ...location,
    id: journalEntryId,
    invoiceId: root.id,
    kind: "adjustment",
    amountPence: used,
    vatPence: 0n,
  })
  return used
})
export const reverseReceipt = (actor: StaffActor, input: typeof Reverse.Type) =>
  financial(actor, Reverse, input, "reverse", (ctx) =>
    Effect.gen(function* () {
      if (!manager(actor)) return yield* denied()
      const db = yield* Database
      const row = yield* payment(ctx, input.paymentId, true)
      const location = { tenancyId: row.tenancyId, propertyId: row.propertyId }
      const allocations = yield* db.query.paymentAllocations
        .findMany({ where: { bankPaymentId: row.id } })
        .pipe(Effect.orDie)
      if (
        yield* db.query.accountingAdjustments
          .findFirst({ where: { sourceId: row.id, kind: "refund" } })
          .pipe(Effect.orDie)
      )
        return yield* locked("This receipt has already been refunded.")
      let rentAffected = false
      for (const a of allocations) {
        const bill = yield* invoice(ctx, a.invoiceId)
        if (bill.kind === "rent_demand") rentAffected = true
        if (bill.protectedAt)
          return yield* locked("Resolve the protected deposit before reversing the receipt.")
        const reversal = yield* mirror(ctx, a.journalEntryId, input.reason)
        const offset = yield* offsetRentCredit(ctx, bill, a.amountPence, a.id)
        yield* setBalance(bill, bill.balancePence + a.amountPence - offset)
        const move = yield* db.query.statementItems
          .findFirst({ where: { id: a.id } })
          .pipe(Effect.orDie)
        if (move)
          yield* item(ctx, {
            ...location,
            id: reversal,
            invoiceId: bill.id,
            kind: move.kind,
            amountPence: -move.amountPence,
            vatPence: 0n,
          })
        if (bill.kind === "rent_demand") {
          const pricing = yield* db.query.demandPricing
            .findFirst({ where: { invoiceId: bill.linkedId ?? bill.id } })
            .pipe(Effect.orDie)
          if (pricing) {
            yield* reconcilePricing(ctx, pricing, reversal)
            continue
          }
        }
        const fee = yield* db.query.lettingInvoices
          .findFirst({ where: { ...scope(ctx), linkedId: a.id, kind: "landlord_invoice" } })
          .pipe(Effect.orDie)
        if (fee) {
          if (fee.balancePence !== fee.totalPence) {
            const waivers = yield* db.query.accountingAdjustments
              .findMany({ where: { invoiceId: fee.id, kind: "fee_waiver" } })
              .pipe(Effect.orDie)
            const amount = fee.totalPence - waivers.reduce((n, r) => n + r.amountPence, 0n)
            if (amount > 0n)
              yield* creditFee(ctx, {
                invoiceId: fee.id,
                sourceId: a.id,
                amountPence: amount,
                reason: input.reason,
              })
            continue
          }
          const creditId = yield* mirror(ctx, fee.journalEntryId, input.reason)
          yield* db
            .update(lettingInvoices)
            .set({ balancePence: 0n, status: "cancelled" })
            .where(eq(lettingInvoices.id, fee.id))
            .pipe(Effect.orDie)
          yield* item(ctx, {
            ...location,
            id: creditId,
            invoiceId: fee.id,
            kind: "fee",
            amountPence: -fee.totalPence,
            vatPence: -fee.vatPence,
          })
        }
      }
      const result = yield* mirror(ctx, row.journalEntryId, input.reason)
      if (row.kind === "landlord_receipt")
        yield* item(ctx, {
          ...location,
          id: result,
          kind: "landlord_receipt",
          amountPence: -row.amountPence,
          vatPence: 0n,
        })
      if (row.tenancyId && rentAffected)
        yield* reconcileRentReceipt(ctx, row.tenancyId, true).pipe(
          Effect.mapError((e) => fail(e.message)),
        )
      yield* emit(ctx, "ledger", row.id, "accounts.receipt.reversed", input.reason)
      return result
    }),
  )
export const refund = (actor: StaffActor, input: typeof Refund.Type) =>
  financial(actor, Refund, input, "refund", (ctx) =>
    Effect.gen(function* () {
      if (!manager(actor)) return yield* denied()
      const db = yield* Database
      const row = yield* payment(ctx, input.paymentId)
      if (!row.tenancyId || row.unallocatedPence < input.amountPence)
        return yield* fail("Refund exceeds remaining credit.")
      const deposit = row.kind === "deposit_receipt"
      const location = { tenancyId: row.tenancyId, propertyId: row.propertyId }
      const amount = input.amountPence
      const entry = yield* post(ctx, {
        ...location,
        sourceType: "refund",
        sourceId: row.id,
        entryDate: yield* today,
        description: input.reason,
        lines: [
          debit("suspense", amount, deposit ? "deposit_receipt" : "unallocated_receipt"),
          cash(deposit ? "deposit_account" : "client_account", -amount),
        ],
      })
      yield* adjustment(ctx, {
        ...location,
        kind: "refund",
        amountPence: amount,
        sourceId: row.id,
        journalEntryId: entry,
      })
      yield* db
        .update(bankPayments)
        .set({ unallocatedPence: row.unallocatedPence - amount })
        .where(eq(bankPayments.id, row.id))
        .pipe(Effect.orDie)
      return entry
    }),
  )
