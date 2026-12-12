import { Effect, Schema } from "effect"
import {
  SequenceRows,
  Snapshot,
  StoredItems,
  type Command,
  type HoldReason,
  StatementItem,
} from "@proply/contracts/payouts"
import { and, eq, payoutCycles, payoutOwners, payoutSchedules, payoutStatements } from "@proply/db"
import { publicLinks } from "../appraisal/services/messages"
import { requireRole } from "../platform"
import { PAYOUTS as C } from "./config"
import {
  apportion,
  computeLandlordPayoutWaterfall,
  conflict,
  failure,
  invalid,
  missing,
  sharesValid,
  sum,
  insufficient,
} from "./domain"
import { saveFile, statementPdf } from "./files"
import { requireCash } from "./funds"
import { transfer } from "./ledger"
import { nextDue } from "./schedule"
import { managedVacancy, notify, occupants, ownerGate, payeeFor, setDue } from "./setup"
import {
  type Desk,
  type ScheduleRow,
  type Statement,
  type Cycle,
  decodeItems,
  decodeSnapshot,
  fingerprint,
  findStatement,
  freshBank,
  getPlan,
  invalidStored,
  lockProperties,
  makeId,
  result,
  signal,
  task,
  topUpRef,
} from "./shared"

const changed = () =>
  failure(
    "VERSION_CONFLICT",
    "Statement inputs changed. Refresh the draft and review the updated amounts.",
  )
const held = () => failure("HOLD", "Resolve the outstanding hold and refresh this statement first.")

const liveItems = Effect.fn("Payout.liveItems")(function* (
  ctx: Desk,
  plan: ScheduleRow,
  through: string,
  topUp: boolean,
) {
  const propertyId = plan.propertyId
  const rows = yield* ctx.ledger.items(ctx.actor, { branchId: ctx.scope.branchId, propertyId })
  const sources = rows
    .filter(
      (i) => i.date <= through || (topUp && i.kind === "landlord_receipt" && i.date <= ctx.today),
    )
    .toSorted((a, b) => a.id.localeCompare(b.id))
  if (new Set(sources.map((s) => s.id)).size !== sources.length) return yield* invalidStored()
  const tenancyIds = [...new Set(sources.flatMap((s) => (s.tenancyId ? [s.tenancyId] : [])))]
  const permitted = tenancyIds.length
    ? yield* ctx.db.query.tenancies
        .findMany({
          where: {
            ...ctx.scope,
            propertyId,
            id: { in: tenancyIds },
            instructionId: plan.instructionId,
            archivedAt: { isNull: true },
          },
        })
        .pipe(Effect.orDie)
    : []
  if (permitted.length !== tenancyIds.length)
    return yield* invalid("An allocation belongs to another tenancy or agreement.")
  const feeIds = sources
    .filter((item) => item.kind === "fee" && item.amountPence > 0n && item.pairedDemandId)
    .map((item) => item.id)
  const cancelled = feeIds.length
    ? yield* ctx.db.query.lettingInvoices
        .findMany({
          where: { ...ctx.scope, propertyId, id: { in: feeIds }, status: "cancelled" },
          columns: { id: true },
        })
        .pipe(Effect.orDie)
    : []
  const validSource = Schema.is(StatementItem)
  for (const source of sources) {
    const { kind, amountPence, vatPence } = source
    if (
      source.propertyId !== propertyId ||
      !validSource(source) ||
      (amountPence >= 0n
        ? vatPence < 0n || vatPence > amountPence
        : vatPence > 0n || vatPence < amountPence)
    )
      return yield* invalidStored()
    if (
      kind === "fee" &&
      amountPence > 0n &&
      source.pairedDemandId &&
      (!source.pairedDemandClearedPence || !source.pairedDemandTotalPence) &&
      !cancelled.some((i) => i.id === source.id)
    )
      return yield* conflict(
        "A fee includes unpaid rent. Split the invoice against cleared receipts in Accounts.",
      )
  }
  return sources
})

const receiptOwners = Effect.fn("Payout.receiptOwners")(function* (
  ctx: Desk,
  propertyId: string,
  sources: readonly StatementItem[],
  owners: readonly { partyId: string }[],
) {
  const receipts = sources.filter((s) => s.kind === "landlord_receipt")
  const byItem = new Map<string, string>()
  const byOwner = new Map<string, bigint>()
  if (!receipts.length) return { byItem, byOwner }
  const where = { ...ctx.scope, propertyId }
  const credits = receipts.filter((i) => i.amountPence > 0n).map((i) => i.id)
  const debits = receipts.filter((i) => i.amountPence < 0n).map((i) => i.id)
  const reversals = debits.length
    ? yield* ctx.db.query.bankPayments
        .findMany({
          where: {
            ...where,
            journalEntryId: { in: debits },
            originalReceiptId: { isNotNull: true },
          },
        })
        .pipe(Effect.orDie)
    : []
  const ids = [
    ...credits,
    ...reversals.flatMap((r) => (r.originalReceiptId ? [r.originalReceiptId] : [])),
  ]
  const payments = ids.length
    ? yield* ctx.db.query.bankPayments
        .findMany({
          where: { ...where, id: { in: ids }, kind: "landlord_receipt", direction: "in" },
        })
        .pipe(Effect.orDie)
    : []
  const requests = yield* ctx.db.query.payoutStatements
    .findMany({
      where: { ...where, topUp: { isNotNull: true }, status: { ne: "deleted" } },
      columns: { id: true, ownerId: true },
    })
    .pipe(Effect.orDie)
  for (const receipt of receipts) {
    const paymentId =
      receipt.amountPence < 0n
        ? reversals.find((r) => r.journalEntryId === receipt.id)?.originalReceiptId
        : receipt.id
    const payment = payments.find((p) => p.id === paymentId)
    if (
      !payment ||
      payment.tenancyId !== receipt.tenancyId ||
      payment.amountPence !==
        (receipt.amountPence < 0n ? -receipt.amountPence : receipt.amountPence)
    )
      return yield* invalidStored()
    const ref = payment.reference.trim().toUpperCase()
    const matches = requests.filter((r) => topUpRef(r.id) === ref)
    const ownerId =
      matches.length === 1
        ? matches[0]?.ownerId
        : owners.length === 1 && receipt.tenancyId !== null && !ref.startsWith("TOP-")
          ? owners[0]?.partyId
          : undefined
    if (!ownerId || !owners.some((o) => o.partyId === ownerId))
      return yield* conflict("Match the landlord receipt to a single top-up reference in Accounts.")
    byItem.set(receipt.id, ownerId)
    byOwner.set(ownerId, (byOwner.get(ownerId) ?? 0n) + receipt.amountPence)
  }
  return { byItem, byOwner }
})

const assess = Effect.fn("Payout.assess")(function* (
  ctx: Desk,
  plan: ScheduleRow,
  cutoff: string,
  final: boolean,
  topUp: boolean,
) {
  const { propertyId } = plan
  const [property] = yield* lockProperties(ctx, [propertyId])
  if (!property || property.archivedAt || !plan.due)
    return yield* conflict("The payout agreement is not active.")
  const active = yield* occupants(ctx, propertyId)
  if (
    !active.length &&
    (plan.service !== "fully_managed" ||
      (yield* managedVacancy(ctx, propertyId))?.id !== plan.instructionId)
  )
    return yield* conflict("Verify the signed management agreement for this vacant property.")
  if (active.some((t) => t.instructionId !== plan.instructionId || t.serviceLevel !== plan.service))
    return yield* conflict("The active tenancy does not match the payout agreement.")
  if (final && (active.some((t) => t.status !== "ending") || plan.retention > 0n))
    return yield* conflict("End all tenancies and release outstanding retentions first.")
  const where = { ...ctx.scope, propertyId }
  const owners = yield* ctx.db.query.payoutOwners
    .findMany({ where, orderBy: { partyId: "asc" } })
    .pipe(Effect.orDie)
  if (!sharesValid(owners)) return yield* invalidStored()
  const sources = yield* liveItems(ctx, plan, cutoff, topUp)
  if (plan.service === "let_only" && !sources.some((s) => s.kind === "rent" && s.amountPence > 0n))
    return yield* conflict("Move-in funds have not cleared.")
  const reviews = yield* ctx.db.query.payoutDeductions.findMany({ where }).pipe(Effect.orDie)
  let dispute = false,
    allowable = 0n
  for (const item of sources) {
    if (item.kind !== "contractor") continue
    const review = reviews.find((r) => r.itemId === item.id && r.fingerprint === fingerprint(item))
    if (
      review?.decision !== "approved" ||
      plan.service === "let_only" ||
      (!item.paid && !item.contractorId)
    )
      dispute = true
    if (review?.allowable && item.paid) allowable += item.amountPence
  }
  const total = (kind: StatementItem["kind"]) =>
    sum(sources.filter((i) => i.kind === kind).map((i) => i.amountPence))
  const vat = sum(sources.filter((i) => i.kind === "fee").map((i) => i.vatPence))
  const taxableOther = total("recharge") + total("adjustment")
  const receipts = yield* receiptOwners(ctx, propertyId, sources, owners)
  const amounts = computeLandlordPayoutWaterfall({
    owners,
    date: cutoff,
    rent: total("rent"),
    other: taxableOther,
    ownerReceipts: receipts.byOwner,
    taxableOther,
    fee: total("fee") - vat,
    vat,
    expenses: total("contractor"),
    allowable,
    minimumBalance: plan.minimumBalance,
    retention: plan.retention,
    threshold: plan.threshold,
    final: final || plan.service === "let_only",
  })
  const lines = owners.map(() => new Array<(typeof Snapshot.Type.sources)[number]>())
  const distributed = new Map<string, bigint>()
  for (const item of sources) {
    const recipient = receipts.byItem.get(item.id)
    if (recipient) {
      const i = owners.findIndex((o) => o.partyId === recipient)
      lines[i]?.push({
        id: item.id,
        kind: item.kind,
        amount: item.amountPence,
        date: item.date,
        tenancyId: item.tenancyId,
      })
      continue
    }
    const allocate = (key: string, value: bigint) => {
      const start = distributed.get(key) ?? 0n
      const prior = apportion(start, owners)
      const end = apportion(start + value, owners)
      distributed.set(key, start + value)
      return end.map((n, i) => n - (prior[i] ?? 0n))
    }
    const gross =
      item.kind === "fee" || item.kind === "contractor" ? -item.amountPence : item.amountPence
    const shares = allocate(
      item.kind === "contractor"
        ? "expenses"
        : item.kind === "fee"
          ? "fee"
          : item.kind === "rent"
            ? "rent"
            : "other",
      item.kind === "fee" ? gross + item.vatPence : gross,
    )
    const taxes = item.kind === "fee" ? allocate("vat", -item.vatPence) : []
    for (const [i, share] of shares.entries())
      lines[i]?.push({
        id: item.id,
        kind: item.kind,
        amount: share + (taxes[i] ?? 0n),
        date: item.date,
        tenancyId: item.tenancyId,
      })
  }
  const drafts = yield* Effect.forEach(owners, (owner, i) =>
    Effect.gen(function* () {
      const breakdown = amounts[i]
      if (!breakdown) return yield* invalidStored()
      const payee = yield* payeeFor(ctx, owner.partyId)
      const snapshot: Snapshot = {
        owner: payee.name,
        address: [property.line1, property.town, property.postcode].join(", "),
        shareBps: owner.shareBps,
        breakdown,
        sources: lines[i] ?? [],
        final,
      }
      const gate = yield* ownerGate(ctx, plan, owner.partyId)
      const hold: HoldReason | null =
        gate ??
        (dispute ? "dispute_retention" : breakdown.available < 0n ? "negative_balance" : null)
      const encoded = yield* Schema.encodeEffect(Snapshot)(snapshot).pipe(
        Effect.mapError(invalidStored),
      )
      return {
        ownerId: owner.partyId,
        snapshot: encoded,
        revision: fingerprint({ snapshot: encoded, sources }),
        hold,
        payout: breakdown.payout,
        status: hold ? ("held" as const) : ("draft" as const),
      }
    }),
  )
  const encoded = yield* Schema.encodeEffect(StoredItems)(sources).pipe(
    Effect.mapError(invalidStored),
  )
  return { drafts, sources, encoded }
})

const flagHold = Effect.fn("Payout.hold")(function* (ctx: Desk, row: Statement) {
  if (!row.hold) return
  yield* signal(ctx, "accounts.statement.held", {
    id: row.id,
    propertyId: row.propertyId,
    partyId: row.ownerId,
    reason: row.hold,
  })
  yield* task(
    ctx,
    "hold:" + row.id + ":" + row.hold,
    "Review landlord statement",
    row.hold.replaceAll("_", " ") + " for " + row.id,
  )
})

export const generateStatement = Effect.fn("Payout.generate")(function* (
  ctx: Desk,
  input: Command<"generateStatement">,
  scheduled = false,
) {
  const { propertyId, cutoff, final } = input
  if (cutoff > ctx.today) return yield* invalid("Choose a cutoff no later than today.")
  yield* lockProperties(ctx, [propertyId])
  const plan = yield* getPlan(ctx, propertyId)
  if (plan.lastCutoff && cutoff < plan.lastCutoff)
    return yield* invalid("The cutoff precedes a locked statement.")
  const where = { ...ctx.scope, propertyId }
  const open = yield* ctx.db.query.payoutCycles
    .findFirst({ where: { ...where, closedAt: { isNull: true } } })
    .pipe(Effect.orDie)
  if (open) return yield* conflict("Finish the current statement cycle first.")
  yield* freshBank(ctx)
  const { drafts, sources, encoded } = yield* assess(ctx, plan, cutoff, final, false)
  if (!final && !sources.length && !drafts.some((d) => d.payout > 0n)) {
    if (scheduled && (!plan.emitZero || plan.cadence === "on_receipt")) {
      if (plan.cadence !== "on_receipt" && plan.due) yield* advance(ctx, plan, cutoff, false)
      return result(propertyId)
    }
    if (plan.lastCutoff === cutoff || plan.cadence === "on_receipt")
      return yield* conflict("No new cleared items are available.")
  }
  const cycleId = makeId()
  yield* ctx.db
    .insert(payoutCycles)
    .values({ ...where, id: cycleId, cutoff, final, sources: encoded })
    .pipe(Effect.orDie)
  const rows = yield* ctx.db
    .insert(payoutStatements)
    .values(drafts.map((d) => ({ ...where, ...d, cycleId, id: makeId(), cutoff })))
    .returning()
    .pipe(Effect.orDie)
  for (const row of rows) {
    yield* signal(ctx, "accounts.statement.draft_created", {
      id: row.id,
      propertyId,
      partyId: row.ownerId,
      amount: row.payout,
    })
    yield* flagHold(ctx, row)
  }
  return result(
    rows[0]?.id ?? cycleId,
    rows.map((r) => r.id),
  )
})

const advance = Effect.fn("Payout.advance")(function* (
  ctx: Desk,
  plan: ScheduleRow,
  cutoff: string,
  final: boolean,
) {
  let due = plan.due
  if (final || plan.cadence === "move_in_only") due = null
  else if (due && plan.cadence !== "on_receipt") {
    do {
      due = nextDue(due, plan.cadence, plan.firstDue)
    } while (due && due <= cutoff)
  }
  yield* ctx.db
    .update(payoutSchedules)
    .set({ due, lastCutoff: cutoff })
    .where(eq(payoutSchedules.propertyId, plan.propertyId))
    .pipe(Effect.orDie)
  yield* setDue(ctx, plan.propertyId, due, final ? 0n : plan.minimumBalance)
  yield* signal(ctx, "accounts.payout_schedule.advanced", {
    id: plan.propertyId,
    reason: due ?? "complete",
  })
})

const refresh = Effect.fn("Payout.refresh")(function* (
  ctx: Desk,
  plan: ScheduleRow,
  cycle: Cycle,
  rows: Statement[],
) {
  const updated = cycle.lockedAt
    ? null
    : yield* assess(
        ctx,
        plan,
        cycle.cutoff,
        cycle.final,
        rows.some((r) => r.topUp !== null),
      )
  if (updated)
    yield* ctx.db
      .update(payoutCycles)
      .set({ sources: updated.encoded })
      .where(eq(payoutCycles.id, cycle.id))
      .pipe(Effect.orDie)
  for (const row of rows) {
    if (row.finalizedAt) continue
    const draft = updated?.drafts.find((d) => d.ownerId === row.ownerId)
    const retainProof = row.carryProof && (!draft || draft.revision === row.revision)
    const gate = yield* ownerGate(ctx, plan, row.ownerId)
    const negative = (yield* decodeSnapshot(row)).breakdown.available < 0n
    const reason = gate ?? (draft ? draft.hold : negative ? "negative_balance" : null)
    const hold = reason === "negative_balance" && retainProof ? null : reason
    if (ctx.automated && hold === row.hold && (!draft || draft.revision === row.revision)) continue
    const [saved] = yield* ctx.db
      .update(payoutStatements)
      .set({
        ...draft,
        carryProof: retainProof ? row.carryProof : null,
        hold,
        status: hold ? "held" : "draft",
      })
      .where(eq(payoutStatements.id, row.id))
      .returning()
      .pipe(Effect.orDie)
    if (!saved) return yield* missing()
    if (hold && hold !== row.hold) yield* flagHold(ctx, saved)
    yield* signal(
      ctx,
      row.hold && !hold ? "accounts.statement.hold_released" : "accounts.statement.refreshed",
      { id: row.id, amount: saved.payout, reason: row.hold ?? "draft" },
    )
  }
})

const reference = Effect.fn("Payout.reference")(function* (ctx: Desk) {
  const q = ctx.db.$client
  const year = ctx.today.slice(0, 4)
  const [row] =
    yield* q`INSERT INTO reference_sequences (organisation_id,name,value) VALUES (${ctx.scope.organisationId},${"STMT-" + year},1) ON CONFLICT (organisation_id,name) DO UPDATE SET value=reference_sequences.value+1 RETURNING value`.pipe(
      Effect.flatMap(Schema.decodeUnknownEffect(SequenceRows)),
      Effect.mapError(invalidStored),
    )
  if (!row) return yield* invalidStored()
  return "STMT-" + year + "-" + String(row.value).padStart(C.seriesWidth, "0")
})

export const dispatchStatement = Effect.fn("Payout.dispatch")(function* (
  ctx: Desk,
  row: Statement,
  replacement = false,
) {
  const links = yield* publicLinks
  const subject = (replacement ? "Replacement remittance for " : "Landlord statement ") + row.number
  yield* notify(
    ctx,
    row.ownerId,
    row.id,
    subject,
    subject +
      " is ready. Sign in to your landlord portal to view your statement and payment details. " +
      links.residentUrl +
      "/#landlord-statements",
  )
})

type Review = Command<
  | "releaseStatementHold"
  | "deleteDraftStatement"
  | "finalizeStatement"
  | "requestLandlordTopUp"
  | "recordClearedTopUp"
  | "confirmDeficitCarryForward"
>
export const review = Effect.fn("Payout.review")(function* (ctx: Desk, input: Review) {
  const row = yield* findStatement(ctx, input.statementId)
  if (row.finalizedAt || row.status === "deleted")
    return yield* conflict("A locked or deleted statement cannot be changed.")
  const { id, cycleId, propertyId, ownerId } = row
  const plan = yield* getPlan(ctx, propertyId)
  const cycle = yield* ctx.db.query.payoutCycles
    .findFirst({ where: { ...ctx.scope, id: cycleId, closedAt: { isNull: true } } })
    .pipe(Effect.orDie)
  if (!cycle) return yield* missing()
  const rows = yield* ctx.db.query.payoutStatements
    .findMany({ where: { ...ctx.scope, cycleId } })
    .pipe(Effect.orDie)
  if (input["_tag"] === "deleteDraftStatement") {
    if (cycle.lockedAt) return yield* conflict("A co-owner already locked this cycle.")
    if (rows.some((r) => r.topUp !== null))
      return yield* conflict(
        "A funds request is linked to these drafts. Keep the payment reference available.",
      )
    yield* ctx.db
      .update(payoutStatements)
      .set({ status: "deleted" })
      .where(eq(payoutStatements.cycleId, cycleId))
      .pipe(Effect.orDie)
    yield* ctx.db
      .update(payoutCycles)
      .set({ closedAt: ctx.at })
      .where(eq(payoutCycles.id, cycleId))
      .pipe(Effect.orDie)
    for (const r of rows) yield* signal(ctx, "accounts.statement.deleted", { id: r.id, propertyId })
    return result(id)
  }
  yield* freshBank(ctx)
  if (input["_tag"] === "releaseStatementHold") {
    yield* refresh(ctx, plan, cycle, rows)
    return result(id)
  }
  if (row.revision !== input.revision) return yield* changed()
  const snapshot = yield* decodeSnapshot(row)
  const x = snapshot.breakdown
  const sources = yield* decodeItems(cycle)
  if (input["_tag"] === "recordClearedTopUp") {
    if (!row.topUp || row.hold !== "negative_balance" || x.available >= 0n || cycle.lockedAt)
      return yield* conflict("An outstanding funds request is required.")
    const requestReference = topUpRef(id)
    if (
      input.amount > row.topUp ||
      input.amount > -x.available ||
      input.paymentDate > ctx.today ||
      input.bankMovementId === requestReference
    )
      return yield* invalid("Check the outstanding amount, clearing date and bank transaction ID.")
    const current = yield* assess(ctx, plan, row.cutoff, cycle.final, true)
    if (
      !current.drafts.some(
        (d) =>
          d.ownerId === ownerId && d.revision === row.revision && d.hold === "negative_balance",
      )
    )
      return yield* changed()
    const tenancyId = sources[0]?.tenancyId
    const location =
      tenancyId && sources.every((i) => i.tenancyId === tenancyId)
        ? { tenancyId }
        : { tenancyId: null, propertyId }
    const receipt = yield* ctx.ledger.receive(ctx.actor, {
      ...location,
      branchId: ctx.scope.branchId,
      kind: "landlord_receipt",
      idempotencyKey: "wf10:topup:" + fingerprint(input.bankMovementId),
      reference: requestReference,
      paymentDate: input.paymentDate,
      amountPence: input.amount,
    })
    if (sources.some((source) => source.id === receipt.id))
      return yield* conflict("This payment is already on the statement.")
    yield* refresh(ctx, plan, cycle, rows)
    yield* signal(ctx, "accounts.statement.top_up_received", {
      id,
      propertyId,
      partyId: ownerId,
      amount: input.amount,
      bankPaymentId: receipt.id,
    })
    return result(receipt.id, [id])
  }
  if (input["_tag"] === "requestLandlordTopUp") {
    if (
      row.hold !== "negative_balance" ||
      x.available >= 0n ||
      row.topUp !== null ||
      row.carryProof ||
      cycle.lockedAt
    )
      return yield* conflict("A top-up cannot be requested for this statement.")
    const current = yield* assess(ctx, plan, row.cutoff, cycle.final, false)
    if (
      !current.drafts.some(
        (d) =>
          d.ownerId === row.ownerId && d.revision === row.revision && d.hold === "negative_balance",
      )
    )
      return yield* changed()
    const ref = topUpRef(id)
    const bytes = yield* statementPdf(ref, ctx.today, snapshot, true)
    const sha256 = yield* saveFile(ctx, id, "top_up", ref + ".pdf", bytes)
    yield* ctx.db
      .update(payoutStatements)
      .set({ topUp: -x.available })
      .where(eq(payoutStatements.id, id))
      .pipe(Effect.orDie)
    yield* notify(
      ctx,
      ownerId,
      id,
      "Client account top-up requested",
      "Please review your top-up request in the landlord portal. Confirm bank details with your branch by phone and quote " +
        ref +
        ". " +
        (yield* publicLinks).residentUrl +
        "/#landlord-statements",
    )
    yield* signal(ctx, "accounts.statement.top_up_requested", { id, amount: -x.available, sha256 })
    return result(id)
  }
  if (input["_tag"] === "confirmDeficitCarryForward") {
    yield* requireRole(ctx.actor, ["manager", "admin"])
    if (
      cycle.final ||
      row.hold !== "negative_balance" ||
      x.available >= 0n ||
      plan.service === "let_only" ||
      x.fee + x.vat + x.expenses < -x.available ||
      !sources.some(
        (i) => !i.paid && i.amountPence > 0n && (i.kind === "contractor" || i.kind === "fee"),
      )
    )
      return yield* conflict("Only deferred contractor or fee debt can be carried.")
    yield* ctx.db
      .update(payoutStatements)
      .set({ carryProof: input.evidence, hold: null, status: "draft" })
      .where(eq(payoutStatements.id, id))
      .pipe(Effect.orDie)
    yield* signal(ctx, "accounts.statement.deficit_confirmed", {
      id,
      amount: x.available,
      reason: input.evidence,
    })
    return result(id)
  }
  if (
    row.hold ||
    row.status !== "draft" ||
    (x.available < 0n && !row.carryProof) ||
    (yield* ownerGate(ctx, plan, ownerId))
  )
    return yield* held()
  if (!cycle.lockedAt) {
    const current = yield* assess(
      ctx,
      plan,
      row.cutoff,
      cycle.final,
      rows.some((s) => s.topUp !== null),
    )
    if (
      current.drafts.some(
        (d) => !rows.some((s) => s.ownerId === d.ownerId && s.revision === d.revision),
      )
    )
      return yield* changed()
    const selected = current.drafts.find((d) => d.ownerId === ownerId)
    if (!selected || (selected.hold && !(selected.hold === "negative_balance" && row.carryProof)))
      return yield* held()
    if (sources.length)
      yield* ctx.ledger.claim(ctx.actor, {
        branchId: ctx.scope.branchId,
        propertyId,
        statementId: cycleId,
        itemIds: sources.map((s) => s.id),
      })
    yield* ctx.db
      .update(payoutCycles)
      .set({ lockedAt: ctx.at })
      .where(eq(payoutCycles.id, cycleId))
      .pipe(Effect.orDie)
  }
  if (cycle.final) yield* setDue(ctx, propertyId, plan.due, 0n)
  if (!row.carryProof) yield* requireCash(ctx, propertyId)
  else if (
    (yield* ctx.ledger.balance(ctx.actor, { branchId: ctx.scope.branchId, propertyId }))
      .clearedPence < x.tax
  )
    return yield* insufficient()
  const number = yield* reference(ctx)
  const tenancyIds = [...new Set(sources.map((s) => s.tenancyId).filter((t) => t !== null))]
  const posting =
    x.tax > 0n
      ? yield* ctx.ledger.post(ctx.actor, {
          branchId: ctx.scope.branchId,
          propertyId,
          tenancyId: tenancyIds.length === 1 ? (tenancyIds[0] ?? null) : null,
          entryDate: ctx.today,
          sourceId: id,
          sourceType: "nrl_withholding",
          description: number + " NRL withholding",
          idempotencyKey: "nrl:" + id,
          lines: transfer(
            x.tax,
            { account: "landlord_payable", partyId: ownerId },
            { account: "suspense", tag: "hmrc_nrl_payable", partyId: ownerId },
          ),
        })
      : null
  const sha256 = yield* saveFile(
    ctx,
    id,
    "statement",
    number + ".pdf",
    yield* statementPdf(number, row.cutoff, snapshot),
  )
  yield* ctx.db
    .update(payoutOwners)
    .set({ heldFloat: x.float, heldRetention: x.retention, loss: x.loss, carry: x.carry })
    .where(and(eq(payoutOwners.propertyId, propertyId), eq(payoutOwners.partyId, ownerId)))
    .pipe(Effect.orDie)
  const [saved] = yield* ctx.db
    .update(payoutStatements)
    .set({
      number,
      sha256,
      finalizedAt: ctx.at,
      status: x.payout > 0n ? "finalized" : "settled_zero",
      settledAt: x.payout > 0n ? null : ctx.at,
      taxEntryId: posting?.id,
    })
    .where(eq(payoutStatements.id, id))
    .returning()
    .pipe(Effect.orDie)
  if (!saved) return yield* missing()
  if (rows.every((r) => r.id === id || r.finalizedAt)) {
    yield* ctx.db
      .update(payoutCycles)
      .set({ closedAt: ctx.at })
      .where(eq(payoutCycles.id, cycleId))
      .pipe(Effect.orDie)
    yield* advance(ctx, plan, row.cutoff, cycle.final)
  }
  yield* signal(ctx, "accounts.statement.finalized", {
    id,
    propertyId,
    partyId: ownerId,
    amount: row.payout,
    sha256,
    reason: number,
  })
  if (x.payout === 0n) yield* dispatchStatement(ctx, saved)
  return result(id)
})
