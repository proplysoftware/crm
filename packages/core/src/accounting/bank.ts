import { Effect, Schema } from "effect"
import { AccountsView, Bank, Reconcile, TrialRow } from "@proply/contracts/accounting"
import type { StaffActor } from "@proply/contracts/appraisal"
import {
  Database,
  eq,
  and,
  bankAccounts,
  bankPayments,
  bankReconciliations,
  paymentAllocations,
  statementItems,
  lettingInvoices,
  inArray,
  isNull,
  properties,
  parties,
  tenancies,
  billingAccounts,
  sql,
} from "@proply/db"
import { addLondonDays, londonDayStart } from "../appraisal/domain/dates"
import { FINANCE } from "./config"
import { now } from "../platform"
import { outstandingRent } from "./invoices"
import { bankId, total } from "./ledger"
import {
  access,
  atomic,
  emit,
  fail,
  financial,
  id,
  locked,
  propertyLock,
  scope,
  today,
  type BranchInput,
  type PropertyInput,
  type TenancyInput,
} from "./shared"

interface Position extends BranchInput {
  bank: Bank
  entryId?: string
}
export const bankPosition = Effect.fn(function* (actor: StaffActor, input: Position) {
  const ctx = yield* access(actor, input.branchId)
  const db = yield* Database
  const account = yield* db.query.bankAccounts
    .findFirst({ where: { ...scope(ctx), accountType: input.bank } })
    .pipe(Effect.orDie)
  const payment =
    account && input.entryId
      ? yield* db.query.bankPayments
          .findFirst({ where: { bankAccountId: account.id, journalEntryId: input.entryId } })
          .pipe(Effect.orDie)
      : undefined
  return {
    bankAccountId: account?.id ?? null,
    latestFeedAt: account?.latestFeedAt?.toISOString() ?? null,
    reconciled: !!payment?.reconciliationId,
  }
})
export const rentPosition = Effect.fn(function* (actor: StaffActor, input: TenancyInput) {
  const invoices = yield* outstandingRent(actor, input)
  const db = yield* Database
  const receipts = yield* db
    .select()
    .from(bankPayments)
    .where(
      and(
        eq(bankPayments.organisationId, actor.organisationId),
        eq(bankPayments.branchId, input.branchId),
        eq(bankPayments.tenancyId, input.tenancyId),
        eq(bankPayments.kind, "rent_receipt"),
        sql`not exists (select from bank_payments contra where contra.original_receipt_id=${bankPayments.id})`,
      ),
    )
    .orderBy(bankPayments.paymentDate)
    .pipe(Effect.orDie)
  return {
    invoices,
    unallocatedPence: receipts.reduce((sum, r) => sum + r.unallocatedPence, 0n),
    latestReceiptDate: receipts.at(-1)?.paymentDate ?? null,
  }
})
export const reconcileStatement = (actor: StaffActor, input: typeof Reconcile.Type) =>
  financial(actor, Reconcile, input, "reconcile", (ctx) =>
    Effect.gen(function* () {
      const db = yield* Database
      const { paymentIds, statementDate, closingPence } = input
      if (statementDate > (yield* today) || input.zeroMovement !== (paymentIds.length === 0))
        return yield* fail("Check the statement date and movements.")
      const bankAccountId = yield* bankId(ctx, input.bank)
      const last = yield* db.query.bankReconciliations
        .findFirst({ where: { bankAccountId }, orderBy: { statementDate: "desc" } })
        .pipe(Effect.orDie)
      if (last && last.statementDate >= statementDate)
        return yield* locked("Choose a later statement date.")
      const openingPence = last?.closingPence ?? 0n
      const rows = paymentIds.length
        ? yield* db
            .select()
            .from(bankPayments)
            .where(
              and(
                eq(bankPayments.bankAccountId, bankAccountId),
                inArray(bankPayments.id, [...paymentIds]),
                isNull(bankPayments.reconciliationId),
              ),
            )
            .for("update")
            .pipe(Effect.orDie)
        : []
      if (rows.length !== paymentIds.length || rows.some((r) => r.paymentDate > statementDate))
        return yield* locked("Review the selected payments. One or more are unavailable.")
      if (
        rows.reduce(
          (sum, r) => sum + (r.direction === "in" ? r.amountPence : -r.amountPence),
          openingPence,
        ) !== closingPence
      )
        return yield* fail("The closing balance must match exactly.", "VARIANCE", 412)
      const reconciliationId = id()
      const reconciledAt = yield* now
      yield* db
        .insert(bankReconciliations)
        .values({
          ...scope(ctx),
          id: reconciliationId,
          bankAccountId,
          openingPence,
          closingPence,
          statementDate,
          reconciledBy: actor.userId,
          reconciledAt,
          paymentCount: rows.length,
        })
        .pipe(Effect.orDie)
      if (rows.length)
        yield* db
          .update(bankPayments)
          .set({ reconciliationId, reconciledAt })
          .where(inArray(bankPayments.id, [...paymentIds]))
          .pipe(Effect.orDie)
      const pending = yield* db.query.bankPayments
        .findFirst({
          where: {
            bankAccountId,
            reconciliationId: { isNull: true },
            paymentDate: { lte: statementDate },
          },
        })
        .pipe(Effect.orDie)
      if (!pending)
        yield* db
          .update(bankAccounts)
          .set({
            latestFeedAt: new Date(
              Math.min(
                reconciledAt.getTime(),
                londonDayStart(addLondonDays(statementDate, 1)).getTime() - 1,
              ),
            ),
          })
          .where(eq(bankAccounts.id, bankAccountId))
          .pipe(Effect.orDie)
      yield* emit(ctx, "ledger", reconciliationId, "accounts.bank.reconciled", statementDate)
      return reconciliationId
    }),
  )
const ItemKind = Schema.Literals([
  "rent",
  "recharge",
  "fee",
  "contractor",
  "adjustment",
  "landlord_receipt",
])
export const listStatementItems = (actor: StaffActor, input: PropertyInput) =>
  atomic(
    Effect.gen(function* () {
      const ctx = yield* access(actor, input.branchId)
      yield* propertyLock(ctx, input.propertyId)
      const db = yield* Database
      const rows = yield* db
        .select({ move: statementItems, bill: lettingInvoices })
        .from(statementItems)
        .leftJoin(lettingInvoices, eq(lettingInvoices.id, statementItems.invoiceId))
        .where(
          and(
            eq(statementItems.propertyId, input.propertyId),
            eq(statementItems.branchId, input.branchId),
            eq(statementItems.organisationId, ctx.organisationId),
            isNull(statementItems.statementId),
            sql`not exists(select 1 from accounting_adjustments a where a.invoice_id=${statementItems.invoiceId} and a.kind='supplier_reversal')`,
          ),
        )
        .orderBy(statementItems.createdAt)
        .pipe(Effect.orDie)
      const paired = rows.flatMap((r) => (r.bill?.pairedDemandId ? [r.bill.pairedDemandId] : []))
      const demands = paired.length
        ? yield* db.query.lettingInvoices
            .findMany({ where: { ...scope(ctx), id: { in: paired } } })
            .pipe(Effect.orDie)
        : []
      const byId = new Map(demands.map((b) => [b.id, b]))
      return rows.map(({ move, bill }) => {
        const demand = byId.get(bill?.pairedDemandId ?? "")
        return {
          id: move.id,
          description: bill?.description ?? null,
          kind: Schema.decodeUnknownSync(ItemKind)(move.kind),
          tenancyId: move.tenancyId,
          propertyId: input.propertyId,
          amountPence: move.amountPence,
          vatPence: move.vatPence,
          date: move.date,
          paid:
            bill?.status === "paid" ||
            (move.kind === "contractor" &&
              bill?.status === "part_paid" &&
              bill.totalPence - bill.balancePence === move.amountPence),
          contractorId: bill?.contractorId ?? null,
          pairedDemandId: demand?.id ?? null,
          pairedDemandTotalPence: demand?.totalPence ?? null,
          pairedDemandClearedPence: demand ? demand.totalPence - demand.balancePence : null,
        }
      })
    }),
  )
interface Claim extends PropertyInput {
  statementId: string
  itemIds: readonly string[]
}
export const claimStatementItems = (actor: StaffActor, input: Claim) =>
  atomic(
    Effect.gen(function* () {
      const ctx = yield* access(actor, input.branchId)
      yield* propertyLock(ctx, input.propertyId)
      if (!input.itemIds.length) return
      if (!input.statementId.trim()) return yield* fail("A statement ID is required.")
      const db = yield* Database
      const selected = yield* db.query.statementItems
        .findMany({
          where: { ...scope(ctx), propertyId: input.propertyId, id: { in: [...input.itemIds] } },
        })
        .pipe(Effect.orDie)
      if (
        selected.length !== input.itemIds.length ||
        selected.some((i) => i.statementId && i.statementId !== input.statementId)
      )
        return yield* locked("These items have already been claimed or are unavailable.")
      const invoiceIds = selected.flatMap((i) => (i.invoiceId ? [i.invoiceId] : []))
      if (
        invoiceIds.length &&
        (yield* db.query.accountingAdjustments
          .findFirst({ where: { invoiceId: { in: invoiceIds }, kind: "supplier_reversal" } })
          .pipe(Effect.orDie))
      )
        return yield* locked("A supplier charge was reversed. Refresh the statement.")
      const free = selected.filter((i) => !i.statementId)
      if (!free.length) return
      yield* db
        .update(statementItems)
        .set({ statementId: input.statementId })
        .where(
          inArray(
            statementItems.id,
            free.map((i) => i.id),
          ),
        )
        .pipe(Effect.orDie)
      yield* emit(ctx, "ledger", input.statementId, "accounts.statement.claimed")
    }),
  )
export const accountsView = (actor: StaffActor, branchId: string) =>
  atomic(
    Effect.gen(function* () {
      const ctx = yield* access(actor, branchId)
      const db = yield* Database
      const q = db.$client
      const where = scope(ctx)
      const banks = yield* db.query.bankAccounts.findMany({ where }).pipe(Effect.orDie)
      const bankById = (key: string) =>
        Schema.decodeUnknownSync(Bank)(banks.find((b) => b.id === key)?.accountType)
      const reconciliations = yield* db.query.bankReconciliations
        .findMany({ where, orderBy: { statementDate: "desc" } })
        .pipe(Effect.orDie)
      const balances = yield* Effect.forEach(Bank.literals, (bank) =>
        Effect.gen(function* () {
          const b = banks.find((a) => a.accountType === bank)
          const last = reconciliations.find((r) => r.bankAccountId === b?.id)
          const balance = b
            ? yield* q`select coalesce(sum(debit_pence-credit_pence),0)::text as value from journal_lines where bank_account_id=${b.id}`.pipe(
                Effect.map(total),
                Effect.orDie,
              )
            : 0n
          return {
            bank,
            balance,
            closing: last?.closingPence ?? 0n,
            lastDate: last?.statementDate ?? null,
          }
        }),
      )
      const trial =
        yield* q`SELECT l.account,sum(debit_pence)::text debit,sum(credit_pence)::text credit FROM journal_lines l JOIN journal_entries e ON e.id=l.journal_entry_id WHERE e.branch_id=${branchId} AND e.organisation_id=${actor.organisationId} GROUP BY l.account ORDER BY l.account`.pipe(
          Effect.flatMap(Schema.decodeUnknownEffect(Schema.Array(TrialRow))),
          Effect.orDie,
        )
      const bills = yield* db.query.lettingInvoices
        .findMany({ where, orderBy: { dueDate: "desc", invoiceNumber: "desc" } })
        .pipe(Effect.orDie)
      const partyIds = new Set(bills.flatMap((b) => (b.partyId ? [b.partyId] : [])))
      const recipients = partyIds.size
        ? yield* db
            .select({ id: parties.id, email: parties.email })
            .from(parties)
            .where(
              and(
                eq(parties.organisationId, ctx.organisationId),
                inArray(parties.id, [...partyIds]),
              ),
            )
            .pipe(Effect.orDie)
        : []
      const emails = new Map(recipients.map((p) => [p.id, p.email]))
      const statementDates = new Map(reconciliations.map((r) => [r.id, r.statementDate]))
      const payments = yield* db.query.bankPayments
        .findMany({ where, orderBy: { paymentDate: "desc", createdAt: "desc" } })
        .pipe(Effect.orDie)
      const reversed = new Set(payments.map((p) => p.originalReceiptId))
      const allocations = yield* db
        .select({ allocation: paymentAllocations, claim: statementItems.statementId })
        .from(paymentAllocations)
        .innerJoin(bankPayments, eq(bankPayments.id, paymentAllocations.bankPaymentId))
        .leftJoin(statementItems, eq(statementItems.id, paymentAllocations.id))
        .where(
          and(
            eq(bankPayments.branchId, branchId),
            eq(bankPayments.organisationId, ctx.organisationId),
          ),
        )
        .pipe(Effect.orDie)
      const byPayment = new Map<string, typeof allocations>()
      for (const a of allocations) {
        const key = a.allocation.bankPaymentId
        const list = byPayment.get(key) ?? []
        list.push(a)
        byPayment.set(key, list)
      }
      const terms = yield* db
        .select({ t: tenancies, config: billingAccounts, address: properties.line1 })
        .from(tenancies)
        .innerJoin(properties, eq(properties.id, tenancies.propertyId))
        .leftJoin(billingAccounts, eq(billingAccounts.tenancyId, tenancies.id))
        .where(
          and(
            eq(tenancies.branchId, branchId),
            eq(tenancies.organisationId, ctx.organisationId),
            inArray(tenancies.status, ["active", "open", "ending"]),
          ),
        )
        .pipe(Effect.orDie)
      return yield* Schema.decodeUnknownEffect(Schema.toType(AccountsView))({
        today: yield* today,
        connected: true,
        pendingPurges:
          actor.role === "admin"
            ? (yield* db.query.privacyActions
                .findMany({
                  where: { ...where, completedAt: { isNull: true } },
                  columns: { id: true },
                })
                .pipe(Effect.orDie)).length
            : 0,
        horizon: addLondonDays(yield* today, FINANCE.billingHorizon),
        banks: balances,
        trial,
        tenancies: terms.map(({ t, config, address }) => ({
          tenancyId: t.id,
          version: t.version,
          propertyId: t.propertyId,
          tenantId: t.leadTenantId,
          landlordId: t.landlordPartyId,
          address,
          reference: t.reference,
          retentionPence: t.lettingMinimumBalancePence,
          rentPence: t.rentPence,
          frequency: t.rentFrequencyUnit,
          count: t.rentFrequencyCount,
          nextDue: t.nextRentDueDate,
          serviceLevel: t.serviceLevel,
          status: t.status,
          feeBps: config?.feeBps ?? 0,
          fixedFeePence: t.managementFeeType === "fixed" ? t.managementFeeValue : null,
          autoBill: config?.autoBill ?? false,
          vatRegistered: config?.vatRegistered ?? false,
        })),
        invoices: bills.map((b) => ({
          ...b,
          email: emails.get(b.partyId ?? "") ?? null,
          informationServed: !!b.informationServedAt,
        })),
        payments: payments.map((p) => {
          const parts = byPayment.get(p.id) ?? []
          return {
            ...p,
            bank: bankById(p.bankAccountId),
            reconciled: !!p.reconciliationId,
            statementDate: statementDates.get(p.reconciliationId ?? "") ?? null,
            reversed: reversed.has(p.id),
            locked: parts.some((a) => a.claim !== null),
            allocations: parts.map((a) => a.allocation),
          }
        }),
        reconciliations: reconciliations.map((r) => ({
          bank: bankById(r.bankAccountId),
          date: r.statementDate,
          opening: r.openingPence,
          closing: r.closingPence,
          count: r.paymentCount,
        })),
      }).pipe(
        Effect.mapError(() => fail("Invalid stored accounting record.", "INVALID_RECORD", 409)),
      )
    }),
  )
