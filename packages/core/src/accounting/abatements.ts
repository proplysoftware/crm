import { Effect, Schema } from "effect"
import { RentAbatement } from "@proply/contracts/accounting"
import type { StaffActor } from "@proply/contracts/appraisal"
import { Database, eq, and, rentAbatements } from "@proply/db"
import { addLondonDays } from "../appraisal/domain/dates"
import { DAY_MS } from "../units"
import { FINANCE } from "./config"
import {
  access,
  checkBranch,
  denied,
  emit,
  fail,
  locked,
  once,
  scope,
  tenancy,
  type Context,
} from "./shared"

const save = Effect.fn(function* (ctx: Context, raw: RentAbatement) {
  const input = yield* Schema.decodeUnknownEffect(RentAbatement)(raw).pipe(
    Effect.mapError(() => fail("Invalid abatement.")),
  )
  if (ctx.organisationId !== input.organisationId || ctx.branchId !== input.branchId)
    return yield* denied()
  yield* checkBranch(ctx)
  const { tenancyId, decantId, startDate, endDate, percentBps, permanent } = input
  const ending = endDate !== null
  if ((endDate && endDate < startDate) || (!ending && permanent))
    return yield* fail("Invalid abatement dates.")
  return yield* once(
    ctx,
    "abatement:" + (ending ? "end:" : "start:") + decantId,
    "abatementPeriod",
    input,
    Effect.gen(function* () {
      const t = yield* tenancy(ctx, tenancyId)
      if (["terminated", "cancelled"].includes(t.status))
        return yield* locked("This tenancy is closed.")
      const db = yield* Database
      const holds = yield* db.query.rentAbatements
        .findMany({ where: { ...scope(ctx), tenancyId } })
        .pipe(Effect.orDie)
      if (ending) {
        const row = holds.find((r) => r.decantId === decantId)
        if (!row || row.startDate !== startDate || row.endDate || row.percentBps !== percentBps)
          return yield* locked("Check the active rent abatement.")
        yield* db
          .update(rentAbatements)
          .set({ endDate, permanent })
          .where(
            and(eq(rentAbatements.tenancyId, tenancyId), eq(rentAbatements.decantId, decantId)),
          )
          .pipe(Effect.orDie)
      } else {
        if (holds.some((r) => !r.endDate || r.endDate > startDate || r.permanent))
          return yield* locked("A rent abatement already covers this interval.")
        yield* db.insert(rentAbatements).values(input).pipe(Effect.orDie)
      }
      yield* emit(
        ctx,
        "ledger",
        tenancyId,
        ending ? "accounts.abatement.ended" : "accounts.abatement.activated",
        decantId,
      )
      return decantId
    }),
  )
})
export const setRentAbatement = Effect.fn(function* (actor: StaffActor, input: RentAbatement) {
  return yield* save(yield* access(actor, input.branchId), input)
})
export const activateScheduledAbatement = (input: RentAbatement) =>
  input.endDate !== null || input.permanent
    ? Effect.fail(denied())
    : save({ ...scope(input), userId: null }, input)

export const days = (a: string, b: string) => BigInt((Date.parse(b) - Date.parse(a)) / DAY_MS)
export const periodCredit = Effect.fn(function* (
  ctx: Context,
  tenancyId: string,
  from: string,
  through: string,
  amount: bigint,
) {
  const holds = yield* (yield* Database).query.rentAbatements
    .findMany({ where: { ...scope(ctx), tenancyId, startDate: { lte: through } } })
    .pipe(Effect.orDie)
  let credit = 0n
  const until = addLondonDays(through, 1)
  for (const hold of holds) {
    if (!hold.endDate || hold.permanent)
      return yield* locked("Rent is on hold for this period.", "RENT_HELD")
    const start = hold.startDate > from ? hold.startDate : from
    const end = hold.endDate < until ? hold.endDate : until
    if (start < end)
      credit +=
        (amount * days(start, end) * BigInt(hold.percentBps)) / (days(from, until) * FINANCE.base)
  }
  return credit
})
