import { Effect } from "effect"
import { Bank, Billing, Cancel, Charge, type Line } from "@proply/contracts/accounting"
import type { StaffActor } from "@proply/contracts/appraisal"
import {
  Database,
  accountingAdjustments,
  and,
  eq,
  billingAccounts,
  type demandPricing,
  lettingInvoices,
  statementItems,
  sql,
  tenancies,
} from "@proply/db"
import { addLondonDays } from "../appraisal/domain/dates"
import { prohibitedRentFee } from "../arrears/rules"
import { days, periodCredit } from "./abatements"
import { annualRent, depositCaps, getTenancy, nextRentDate } from "../lettings/tenancy"
import { LIMITS } from "@proply/contracts/lettings"
import { References } from "../platform"
import { FINANCE } from "./config"
import { bankId, cash, credit, debit, halfUp, mirror, nonzero, post, vatAmounts } from "./ledger"
import {
  access,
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
  type TenancyInput,
} from "./shared"

export type Invoice = typeof lettingInvoices.$inferSelect
export const invoice = Effect.fn(function* (ctx: Scope, invoiceId: string) {
  const db = yield* Database
  const [row] = yield* db
    .select()
    .from(lettingInvoices)
    .where(
      and(
        eq(lettingInvoices.id, invoiceId),
        eq(lettingInvoices.branchId, ctx.branchId),
        eq(lettingInvoices.organisationId, ctx.organisationId),
      ),
    )
    .for("update")
    .pipe(Effect.orDie)
  if (!row) return yield* missing("Invoice")
  return row
})
export const setBalance = Effect.fn(function* (bill: Invoice, balancePence: bigint) {
  if (balancePence < 0n || balancePence > bill.totalPence || bill.status === "cancelled")
    return yield* fail("Amount exceeds the open balance.", "BALANCE", 412)
  const status =
    balancePence === 0n ? "paid" : balancePence === bill.totalPence ? "unpaid" : "part_paid"
  yield* (yield* Database)
    .update(lettingInvoices)
    .set({ balancePence, status })
    .where(eq(lettingInvoices.id, bill.id))
    .pipe(Effect.orDie)
})
type Item = typeof statementItems.$inferInsert
export const item = Effect.fn(function* (
  ctx: Scope,
  move: Omit<Item, "organisationId" | "branchId" | "date"> & { date?: string },
) {
  yield* (yield* Database)
    .insert(statementItems)
    .values({ ...scope(ctx), ...move, date: move.date ?? (yield* today) })
    .pipe(Effect.orDie)
})
type Adjustment = typeof accountingAdjustments.$inferInsert
export const adjustment = Effect.fn(function* (
  ctx: Scope,
  row: Omit<Adjustment, "organisationId" | "branchId" | "id">,
) {
  yield* (yield* Database)
    .insert(accountingAdjustments)
    .values({ ...scope(ctx), ...row, id: id() })
    .pipe(Effect.orDie)
})
type NewBill = Omit<
  typeof lettingInvoices.$inferInsert,
  | "organisationId"
  | "branchId"
  | "invoiceNumber"
  | "balancePence"
  | "issueDate"
  | "journalEntryId"
  | "id"
>
export const issue = Effect.fn("Accounts.issue")(function* (
  ctx: Context,
  bill: NewBill,
  lines: readonly Line[],
  entryId?: string,
  issueDate?: string,
) {
  const db = yield* Database
  const invoiceNumber = yield* (yield* References).next(ctx.organisationId, "INV")
  const date = issueDate ?? (yield* today)
  const invoiceId = id()
  const journalEntryId =
    entryId ??
    (yield* post(ctx, {
      propertyId: bill.propertyId ?? null,
      tenancyId: bill.tenancyId ?? null,
      entryDate: date,
      sourceType: "invoice",
      sourceId: invoiceId,
      description: bill.description,
      lines: nonzero(lines),
    }))
  yield* db
    .insert(lettingInvoices)
    .values({
      ...scope(ctx),
      ...bill,
      id: invoiceId,
      invoiceNumber,
      journalEntryId,
      issueDate: date,
      balancePence: bill.totalPence,
    })
    .pipe(Effect.orDie)
  yield* emit(ctx, "ledger", invoiceId, "accounts.charge.created", invoiceNumber)
  return invoiceId
})
export const configureBilling = (actor: StaffActor, input: typeof Billing.Type) =>
  financial(actor, Billing, input, "billing", (ctx) =>
    Effect.gen(function* () {
      if (!manager(actor)) return yield* denied()
      const db = yield* Database
      const t = yield* tenancy(ctx, input.tenancyId)
      for (const bank of Bank.literals) yield* bankId(ctx, bank)
      const set = {
        feeBps: input.feeBps,
        vatRegistered: input.vatRegistered,
        autoBill: input.autoBill,
      }
      yield* db
        .insert(billingAccounts)
        .values({ ...scope(ctx), ...set, tenancyId: t.id })
        .onConflictDoUpdate({ target: billingAccounts.tenancyId, set })
        .pipe(Effect.orDie)
      yield* emit(ctx, "ledger", t.id, "accounts.billing.updated", JSON.stringify(set))
      return t.id
    }),
  )
export const feeLines = (net: bigint, vat: bigint, landlord: string | undefined) =>
  nonzero([
    debit("landlord_payable", net + vat, undefined, landlord),
    credit("agency_commission", net),
    credit("vat_control", vat),
  ])
export const creditFee = Effect.fn(function* (
  ctx: Context,
  cmd: {
    invoiceId: string
    amountPence: bigint
    sourceId: string
    reason: string
    vatPence?: bigint
  },
) {
  const db = yield* Database
  const bill = yield* invoice(ctx, cmd.invoiceId)
  if (bill.kind !== "landlord_invoice" || bill.status === "cancelled")
    return yield* missing("Fee invoice")
  const prior = yield* db.query.accountingAdjustments
    .findMany({ where: { invoiceId: bill.id, kind: "fee_waiver" } })
    .pipe(Effect.orDie)
  const waived = prior.reduce((n, r) => n + r.amountPence, 0n)
  const amount = cmd.amountPence
  if (amount + waived > bill.totalPence) return yield* fail("Waiver exceeds the remaining fee.")
  const tax = (n: bigint) => halfUp(bill.vatPence * n, bill.totalPence)
  const vat = cmd.vatPence ?? tax(waived + amount) - tax(waived)
  const paid = bill.balancePence === 0n
  if (!paid) yield* setBalance(bill, bill.balancePence - amount)
  const location = { propertyId: bill.propertyId, tenancyId: bill.tenancyId }
  const entry = yield* post(ctx, {
    ...location,
    entryDate: yield* today,
    sourceId: bill.id,
    sourceType: "fee_waiver",
    description: cmd.reason,
    lines: nonzero([
      debit("agency_commission", amount - vat),
      debit("vat_control", vat),
      credit("landlord_payable", amount),
      ...(paid ? [cash("office_account", -amount), cash("client_account", amount)] : []),
    ]),
  })
  yield* adjustment(ctx, {
    ...location,
    kind: "fee_waiver",
    sourceId: cmd.sourceId,
    invoiceId: bill.id,
    amountPence: amount,
    journalEntryId: entry,
  })
  yield* item(ctx, {
    ...location,
    id: entry,
    invoiceId: bill.id,
    kind: "fee",
    amountPence: -amount,
    vatPence: -vat,
  })
  return entry
})
const prorate = (from: string, through: string, annual: ReturnType<typeof annualRent>) => {
  let numerator = 0n
  let denominator = annual.denominator
  let start = from
  const end = addLondonDays(through, 1)
  while (start < end) {
    const year = Number(start.slice(0, 4))
    const next = String(year + 1) + "-01-01"
    const boundary = end < next ? end : next
    const size = days(String(year) + "-01-01", next)
    numerator =
      numerator * size +
      annual.numerator * days(start, boundary) * (denominator / annual.denominator)
    denominator *= size
    start = boundary
  }
  return halfUp(numerator, denominator)
}
export const raiseCharge = Effect.fn("Accounts.charge")(function* (
  ctx: Context,
  input: Charge,
  paired?: string,
  linkedId?: string,
) {
  const db = yield* Database
  const t = yield* tenancy(ctx, input.tenancyId)
  const terms = {
    rentPence: t.rentPence,
    rentFrequencyCount: t.rentFrequencyCount,
    rentFrequencyUnit:
      t.rentFrequencyUnit === "weekly" ? ("weekly" as const) : ("monthly" as const),
  }
  const { kind, dueDate } = input
  if (prohibitedRentFee(t.tenancyType, kind, input.description))
    return yield* fail(
      "Fixed rent collection fees are prohibited. Use the verified late interest calculation.",
      "TFA_PROHIBITED_LATE_FEE",
    )
  const location = { tenancyId: t.id, propertyId: t.propertyId }
  const rent = kind === "rent_demand"
  const deposit = kind === "deposit_invoice"
  const contractor = kind === "contractor_invoice"
  const fee = kind === "landlord_invoice"
  if ((rent || deposit) && !["zero_rated", "exempt"].includes(input.vat))
    return yield* fail("Rent and deposit amounts must exclude VAT.")
  if (fee && input.vat !== "exempt" && input.vat !== "zero_rated") {
    const config = yield* db.query.billingAccounts
      .findFirst({ where: { ...scope(ctx), tenancyId: t.id } })
      .pipe(Effect.orDie)
    if (!config?.vatRegistered) return yield* fail("Confirm VAT registration before charging VAT.")
  }
  const next = nextRentDate(dueDate, terms)
  const through = addLondonDays(next, -1)
  const shortened = rent && t.vacateDate && t.vacateDate < through ? t.vacateDate : null
  const amount = shortened ? prorate(dueDate, shortened, annualRent(terms)) : input.amountPence
  if (shortened && input.amountPence !== t.rentPence && input.amountPence !== amount)
    return yield* fail("Use the contractual rent or exact final amount.")
  const { net, vat, gross } = vatAmounts(amount, input.vat, input.inclusive)
  if (gross > LIMITS.maxPence) return yield* fail("Invoice total exceeds the permitted range.")
  if (contractor && !input.contractorId) return yield* fail("Choose a contractor.")
  if (deposit) {
    const existing = yield* db.query.lettingInvoices
      .findMany({ where: { ...scope(ctx), tenancyId: t.id, kind, status: { ne: "cancelled" } } })
      .pipe(Effect.orDie)
    const sum = existing.reduce((n, i) => n + i.totalPence, gross)
    if (
      sum > t.depositPence ||
      (t.tenancyType !== "company_let" && sum > depositCaps(terms).depositPence)
    )
      return yield* fail("Deposit exceeds the agreed or permitted amount.", "DEPOSIT_CAP", 412)
  }
  if (rent) {
    if (t.status === "ending" && !t.vacateDate)
      return yield* locked("Use a separate occupation charge during holdover.", "HOLDOVER")
    if (
      yield* db.query.lettingInvoices
        .findFirst({
          where: {
            ...scope(ctx),
            tenancyId: t.id,
            kind,
            periodStartDate: dueDate,
            status: { ne: "cancelled" },
          },
        })
        .pipe(Effect.orDie)
    )
      return yield* locked("A demand already exists for this period.")
    if (dueDate < t.firstRentDueDate || (t.vacateDate && dueDate > t.vacateDate))
      return yield* fail("Demand is outside the tenancy.")
  }
  const reduction = rent ? yield* periodCredit(ctx, t.id, dueDate, shortened ?? through, gross) : 0n
  const lines = fee
    ? feeLines(net, vat, t.landlordPartyId)
    : contractor
      ? [
          debit("landlord_payable", gross, undefined, t.landlordPartyId),
          credit("contractor_payable", gross, undefined, input.contractorId),
        ]
      : [
          debit("tenant_receivable", gross, undefined, t.leadTenantId),
          credit(
            deposit ? "deposit_held" : "landlord_payable",
            gross,
            undefined,
            deposit ? t.leadTenantId : t.landlordPartyId,
          ),
        ]
  const invoiceId = yield* issue(
    ctx,
    {
      ...location,
      kind,
      partyId: fee || contractor ? t.landlordPartyId : t.leadTenantId,
      contractorId: input.contractorId,
      description: input.description,
      dueDate,
      totalPence: gross,
      vatPence: vat,
      periodStartDate: rent ? dueDate : null,
      periodEndDate: rent ? (shortened ?? through) : null,
      pairedDemandId: paired,
      linkedId,
      excludeFromArrears: input.excludeFromArrears,
      showInArrearsAfterDays: input.showInArrearsAfterDays ?? (rent ? FINANCE.graceDays : 0),
    },
    lines,
  )
  if (reduction) {
    const bill = yield* invoice(ctx, invoiceId)
    yield* setBalance(bill, gross - reduction)
    const entry = yield* post(ctx, {
      ...location,
      sourceId: invoiceId,
      sourceType: "abatement",
      description: "Rent abatement for " + bill.invoiceNumber,
      entryDate: yield* today,
      lines: [debit("landlord_payable", reduction), credit("tenant_receivable", reduction)],
    })
    yield* adjustment(ctx, {
      ...location,
      kind: "abatement",
      sourceId: invoiceId,
      invoiceId,
      amountPence: reduction,
      journalEntryId: entry,
    })
  }
  if (fee || contractor)
    yield* item(ctx, {
      ...location,
      id: invoiceId,
      invoiceId,
      kind: fee ? "fee" : "contractor",
      amountPence: gross,
      vatPence: vat,
    })
  if (rent && t.nextRentDueDate === dueDate) {
    yield* db
      .update(tenancies)
      .set({
        nextRentDueDate: t.vacateDate && next > t.vacateDate ? null : next,
        version: t.version + 1,
      })
      .where(eq(tenancies.id, t.id))
      .pipe(Effect.orDie)
    yield* emit(ctx, "tenancy", t.id, "accounts.demand.generated")
  }
  return invoiceId
})
export const createCharge = (actor: StaffActor, input: Charge) =>
  financial(actor, Charge, input, "charge", (ctx) =>
    input.kind === "late_interest" ? Effect.fail(denied()) : raiseCharge(ctx, input),
  )
export const clearedFee = Effect.fn(function* (
  ctx: Context,
  bill: Invoice,
  amount: bigint,
  allocationId: string,
) {
  if (bill.kind !== "rent_demand" || !bill.tenancyId) return
  const db = yield* Database
  const pricing = yield* db.query.demandPricing
    .findFirst({ where: { invoiceId: bill.linkedId ?? bill.id } })
    .pipe(Effect.orDie)
  if (pricing) return yield* reconcilePricing(ctx, pricing, allocationId)
  const config = yield* db.query.billingAccounts
    .findFirst({ where: { ...scope(ctx), tenancyId: bill.tenancyId } })
    .pipe(Effect.orDie)
  if (!config) return
  const t = yield* tenancy(ctx, bill.tenancyId)
  const start = bill.totalPence - bill.balancePence
  if (t.managementFeeType === "fixed" && bill.linkedId) return
  const rate = BigInt(config.feeBps)
  const chargeAt = (n: bigint) =>
    t.managementFeeType === "fixed" && t.managementFeeValue !== null
      ? halfUp(n * t.managementFeeValue, bill.totalPence)
      : halfUp(n * rate, FINANCE.base)
  const fee = chargeAt(start + amount) - chargeAt(start)
  if (fee === 0n) return
  yield* raiseCharge(
    ctx,
    {
      branchId: ctx.branchId,
      idempotencyKey: allocationId,
      kind: "landlord_invoice",
      tenancyId: bill.tenancyId,
      amountPence: fee,
      dueDate: yield* today,
      description: "Management fee for " + bill.invoiceNumber,
      vat: config.vatRegistered ? "standard" : "exempt",
      inclusive: t.vatType === "inc_vat",
    },
    bill.id,
    allocationId,
  )
})
export const cancelCharge = (actor: StaffActor, input: typeof Cancel.Type) =>
  financial(actor, Cancel, input, "cancel", (ctx) =>
    Effect.gen(function* () {
      const db = yield* Database
      const bill = yield* invoice(ctx, input.invoiceId)
      const claimed = yield* db.query.statementItems
        .findFirst({ where: { invoiceId: bill.id, statementId: { isNotNull: true } } })
        .pipe(Effect.orDie)
      if (
        claimed ||
        bill.linkedId ||
        bill.balancePence !== bill.totalPence ||
        bill.status !== "unpaid"
      )
        return yield* locked("Allocated, linked or claimed charges require a credit note.")
      const reversal = yield* mirror(ctx, bill.journalEntryId, input.reason)
      yield* db
        .update(lettingInvoices)
        .set({ status: "cancelled", balancePence: 0n })
        .where(eq(lettingInvoices.id, bill.id))
        .pipe(Effect.orDie)
      if (["contractor_invoice", "landlord_invoice"].includes(bill.kind))
        yield* item(ctx, {
          id: reversal,
          invoiceId: bill.id,
          propertyId: bill.propertyId,
          tenancyId: bill.tenancyId,
          kind: bill.kind === "contractor_invoice" ? "contractor" : "fee",
          amountPence: -bill.totalPence,
          vatPence: -bill.vatPence,
        })
      yield* emit(ctx, "ledger", bill.id, "accounts.charge.cancelled", input.reason)
      return bill.id
    }),
  )
export const listTenancyInvoices = Effect.fn(function* (actor: StaffActor, input: TenancyInput) {
  const ctx = yield* access(actor, input.branchId)
  yield* getTenancy(actor, input.tenancyId).pipe(Effect.mapError(() => missing("Tenancy")))
  const db = yield* Database
  const rows = yield* db
    .select({
      bill: lettingInvoices,
      paidAt: sql<Date | null>`(select min(a.allocated_at) from payment_allocations a where a.invoice_id=${lettingInvoices.id} and not exists(select 1 from journal_entries e where e.reverses_entry_id=a.journal_entry_id))`,
    })
    .from(lettingInvoices)
    .where(
      and(
        eq(lettingInvoices.tenancyId, input.tenancyId),
        eq(lettingInvoices.branchId, ctx.branchId),
        eq(lettingInvoices.organisationId, ctx.organisationId),
      ),
    )
    .pipe(Effect.orDie)
  return rows.map(({ bill, paidAt }) => ({
    ...bill,
    paidPence: bill.status === "cancelled" ? 0n : bill.totalPence - bill.balancePence,
    paidAt: paidAt ? new Date(paidAt).toISOString() : null,
  }))
})
export const outstandingRent = Effect.fn(function* (actor: StaffActor, input: TenancyInput) {
  const bills = yield* listTenancyInvoices(actor, input)
  return bills
    .filter((b) => b.kind === "rent_demand" && b.balancePence > 0n)
    .map((b) => ({
      id: b.id,
      tenancyId: input.tenancyId,
      propertyId: b.propertyId ?? "",
      invoiceNumber: b.invoiceNumber,
      dueDate: b.dueDate,
      totalPence: b.totalPence,
      balancePence: b.balancePence,
    }))
})

type Pricing = typeof demandPricing.$inferSelect
export const reconcilePricing = Effect.fn(function* (
  ctx: Context,
  pricing: Pricing,
  sourceId: string,
) {
  const db = yield* Database
  const root = yield* invoice(ctx, pricing.invoiceId)
  if (root.kind !== "rent_demand" || !root.tenancyId) return yield* missing("Rent demand")
  const supplements = yield* db.query.lettingInvoices
    .findMany({
      where: { ...scope(ctx), kind: "rent_demand", linkedId: root.id, status: { ne: "cancelled" } },
    })
    .pipe(Effect.orDie)
  const family = [root, ...supplements]
  const due = family.reduce((n, b) => n + b.balancePence, 0n)
  const abatements = yield* db.query.accountingAdjustments
    .findMany({ where: { invoiceId: { in: family.map((b) => b.id) }, kind: "abatement" } })
    .pipe(Effect.orDie)
  const earned = pricing.effectivePence - due - abatements.reduce((n, r) => n + r.amountPence, 0n)
  const target = (value: bigint) =>
    earned > 0n && pricing.effectivePence > 0n ? halfUp(earned * value, pricing.effectivePence) : 0n
  const fees = yield* db.query.lettingInvoices
    .findMany({
      where: {
        ...scope(ctx),
        pairedDemandId: { in: family.map((b) => b.id) },
        kind: "landlord_invoice",
        status: { ne: "cancelled" },
      },
      orderBy: { invoiceNumber: "desc" },
    })
    .pipe(Effect.orDie)
  const moves = fees.length
    ? yield* db.query.statementItems
        .findMany({ where: { invoiceId: { in: fees.map((b) => b.id) }, kind: "fee" } })
        .pipe(Effect.orDie)
    : []
  const net = target(pricing.feePence) - moves.reduce((n, r) => n + r.amountPence - r.vatPence, 0n)
  const vat = target(pricing.vatPence) - moves.reduce((n, r) => n + r.vatPence, 0n)
  let netCredit = net < 0n ? -net : 0n
  let vatCredit = vat < 0n ? -vat : 0n
  for (const fee of fees) {
    if (!netCredit && !vatCredit) break
    const entries = moves.filter((m) => m.invoiceId === fee.id)
    const netLeft = entries.reduce((n, r) => n + r.amountPence - r.vatPence, 0n)
    const taxLeft = entries.reduce((n, r) => n + r.vatPence, 0n)
    const amount = netCredit < netLeft ? netCredit : netLeft
    const tax = vatCredit < taxLeft ? vatCredit : taxLeft
    if (amount + tax > 0n)
      yield* creditFee(ctx, {
        invoiceId: fee.id,
        amountPence: amount + tax,
        vatPence: tax,
        sourceId,
        reason: "Management fee adjustment for " + root.invoiceNumber,
      })
    netCredit -= amount
    vatCredit -= tax
  }
  if (net > 0n || vat > 0n) {
    const fee = net > 0n ? net : 0n
    const tax = vat > 0n ? vat : 0n
    const location = { propertyId: root.propertyId, tenancyId: root.tenancyId }
    const t = yield* tenancy(ctx, root.tenancyId)
    const newFee = yield* issue(
      ctx,
      {
        ...location,
        partyId: t.landlordPartyId,
        kind: "landlord_invoice",
        description: "Management fee for " + root.invoiceNumber,
        pairedDemandId: root.id,
        linkedId: sourceId,
        dueDate: yield* today,
        totalPence: fee + tax,
        vatPence: tax,
      },
      feeLines(fee, tax, t.landlordPartyId),
    )
    yield* item(ctx, {
      ...location,
      id: newFee,
      invoiceId: newFee,
      kind: "fee",
      amountPence: fee + tax,
      vatPence: tax,
    })
  }
})
