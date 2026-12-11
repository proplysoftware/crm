import { Effect } from "effect"
import type { Command, RunRail } from "@proply/contracts/payouts"
import {
  and,
  asc,
  eq,
  inArray,
  isNull,
  payoutBanks,
  payoutOwners,
  sql,
  payoutItems,
  payoutReturns,
  payoutRuns,
  payoutStatements,
} from "@proply/db"
import { londonDate } from "../appraisal/domain/dates"
import { requireRole } from "../platform"
import { PAYOUTS as C } from "./config"
import { apportion, withholds, conflict, failure, invalid, missing, pounds, sum } from "./domain"
import { loadFile, readBank, saveFile } from "./files"
import { requireCash, unpaidCosts } from "./funds"
import { transfer, type Journal } from "./ledger"
import { currentBank, notify, ownerGate } from "./setup"
import {
  type Desk,
  type Statement,
  decodeSnapshot,
  digest,
  findStatement,
  freshBank,
  getPlan,
  invalidStored,
  lockProperties,
  makeId,
  result,
  signal,
  task,
} from "./shared"
import { dispatchStatement } from "./statements"

type Run = typeof payoutRuns.$inferSelect
type Item = typeof payoutItems.$inferSelect
type NewItem = typeof payoutItems.$inferInsert
const approval = () =>
  failure(
    "APPROVAL_REQUIRED",
    "An independent checker with the required role and approval limit must approve this run.",
  )
const blocked = () =>
  failure("HOLD", "Check the payee, bank verification, cooldown and compliance before proceeding.")
const ref = (itemId: string) =>
  ("P" + itemId.replaceAll("-", "")).slice(0, C.maxReferenceLength).toUpperCase()

const makeLine = Effect.fn("Payout.makeLine")(function* (
  ctx: Desk,
  row: Statement,
  runId: string,
  kind: Item["kind"],
  amount: bigint,
  sourceId: string,
  partyId: string | null,
  replacementFor: string | null = null,
) {
  const id = makeId()
  const bank = partyId ? yield* currentBank(ctx, partyId) : null
  if (kind !== "fee" && !bank) return yield* blocked()
  const name = bank ? (yield* readBank(bank.id, bank.sealed)).holder : "Office account"
  const line: NewItem = {
    ...ctx.scope,
    propertyId: row.propertyId,
    runId,
    id,
    kind,
    statementId: row.id,
    partyId,
    bankId: bank?.id ?? null,
    sourceId,
    amount,
    reference: ref(id),
    name,
    replacementFor,
  }
  return line
})

const guard = Effect.fn("Payout.guard")(function* (
  ctx: Desk,
  rows: Statement[],
  items: readonly NewItem[],
) {
  yield* freshBank(ctx)
  for (const propertyId of new Set(rows.map((row) => row.propertyId))) {
    yield* requireCash(ctx, propertyId)
    if (items.some((i) => i.propertyId === propertyId && i.kind === "contractor")) {
      const partial = yield* ctx.db.query.payoutCycles
        .findFirst({
          where: {
            ...ctx.scope,
            propertyId,
            lockedAt: { isNotNull: true },
            closedAt: { isNull: true },
          },
        })
        .pipe(Effect.orDie)
      if (partial)
        return yield* conflict("Finish the co-owner statements before paying contractor costs.")
    }
    const costs = yield* unpaidCosts(ctx, propertyId)
    if (
      items.some(
        (item) =>
          item.propertyId === propertyId &&
          item.kind !== "landlord" &&
          !costs.some(
            (cost) => cost.item.id === item.sourceId && cost.item.amountPence === item.amount,
          ),
      )
    )
      return yield* conflict(
        "A supplier bill or fee changed in Accounts. Review the run before continuing.",
      )
    const plan = yield* getPlan(ctx, propertyId)
    for (const row of rows.filter((s) => s.propertyId === propertyId)) {
      if (yield* ownerGate(ctx, plan, row.ownerId)) return yield* blocked()
    }
  }
  for (const item of items) {
    if (item.kind === "fee") {
      const office = yield* ctx.ledger.bank(ctx.actor, {
        branchId: ctx.scope.branchId,
        bank: "office_account",
      })
      if (!office.bankAccountId)
        return yield* failure(
          "BANK_UNAVAILABLE",
          "Configure the branch office account before sweeping fees.",
        )
    } else {
      if (!item.partyId || !item.bankId) return yield* blocked()
      const bank = yield* currentBank(ctx, item.partyId)
      if (!bank || bank.id !== item.bankId) return yield* blocked()
    }
  }
})

const batchRows = Effect.fn("Payout.batchRows")(function* (ctx: Desk, ids: readonly string[]) {
  const scope = and(
    eq(payoutStatements.organisationId, ctx.scope.organisationId),
    eq(payoutStatements.branchId, ctx.scope.branchId),
    inArray(payoutStatements.id, [...ids]),
  )
  const found = yield* ctx.db
    .select({ id: payoutStatements.propertyId })
    .from(payoutStatements)
    .where(scope)
    .pipe(Effect.orDie)
  if (found.length !== ids.length || !found.length) return yield* missing()
  yield* lockProperties(
    ctx,
    found.map((r) => r.id),
  )
  const rows = yield* ctx.db
    .select()
    .from(payoutStatements)
    .where(scope)
    .orderBy(asc(payoutStatements.propertyId), asc(payoutStatements.id))
    .for("update")
    .pipe(Effect.orDie)
  if (rows.length !== ids.length) return yield* missing()
  return rows
})
type BuildRun = Command<"createPaymentRun" | "createFeeSweepRun" | "reissuePayout">
export const createRun = Effect.fn("Payout.createRun")(function* (ctx: Desk, input: BuildRun) {
  const rail: typeof RunRail.Type = input["_tag"] === "createFeeSweepRun" ? "fee_sweep" : input.rail
  const ids = input["_tag"] === "reissuePayout" ? [input.statementId] : input.statementIds
  if (!ids.length || ids.length > C.maxItems || new Set(ids).size !== ids.length)
    return yield* invalid("Choose distinct statements within the batch limit.")
  const rows = yield* batchRows(ctx, ids)
  const items: NewItem[] = []
  const id = makeId()
  const properties = new Set<string>()
  for (const row of rows) {
    if (!row.finalizedAt || !row.number || row.hold)
      return yield* conflict("Only locked, unblocked statements can be batched.")
    if (input["_tag"] === "reissuePayout") {
      if (row.status !== "returned" || row.paymentId !== input.paymentId || row.runId)
        return yield* conflict("This return has already been claimed.")
      const item = yield* ctx.db.query.payoutItems
        .findFirst({
          where: {
            ...ctx.scope,
            statementId: row.id,
            id: input.paymentId,
            kind: "landlord",
            releasedAt: { isNotNull: true },
          },
        })
        .pipe(Effect.orDie)
      if (!item?.entryId || item.amount !== row.payout || !item.bankId) return yield* missing()
      const returned = yield* ctx.db.query.payoutReturns
        .findFirst({ where: { ...ctx.scope, itemId: item.id } })
        .pipe(Effect.orDie)
      const bank = yield* currentBank(ctx, row.ownerId)
      if (!returned || !bank || bank.id === item.bankId || bank.createdAt < returned.createdAt)
        return yield* blocked()
      items.push(
        yield* makeLine(ctx, row, id, "landlord", row.payout, row.id, row.ownerId, item.id),
      )
      continue
    }
    if (rail === "fee_sweep") {
      if (row.sweepId) return yield* conflict("A fee sweep already claims this statement.")
    } else {
      if (row.runId || !["finalized", "settled_zero"].includes(row.status))
        return yield* conflict("A payment run already claims this statement.")
      if (row.payout > 0n)
        items.push(yield* makeLine(ctx, row, id, "landlord", row.payout, row.id, row.ownerId))
    }
    if (!properties.has(row.propertyId)) {
      properties.add(row.propertyId)
      for (const { item, claimed, closed, cycleId } of yield* unpaidCosts(ctx, row.propertyId)) {
        if (!closed || claimed || item.kind !== (rail === "fee_sweep" ? "fee" : "contractor"))
          continue
        if (!rows.some((r) => r.cycleId === cycleId)) continue
        const linked = rows.find((r) => r.cycleId === cycleId)
        if (!linked || item.amountPence <= 0n) return yield* invalidStored()
        items.push(
          yield* makeLine(
            ctx,
            linked,
            id,
            rail === "fee_sweep" ? "fee" : "contractor",
            item.amountPence,
            item.id,
            rail === "fee_sweep" ? null : item.contractorId,
          ),
        )
      }
    }
  }
  if (
    !items.length ||
    items.length > C.maxItems ||
    rows.some((row) => !items.some((item) => item.statementId === row.id))
  )
    return yield* invalid(
      "Select statements with payable items. For a shared expense choose one co-owner.",
    )
  yield* guard(ctx, rows, items)
  const total = sum(items.map((i) => i.amount ?? 0n))
  const senior = total >= C.highBatch || items.some((i) => (i.amount ?? 0n) >= C.highValue)
  yield* ctx.db
    .insert(payoutRuns)
    .values({
      ...ctx.scope,
      id,
      rail,
      total,
      senior,
      status: "draft",
      maker: ctx.automated ? C.scheduledMaker : ctx.actor.userId,
    })
    .pipe(Effect.orDie)
  yield* ctx.db.insert(payoutItems).values(items).pipe(Effect.orDie)
  yield* ctx.db
    .update(payoutStatements)
    .set(rail === "fee_sweep" ? { sweepId: id } : { runId: id })
    .where(inArray(payoutStatements.id, [...ids]))
    .pipe(Effect.orDie)
  yield* signal(ctx, "accounts.payment_run.created", {
    id,
    amount: total,
    related: ids,
    reason: rail,
  })
  if (input["_tag"] === "reissuePayout")
    yield* signal(ctx, "accounts.payout.reissue_queued", {
      id: input.statementId,
      related: [id, input.paymentId],
    })
  return result(id, ids)
})

const checkLimit = Effect.fn("Payout.checkLimit")(function* (ctx: Desk, run: Run, userId: string) {
  const staff = yield* ctx.db.query.staffMemberships
    .findFirst({ where: { userId, organisationId: ctx.scope.organisationId } })
    .pipe(Effect.orDie)
  const limit = yield* ctx.db.query.payoutLimits
    .findFirst({ where: { ...ctx.scope, userId } })
    .pipe(Effect.orDie)
  if (
    !staff?.branchIds.includes(ctx.scope.branchId) ||
    !["accounts", "manager", "admin"].includes(staff.role) ||
    (run.senior && staff.role !== "admin") ||
    !limit ||
    limit.limit < run.total
  )
    return yield* approval()
})
const checkApprover = Effect.fn("Payout.checkApprover")(function* (
  ctx: Desk,
  run: Run,
  userId: string,
) {
  if (run.maker === userId) return yield* approval()
  if (run.senior) yield* checkLimit(ctx, run, run.maker)
  yield* checkLimit(ctx, run, userId)
})
const csvField = (value: string) => '"' + value.replaceAll('"', '""') + '"'
const exportBatch = Effect.fn("Payout.exportBatch")(function* (ctx: Desk, run: Run, items: Item[]) {
  const csv =
    run.rail === "fee_sweep"
      ? ["Source account,Office account,Reference,Amount GBP"]
      : ["Sort code,Account number,Account holder,Reference,Amount GBP"]
  for (const item of items) {
    if (run.rail === "fee_sweep") {
      const client = yield* freshBank(ctx)
      const office = yield* ctx.ledger.bank(ctx.actor, {
        branchId: ctx.scope.branchId,
        bank: "office_account",
      })
      if (
        !office.bankAccountId ||
        !client.bankAccountId ||
        office.bankAccountId === client.bankAccountId
      )
        return yield* blocked()
      csv.push(
        [client.bankAccountId, office.bankAccountId, item.reference, pounds(item.amount)]
          .map(csvField)
          .join(","),
      )
    } else {
      if (!item.partyId) return yield* blocked()
      const bank = yield* currentBank(ctx, item.partyId)
      if (!bank || item.bankId !== bank.id) return yield* blocked()
      const details = yield* readBank(bank.id, bank.sealed)
      csv.push(
        [
          details.sortCode,
          details.accountNumber,
          details.holder,
          item.reference,
          pounds(item.amount),
        ]
          .map(csvField)
          .join(","),
      )
    }
  }
  return Buffer.from(csv.join("\r\n") + "\r\n", "utf8")
})

const verifiedExport = Effect.fn("Payout.verifiedExport")(function* (
  ctx: Desk,
  run: Run,
  items: Item[],
) {
  if (
    !run.sha256 ||
    !items.length ||
    sum(items.map((i) => i.amount)) !== run.total ||
    digest(yield* exportBatch(ctx, run, items)) !== run.sha256
  )
    return yield* failure(
      "INTEGRITY_ERROR",
      "The payment instructions differ from the approved export.",
    )
  return yield* loadFile(ctx.scope.organisationId, run.id, "export", run.sha256)
})

const journalFor = Effect.fn("Payout.journalFor")(function* (
  ctx: Desk,
  item: Item,
  row: Statement,
  bankReference: string,
) {
  const snapshot = yield* decodeSnapshot(row)
  const tenancyIds = [
    ...new Set(snapshot.sources.flatMap((s) => (s.tenancyId ? [s.tenancyId] : []))),
  ]
  const tenancyId =
    item.kind === "landlord"
      ? tenancyIds.length === 1
        ? (tenancyIds[0] ?? null)
        : null
      : (snapshot.sources.find((s) => s.id === item.sourceId)?.tenancyId ?? null)
  const common = {
    propertyId: item.propertyId,
    branchId: ctx.scope.branchId,
    tenancyId,
    idempotencyKey: "disbursement:" + item.id,
    entryDate: ctx.today,
    description: item.reference + " " + bankReference,
  }
  const credit = { account: "client_bank", bank: "client_account" } as const
  const input: Journal =
    item.kind === "fee"
      ? {
          ...common,
          sourceId: item.sourceId,
          sourceType: "agency_fee_transfer",
          lines: transfer(item.amount, { account: "client_bank", bank: "office_account" }, credit),
        }
      : {
          ...common,
          sourceType: item.kind === "landlord" ? "landlord_payout" : "contractor_payout",
          sourceId: item.kind === "landlord" ? item.id : item.sourceId,
          lines: transfer(
            item.amount,
            {
              account: item.kind === "landlord" ? "landlord_payable" : "contractor_payable",
              partyId: item.partyId ?? undefined,
            },
            credit,
          ),
        }
  return yield* ctx.ledger.post(ctx.actor, input)
})

const applyPaidExpense = Effect.fn("Payout.applyPaidExpense")(function* (ctx: Desk, item: Item) {
  const { propertyId } = item
  const scope = { ...ctx.scope, propertyId }
  const review = yield* ctx.db.query.payoutDeductions
    .findFirst({
      where: { ...scope, itemId: item.sourceId, decision: "approved", allowable: true },
    })
    .pipe(Effect.orDie)
  if (!review) return
  const owners = yield* ctx.db.query.payoutOwners
    .findMany({ where: scope, orderBy: { partyId: "asc" } })
    .pipe(Effect.orDie)
  const amounts = apportion(item.amount, owners)
  for (const [index, owner] of owners.entries()) {
    const amount = amounts[index] ?? 0n
    if (!withholds(owner, ctx.today) || amount <= 0n) continue
    yield* ctx.db
      .update(payoutOwners)
      .set({ loss: sql`${payoutOwners.loss}+${amount}` })
      .where(and(eq(payoutOwners.propertyId, propertyId), eq(payoutOwners.partyId, owner.partyId)))
      .pipe(Effect.orDie)
    yield* signal(ctx, "accounts.nrl.expense_paid", {
      id: item.id,
      partyId: owner.partyId,
      propertyId,
      amount,
    })
  }
})

const complete = Effect.fn("Payout.complete")(function* (
  ctx: Desk,
  run: Run,
  rows: Statement[],
  items: Item[],
  bankReference: string,
) {
  const duplicate = yield* ctx.db.query.payoutRuns
    .findFirst({ where: { organisationId: ctx.scope.organisationId, bankReference } })
    .pipe(Effect.orDie)
  if (duplicate) return yield* conflict("That bank acknowledgement is already recorded.")
  const entries: string[] = []
  const bankPaymentIds: string[] = []
  const client = yield* ctx.ledger.bank(ctx.actor, {
    branchId: ctx.scope.branchId,
    bank: "client_account",
  })
  const office =
    run.rail === "fee_sweep"
      ? yield* ctx.ledger.bank(ctx.actor, { branchId: ctx.scope.branchId, bank: "office_account" })
      : null
  for (const item of items) {
    const row = rows.find((r) => r.id === item.statementId)
    if (!row || item.entryId) return yield* invalidStored()
    const entry = yield* journalFor(ctx, item, row, bankReference)
    entries.push(entry.id)
    if (item.kind === "contractor") yield* applyPaidExpense(ctx, item)
    yield* ctx.db
      .update(payoutItems)
      .set({ entryId: entry.id })
      .where(eq(payoutItems.id, item.id))
      .pipe(Effect.orDie)
    const movements = yield* ctx.db.query.bankPayments
      .findMany({
        where: {
          ...ctx.scope,
          propertyId: item.propertyId,
          journalEntryId: entry.id,
          kind:
            item.kind === "fee"
              ? "agency_fee_transfer"
              : item.kind === "contractor"
                ? "contractor_payout"
                : "landlord_payout",
          amountPence: item.amount,
        },
        columns: { id: true, bankAccountId: true, direction: true },
      })
      .pipe(Effect.orDie)
    const debit = movements.find(
      (p) => p.bankAccountId === client.bankAccountId && p.direction === "out",
    )
    const credit = movements.find(
      (p) => p.bankAccountId === office?.bankAccountId && p.direction === "in",
    )
    if (
      !debit ||
      (item.kind === "fee" ? !credit || movements.length !== 2 : movements.length !== 1)
    )
      return yield* invalidStored()
    bankPaymentIds.push(...movements.map((p) => p.id))
    if (item.kind === "landlord") {
      yield* ctx.db
        .update(payoutStatements)
        .set({ status: "paid", paymentId: item.id, settledAt: ctx.at })
        .where(eq(payoutStatements.id, row.id))
        .pipe(Effect.orDie)
      yield* signal(ctx, "accounts.payout.settled", {
        id: row.id,
        amount: item.amount,
        partyId: row.ownerId,
        related: [item.id, entry.id],
        bankPaymentId: debit.id,
      })
      yield* dispatchStatement(ctx, row, !!item.replacementFor)
    }
  }
  yield* ctx.db
    .update(payoutRuns)
    .set({ status: "completed", confirmedAt: ctx.at, bankReference })
    .where(eq(payoutRuns.id, run.id))
    .pipe(Effect.orDie)
  yield* signal(
    ctx,
    run.rail === "fee_sweep" ? "accounts.fee_sweep.completed" : "accounts.payment_run.completed",
    { id: run.id, amount: run.total, related: entries, bankPaymentIds, reason: bankReference },
  )
  return result(run.id, entries)
})

type ChangeRun = Command<
  | "submitPaymentRun"
  | "approveAndExportBacs"
  | "cancelPaymentRun"
  | "rejectPaymentRun"
  | "confirmFeeSweep"
  | "confirmPaymentRun"
>
export const changeRun = Effect.fn("Payout.changeRun")(function* (ctx: Desk, input: ChangeRun) {
  const id = input.runId
  const [run] = yield* ctx.db
    .select()
    .from(payoutRuns)
    .where(
      and(
        eq(payoutRuns.id, id),
        eq(payoutRuns.branchId, ctx.scope.branchId),
        eq(payoutRuns.organisationId, ctx.scope.organisationId),
      ),
    )
    .for("update")
    .pipe(Effect.orDie)
  if (!run) return yield* missing()
  if (run.status === "completed" || run.status === "cancelled")
    return yield* conflict("This run is closed.")
  const items = yield* ctx.db
    .select()
    .from(payoutItems)
    .where(and(eq(payoutItems.runId, id), isNull(payoutItems.releasedAt)))
    .orderBy(asc(payoutItems.id))
    .for("update")
    .pipe(Effect.orDie)
  const rows = yield* batchRows(ctx, [...new Set(items.map((i) => i.statementId))])
  const sweep = run.rail === "fee_sweep"
  if (
    !items.length ||
    sum(items.map((i) => i.amount)) !== run.total ||
    rows.some((r) => (sweep ? r.sweepId : r.runId) !== id)
  )
    return yield* invalidStored()
  if (input["_tag"] === "cancelPaymentRun" || input["_tag"] === "rejectPaymentRun") {
    const reject = input["_tag"] === "rejectPaymentRun"
    if (reject && (run.status !== "awaiting_dual_approval" || ctx.actor.userId === run.maker))
      return yield* approval()
    if (!reject && (run.status !== "draft" || run.maker !== ctx.actor.userId))
      yield* requireRole(ctx.actor, ["manager", "admin"])
    if (run.status === "exported" && (input["_tag"] !== "cancelPaymentRun" || !input.unsubmitted))
      return yield* conflict(
        "Verify that the bank has no pending submission before cancelling an export.",
      )
    if (run.confirmedAt || run.bankReference)
      return yield* conflict("A confirmed run cannot be cancelled.")
    yield* ctx.db
      .update(payoutRuns)
      .set({ status: "cancelled", cancelReason: input.reason })
      .where(eq(payoutRuns.id, id))
      .pipe(Effect.orDie)
    yield* ctx.db
      .update(payoutItems)
      .set({ releasedAt: ctx.at })
      .where(eq(payoutItems.runId, id))
      .pipe(Effect.orDie)
    yield* ctx.db
      .update(payoutStatements)
      .set(sweep ? { sweepId: null } : { runId: null })
      .where(
        inArray(
          payoutStatements.id,
          rows.map((r) => r.id),
        ),
      )
      .pipe(Effect.orDie)
    yield* signal(
      ctx,
      reject ? "accounts.payment_run.rejected" : "accounts.payment_run.cancelled",
      { id, reason: input.reason },
    )
    return result(id)
  }
  yield* guard(ctx, rows, items)
  if (input["_tag"] === "submitPaymentRun") {
    if (
      run.status !== "draft" ||
      (run.maker !== C.scheduledMaker && run.maker !== ctx.actor.userId)
    )
      return yield* conflict("Only the maker can submit their draft.")
    if (run.senior) yield* checkLimit(ctx, run, ctx.actor.userId)
    yield* ctx.db
      .update(payoutRuns)
      .set({ status: "awaiting_dual_approval", submittedAt: ctx.at, maker: ctx.actor.userId })
      .where(eq(payoutRuns.id, id))
      .pipe(Effect.orDie)
    yield* signal(ctx, "accounts.payment_run.submitted", { id, amount: run.total })
    yield* task(
      ctx,
      "check:" + id,
      "Review payment run",
      run.senior ? "Administrator approval required." : "Independent approval required.",
    )
    return result(id)
  }
  if (input["_tag"] === "approveAndExportBacs") {
    if (run.status !== "awaiting_dual_approval")
      return yield* conflict("Submit the run before approval.")
    yield* checkApprover(ctx, run, ctx.actor.userId)
    const bytes = yield* exportBatch(ctx, run, items)
    const sha256 = yield* saveFile(ctx, id, "export", run.rail + "-" + id + ".csv", bytes)
    yield* ctx.db
      .update(payoutRuns)
      .set({ status: "exported", approvedAt: ctx.at, checker: ctx.actor.userId, sha256 })
      .where(eq(payoutRuns.id, id))
      .pipe(Effect.orDie)
    yield* signal(ctx, "accounts.payment_run.exported", { id, amount: run.total, sha256 })
    return result(id)
  }
  if (run.status !== "exported" || !run.checker || sweep !== (input["_tag"] === "confirmFeeSweep"))
    return yield* conflict("Select the correct exported run to confirm.")
  if (![run.maker, run.checker].includes(ctx.actor.userId)) return yield* approval()
  if (input.sha256 !== run.sha256)
    return yield* failure("INTEGRITY_ERROR", "The bank file does not match the approved export.")
  yield* checkApprover(ctx, run, run.checker)
  yield* verifiedExport(ctx, run, items)
  return yield* complete(ctx, run, rows, items, input.bankReference)
})

export const recordReturn = Effect.fn("Payout.recordReturn")(function* (
  ctx: Desk,
  input: Command<"recordBacsReturn">,
) {
  const item = yield* ctx.db.query.payoutItems
    .findFirst({ where: { ...ctx.scope, id: input.paymentId, kind: "landlord" } })
    .pipe(Effect.orDie)
  if (!item?.entryId || !item.bankId || !item.partyId) return yield* missing()
  const row = yield* findStatement(ctx, item.statementId)
  if (row.paymentId !== item.id || row.status !== "paid" || !row.settledAt || item.releasedAt)
    return yield* conflict("Only a current, confirmed payment can be returned.")
  if (input.date > ctx.today || input.date < londonDate(row.settledAt))
    return yield* invalid("Choose a return date on or after submission and no later than today.")
  const duplicate = yield* ctx.db.query.payoutReturns
    .findFirst({
      where: { organisationId: ctx.scope.organisationId, reference: input.bankReference },
    })
    .pipe(Effect.orDie)
  if (duplicate) return yield* conflict("This return reference is already recorded.")
  const id = makeId()
  const original = yield* ctx.db.query.journalEntries
    .findFirst({
      where: { ...ctx.scope, id: item.entryId, sourceId: item.id, sourceType: "landlord_payout" },
    })
    .pipe(Effect.orDie)
  if (!original) return yield* missing()
  const payment = yield* ctx.db.query.bankPayments
    .findFirst({
      where: {
        ...ctx.scope,
        journalEntryId: original.id,
        propertyId: item.propertyId,
        kind: "landlord_payout",
        direction: "out",
      },
    })
    .pipe(Effect.orDie)
  const reversal = yield* ctx.db.query.journalEntries
    .findFirst({ where: { ...ctx.scope, reversesEntryId: original.id } })
    .pipe(Effect.orDie)
  if (!payment || reversal || payment.amountPence !== item.amount)
    return yield* conflict("Check the original bank payment before recording a return.")
  const common = {
    propertyId: item.propertyId,
    branchId: ctx.scope.branchId,
    tenancyId: original.tenancyId,
    entryDate: input.date,
    sourceType: "bacs_return" as const,
    sourceId: item.id,
    description: input.bankReference + " " + input.code,
  }
  const suspense = { account: "suspense", tag: "bacs_return_suspense" } as const
  const inbound = yield* ctx.ledger.post(ctx.actor, {
    ...common,
    idempotencyKey: "bounce:" + item.id,
    lines: transfer(item.amount, { account: "client_bank", bank: "client_account" }, suspense),
  })
  const restore = yield* ctx.ledger.post(ctx.actor, {
    ...common,
    idempotencyKey: "restore:" + item.id,
    lines: transfer(item.amount, suspense, { account: "landlord_payable", partyId: item.partyId }),
  })
  yield* ctx.db
    .insert(payoutReturns)
    .values({
      ...ctx.scope,
      id,
      itemId: item.id,
      entryId: inbound.id,
      restoreEntryId: restore.id,
      date: input.date,
      code: input.code,
      reference: input.bankReference,
    })
    .pipe(Effect.orDie)
  yield* ctx.db
    .update(payoutBanks)
    .set({ status: "rejected_by_bank", returnCode: input.code })
    .where(eq(payoutBanks.id, item.bankId))
    .pipe(Effect.orDie)
  yield* ctx.db
    .update(payoutItems)
    .set({ releasedAt: ctx.at })
    .where(eq(payoutItems.id, item.id))
    .pipe(Effect.orDie)
  yield* ctx.db
    .update(payoutStatements)
    .set({ status: "returned", runId: null })
    .where(eq(payoutStatements.id, row.id))
    .pipe(Effect.orDie)
  yield* task(
    ctx,
    "return:" + item.id,
    "Returned landlord payment",
    "Verify replacement details for " + row.number,
  )
  yield* notify(
    ctx,
    row.ownerId,
    id,
    "Landlord payment returned",
    "Your bank returned the payment for " +
      row.number +
      ". Contact the agency using its usual phone number.",
  )
  yield* signal(ctx, "accounts.payout.returned_by_bank", {
    id,
    partyId: row.ownerId,
    amount: item.amount,
    reason: input.code,
    related: [item.id, inbound.id, restore.id],
  })
  return result(id, [inbound.id, restore.id])
})

export const exportFile = Effect.fn("Payout.exportFile")(function* (ctx: Desk, id: string) {
  const [run] = yield* ctx.db
    .select()
    .from(payoutRuns)
    .where(
      and(
        eq(payoutRuns.id, id),
        eq(payoutRuns.branchId, ctx.scope.branchId),
        eq(payoutRuns.organisationId, ctx.scope.organisationId),
      ),
    )
    .for("update")
    .pipe(Effect.orDie)
  if (
    !run ||
    run.status !== "exported" ||
    !run.checker ||
    ![run.maker, run.checker].includes(ctx.actor.userId)
  )
    return yield* missing()
  const items = yield* ctx.db.query.payoutItems
    .findMany({
      where: { ...ctx.scope, runId: id, releasedAt: { isNull: true } },
      orderBy: { id: "asc" },
    })
    .pipe(Effect.orDie)
  const rows = yield* batchRows(ctx, [...new Set(items.map((i) => i.statementId))])
  yield* checkApprover(ctx, run, run.checker)
  yield* guard(ctx, rows, items)
  const file = yield* verifiedExport(ctx, run, items)
  yield* signal(ctx, "accounts.payment_run.downloaded", { id, sha256: file.sha256 })
  return file
})
