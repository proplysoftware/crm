import { randomUUID } from "node:crypto"
import { Effect, Schema } from "effect"
import { Posting, type Action, type Rate, type Demand } from "@proply/contracts/arrears"
import type { StaffActor } from "@proply/contracts/appraisal"
import { and, arrearsPostings, Database, eq, lettingInvoices } from "@proply/db"
import { createLateInterest, settleScheduledDebt } from "../accounting/adjustments"
import { cash, credit, debit, post, getTenancyBalances } from "../accounting/ledger"
import { item } from "../accounting/invoices"
import { addLondonDays } from "../appraisal/domain/dates"
import { activePlan, assured, blockers, interest, overdue, principal } from "./rules"
import {
  archivedClaims,
  blocked,
  digest,
  event,
  problem,
  readPostings,
  scope,
  task,
  type Account,
} from "./store"
import type { Review } from "./position"
import { cancelPending } from "./delivery"

const ledgerError = (error: { readonly message: string }) =>
  problem("LEDGER_UNAVAILABLE", error.message)
const min = (a: bigint, b: bigint) => (a < b ? a : b)
export const sumPostings = (list: readonly Posting[], kind: Posting["kind"]) =>
  list.reduce((n, x) => (x.kind === kind ? n + x.amountPence : n), 0n)
const confirmed = Effect.fn("Arrears.confirmed")(function* (
  a: Account,
  posting: Posting,
  key: string,
  journalId: string,
) {
  const db = yield* Database
  yield* db
    .insert(arrearsPostings)
    .values({
      caseId: a.id,
      id: randomUUID(),
      cycleId: a.state.cycleId,
      posting: Schema.encodeSync(Posting)(posting),
      journalId,
      dedupeKey: key,
    })
    .pipe(Effect.orDie)
})
const insuranceJournal = Effect.fn("Arrears.insuranceJournal")(function* (
  review: Review,
  userId: string | null,
  kind: "rgi_claim_payout" | "rgi_subrogation" | "rgi_reimbursement" | "rgi_recovery_reversed",
  amount: bigint,
  reference: string,
) {
  const { account: a, position: p, today } = review
  const db = yield* Database
  const key = digest([a.organisationId, kind, reference])
  if (yield* db.query.arrearsPostings.findFirst({ where: { dedupeKey: key } }).pipe(Effect.orDie))
    return yield* blocked("The bank reference is already recorded.")
  const landlord = p.parties.find((x) => x.role === "landlord")?.id
  const lines =
    kind === "rgi_claim_payout"
      ? [cash("client_account", amount), credit("landlord_payable", amount, kind, landlord)]
      : kind === "rgi_recovery_reversed"
        ? [
            debit("suspense", amount, "rgi_insurer_reimbursement_payable"),
            credit("landlord_payable", amount, kind, landlord),
          ]
        : kind === "rgi_subrogation"
          ? [
              debit("landlord_payable", amount, kind, landlord),
              credit("suspense", amount, "rgi_insurer_reimbursement_payable"),
            ]
          : [
              debit("suspense", amount, "rgi_insurer_reimbursement_payable"),
              cash("client_account", -amount),
            ]
  const ctx = { ...scope(a), userId }
  const id = yield* post(ctx, {
    propertyId: p.propertyId,
    tenancyId: p.tenancyId,
    entryDate: today,
    sourceType: kind,
    sourceId: a.state.cycleId,
    description: reference,
    lines,
  }).pipe(Effect.mapError(ledgerError))
  if (kind !== "rgi_reimbursement")
    yield* item(ctx, {
      id,
      propertyId: p.propertyId,
      tenancyId: p.tenancyId,
      kind,
      amountPence: kind === "rgi_subrogation" ? -amount : amount,
      vatPence: 0n,
      date: today,
    })
  yield* confirmed(a, { kind, invoiceId: null, amountPence: amount, reference }, key, id)
  yield* event(
    a,
    a.id,
    userId,
    kind === "rgi_claim_payout"
      ? "rgi.payout.recorded"
      : kind === "rgi_reimbursement"
        ? "rgi.subrogation.reimbursed"
        : kind === "rgi_recovery_reversed"
          ? "rgi.subrogation.reversed"
          : "rgi.subrogation.reserved",
    reference,
  )
})
const paid = (d: Demand) => d.allocations.reduce((n, x) => (x.reversed ? n : n + x.amountPence), 0n)
const reserved = (list: readonly Posting[]) =>
  sumPostings(list, "rgi_subrogation") - sumPostings(list, "rgi_recovery_reversed")
const recoverable = (review: Review) => {
  const { account: a, position: p } = review
  let recovered = 0n
  for (const tranche of a.state.indemnities) {
    const d = p.demands.find((x) => x.id === tranche.invoiceId)
    if (!d) continue
    const repaid = paid(d) - tranche.baselinePence
    if (repaid > 0n) recovered += min(repaid, tranche.pence)
  }
  return recovered
}
const availableRecovery = Effect.fn("Arrears.availableRecovery")(function* (review: Review) {
  const list = yield* readPostings(review.account)
  return min(reserved(list), recoverable(review)) - sumPostings(list, "rgi_reimbursement")
})
export const repaymentsDue = Effect.fn("Arrears.repaymentsDue")(function* (review: Review) {
  const results: { cycleId: string; claimReference: string; availablePence: bigint }[] = []
  for (const account of [review.account, ...(yield* archivedClaims(review.account))]) {
    const { cycleId, claimReference } = account.state
    if (!claimReference) continue
    const availablePence = yield* availableRecovery({ ...review, account })
    if (availablePence > 0n) results.push({ cycleId, claimReference, availablePence })
  }
  return results
})
export const insurancePayment = Effect.fn("Arrears.insurancePayment")(function* (
  review: Review,
  actor: StaffActor,
  input: Extract<Action, { kind: "payout" | "reimburse" }>,
) {
  const { account: a, position: p, today } = review
  const previous = yield* archivedClaims(a)
  if (input.kind === "reimburse") {
    const account = [a, ...previous].find(
      (x) => x.state.cycleId === (input.cycleId ?? a.state.cycleId),
    )
    if (!account?.state.claimReference)
      return yield* blocked("Choose a recorded claim on this tenancy.")
    const claim = { ...review, account }
    const available = yield* availableRecovery(claim)
    if (input.amountPence > available)
      return yield* blocked("Reimbursement exceeds the amount recovered.")
    return yield* insuranceJournal(
      claim,
      actor.userId,
      "rgi_reimbursement",
      input.amountPence,
      input.reference,
    )
  }
  if (!a.state.claimReference) return yield* blocked("Record the insurer claim first.")
  const indemnities = [...a.state.indemnities]
  const earlier = previous.flatMap((x) => x.state.indemnities)
  let remaining = input.amountPence
  for (const d of overdue(p, today)) {
    const baseline = paid(d)
    const prior = [...earlier, ...indemnities]
      .filter((x) => x.invoiceId === d.id)
      .reduce((n, x) => (x.baselinePence + x.pence > n ? x.baselinePence + x.pence : n), baseline)
    const tranche = min(remaining, d.balancePence - (prior - baseline))
    if (tranche > 0n) {
      indemnities.push({ invoiceId: d.id, pence: tranche, baselinePence: prior })
      remaining -= tranche
    }
  }
  if (remaining !== 0n) return yield* blocked("Indemnity exceeds the uninsured overdue rent.")
  yield* insuranceJournal(
    review,
    actor.userId,
    "rgi_claim_payout",
    input.amountPence,
    input.reference,
  )
  a.state = { ...a.state, indemnities }
})
export const reserveRecovery = Effect.fn("Arrears.reserveRecovery")(function* (review: Review) {
  for (const account of [review.account, ...(yield* archivedClaims(review.account))])
    yield* reserveClaim({ ...review, account })
})
const reserveClaim = Effect.fn("Arrears.reserveClaim")(function* (review: Review) {
  const { account: a, position: p } = review
  if (!a.state.indemnities.length) return
  const recovered = recoverable(review)
  const list = yield* readPostings(a)
  const reimbursed = sumPostings(list, "rgi_reimbursement")
  const delta = (recovered > reimbursed ? recovered : reimbursed) - reserved(list)
  if (delta !== 0n)
    yield* insuranceJournal(
      review,
      null,
      delta > 0n ? "rgi_subrogation" : "rgi_recovery_reversed",
      delta > 0n ? delta : -delta,
      "rgi:" + a.state.cycleId + ":" + list.length + ":" + recovered,
    )
  if (recovered < reimbursed)
    yield* task(
      a,
      "subrogation:" + a.state.cycleId,
      "Review reversed insured receipt for " + p.reference,
      review.at,
    )
})
export const processInterest = Effect.fn("Arrears.interest")(function* (
  review: Review,
  userId: string | null,
  mode: "auto" | "accrue" | "waive",
  reason?: string,
) {
  const { account: a, position: p, today, gate, at } = review
  const db = yield* Database
  const s = a.state
  const permitted =
    s.stage >= 3 &&
    assured(p) &&
    a.policy.interestBasis !== "disabled" &&
    a.policy.clauseEvidence &&
    gate === "verified" &&
    !activePlan(s)?.waiveInterest &&
    !blockers(p, s, today, at, a.policy.region).length
  const list = yield* readPostings(a)
  const bills = list.filter((x) => x.kind === "late_interest")
  if (mode === "accrue" && (!permitted || principal(overdue(p, today)) === 0n))
    return yield* blocked("Check the verified interest clause, rent stage, holds and bank gate.")
  if (!permitted && mode === "auto" && !bills.length) return
  const rates: readonly Rate[] = yield* db.query.arrearsBaseRates
    .findMany({ where: scope(a) })
    .pipe(Effect.orDie)
  const ctx = { ...scope(a), userId }
  let changed = false
  for (const d of p.demands) {
    const existing = bills.filter((x) => x.invoiceId === d.id)
    if (!existing.length && (!permitted || d.balancePence === 0n)) continue
    const net =
      existing.reduce((n, x) => n + x.amountPence, 0n) -
      sumPostings(
        list.filter((x) => x.invoiceId === d.id),
        "interest_waiver",
      )
    const desired = mode === "waive" ? 0n : interest(d, today, a.policy, s, rates)
    if (desired === null) {
      if (mode === "accrue")
        return yield* problem("MISSING_RATE", "Verify Bank Rate coverage for each day.")
      yield* task(a, "rate:" + d.id, "Check historical Bank Rate coverage for " + p.reference, at)
      continue
    }
    let delta = desired - net
    if (delta === 0n) continue
    const marker = digest([a.id, s.cycleId, d.id, list.length, desired, mode])
    if (delta > 0n) {
      if (!permitted || d.balancePence === 0n) continue
      const result = yield* createLateInterest(ctx, {
        branchId: a.branchId,
        idempotencyKey: marker,
        tenancyId: p.tenancyId,
        kind: "late_interest",
        dueDate: today,
        description: "Interest on " + d.invoiceNumber + " through " + addLondonDays(today, -1),
        amountPence: delta,
        vat: "exempt",
        inclusive: true,
        excludeFromArrears: true,
      }).pipe(Effect.mapError(ledgerError))
      const bill = yield* db.query.lettingInvoices
        .findFirst({ where: { ...scope(a), id: result.id, tenancyId: p.tenancyId } })
        .pipe(Effect.orDie)
      if (!bill) return yield* blocked("Interest invoice was not confirmed.")
      yield* confirmed(
        a,
        { kind: "late_interest", invoiceId: d.id, amountPence: delta, reference: bill.id },
        marker,
        bill.journalEntryId,
      )
      changed = true
      yield* event(a, a.id, userId, "arrears.interest.accrued", bill.invoiceNumber)
    } else {
      if (mode === "auto" && a.policy.interestBasis === "disabled") continue
      for (const entry of existing) {
        const [bill] = yield* db
          .select()
          .from(lettingInvoices)
          .where(
            and(
              eq(lettingInvoices.id, entry.reference),
              eq(lettingInvoices.organisationId, a.organisationId),
              eq(lettingInvoices.tenancyId, p.tenancyId),
            ),
          )
          .for("update")
          .pipe(Effect.orDie)
        if (!bill || bill.balancePence === 0n) continue
        const amount = min(-delta, bill.balancePence)
        const key = digest([marker, bill.id])
        const result = yield* settleScheduledDebt(ctx, {
          branchId: a.branchId,
          idempotencyKey: key,
          invoiceId: bill.id,
          amountPence: amount,
          reason: reason ?? "Correct interest after rent allocation",
          kind: "interest_waiver",
        }).pipe(Effect.mapError(ledgerError))
        yield* confirmed(
          a,
          { kind: "interest_waiver", invoiceId: d.id, amountPence: amount, reference: bill.id },
          key,
          result.id,
        )
        changed = true
        yield* event(a, a.id, userId, "arrears.interest.waived", reason ?? bill.invoiceNumber)
        delta += amount
        if (delta === 0n) break
      }
      if (delta < 0n)
        yield* task(a, "refund:" + d.id, "Review paid interest credit for " + p.reference, at)
    }
  }
  if (mode !== "auto" && !changed) return yield* blocked("No interest adjustment is due.")
  if (mode === "waive") a.state = { ...a.state, waivedThrough: today }
})
export const settle = Effect.fn("Arrears.settle")(function* (
  review: Review,
  actor: StaffActor,
  action: Extract<Action, { kind: "write_off" | "transfer" }>,
) {
  const { account: a, position: p, today } = review
  if (
    !["check_out_completed", "deposit_settlement"].includes(p.status) ||
    !p.depositSettled ||
    p.accountingHold ||
    p.decantReview ||
    a.state.stage < 4 ||
    a.state.outcome !== "open" ||
    a.state.holds.length ||
    a.state.abatements.some((d) => !a.state.decantReleases.includes(d.decantId))
  )
    return yield* blocked("Check move-out, deposit settlement, arrears stage and holds.")
  const ctx = { ...scope(a), userId: actor.userId }
  const kind = action.kind === "transfer" ? "former_tenant_transfer" : "bad_debt_write_off"
  for (const d of overdue(p, today)) {
    const key = digest([a.state.cycleId, kind, d.id])
    const result = yield* settleScheduledDebt(ctx, {
      branchId: a.branchId,
      idempotencyKey: key,
      invoiceId: d.id,
      amountPence: d.balancePence,
      reason: action.reason,
      kind,
    }).pipe(Effect.mapError(ledgerError))
    yield* confirmed(
      a,
      { kind, invoiceId: d.id, amountPence: d.balancePence, reference: action.authorisation },
      key,
      result.id,
    )
  }
  const balance = yield* getTenancyBalances(actor, a).pipe(Effect.mapError(ledgerError))
  if (balance.tenantPence !== 0n || balance.depositPence !== 0n || balance.suspensePence !== 0n)
    return yield* blocked("Resolve all other balances before closing.")
  a.state = {
    ...a.state,
    outcome: action.kind === "transfer" ? "debt_recovery" : "written_off",
    lastPrincipalPence: 0n,
  }
  yield* cancelPending(a.id)
  if (action.kind === "transfer")
    yield* task(
      a,
      "recover:" + a.state.cycleId,
      "Pursue former tenant recovery for " + p.reference,
      review.at,
    )
  yield* event(
    a,
    a.id,
    actor.userId,
    action.kind === "transfer"
      ? "arrears.case.transferred_to_recovery"
      : "arrears.case.written_off",
    action.authorisation,
  )
})
