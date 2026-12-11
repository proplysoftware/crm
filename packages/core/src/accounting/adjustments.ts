import { Effect, Schema } from "effect"
import {
  Abatement,
  Charge,
  Debt,
  MaintenanceAdjustment,
  MaintenanceReversal,
  RentGrace,
  MaintenanceInvoice,
  MaintenanceDispute,
  RentChange,
  SalesCharge,
  SalesDue,
} from "@proply/contracts/accounting"
import type { StaffActor } from "@proply/contracts/appraisal"
import { Database, demandPricing, and, eq, inArray, lt, ne, sql, lettingInvoices } from "@proply/db"
import {
  adjustment,
  clearedFee,
  reconcilePricing,
  creditFee,
  type Invoice,
  feeLines,
  invoice,
  issue,
  item,
  raiseCharge,
  setBalance,
} from "./invoices"
import { cash, credit, debit, halfUp, invert, mirror, nonzero, post } from "./ledger"
import {
  access,
  atomic,
  checkBranch,
  denied,
  emit,
  fail,
  financial,
  lock,
  locked,
  manager,
  missing,
  once,
  propertyLock,
  scope,
  tenancy,
  today,
  type Context,
} from "./shared"

export const createLateInterest = Effect.fn(function* (ctx: Context, input: Charge) {
  if (
    !Schema.is(Charge)(input) ||
    input.branchId !== ctx.branchId ||
    input.kind !== "late_interest"
  )
    return yield* fail("Invalid late interest request.")
  yield* checkBranch(ctx)
  return yield* once(ctx, input.idempotencyKey, "interest", input, raiseCharge(ctx, input))
})
export const settleScheduledDebt = Effect.fn(function* (ctx: Context, input: typeof Debt.Type) {
  if (!Schema.is(Debt)(input) || input.branchId !== ctx.branchId)
    return yield* fail("Invalid debt settlement.")
  yield* checkBranch(ctx)
  return yield* once(
    ctx,
    input.idempotencyKey,
    "settleDebt",
    input,
    Effect.gen(function* () {
      const bill = yield* invoice(ctx, input.invoiceId)
      const amount = input.amountPence
      const recovery = input.kind === "former_tenant_debt_recovery"
      if (
        bill.kind !== (input.kind === "interest_waiver" ? "late_interest" : "rent_demand") ||
        bill.status === "cancelled"
      )
        return yield* fail("Select an eligible debt.")
      if (recovery) {
        const rows = yield* (yield* Database).query.accountingAdjustments
          .findMany({ where: { invoiceId: bill.id } })
          .pipe(Effect.orDie)
        const loss = rows.reduce(
          (n, r) =>
            r.kind === "bad_debt_write_off"
              ? n + r.amountPence
              : r.kind === "former_tenant_debt_recovery"
                ? n - r.amountPence
                : n,
          0n,
        )
        if (amount > loss) return yield* fail("Recovery exceeds the written-off amount.")
      } else yield* setBalance(bill, bill.balancePence - amount)
      const location = { propertyId: bill.propertyId, tenancyId: bill.tenancyId }
      const entry = yield* post(ctx, {
        ...location,
        sourceType: "debt_settled",
        sourceId: bill.id,
        description: input.reason,
        entryDate: yield* today,
        lines: recovery
          ? [cash("client_account", amount), credit("bad_debt", amount)]
          : [
              debit(
                input.kind === "former_tenant_transfer"
                  ? "former_tenant_debt"
                  : input.kind === "bad_debt_write_off"
                    ? "bad_debt"
                    : "landlord_payable",
                amount,
              ),
              credit("tenant_receivable", amount),
            ],
      })
      yield* adjustment(ctx, {
        ...location,
        invoiceId: bill.id,
        sourceId: bill.id,
        amountPence: amount,
        kind: input.kind,
        journalEntryId: entry,
      })
      if (recovery)
        yield* item(ctx, {
          ...location,
          id: entry,
          invoiceId: bill.id,
          kind: "adjustment",
          amountPence: amount,
          vatPence: 0n,
        })
      return entry
    }),
  )
})
export const settleDebt = Effect.fn(function* (actor: StaffActor, input: typeof Debt.Type) {
  if (!manager(actor)) return yield* denied()
  return yield* settleScheduledDebt(yield* access(actor, input.branchId), input)
})

export const postSalesCharge = (actor: StaffActor, input: typeof SalesCharge.Type) =>
  financial(actor, SalesCharge, input, "sales", (ctx) =>
    Effect.gen(function* () {
      if (ctx.organisationId !== input.organisationId) return yield* denied()
      const db = yield* Database
      const party = yield* db.query.parties
        .findFirst({ where: { organisationId: ctx.organisationId, id: input.partyId } })
        .pipe(Effect.orDie)
      if (!party) return yield* missing("Party")
      yield* propertyLock(ctx, input.propertyId)
      const total = input.netPence + input.vatPence
      if (total === 0n) return yield* fail("Enter a positive amount.")
      const lines = nonzero([
        debit("sales_receivable", total, undefined, input.partyId),
        credit("agency_commission", input.netPence),
        credit("vat_control", input.vatPence),
      ])
      if (input.kind === "sales_credit") {
        if (!input.originalChargeId || !manager(actor)) return yield* denied()
        const bill = yield* invoice(ctx, input.originalChargeId)
        if (
          bill.linkedId !== input.propertySaleId ||
          bill.propertyId !== input.propertyId ||
          bill.partyId !== input.partyId ||
          !["sales_commission", "auction_reservation_fee", "sales_adjustment"].includes(bill.kind)
        )
          return yield* missing("Original charge")
        const credits = yield* db.query.accountingAdjustments
          .findMany({ where: { invoiceId: bill.id, kind: "sales_credit" } })
          .pipe(Effect.orDie)
        const previous = credits.flatMap((c) => (c.journalEntryId ? [c.journalEntryId] : []))
        const priorVat = previous.length
          ? yield* db.query.journalLines
              .findMany({ where: { journalEntryId: { in: previous }, account: "vat_control" } })
              .pipe(Effect.orDie)
          : []
        const vatLeft = bill.vatPence - priorVat.reduce((n, l) => n + l.debitPence, 0n)
        if (input.vatPence > vatLeft || input.netPence > bill.balancePence - vatLeft)
          return yield* fail("Credit exceeds the original invoice.")
        yield* setBalance(bill, bill.balancePence - total)
        const entry = yield* post(ctx, {
          propertyId: bill.propertyId,
          tenancyId: null,
          sourceType: "sales_credit",
          sourceId: bill.id,
          description: input.reference,
          entryDate: yield* today,
          lines: lines.map(invert),
        })
        yield* adjustment(ctx, {
          propertyId: bill.propertyId,
          sourceId: input.propertySaleId,
          invoiceId: bill.id,
          kind: input.kind,
          amountPence: total,
          journalEntryId: entry,
        })
        return entry
      }
      return yield* issue(
        ctx,
        {
          propertyId: input.propertyId,
          linkedId: input.propertySaleId,
          partyId: input.partyId,
          kind: input.kind,
          dueDate: input.dueDate,
          description: input.reference,
          totalPence: total,
          vatPence: input.vatPence,
        },
        lines,
      )
    }),
  )
export const updateSalesDueDate = (actor: StaffActor, input: typeof SalesDue.Type) =>
  financial(actor, SalesDue, input, "salesDue", (ctx) =>
    Effect.gen(function* () {
      const bill = yield* invoice(ctx, input.chargeId)
      if (
        ctx.organisationId !== input.organisationId ||
        bill.linkedId !== input.propertySaleId ||
        !["sales_commission", "auction_reservation_fee", "sales_adjustment"].includes(bill.kind) ||
        bill.balancePence <= 0n
      )
        return yield* missing("Sales charge")
      yield* (yield* Database)
        .update(lettingInvoices)
        .set({ dueDate: input.dueDate })
        .where(eq(lettingInvoices.id, bill.id))
        .pipe(Effect.orDie)
      yield* emit(
        ctx,
        "ledger",
        bill.id,
        "accounts.charge.rescheduled",
        bill.dueDate + " to " + input.dueDate,
      )
      return bill.id
    }),
  )

export const postMaintenanceInvoice = Effect.fn(function* (
  actor: StaffActor,
  input: typeof MaintenanceInvoice.Type,
) {
  const db = yield* Database
  const { id } = yield* financial(actor, MaintenanceInvoice, input, "maintenance", (ctx) =>
    Effect.gen(function* () {
      const total = input.netPence + input.vatPence
      const {
        propertyId,
        tenancyId,
        entryDate,
        contractorId,
        supplierInvoiceNumber,
        landlordPence,
        tenantPence,
        agencyPence,
        blockPence,
      } = input
      if (
        !total ||
        total !== landlordPence + tenantPence + agencyPence + blockPence ||
        (!input.blockId && blockPence > 0n) ||
        (!tenancyId && tenantPence > 0n) ||
        (!propertyId &&
          (!input.blockId ||
            landlordPence > 0n ||
            input.markupNetPence + input.markupVatPence > 0n))
      )
        return yield* fail("Check invoice split, property, block and tenancy.")
      const t = tenancyId ? yield* tenancy(ctx, tenancyId) : null
      if (t && t.propertyId !== propertyId) return yield* missing("Tenancy")
      if (propertyId) yield* propertyLock(ctx, propertyId)
      const where = { ...scope(ctx), contractorId, supplierReference: supplierInvoiceNumber }
      yield* lock(JSON.stringify(where))
      if (yield* db.query.lettingInvoices.findFirst({ where }).pipe(Effect.orDie))
        return yield* locked("This supplier invoice is already posted.")
      const location = { propertyId, tenancyId }
      const base = {
        ...location,
        contractorId,
        linkedId: input.workOrderId,
        dueDate: entryDate,
        description: supplierInvoiceNumber,
      }
      const lines = nonzero([
        debit("landlord_payable", landlordPence, undefined, input.landlordId ?? undefined),
        debit("tenant_receivable", tenantPence, undefined, t?.leadTenantId),
        debit("agency_expense", agencyPence),
        debit(
          "block_receivable",
          blockPence,
          input.costCodeId ?? undefined,
          input.blockId ?? undefined,
        ),
        credit("contractor_payable", total, undefined, contractorId),
      ])
      const billId = yield* issue(
        ctx,
        {
          ...base,
          kind: "contractor_invoice",
          supplierReference: supplierInvoiceNumber,
          partyId: input.landlordId,
          totalPence: total,
          vatPence: input.vatPence,
        },
        lines,
        undefined,
        entryDate,
      )
      const bill = yield* invoice(ctx, billId)
      if (landlordPence > 0n)
        yield* item(ctx, {
          ...location,
          id: billId,
          invoiceId: billId,
          kind: "contractor",
          amountPence: landlordPence,
          vatPence: (input.vatPence * landlordPence) / total,
          date: entryDate,
        })
      if (tenantPence > 0n)
        yield* issue(
          ctx,
          {
            ...base,
            kind: "tenant_invoice",
            partyId: t?.leadTenantId,
            linkedId: billId,
            totalPence: tenantPence,
            vatPence: 0n,
          },
          [],
          bill.journalEntryId,
          entryDate,
        )
      const markup = input.markupNetPence + input.markupVatPence
      if (markup > 0n) {
        const fee = yield* issue(
          ctx,
          {
            ...location,
            kind: "landlord_invoice",
            description: "Maintenance fee",
            dueDate: entryDate,
            linkedId: billId,
            totalPence: markup,
            vatPence: input.markupVatPence,
          },
          feeLines(input.markupNetPence, input.markupVatPence, input.landlordId ?? undefined),
        )
        yield* item(ctx, {
          ...location,
          id: fee,
          invoiceId: fee,
          kind: "fee",
          amountPence: markup,
          vatPence: input.markupVatPence,
        })
      }
      yield* adjustment(ctx, {
        ...location,
        invoiceId: billId,
        kind: "supplier_evidence",
        sourceId: input.documentId,
        amountPence: total,
        journalEntryId: bill.journalEntryId,
      })
      return billId
    }),
  )
  const tenant = yield* db.query.lettingInvoices
    .findFirst({
      where: {
        organisationId: actor.organisationId,
        branchId: input.branchId,
        linkedId: id,
        kind: "tenant_invoice",
      },
    })
    .pipe(Effect.orDie)
  return { id, tenantInvoiceId: tenant?.id ?? null }
})
export const adjustMaintenanceRecharge = (
  actor: StaffActor,
  input: typeof MaintenanceAdjustment.Type,
) =>
  financial(actor, MaintenanceAdjustment, input, "adjustMaintenance", (ctx) =>
    Effect.gen(function* () {
      const bill = yield* invoice(ctx, input.tenantInvoiceId)
      if (!bill.contractorId || bill.kind !== "tenant_invoice" || !bill.linkedId)
        return yield* missing("Recharge")
      const amount = input.creditPence
      const waived = input.action === "waived"
      if (
        (waived && amount !== bill.balancePence) ||
        (waived || input.action === "reduced") !== amount > 0n
      )
        return yield* fail("The credit does not match the decision.")
      const db = yield* Database
      const location = { propertyId: bill.propertyId, tenancyId: bill.tenancyId }
      let entry: string | null = null
      if (amount) {
        if (!manager(actor)) return yield* denied()
        yield* setBalance(bill, bill.balancePence - amount)
        entry = yield* post(ctx, {
          ...location,
          sourceType: "maintenance_credit",
          sourceId: bill.id,
          entryDate: yield* today,
          description: input.reason,
          lines: [debit("agency_expense", amount), credit("tenant_receivable", amount)],
        })
      }
      yield* db
        .update(lettingInvoices)
        .set({ excludeFromArrears: input.action === "disputed" })
        .where(eq(lettingInvoices.id, bill.id))
        .pipe(Effect.orDie)
      yield* adjustment(ctx, {
        ...location,
        invoiceId: bill.id,
        kind: input.action,
        sourceId: bill.linkedId,
        amountPence: amount,
        journalEntryId: entry,
      })
      yield* emit(ctx, "ledger", bill.id, "accounts.recharge." + input.action, input.reason)
      return entry ?? bill.id
    }),
  )
export const disputeMaintenanceRecharge = Effect.fn(function* (
  input: typeof MaintenanceDispute.Type,
) {
  if (!Schema.is(MaintenanceDispute)(input)) return yield* fail("Invalid recharge dispute.")
  const ctx = { ...scope(input), userId: null }
  const db = yield* Database
  yield* checkBranch(ctx)
  yield* tenancy(ctx, input.tenancyId)
  const member = yield* db.query.tenancyParties
    .findFirst({
      where: {
        tenancyId: input.tenancyId,
        partyId: input.partyId,
        role: { in: ["lead_tenant", "tenant"] },
        movedOutDate: { isNull: true },
      },
    })
    .pipe(Effect.orDie)
  if (!member) return yield* denied()
  return yield* once(
    ctx,
    input.idempotencyKey,
    "dispute",
    input,
    Effect.gen(function* () {
      const bill = yield* invoice(ctx, input.tenantInvoiceId)
      if (
        bill.tenancyId !== input.tenancyId ||
        !bill.contractorId ||
        !bill.linkedId ||
        bill.kind !== "tenant_invoice" ||
        bill.balancePence === 0n
      )
        return yield* missing("Recharge")
      yield* db
        .update(lettingInvoices)
        .set({ excludeFromArrears: true })
        .where(eq(lettingInvoices.id, bill.id))
        .pipe(Effect.orDie)
      yield* adjustment(ctx, {
        invoiceId: bill.id,
        propertyId: bill.propertyId,
        tenancyId: bill.tenancyId,
        kind: "disputed",
        sourceId: input.partyId,
        amountPence: 0n,
      })
      yield* emit(ctx, "ledger", bill.id, "accounts.recharge.disputed", input.reason)
      return bill.id
    }),
  )
})
const reduceFees = Effect.fn(function* (
  ctx: Context,
  bill: Invoice,
  amount: bigint,
  sourceId: string,
) {
  const db = yield* Database
  const fees = yield* db.query.lettingInvoices
    .findMany({
      where: {
        ...scope(ctx),
        pairedDemandId: bill.id,
        kind: "landlord_invoice",
        status: { ne: "cancelled" },
      },
    })
    .pipe(Effect.orDie)
  if (!fees.length) return
  const credits = yield* db.query.accountingAdjustments
    .findMany({ where: { invoiceId: { in: fees.map((f) => f.id) }, kind: "fee_waiver" } })
    .pipe(Effect.orDie)
  const previous = yield* db.query.accountingAdjustments
    .findMany({ where: { invoiceId: bill.id, kind: "rent_surplus" } })
    .pipe(Effect.orDie)
  const paid =
    bill.totalPence - bill.balancePence - previous.reduce((n, a) => n + a.amountPence, 0n)
  if (paid <= 0n) return
  for (const fee of fees) {
    const remaining =
      fee.totalPence -
      credits.filter((c) => c.invoiceId === fee.id).reduce((n, c) => n + c.amountPence, 0n)
    const portion = amount >= paid ? remaining : halfUp(remaining * amount, paid)
    if (portion > 0n)
      yield* creditFee(ctx, {
        invoiceId: fee.id,
        amountPence: portion,
        reason: "Rent credit for " + bill.invoiceNumber,
        sourceId,
      })
  }
})
const surplus = Effect.fn(function* (
  ctx: Context,
  bill: Invoice,
  amount: bigint,
  entry: string,
  sourceId: string,
  reprice = false,
) {
  const location = { propertyId: bill.propertyId, tenancyId: bill.tenancyId }
  if (amount > 0n && !reprice) yield* reduceFees(ctx, bill, amount, sourceId)
  yield* adjustment(ctx, {
    ...location,
    invoiceId: bill.id,
    kind: "rent_surplus",
    sourceId,
    amountPence: amount,
    journalEntryId: entry,
  })
  yield* item(ctx, {
    ...location,
    id: entry,
    invoiceId: bill.id,
    kind: "adjustment",
    amountPence: -amount,
    vatPence: 0n,
  })
})
const rentAdjustment = Effect.fn(function* (ctx: Context, change: RentChange) {
  if (!Schema.is(RentChange)(change) || ctx.organisationId !== change.organisationId)
    return yield* fail("Invalid rent change.")
  yield* checkBranch(ctx)
  const result = yield* once(
    ctx,
    "rent-change:" + change.revisionId,
    "rentChange",
    change,
    Effect.gen(function* () {
      const t = yield* tenancy(ctx, change.tenancyId)
      if (t.propertyId !== change.propertyId) return yield* missing("Tenancy")
      const db = yield* Database
      const bills = yield* db.query.lettingInvoices
        .findMany({
          where: {
            ...scope(ctx),
            tenancyId: t.id,
            kind: "rent_demand",
            status: { ne: "cancelled" },
            periodEndDate: { gte: change.effectiveDate },
          },
        })
        .pipe(Effect.orDie)
      const location = { propertyId: t.propertyId, tenancyId: t.id }
      for (const bill of bills) {
        const transitions = change.transition.filter(
          (row) =>
            row.from >= (bill.periodStartDate ?? bill.dueDate) &&
            row.through <= (bill.periodEndDate ?? bill.dueDate),
        )
        const target = transitions.length
          ? transitions.reduce((n, r) => n + r.rentPence, 0n)
          : change.newRentPence
        const previous = yield* db.query.accountingAdjustments
          .findMany({ where: { invoiceId: bill.id, kind: "rent_change" } })
          .pipe(Effect.orDie)
        const diff = target - bill.totalPence - previous.reduce((n, r) => n + r.amountPence, 0n)
        const priced =
          change.previousFeePence + change.previousVatPence + change.feePence + change.vatPence > 0n
        const revise = Effect.gen(function* () {
          if (!priced) return
          const scale = (n: bigint) =>
            change.newRentPence > 0n ? halfUp(n * target, change.newRentPence) : 0n
          const pricing = {
            invoiceId: bill.id,
            revisionId: change.revisionId,
            effectivePence: target,
            feePence: scale(change.feePence),
            vatPence: scale(change.vatPence),
          }
          yield* db
            .insert(demandPricing)
            .values(pricing)
            .onConflictDoUpdate({ target: demandPricing.invoiceId, set: pricing })
            .pipe(Effect.orDie)
          yield* reconcilePricing(ctx, pricing, change.revisionId)
        })
        if (!diff) {
          yield* revise
          continue
        }
        const description = "Rent adjustment for " + bill.invoiceNumber
        let entry: string
        if (diff > 0n) {
          const credits = yield* db.query.accountingAdjustments
            .findMany({ where: { invoiceId: bill.id, kind: "rent_surplus" } })
            .pipe(Effect.orDie)
          const available = credits.reduce((n, a) => n + a.amountPence, 0n)
          const applied = available > diff ? diff : available
          const open = diff - applied
          entry = yield* post(ctx, {
            ...location,
            sourceId: change.revisionId,
            sourceType: "rent_debit",
            description,
            entryDate: yield* today,
            lines: nonzero([
              debit("suspense", applied, "unallocated_receipt"),
              debit("tenant_receivable", open),
              credit("landlord_payable", diff),
            ]),
          })
          if (applied) {
            yield* surplus(ctx, bill, -applied, entry, change.revisionId, priced)
            if (!priced)
              yield* clearedFee(ctx, { ...bill, balancePence: available }, applied, entry)
          }
          if (open)
            yield* issue(
              ctx,
              {
                ...location,
                kind: "rent_demand",
                linkedId: bill.id,
                description,
                dueDate: bill.dueDate,
                totalPence: open,
                vatPence: 0n,
                showInArrearsAfterDays: bill.showInArrearsAfterDays,
              },
              [],
              entry,
            )
        } else {
          const creditAmount = -diff
          const supplements = yield* db.query.lettingInvoices
            .findMany({
              where: {
                ...scope(ctx),
                linkedId: bill.id,
                kind: "rent_demand",
                status: { ne: "cancelled" },
              },
              orderBy: { createdAt: "desc" },
            })
            .pipe(Effect.orDie)
          let extra = creditAmount
          for (const candidate of [...supplements, bill]) {
            if (!extra) break
            const portion = extra < candidate.balancePence ? extra : candidate.balancePence
            if (portion) yield* setBalance(candidate, candidate.balancePence - portion)
            extra -= portion
          }
          const reduction = creditAmount - extra
          entry = yield* post(ctx, {
            ...location,
            entryDate: yield* today,
            sourceId: change.revisionId,
            sourceType: "rent_credit",
            description,
            lines: nonzero([
              debit("landlord_payable", creditAmount),
              credit("tenant_receivable", reduction),
              credit("suspense", extra, "unallocated_receipt"),
            ]),
          })
          if (extra) yield* surplus(ctx, bill, extra, entry, change.revisionId, priced)
        }
        yield* revise
        yield* adjustment(ctx, {
          ...location,
          invoiceId: bill.id,
          sourceId: change.revisionId,
          kind: "rent_change",
          amountPence: diff,
          journalEntryId: entry,
        })
      }
      yield* emit(ctx, "ledger", t.id, "accounts.rent.changed", change.revisionId)
      return change.revisionId
    }),
  )
  return { revisionId: result.id }
})
export const applyRentChange = Effect.fn(function* (actor: StaffActor, change: RentChange) {
  return yield* rentAdjustment(yield* access(actor, change.branchId), change)
})
export const applyScheduledRentChange = (change: RentChange) =>
  rentAdjustment({ ...scope(change), userId: null }, change)
export const applyAbatement = (actor: StaffActor, input: typeof Abatement.Type) =>
  financial(actor, Abatement, input, "abatement", (ctx) =>
    Effect.gen(function* () {
      const bill = yield* invoice(ctx, input.invoiceId)
      if (
        bill.kind !== "rent_demand" ||
        bill.tenancyId !== input.tenancyId ||
        bill.status === "cancelled"
      )
        return yield* missing("Rent demand")
      const reductions = yield* (yield* Database).query.accountingAdjustments
        .findMany({ where: { invoiceId: bill.id, kind: "abatement" } })
        .pipe(Effect.orDie)
      if (reductions.reduce((n, r) => n + r.amountPence, input.amountPence) > bill.totalPence)
        return yield* fail("Abatement exceeds the rent charged.")
      const amount = input.amountPence
      const unpaid = amount < bill.balancePence ? amount : bill.balancePence
      const extra = amount - unpaid
      const location = { propertyId: bill.propertyId, tenancyId: bill.tenancyId }
      if (unpaid) yield* setBalance(bill, bill.balancePence - unpaid)
      const entry = yield* post(ctx, {
        ...location,
        entryDate: yield* today,
        sourceType: "abatement",
        sourceId: bill.id,
        description: input.reason,
        lines: nonzero([
          debit("landlord_payable", amount),
          credit("tenant_receivable", unpaid),
          credit("suspense", extra, "unallocated_receipt"),
        ]),
      })
      yield* adjustment(ctx, {
        ...location,
        kind: "abatement",
        amountPence: amount,
        invoiceId: bill.id,
        sourceId: bill.id,
        journalEntryId: entry,
      })
      if (extra) yield* surplus(ctx, bill, extra, entry, bill.id)
      return entry
    }),
  )

export const extendRentGrace = (input: typeof RentGrace.Type) =>
  atomic(
    Effect.gen(function* () {
      if (!Schema.is(RentGrace)(input)) return yield* fail("Check the rent grace interval.")
      const ctx = { ...scope(input), userId: null }
      const t = yield* tenancy(ctx, input.tenancyId)
      if (["terminated", "cancelled"].includes(t.status))
        return yield* locked("This tenancy is closed.")
      const rows = yield* (yield* Database)
        .update(lettingInvoices)
        .set({
          showInArrearsAfterDays: sql`greatest(${lettingInvoices.showInArrearsAfterDays},${input.days})`,
        })
        .where(
          and(
            eq(lettingInvoices.tenancyId, t.id),
            eq(lettingInvoices.organisationId, ctx.organisationId),
            eq(lettingInvoices.branchId, ctx.branchId),
            eq(lettingInvoices.kind, "rent_demand"),
            eq(lettingInvoices.dueDate, input.dueDate),
            ne(lettingInvoices.status, "cancelled"),
            lt(lettingInvoices.showInArrearsAfterDays, input.days),
          ),
        )
        .returning({ id: lettingInvoices.id })
        .pipe(Effect.orDie)
      for (const row of rows)
        yield* emit(ctx, "ledger", row.id, "accounts.rent.grace_extended", String(input.days))
      return { count: rows.length }
    }),
  )

export const reverseMaintenanceInvoice = (
  actor: StaffActor,
  input: typeof MaintenanceReversal.Type,
) =>
  financial(actor, MaintenanceReversal, input, "reverseMaintenance", (ctx) =>
    Effect.gen(function* () {
      if (!manager(actor)) return yield* denied()
      const db = yield* Database
      const bill = yield* invoice(ctx, input.invoiceId)
      if (
        bill.kind !== "contractor_invoice" ||
        !bill.supplierReference ||
        bill.linkedId !== input.workOrderId
      )
        return yield* missing("Supplier invoice")
      if (bill.tenancyId) yield* tenancy(ctx, bill.tenancyId)
      if (bill.propertyId) yield* propertyLock(ctx, bill.propertyId)
      const linked = yield* db
        .select()
        .from(lettingInvoices)
        .where(
          and(
            eq(lettingInvoices.organisationId, ctx.organisationId),
            eq(lettingInvoices.branchId, ctx.branchId),
            eq(lettingInvoices.linkedId, bill.id),
            inArray(lettingInvoices.kind, ["tenant_invoice", "landlord_invoice"]),
          ),
        )
        .for("update")
        .pipe(Effect.orDie)
      const group = [bill, ...linked]
      const ids = group.map((i) => i.id)
      const claimed = yield* db.query.statementItems
        .findFirst({ where: { invoiceId: { in: ids }, statementId: { isNotNull: true } } })
        .pipe(Effect.orDie)
      const adjusted = yield* db.query.accountingAdjustments
        .findFirst({ where: { invoiceId: { in: ids }, kind: { ne: "supplier_evidence" } } })
        .pipe(Effect.orDie)
      if (
        claimed ||
        adjusted ||
        group.some(
          (i) => i.status !== "unpaid" || i.balancePence !== i.totalPence || i.excludeFromArrears,
        )
      )
        return yield* locked("Review settled, disputed, adjusted or claimed costs before reversal.")
      const entries = new Map<string, string>()
      for (const i of group) {
        let entry = entries.get(i.journalEntryId)
        if (!entry) {
          entry = yield* mirror(ctx, i.journalEntryId, input.reason)
          entries.set(i.journalEntryId, entry)
        }
        yield* adjustment(ctx, {
          kind: "supplier_reversal",
          sourceId: input.workOrderId,
          invoiceId: i.id,
          propertyId: i.propertyId,
          tenancyId: i.tenancyId,
          journalEntryId: entry,
          amountPence: i.totalPence,
        })
        yield* emit(ctx, "ledger", i.id, "accounts.charge.cancelled", input.reason)
      }
      yield* db
        .update(lettingInvoices)
        .set({ status: "cancelled", balancePence: 0n })
        .where(inArray(lettingInvoices.id, ids))
        .pipe(Effect.orDie)
      return bill.id
    }),
  )
