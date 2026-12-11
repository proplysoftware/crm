import { Effect, Schema } from "effect"
import type { StaffActor } from "@proply/contracts/appraisal"
import { Abatement, BankCheck, CaseCommand, RateInput } from "@proply/contracts/arrears"
import {
  and,
  arrearsBankChecks,
  arrearsBaseRates,
  bankAccounts,
  branches,
  Database,
  eq,
  gt,
  inArray,
  isNull,
  tenancies,
} from "@proply/db"
import { londonDate } from "../appraisal/domain/dates"
import { now, requireBranchAccess } from "../platform"
import { ARREARS_CONFIG as C } from "./arrears-config"
import { hour } from "./calendar"
import { authorize, command, setPause } from "./commands"
import { cancelPending, dispatchArrears } from "./delivery"
import { insurancePayment, processInterest, settle } from "./finance"
import { matchRentReceipts } from "./matching"
import { readPosition } from "./position"
import { activePlan, blockers } from "./rules"
import {
  blocked,
  checkAccounts,
  checkManager,
  digest,
  ensureCase,
  event,
  findCase,
  invalid,
  lockCase,
  mergeAbatement,
  problem,
  reserve,
  save,
  sourceError,
  task,
  transaction,
  type TenantScope,
} from "./store"
import { sweep } from "./sweep"

export const executeArrears = (actor: StaffActor, input: CaseCommand, when?: Date) =>
  transaction(
    Effect.gen(function* () {
      if (!Schema.is(CaseCommand)(input)) return yield* invalid("Invalid arrears request.")
      const row = yield* findCase(actor, input.id)
      const { action, id, idempotencyKey } = input
      yield* authorize(actor, action)
      const replayed = yield* reserve(actor, row.branchId, idempotencyKey, id, input)
      if (replayed) return { id, replayed }
      const current = yield* lockCase(id, row)
      if (current.version !== input.version)
        return yield* problem(
          "VERSION_CONFLICT",
          "The case has changed. Refresh before continuing.",
        )
      const at = when ?? (yield* now)
      const before = yield* readPosition(current, at, true)
      const review =
        action.kind === "sweep" || action.kind === "escalate"
          ? yield* matchRentReceipts(before)
          : before
      const { account: a, position: p, today } = review
      switch (action.kind) {
        case "sweep":
          yield* sweep(review)
          break
        case "escalate":
          yield* sweep(review, actor.userId)
          break
        case "payout":
        case "reimburse":
          yield* insurancePayment(review, actor, action)
          break
        case "accrue":
        case "waive":
          yield* processInterest(
            review,
            actor.userId,
            action.kind,
            action.kind === "waive" ? action.reason : undefined,
          )
          break
        case "write_off":
        case "transfer":
          yield* settle(review, actor, action)
          break
        default:
          yield* command(review, actor, action)
      }
      const pause =
        blockers(p, a.state, today, at, a.policy.region).length > 0 ||
        activePlan(a.state)?.waiveInterest === true
      a.state = setPause(a.state, today, pause)
      yield* save(a, at)
      yield* event(a, id, actor.userId, "arrears.command.completed", action.kind)
      return { id, replayed }
    }),
  )

export const confirmMorningBankFeed = (actor: StaffActor, input: BankCheck, when?: Date) =>
  transaction(
    Effect.gen(function* () {
      yield* checkAccounts(actor)
      if (!Schema.is(BankCheck)(input)) return yield* invalid("Invalid bank confirmation.")
      const db = yield* Database
      const { bankAccountId: id, branchId } = input
      const ctx = { organisationId: actor.organisationId, branchId }
      const replayed = yield* reserve(actor, branchId, input.idempotencyKey, id, input)
      if (replayed) return { id, replayed }
      const [bank] = yield* db
        .select()
        .from(bankAccounts)
        .where(
          and(
            eq(bankAccounts.id, id),
            eq(bankAccounts.organisationId, actor.organisationId),
            eq(bankAccounts.branchId, branchId),
            eq(bankAccounts.accountType, "client_account"),
          ),
        )
        .for("update")
        .pipe(Effect.orDie)
      if (!bank) return yield* sourceError()
      const at = when ?? (yield* now)
      if (hour(at) < C.feedHour || hour(at) >= C.cutoffHour)
        return yield* problem("BANK_GATE", "Confirm after 09:00 and before 14:00 London time.")
      const [result] = yield* db
        .insert(arrearsBankChecks)
        .values({
          ...ctx,
          day: londonDate(at),
          bankAccountId: id,
          evidence: input.evidence,
          actorId: actor.userId,
          confirmedAt: at,
        })
        .onConflictDoNothing()
        .returning()
        .pipe(Effect.orDie)
      if (!result) return yield* blocked("Today’s bank check has already closed.")
      yield* event(ctx, id, actor.userId, "accounts.bank_feed.confirmed", input.evidence)
      return { id, replayed }
    }),
  )
export const recordRate = (actor: StaffActor, input: RateInput, when?: Date) =>
  transaction(
    Effect.gen(function* () {
      yield* checkManager(actor)
      if (!Schema.is(RateInput)(input)) return yield* invalid("Invalid Bank Rate.")
      const db = yield* Database
      const { branchId, rate } = input
      const ctx = { organisationId: actor.organisationId, branchId }
      const id = rate.effectiveDate
      const replayed = yield* reserve(actor, branchId, input.idempotencyKey, id, input)
      if (replayed) return { id, replayed }
      const [branch] = yield* db
        .select()
        .from(branches)
        .where(and(eq(branches.id, branchId), eq(branches.organisationId, ctx.organisationId)))
        .for("update")
        .pipe(Effect.orDie)
      if (!branch) return yield* sourceError()
      if (rate.verifiedThrough < id || rate.verifiedThrough > londonDate(when ?? (yield* now)))
        return yield* invalid("Verify rates through a date between the effective date and today.")
      const existing = yield* db.query.arrearsBaseRates
        .findFirst({ where: { ...ctx, effectiveDate: id } })
        .pipe(Effect.orDie)
      if (
        existing &&
        (existing.baseRateBps !== rate.baseRateBps ||
          existing.verifiedThrough > rate.verifiedThrough)
      )
        return yield* blocked(
          "Extend the existing verified rate period or record a new effective date.",
        )
      yield* db
        .insert(arrearsBaseRates)
        .values({ ...ctx, ...rate, actorId: actor.userId })
        .onConflictDoUpdate({
          target: [
            arrearsBaseRates.organisationId,
            arrearsBaseRates.branchId,
            arrearsBaseRates.effectiveDate,
          ],
          set: { verifiedThrough: rate.verifiedThrough, actorId: actor.userId },
        })
        .pipe(Effect.orDie)
      yield* event(ctx, branchId, actor.userId, "accounts.boe_rate.recorded", JSON.stringify(rate))
      return { id, replayed }
    }),
  )
export const listRates = Effect.fn("Arrears.listRates")(function* (
  actor: StaffActor,
  branchId: string,
) {
  yield* checkAccounts(actor)
  yield* requireBranchAccess(actor, branchId)
  return yield* (yield* Database).query.arrearsBaseRates
    .findMany({
      where: { organisationId: actor.organisationId, branchId },
      orderBy: { effectiveDate: "desc" },
    })
    .pipe(Effect.orDie)
})

export const applyArrearsAbatement = (input: Abatement) =>
  transaction(
    Effect.gen(function* () {
      if (
        !Schema.is(Abatement)(input) ||
        (input.endDate &&
          (input.endDate < input.startDate || (!input.permanent && !input.resumeAfter)))
      )
        return yield* invalid("Invalid rent abatement.")
      const id = yield* ensureCase(input)
      const a = yield* lockCase(id, input)
      const state = mergeAbatement(a.state, input)
      if (state === a.state) return
      const at = yield* now
      a.state = setPause(state, input.startDate, true)
      yield* cancelPending(id)
      if (input.endDate)
        yield* task(
          a,
          "decant:" + input.decantId,
          "Review rent before resuming collection",
          input.resumeAfter ? new Date(input.resumeAfter) : at,
        )
      yield* save(a, at)
      yield* event(
        a,
        id,
        null,
        input.endDate ? "arrears.abatement.review_due" : "arrears.case.placed_on_hold",
        input.decantId,
      )
    }),
  )
export const reviewTenancy = (ctx: TenantScope, when?: Date) =>
  transaction(
    Effect.gen(function* () {
      const id = yield* ensureCase(ctx)
      const account = yield* lockCase(id, ctx)
      const initial = digest(account.state)
      const at = when ?? (yield* now)
      const review = yield* matchRentReceipts(yield* readPosition(account, at, true))
      yield* sweep(review)
      if (initial !== digest(review.account.state)) {
        yield* save(review.account, at)
        yield* event(account, id, null, "arrears.case.reviewed")
      }
      return id
    }),
  )
export const dailyEscalationSweep = Effect.gen(function* () {
  const db = yield* Database
  let cursor: string | undefined
  let count = 0
  for (;;) {
    const batch = yield* db
      .select({
        tenancyId: tenancies.id,
        organisationId: tenancies.organisationId,
        branchId: tenancies.branchId,
      })
      .from(tenancies)
      .innerJoin(
        bankAccounts,
        and(
          eq(bankAccounts.organisationId, tenancies.organisationId),
          eq(bankAccounts.branchId, tenancies.branchId),
          eq(bankAccounts.accountType, "client_account"),
        ),
      )
      .where(
        and(
          isNull(tenancies.archivedAt),
          inArray(tenancies.serviceLevel, ["fully_managed", "rent_collection"]),
          inArray(tenancies.status, ["active", "ending"]),
          cursor ? gt(tenancies.id, cursor) : undefined,
        ),
      )
      .orderBy(tenancies.id)
      .limit(C.batchSize)
      .pipe(Effect.orDie)
    for (const ctx of batch) {
      yield* reviewTenancy(ctx).pipe(
        Effect.catchCause(() => Effect.logError("Arrears review failed", ctx.tenancyId)),
      )
      cursor = ctx.tenancyId
      count++
    }
    if (batch.length < C.batchSize) return count
  }
})
export const ARREARS_JOBS = [
  { name: "arrears.dailyEscalationSweep", intervalMs: C.sweepInterval, run: dailyEscalationSweep },
  { name: "arrears.dispatch", intervalMs: C.dispatchInterval, run: dispatchArrears },
] as const
