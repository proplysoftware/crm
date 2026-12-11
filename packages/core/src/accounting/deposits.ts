import { Effect } from "effect"
import { Holding, Protect, Release } from "@proply/contracts/accounting"
import type { StaffActor } from "@proply/contracts/appraisal"
import {
  Database,
  eq,
  tenancies,
  lettingInvoices,
  accountingAdjustments as accountingTable,
} from "@proply/db"
import { now } from "../platform"
import { adjustment, invoice, item } from "./invoices"
import { cash, credit, debit, post } from "./ledger"
import { record } from "./receipts"
import {
  denied,
  emit,
  fail,
  financial,
  locked,
  manager,
  missing,
  scope,
  tenancy,
  today,
} from "./shared"

export const remitDeposit = (actor: StaffActor, input: typeof Protect.Type) =>
  financial(actor, Protect, input, "protect", (ctx) =>
    Effect.gen(function* () {
      const db = yield* Database
      const bill = yield* invoice(ctx, input.invoiceId)
      if (bill.kind !== "deposit_invoice" || !bill.tenancyId || bill.status !== "paid")
        return yield* fail("Only a collected deposit can be protected.", "DEPOSIT_UNPAID", 412)
      if (input.reference.length > 40)
        return yield* fail("Use a scheme reference of up to 40 characters.")
      const t = yield* tenancy(ctx, bill.tenancyId)
      if (
        bill.protectedAt &&
        (bill.informationServedAt ||
          !input.informationServed ||
          bill.tdpReference !== input.reference ||
          bill.insured !== input.insured ||
          bill.tdpScheme !== input.scheme)
      )
        return yield* locked("Deposit already protected.")
      const time = yield* now
      const protectedAt = bill.protectedAt ?? time
      const informationServedAt = input.informationServed ? time : null
      if (!bill.protectedAt && !input.insured)
        yield* post(ctx, {
          propertyId: t.propertyId,
          tenancyId: t.id,
          sourceType: "deposit_to_tdp",
          sourceId: bill.id,
          description: input.reference,
          entryDate: yield* today,
          lines: [
            debit("deposit_held", bill.totalPence),
            cash("deposit_account", -bill.totalPence),
          ],
        })
      yield* db
        .update(lettingInvoices)
        .set({
          protectedAt,
          tdpReference: input.reference,
          tdpScheme: input.scheme,
          insured: input.insured,
          informationServedAt,
        })
        .where(eq(lettingInvoices.id, bill.id))
        .pipe(Effect.orDie)
      yield* db
        .update(tenancies)
        .set({
          depositProtectedAt: protectedAt,
          prescribedInfoServedAt: informationServedAt,
          tdpScheme: input.scheme.toLowerCase() + (input.insured ? "_insured" : "_custodial"),
          tdpReference: input.reference,
          version: t.version + 1,
        })
        .where(eq(tenancies.id, t.id))
        .pipe(Effect.orDie)
      yield* emit(ctx, "ledger", bill.id, "accounts.deposit.protected")
      yield* emit(ctx, "tenancy", t.id, "tenancy.deposit.protected")
      return bill.id
    }),
  )

export const applyHoldingDeposit = (actor: StaffActor, input: typeof Holding.Type) =>
  financial(actor, Holding, input, "holding", (ctx) =>
    Effect.gen(function* () {
      const db = yield* Database
      const { entryId, amountPence: amount, target } = input
      const q = db.$client
      yield* q`SELECT id FROM journal_entries WHERE id=${entryId} and branch_id=${ctx.branchId} FOR UPDATE`.pipe(
        Effect.orDie,
      )
      const original = yield* db.query.journalEntries
        .findFirst({ where: { ...scope(ctx), id: entryId, sourceType: "holding_deposit" } })
        .pipe(Effect.orDie)
      if (!original || !original.propertyId) return yield* missing("Holding deposit")
      const line = yield* db.query.journalLines
        .findFirst({
          where: { journalEntryId: entryId, account: "suspense", tag: "holding_deposit" },
        })
        .pipe(Effect.orDie)
      const used = yield* db.query.accountingAdjustments
        .findMany({ where: { ...scope(ctx), sourceId: entryId, kind: "holding_applied" } })
        .pipe(Effect.orDie)
      const reversed = yield* db.query.journalEntries
        .findFirst({ where: { reversesEntryId: entryId } })
        .pipe(Effect.orDie)
      if (reversed || !line || used.reduce((n, r) => n + r.amountPence, amount) > line.creditPence)
        return yield* locked("Holding deposit is unavailable.")
      const t = input.tenancyId ? yield* tenancy(ctx, input.tenancyId) : null
      if (
        (t && t.propertyId !== original.propertyId) ||
        (input.propertyId && input.propertyId !== original.propertyId) ||
        (t?.applicationId && t.applicationId !== original.sourceId)
      )
        return yield* missing("Application")
      const location = { propertyId: original.propertyId, tenancyId: t?.id ?? null }
      const entryDate = yield* today
      const lines = [debit("suspense", amount, "holding_deposit"), cash("deposit_account", -amount)]
      if (target === "retain")
        lines.push(cash("client_account", amount), credit("landlord_payable", amount))
      const journalEntryId = yield* post(ctx, {
        ...location,
        sourceId: entryId,
        sourceType: "holding_applied",
        entryDate,
        description: input.reference,
        lines,
      })
      yield* adjustment(ctx, {
        ...location,
        kind: "holding_applied",
        amountPence: amount,
        sourceId: entryId,
        journalEntryId,
      })
      if (target === "retain")
        yield* item(ctx, {
          ...location,
          id: journalEntryId,
          kind: "landlord_receipt",
          amountPence: amount,
          vatPence: 0n,
        })
      if (target === "rent" || target === "deposit") {
        if (!t) return yield* missing("Tenancy")
        return yield* record(ctx, {
          ...input,
          tenancyId: t.id,
          paymentDate: entryDate,
          kind: target === "rent" ? "rent_receipt" : "deposit_receipt",
        })
      }
      return journalEntryId
    }),
  )
export const releaseDeposit = (actor: StaffActor, input: typeof Release.Type) =>
  financial(actor, Release, input, "deposit_release", (ctx) =>
    Effect.gen(function* () {
      if (!manager(actor)) return yield* denied()
      const db = yield* Database
      const { amountPence: amount, recipient, fromDispute } = input
      const t = yield* tenancy(ctx, input.tenancyId)
      const location = { propertyId: t.propertyId, tenancyId: t.id }
      const insured = input.scheme === "insured"
      const bills = yield* db.query.lettingInvoices
        .findMany({
          where: {
            ...scope(ctx),
            tenancyId: t.id,
            kind: "deposit_invoice",
            status: "paid",
            insured,
            protectedAt: { isNotNull: true },
          },
        })
        .pipe(Effect.orDie)
      const changes = yield* db.query.accountingAdjustments
        .findMany({
          where: {
            ...scope(ctx),
            tenancyId: t.id,
            kind: { in: ["deposit_release", "deposit_disputed", "deposit_award"] },
          },
        })
        .pipe(Effect.orDie)
      const available =
        bills.reduce((n, b) => n + b.totalPence, 0n) -
        changes.reduce((n, c) => (c.kind === "deposit_award" ? n : n + c.amountPence), 0n)
      const disputed = changes.reduce(
        (n, c) =>
          n +
          (c.kind === "deposit_disputed"
            ? c.amountPence
            : c.kind === "deposit_award"
              ? -c.amountPence
              : 0n),
        0n,
      )
      if (
        (fromDispute ? disputed : available) < amount ||
        (fromDispute && recipient === "disputed")
      )
        return yield* locked("Insufficient deposit for this release.")
      const kind =
        recipient === "disputed"
          ? "deposit_disputed"
          : fromDispute
            ? "deposit_award"
            : "deposit_release"
      const source = fromDispute
        ? debit("suspense", amount, "disputed_deposit")
        : debit("deposit_held", amount)
      const lines =
        recipient === "disputed"
          ? [source, credit("suspense", amount, "disputed_deposit")]
          : [source, cash("deposit_account", -amount)]
      const entryDate = yield* today
      const journalEntryId = insured
        ? yield* post(ctx, {
            ...location,
            sourceType: "deposit_release",
            sourceId: t.id,
            entryDate,
            description: input.reference,
            lines,
          })
        : null
      const result = yield* db
        .insert(accountingTable)
        .values({
          ...scope(ctx),
          ...location,
          id: crypto.randomUUID(),
          sourceId: t.id,
          kind,
          amountPence: amount,
          journalEntryId,
        })
        .returning({ id: accountingTable.id })
        .pipe(Effect.orDie)
      const ref = result[0]?.id
      if (!ref) return yield* fail("Could not record release.")
      if (recipient === "arrears" || recipient === "landlord") {
        if (recipient === "arrears" && !input.invoiceId) return yield* missing("Arrears invoice")
        yield* record(ctx, {
          ...input,
          paymentDate: entryDate,
          kind: recipient === "arrears" ? "rent_receipt" : "landlord_receipt",
          allocations:
            recipient === "arrears" && input.invoiceId
              ? [{ invoiceId: input.invoiceId, amountPence: amount }]
              : [],
        })
      }
      yield* emit(ctx, "ledger", ref, "accounts.deposit.released", input.reference)
      return ref
    }),
  )
