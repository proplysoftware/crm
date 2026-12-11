import { Effect, Schema } from "effect"
import type { StaffActor } from "@proply/contracts/appraisal"
import { PayoutRequest, PayoutResult, type PayoutCommand } from "@proply/contracts/payouts"
import { payoutCommands, Database } from "@proply/db"
import { Transaction } from "../platform"
import { PAYOUTS as C } from "./config"
import { failure, invalid } from "./domain"
import { changeRun, createRun, recordReturn } from "./runs"
import {
  earlyRelease,
  configure,
  grantPortal,
  reviewDeduction,
  setBank,
  setLimit,
  verifyBank,
} from "./setup"
import { type Desk, lockedContext, fingerprint, invalidStored } from "./shared"
import { issueTaxCertificate } from "./tax"
import { generateStatement, review } from "./statements"

const perform = (ctx: Desk, command: PayoutCommand) => {
  switch (command["_tag"]) {
    case "configureSchedule":
    case "changeSchedule":
      return configure(ctx, command)
    case "issueTaxCertificate":
      return issueTaxCertificate(ctx, command)
    case "setApprovalLimit":
      return setLimit(ctx, command)
    case "grantPortalAccess":
      return grantPortal(ctx, command)
    case "upsertBankAccount":
      return setBank(ctx, command)
    case "approveEarlyRelease":
    case "requestEarlyRelease":
      return earlyRelease(ctx, command)
    case "verifyBankAccountChange":
      return verifyBank(ctx, command)
    case "reviewDeduction":
      return reviewDeduction(ctx, command)
    case "generateStatement":
      return generateStatement(ctx, command)
    case "releaseStatementHold":
    case "deleteDraftStatement":
    case "finalizeStatement":
    case "confirmDeficitCarryForward":
    case "recordClearedTopUp":
    case "requestLandlordTopUp":
      return review(ctx, command)
    case "createPaymentRun":
    case "createFeeSweepRun":
    case "reissuePayout":
      return createRun(ctx, command)
    case "recordBacsReturn":
      return recordReturn(ctx, command)
    case "submitPaymentRun":
    case "approveAndExportBacs":
    case "rejectPaymentRun":
    case "cancelPaymentRun":
    case "confirmPaymentRun":
    case "confirmFeeSweep":
      return changeRun(ctx, command)
  }
}

export const payoutAction = Effect.fn("Payout.action")(function* (
  actor: StaffActor,
  input: PayoutRequest,
) {
  if (!Schema.is(Schema.toType(PayoutRequest))(input))
    return yield* invalid("Check the action fields and idempotency key.")
  const db = yield* Database
  const tx = yield* Transaction
  return yield* tx.run(
    Effect.gen(function* () {
      const { key, branchId, command } = input
      const ctx = yield* lockedContext(actor, branchId)
      const where = { ...ctx.scope, key }
      const old = yield* db.query.payoutCommands.findFirst({ where }).pipe(Effect.orDie)
      const encoded = yield* Schema.encodeEffect(PayoutRequest)(input).pipe(
        Effect.mapError(() => invalid("Invalid payout action.")),
      )
      const digest = fingerprint(encoded)
      if (old && ctx.at.getTime() - old.createdAt.getTime() < C.idempotencyLifetime) {
        if (old.actorId !== actor.userId || old.digest !== digest)
          return yield* failure(
            "IDEMPOTENCY_CONFLICT",
            "This key was already used with a different request.",
          )
        return yield* Schema.decodeUnknownEffect(PayoutResult)(old.result).pipe(
          Effect.mapError(invalidStored),
        )
      }
      const result = yield* perform(ctx, command)
      const record = { actorId: actor.userId, digest, createdAt: ctx.at, result }
      yield* db
        .insert(payoutCommands)
        .values({ ...where, ...record })
        .onConflictDoUpdate({
          target: [payoutCommands.organisationId, payoutCommands.branchId, payoutCommands.key],
          set: record,
        })
        .pipe(Effect.orDie)
      return result
    }),
  )
})
