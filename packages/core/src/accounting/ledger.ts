import { Effect, Schema } from "effect"
import {
  Bank,
  Journal,
  Line,
  Request,
  Name,
  Notes,
  Totals,
  type Account,
  type Vat,
} from "@proply/contracts/accounting"
import type { StaffActor } from "@proply/contracts/appraisal"
import {
  Database,
  and,
  eq,
  bankAccounts,
  bankPayments,
  journalEntries,
  journalLines,
  lettingInvoices,
  sql,
} from "@proply/db"
import { References } from "../platform"
import { FINANCE } from "./config"
import {
  access,
  atomic,
  denied,
  emit,
  fail,
  financial,
  id,
  locked,
  manager,
  missing,
  propertyLock,
  scope,
  tenancy,
  today,
  type Context,
  type PropertyInput,
  type Scope,
  type TenancyInput,
} from "./shared"

export const halfUp = (n: bigint, d: bigint) => (2n * n + d) / (2n * d)
export const vatAmounts = (amount: bigint, rate: Vat, inclusive: boolean) => {
  const bps = FINANCE.rates[rate]
  const net = inclusive ? halfUp(amount * FINANCE.base, FINANCE.base + bps) : amount
  const vat = inclusive ? amount - net : halfUp(net * bps, FINANCE.base)
  return { net, vat, gross: net + vat }
}
export const debit = (account: Account, amount: bigint, tag?: string, partyId?: string): Line => ({
  account,
  debitPence: amount,
  creditPence: 0n,
  tag,
  partyId,
})
export const credit = (account: Account, amount: bigint, tag?: string, partyId?: string): Line => ({
  account,
  creditPence: amount,
  debitPence: 0n,
  tag,
  partyId,
})
export const cash = (bank: Bank, amount: bigint): Line => ({
  ...(amount > 0n ? debit("client_bank", amount) : credit("client_bank", -amount)),
  bank,
})
export const invert = (line: Line): Line => ({
  ...line,
  debitPence: line.creditPence,
  creditPence: line.debitPence,
})
export const nonzero = (lines: readonly Line[]) =>
  lines.filter((l) => l.debitPence !== 0n || l.creditPence !== 0n)
export const balanced = (lines: readonly Line[]) =>
  lines.length >= 2 &&
  lines.every(
    (l) =>
      Schema.is(Line)(l) &&
      l.debitPence > 0n !== l.creditPence > 0n &&
      (l.account === "client_bank") === (l.bank !== undefined),
  ) &&
  lines.reduce((n, l) => n + l.debitPence - l.creditPence, 0n) === 0n
export const total = (rows: unknown) =>
  Schema.decodeUnknownSync(Schema.Array(Totals))(rows)[0]?.value ?? 0n
export const bankId = Effect.fn(function* (ctx: Scope, bank: Bank) {
  const db = yield* Database
  const where = { ...scope(ctx), accountType: bank }
  yield* db
    .insert(bankAccounts)
    .values({ ...where, id: id() })
    .onConflictDoNothing()
    .pipe(Effect.orDie)
  const [row] = yield* db
    .select()
    .from(bankAccounts)
    .where(
      and(
        eq(bankAccounts.branchId, ctx.branchId),
        eq(bankAccounts.accountType, bank),
        eq(bankAccounts.organisationId, ctx.organisationId),
      ),
    )
    .for("update")
    .pipe(Effect.orDie)
  if (!row) return yield* missing("Bank account")
  return row.id
})
export const available = Effect.fn("Accounts.available")(function* (
  ctx: Scope,
  propertyId: string,
) {
  yield* propertyLock(ctx, propertyId)
  const q = (yield* Database).$client
  const clearedPence =
    yield* q`SELECT coalesce(sum(l.debit_pence-l.credit_pence),0)::text AS value FROM journal_lines l JOIN journal_entries e ON e.id=l.journal_entry_id LEFT JOIN bank_accounts b ON b.id=l.bank_account_id
 WHERE e.organisation_id=${ctx.organisationId} AND e.branch_id=${ctx.branchId} AND e.property_id=${propertyId} AND (b.account_type='client_account' OR (l.account='suspense' AND coalesce(l.tag,'') NOT IN ('deposit_receipt','holding_deposit','disputed_deposit')) OR l.account='tenant_reimbursement_payable')`.pipe(
      Effect.map(total),
      Effect.orDie,
    )
  const retentionPence =
    yield* q`SELECT coalesce(max(letting_minimum_balance_pence),0)::text AS value FROM tenancies WHERE organisation_id=${ctx.organisationId} AND branch_id=${ctx.branchId} AND property_id=${propertyId} AND status IN ('active','open','ending')`.pipe(
      Effect.map(total),
      Effect.orDie,
    )
  return {
    clearedPence,
    retentionPence,
    availablePence: clearedPence > retentionPence ? clearedPence - retentionPence : 0n,
  }
})
export const getAvailableBalance = (actor: StaffActor, input: PropertyInput) =>
  atomic(
    Effect.gen(function* () {
      return yield* available(yield* access(actor, input.branchId), input.propertyId)
    }),
  )
export const getTenancyBalances = (actor: StaffActor, input: TenancyInput) =>
  atomic(
    Effect.gen(function* () {
      const ctx = yield* access(actor, input.branchId)
      yield* tenancy(ctx, input.tenancyId)
      const q = (yield* Database).$client
      const balance = (account: Account) =>
        q`SELECT coalesce(sum(l.credit_pence-l.debit_pence),0)::text AS value FROM journal_lines l JOIN journal_entries e ON e.id=l.journal_entry_id WHERE e.organisation_id=${ctx.organisationId} AND e.branch_id=${ctx.branchId} AND e.tenancy_id=${input.tenancyId} AND l.account=${account}`.pipe(
          Effect.map(total),
          Effect.orDie,
        )
      return {
        tenantPence: -(yield* balance("tenant_receivable")),
        landlordPence: yield* balance("landlord_payable"),
        depositPence: yield* balance("deposit_held"),
        suspensePence: yield* balance("suspense"),
      }
    }),
  )
interface Posting extends Omit<Journal, "branchId" | "idempotencyKey"> {
  reversesEntryId?: string
  unallocated?: bigint
  paymentId?: string
}
export const post = Effect.fn("Ledger.post")(function* (ctx: Context, input: Posting) {
  if (!balanced(input.lines))
    return yield* fail("A journal requires balanced, one-sided lines.", "UNBALANCED")
  const db = yield* Database
  if (input.tenancyId) {
    const t = yield* tenancy(ctx, input.tenancyId)
    if (["terminated", "cancelled"].includes(t.status))
      return yield* locked("This tenancy is closed.")
    if (t.propertyId !== input.propertyId) return yield* missing("Tenancy at property")
  }
  const location = { propertyId: input.propertyId, tenancyId: input.tenancyId }
  const delta = input.lines.reduce(
    (n, l) =>
      l.bank === "client_account" ||
      l.account === "tenant_reimbursement_payable" ||
      (l.account === "suspense" &&
        !["deposit_receipt", "holding_deposit", "disputed_deposit"].includes(l.tag ?? ""))
        ? n + l.debitPence - l.creditPence
        : n,
    0n,
  )
  const clientOut = input.lines.some((l) => l.bank === "client_account" && l.creditPence > 0n)
  if (!input.reversesEntryId && (clientOut || delta < 0n)) {
    if (!input.propertyId) return yield* fail("A client payment needs a property.")
    const balance = yield* available(ctx, input.propertyId)
    const funds =
      input.sourceType === "landlord_payout" ? balance.availablePence : balance.clearedPence
    if (funds + delta < 0n)
      return yield* fail(
        "Insufficient cleared funds for this property.",
        "INSUFFICIENT_CLEARED_FUNDS",
        412,
      )
  } else if (input.propertyId) yield* propertyLock(ctx, input.propertyId)
  const entryId = id()
  const entryNumber = yield* (yield* References).next(ctx.organisationId, "JNL")
  yield* db
    .insert(journalEntries)
    .values({
      ...scope(ctx),
      ...location,
      id: entryId,
      entryNumber,
      entryDate: input.entryDate,
      description: input.description,
      postedByUserId: ctx.userId,
      sourceType: input.sourceType,
      sourceId: input.sourceId,
      reversesEntryId: input.reversesEntryId,
    })
    .pipe(Effect.orDie)
  const banks = new Map<Bank, string>()
  for (const bank of Bank.literals)
    if (input.lines.some((l) => l.bank === bank)) banks.set(bank, yield* bankId(ctx, bank))
  yield* db
    .insert(journalLines)
    .values(
      input.lines.map((l) => ({
        id: id(),
        journalEntryId: entryId,
        account: l.account,
        tag: l.tag,
        partyId: l.partyId,
        debitPence: l.debitPence,
        creditPence: l.creditPence,
        bankAccountId: l.bank ? banks.get(l.bank) : null,
      })),
    )
    .pipe(Effect.orDie)
  for (const line of input.lines) {
    if (!line.bank) continue
    const bankAccountId = banks.get(line.bank)
    if (!bankAccountId) return yield* missing("Bank account")
    const original = input.reversesEntryId
      ? yield* db.query.bankPayments
          .findFirst({ where: { journalEntryId: input.reversesEntryId, bankAccountId } })
          .pipe(Effect.orDie)
      : undefined
    yield* db
      .insert(bankPayments)
      .values({
        ...scope(ctx),
        ...location,
        id: input.paymentId ?? id(),
        bankAccountId,
        amountPence: line.debitPence + line.creditPence,
        unallocatedPence: input.unallocated ?? 0n,
        kind: input.sourceType,
        direction: line.debitPence > 0n ? "in" : "out",
        reference: input.description,
        paymentDate: input.entryDate,
        journalEntryId: entryId,
        originalReceiptId: original?.id,
      })
      .pipe(Effect.orDie)
  }
  yield* emit(
    ctx,
    "ledger",
    entryId,
    "accounts.journal.posted",
    entryNumber + " " + input.sourceType + " " + input.sourceId,
  )
  return entryId
})

export const mirror = Effect.fn("Ledger.mirror")(function* (
  ctx: Context,
  entryId: string,
  reason: string,
) {
  const db = yield* Database
  const [e] = yield* db
    .select()
    .from(journalEntries)
    .where(
      and(
        eq(journalEntries.id, entryId),
        eq(journalEntries.organisationId, ctx.organisationId),
        eq(journalEntries.branchId, ctx.branchId),
      ),
    )
    .for("update")
    .pipe(Effect.orDie)
  if (!e) return yield* missing("Journal")
  const existing = yield* db.query.journalEntries
    .findFirst({ where: { reversesEntryId: entryId } })
    .pipe(Effect.orDie)
  if (existing || e.reversesEntryId) return yield* locked("Journal already reversed.")
  const rows = yield* db
    .select({ line: journalLines, bank: bankAccounts.accountType })
    .from(journalLines)
    .leftJoin(bankAccounts, eq(journalLines.bankAccountId, bankAccounts.id))
    .where(eq(journalLines.journalEntryId, e.id))
    .pipe(Effect.orDie)
  const lines = rows.map(({ line, bank }) =>
    invert(
      Schema.decodeUnknownSync(Schema.toType(Line))({
        ...line,
        bank: bank ?? undefined,
        tag: line.tag ?? undefined,
        partyId: line.partyId ?? undefined,
      }),
    ),
  )
  return yield* post(ctx, {
    sourceType: "reversal",
    sourceId: entryId,
    reversesEntryId: entryId,
    description: reason,
    entryDate: yield* today,
    propertyId: e.propertyId,
    tenancyId: e.tenancyId,
    lines,
  })
})

const ReverseEntry = Schema.Struct({ ...Request, entryId: Name, reason: Notes })
export const reverseJournal = (actor: StaffActor, input: typeof ReverseEntry.Type) =>
  financial(actor, ReverseEntry, input, "reverseJournal", (ctx) =>
    Effect.gen(function* () {
      if (!manager(actor)) return yield* denied()
      const db = yield* Database
      const entry = yield* db.query.journalEntries
        .findFirst({ where: { ...scope(ctx), id: input.entryId } })
        .pipe(Effect.orDie)
      if (!entry) return yield* missing("Journal")
      if (
        [
          "rent_receipt",
          "sales_receipt",
          "sales_credit",
          "deposit_receipt",
          "landlord_receipt",
          "allocation",
          "invoice",
          "deposit_to_tdp",
          "deposit_release",
          "refund",
          "redress",
          "holding_applied",
          "holding_deposit",
          "debt_settled",
          "fee_waiver",
          "rent_credit",
          "rent_debit",
          "abatement",
          "maintenance_credit",
          "sales_credit",
        ].includes(entry.sourceType)
      )
        return yield* locked("Use the correction for the source record.")
      const result = yield* mirror(ctx, entry.id, input.reason)
      if (["agency_fee_transfer", "contractor_payout"].includes(entry.sourceType)) {
        const movement = yield* db.query.journalLines
          .findFirst({
            where: { journalEntryId: entry.id, account: "client_bank", creditPence: { gt: 0n } },
          })
          .pipe(Effect.orDie)
        if (!movement) return yield* missing("Settlement")
        const amount = movement.creditPence
        const [restored] = yield* db
          .update(lettingInvoices)
          .set({
            balancePence: sql`${lettingInvoices.balancePence} + ${amount}`,
            status: sql`case when ${lettingInvoices.balancePence} + ${amount} = ${lettingInvoices.totalPence} then 'unpaid' else 'part_paid' end`,
          })
          .where(
            and(
              eq(lettingInvoices.id, entry.sourceId),
              eq(lettingInvoices.branchId, ctx.branchId),
              sql`${lettingInvoices.balancePence} + ${amount} <= ${lettingInvoices.totalPence}`,
            ),
          )
          .returning({ id: lettingInvoices.id })
          .pipe(Effect.orDie)
        if (!restored) return yield* locked("Review the intervening invoice adjustments.")
      }
      return result
    }),
  )
export const postJournal = (actor: StaffActor, input: Journal) =>
  financial(actor, Journal, input, "postJournal", (ctx) =>
    Effect.gen(function* () {
      if (
        new Set(input.lines.flatMap((l) => (l.bank ? [l.bank] : []))).size !==
        input.lines.filter((l) => l.bank).length
      )
        return yield* fail("Use one line per bank.")
      if (input.lines.some((l) => l.bank === "deposit_account" && l.creditPence > 0n))
        return yield* fail("Use a deposit release or remittance.")
      if (
        input.lines.some((l) => l.bank === "client_account" && l.creditPence > 0n) &&
        input.lines.some((l) => l.account === "agency_expense")
      )
        return yield* fail("Agency expenses require office funds.")
      const fee = input.sourceType === "agency_fee_transfer"
      if (fee || input.sourceType === "contractor_payout") {
        const db = yield* Database
        const [bill] = yield* db
          .select()
          .from(lettingInvoices)
          .where(
            and(
              eq(lettingInvoices.id, input.sourceId),
              eq(lettingInvoices.branchId, ctx.branchId),
              eq(lettingInvoices.organisationId, ctx.organisationId),
            ),
          )
          .for("update")
          .pipe(Effect.orDie)
        if (
          !bill ||
          bill.propertyId !== input.propertyId ||
          bill.kind !== (fee ? "landlord_invoice" : "contractor_invoice")
        )
          return yield* missing("Payable")
        const liability = fee
          ? undefined
          : yield* db.query.journalLines
              .findFirst({
                where: { journalEntryId: bill.journalEntryId, account: "landlord_payable" },
              })
              .pipe(Effect.orDie)
        const amount = fee ? bill.balancePence : (liability?.debitPence ?? 0n)
        if (
          bill.tenancyId !== input.tenancyId ||
          amount <= 0n ||
          amount > bill.balancePence ||
          (!fee && bill.balancePence !== bill.totalPence) ||
          input.lines.length !== 2 ||
          !input.lines.some((l) => l.bank === "client_account" && l.creditPence === amount) ||
          !input.lines.some(
            (l) =>
              (fee
                ? l.bank === "office_account"
                : l.account === "contractor_payable" &&
                  (!l.partyId || l.partyId === bill.contractorId)) && l.debitPence === amount,
          )
        )
          return yield* locked("Payment must settle exactly the outstanding landlord share.")
        const remaining = bill.balancePence - amount
        yield* db
          .update(lettingInvoices)
          .set({ balancePence: remaining, status: remaining ? "part_paid" : "paid" })
          .where(eq(lettingInvoices.id, bill.id))
          .pipe(Effect.orDie)
      }
      return yield* post(ctx, input)
    }),
  )

export const LedgerService = {
  postJournal,
  reverseJournal,
  getAvailableBalance,
  getTenancyBalances,
} as const
