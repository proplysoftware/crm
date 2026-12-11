import { Effect } from "effect"
import { DemandBatch, ReceiptBatch, type Charge } from "@proply/contracts/accounting"
import type { StaffActor } from "@proply/contracts/appraisal"
import { Database, and, bankPayments, eq, sql, isNull, gt } from "@proply/db"
import { addLondonDays } from "../appraisal/domain/dates"
import { FINANCE } from "./config"
import { invoice, raiseCharge } from "./invoices"
import { allocate, record } from "./receipts"
import { fail, financial, id, locked, once, tenancy, today, type Context } from "./shared"

export const raiseScheduled = Effect.fn(function* (
  ctx: Context,
  tenancyId: string,
  dueDate: string,
  amountPence: bigint,
) {
  const input: Charge = {
    branchId: ctx.branchId,
    tenancyId,
    dueDate,
    amountPence,
    idempotencyKey: "rent:" + tenancyId + ":" + dueDate,
    kind: "rent_demand",
    description: "Rent demand",
    vat: "exempt",
    inclusive: true,
  }
  return yield* once(
    ctx,
    input.idempotencyKey,
    "charge",
    input,
    Effect.gen(function* () {
      const invoiceId = yield* raiseCharge(ctx, input)
      const db = yield* Database
      const credits = yield* db
        .select()
        .from(bankPayments)
        .where(
          and(
            eq(bankPayments.organisationId, ctx.organisationId),
            eq(bankPayments.branchId, ctx.branchId),
            eq(bankPayments.tenancyId, tenancyId),
            eq(bankPayments.kind, "rent_receipt"),
            gt(bankPayments.unallocatedPence, 0n),
            isNull(bankPayments.reconciliationId),
            sql`not exists(select from bank_payments r where r.original_receipt_id=${bankPayments.id})`,
            sql`not exists(select from payment_allocations a join accounting_statement_items i on i.id=a.id where a.bank_payment_id=${bankPayments.id} and i.statement_id is not null)`,
          ),
        )
        .orderBy(bankPayments.paymentDate, bankPayments.id)
        .for("update")
        .pipe(Effect.orDie)
      let left = (yield* invoice(ctx, invoiceId)).balancePence
      for (const credit of credits) {
        if (!left) break
        const amount = left < credit.unallocatedPence ? left : credit.unallocatedPence
        yield* allocate(ctx, credit.id, [{ invoiceId, amountPence: amount }])
        left -= amount
      }
      return invoiceId
    }),
  )
})
export const generateDemands = (actor: StaffActor, input: typeof DemandBatch.Type) =>
  financial(actor, DemandBatch, input, "demands", (ctx) =>
    Effect.gen(function* () {
      const horizon = addLondonDays(yield* today, FINANCE.billingHorizon)
      for (const row of input.periods.toSorted((a, b) => a.tenancyId.localeCompare(b.tenancyId))) {
        const t = yield* tenancy(ctx, row.tenancyId)
        if (
          t.version !== row.version ||
          t.nextRentDueDate !== row.dueDate ||
          t.rentPence <= 0n ||
          row.dueDate > horizon ||
          !["active", "ending"].includes(t.status) ||
          t.serviceLevel === "let_only"
        )
          return yield* locked("A selected rent period has changed. Refresh the queue.")
        yield* raiseScheduled(ctx, t.id, row.dueDate, t.rentPence)
      }
      return id()
    }),
  )
export const collectBalances = (actor: StaffActor, input: typeof ReceiptBatch.Type) =>
  financial(actor, ReceiptBatch, input, "receiveBatch", (ctx) =>
    Effect.gen(function* () {
      for (const split of input.balances.toSorted((a, b) =>
        a.invoiceId.localeCompare(b.invoiceId),
      )) {
        const b = yield* invoice(ctx, split.invoiceId)
        if (!b.tenancyId || b.kind !== "rent_demand" || b.balancePence !== split.amountPence)
          return yield* fail("A selected rent balance has changed. Refresh the queue.")
        yield* record(ctx, {
          branchId: ctx.branchId,
          idempotencyKey: input.idempotencyKey,
          tenancyId: b.tenancyId,
          kind: "rent_receipt",
          amountPence: split.amountPence,
          reference: input.reference,
          paymentDate: input.paymentDate,
          allocations: [split],
        })
      }
      return id()
    }),
  )
