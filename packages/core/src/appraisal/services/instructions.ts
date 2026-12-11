import { Effect, Schema } from "effect"

import {
  Pence,
  type RevocationReason,
  type SigningChannel,
  type StaffActor,
} from "@proply/contracts/appraisal"
import { and, auditEvents, Database, eq, instructions, isNull, lte, sql } from "@proply/db"

import { postSignedSalesFee } from "../../sales/instruction-fee"
import { Audit } from "../../platform/audit"
import { requirePermission, requireRole } from "../../platform/policy"
import { encodeStored } from "../../platform/stored"
import { now } from "../../platform/time"
import { Transaction } from "../../platform/transaction"
import { JOBS } from "../config"
import { coolingOffEndsAt, instructionStatusFor } from "../domain"
import { preconditionFailed } from "../domain/failures"
import {
  addNote,
  decodeLettingsTerms,
  emitEvent,
  evaluateGatesFor,
  findListingForInstruction,
  loadInstructionModels,
  recalculateOwnerCompliance,
  requireInstructionRow,
  requireNoHold,
  requireOpenInstruction,
  revokeInstructionRow,
  toInstruction,
} from "./instruction-state"
import { setInstructionMonitoring, startRequiredVerifications } from "./verifications"

const MANAGER_ROLES = ["manager", "admin"] as const
const SIGNABLE_STATUSES: ReadonlySet<string> = new Set(["draft", "contract_sent"])
const COOLING_OFF_ENDED = "instruction.cooling_off_ended"

const FinanceSetup = Schema.Struct({
  bankAccountVerified: Schema.Boolean,
  nrlStatus: Schema.Literals(["uk_resident", "overseas_exempt", "overseas_withholding"]),
  landlordWalPence: Schema.NullOr(Pence),
  minimumBalancePence: Schema.NullOr(Pence),
})
type FinanceSetup = typeof FinanceSetup.Type

export const instructionList = Effect.fn("Instructions.list")(function* (
  actor: StaffActor,
  filter: { readonly valuationId?: string; readonly propertyId?: string },
) {
  const db = yield* Database
  if (actor.branchIds.length === 0) return []
  const rows = yield* db.query.instructions
    .findMany({
      where: {
        organisationId: actor.organisationId,
        branchId: { in: [...actor.branchIds] },
        ...(filter.valuationId === undefined ? {} : { valuationId: filter.valuationId }),
        ...(filter.propertyId === undefined ? {} : { propertyId: filter.propertyId }),
      },
      orderBy: { createdAt: "desc" },
    })
    .pipe(Effect.orDie)
  return yield* loadInstructionModels(actor.organisationId, rows)
})

export const instructionGet = Effect.fn("Instructions.get")(function* (
  actor: StaffActor,
  instructionId: string,
) {
  const row = yield* requireInstructionRow(actor, instructionId)
  return yield* toInstruction(row)
})

export const instructionRecordSigned = Effect.fn("Instructions.recordSigned")(function* (
  actor: StaffActor,
  input: {
    readonly instructionId: string
    readonly signingChannel: SigningChannel
    readonly ownerIsConsumer: boolean
    readonly signedAt: string
    readonly earlyStartWaiver: boolean
    readonly evidenceNote: string
  },
) {
  const db = yield* Database
  const audit = yield* Audit
  const transaction = yield* Transaction
  const signed = yield* transaction.run(
    Effect.gen(function* () {
      const row = yield* requireInstructionRow(actor, input.instructionId)
      yield* requireOpenInstruction(row)
      if (!SIGNABLE_STATUSES.has(row.status)) {
        return yield* preconditionFailed(
          "INVALID_TRANSITION",
          "The terms of business are already signed.",
          [row.status],
        )
      }
      yield* requireNoHold(row)
      const at = yield* now
      const signedAt = new Date(input.signedAt)
      if (signedAt.getTime() > at.getTime()) {
        return yield* preconditionFailed("INVALID_TRANSITION", "The signing time is in the future.")
      }
      const status = instructionStatusFor({
        revokedAt: null,
        completed: false,
        withdrawn: false,
        signedAt,
        contractSent: row.status === "contract_sent",
        ownerComplianceClearedAt: null,
        listingLaunched: false,
      })
      const [updated] = yield* db
        .update(instructions)
        .set({
          signingChannel: input.signingChannel,
          ownerIsConsumer: input.ownerIsConsumer,
          signedAt,
          coolingOffEndsAt: coolingOffEndsAt({
            signedAt,
            channel: input.signingChannel,
            ownerIsConsumer: input.ownerIsConsumer,
          }),
          earlyStartWaiverSignedAt: input.earlyStartWaiver ? signedAt : null,
          status,
        })
        .where(eq(instructions.id, row.id))
        .returning()
        .pipe(Effect.orDie)
      if (updated === undefined) return yield* Effect.die("Instruction update returned no row")
      yield* postSignedSalesFee(actor, updated)
      yield* addNote({
        organisationId: row.organisationId,
        entityType: "instruction",
        entityId: row.id,
        kind: "signing_evidence",
        body: input.evidenceNote,
        restricted: false,
        authorUserId: actor.userId,
      })
      yield* audit.record({
        organisationId: row.organisationId,
        actorUserId: actor.userId,
        entityType: "instruction",
        entityId: row.id,
        action: "instruction.signed",
        detail: input.earlyStartWaiver
          ? `${input.signingChannel} with early-start waiver`
          : input.signingChannel,
      })
      yield* emitEvent(
        row.organisationId,
        row.branchId,
        "instruction",
        row.id,
        "esign.envelope.completed",
      )
      return updated
    }),
  )
  yield* startRequiredVerifications(signed, actor.userId)
  const recalculated = yield* transaction.run(recalculateOwnerCompliance(signed, actor.userId))
  return yield* toInstruction(recalculated)
})

export const instructionRecordOwnershipVerified = Effect.fn("Instructions.recordOwnership")(
  function* (
    actor: StaffActor,
    input: { readonly instructionId: string; readonly evidenceNote: string },
  ) {
    yield* requireRole(actor, MANAGER_ROLES)
    const db = yield* Database
    const audit = yield* Audit
    const transaction = yield* Transaction
    const updated = yield* transaction.run(
      Effect.gen(function* () {
        const row = yield* requireInstructionRow(actor, input.instructionId)
        yield* requireOpenInstruction(row)
        const at = yield* now
        const [verified] = yield* db
          .update(instructions)
          .set({ ownershipVerifiedAt: at })
          .where(eq(instructions.id, row.id))
          .returning()
          .pipe(Effect.orDie)
        if (verified === undefined) return yield* Effect.die("Instruction update returned no row")
        yield* addNote({
          organisationId: row.organisationId,
          entityType: "instruction",
          entityId: row.id,
          kind: "ownership_evidence",
          body: input.evidenceNote,
          restricted: false,
          authorUserId: actor.userId,
        })
        yield* audit.record({
          organisationId: row.organisationId,
          actorUserId: actor.userId,
          entityType: "instruction",
          entityId: row.id,
          action: "instruction.ownership_verified",
        })
        yield* emitEvent(
          row.organisationId,
          row.branchId,
          "instruction",
          row.id,
          "instruction.ownership_verified",
        )
        return yield* recalculateOwnerCompliance(verified, actor.userId)
      }),
    )
    return yield* toInstruction(updated)
  },
)

const financeComplete = (setup: FinanceSetup, serviceLevel: string | null) =>
  setup.bankAccountVerified &&
  (serviceLevel !== "fully_managed" ||
    (setup.landlordWalPence !== null && setup.minimumBalancePence !== null))

export const instructionRecordFinanceSetup = Effect.fn("Instructions.recordFinanceSetup")(
  function* (actor: StaffActor, input: { readonly instructionId: string } & FinanceSetup) {
    const db = yield* Database
    const audit = yield* Audit
    const transaction = yield* Transaction
    const updated = yield* transaction.run(
      Effect.gen(function* () {
        const row = yield* requireInstructionRow(actor, input.instructionId)
        yield* requireOpenInstruction(row)
        if (row.kind !== "lettings") {
          return yield* preconditionFailed(
            "INVALID_TRANSITION",
            "Finance set-up applies to lettings instructions only.",
          )
        }
        const terms = yield* decodeLettingsTerms(row)
        const setup: FinanceSetup = {
          bankAccountVerified: input.bankAccountVerified,
          nrlStatus: input.nrlStatus,
          landlordWalPence: input.landlordWalPence,
          minimumBalancePence: input.minimumBalancePence,
        }
        const encoded = yield* encodeStored(FinanceSetup, {
          table: "instructions",
          column: "finance_setup",
          rowId: row.id,
        })(setup).pipe(Effect.orDie)
        const at = yield* now
        const complete = financeComplete(setup, terms.proposedServiceLevel)
        const [saved] = yield* db
          .update(instructions)
          .set({ financeSetup: encoded, financeSetupCompletedAt: complete ? at : null })
          .where(eq(instructions.id, row.id))
          .returning()
          .pipe(Effect.orDie)
        if (saved === undefined) return yield* Effect.die("Instruction update returned no row")
        yield* audit.record({
          organisationId: row.organisationId,
          actorUserId: actor.userId,
          entityType: "instruction",
          entityId: row.id,
          action: complete
            ? "instruction.finance_setup_completed"
            : "instruction.finance_setup_saved",
        })
        yield* emitEvent(
          row.organisationId,
          row.branchId,
          "instruction",
          row.id,
          "instruction.updated",
        )
        return yield* recalculateOwnerCompliance(saved, actor.userId)
      }),
    )
    return yield* toInstruction(updated)
  },
)

export const instructionRevoke = Effect.fn("Instructions.revoke")(function* (
  actor: StaffActor,
  input: {
    readonly instructionId: string
    readonly reason: RevocationReason
    readonly note: string
  },
) {
  const transaction = yield* Transaction
  if (input.reason === "aml_failed") yield* requirePermission(actor, "nominated_officer")
  const revoked = yield* transaction.run(
    Effect.gen(function* () {
      const row = yield* requireInstructionRow(actor, input.instructionId)
      const at = yield* now
      if (input.reason === "cooling_off_cancellation") {
        const withinWindow =
          row.coolingOffEndsAt !== null && at.getTime() <= row.coolingOffEndsAt.getTime()
        if (!withinWindow) {
          return yield* preconditionFailed(
            "INVALID_TRANSITION",
            "No cooling-off period is running for this instruction.",
          )
        }
      }
      if (input.reason === "owner_cancelled_pre_sign" && row.signedAt !== null) {
        return yield* preconditionFailed(
          "INVALID_TRANSITION",
          "The owner has already signed the terms of business.",
        )
      }
      return yield* revokeInstructionRow({
        row,
        reason: input.reason,
        note: input.note,
        actorUserId: actor.userId,
      })
    }),
  )
  yield* setInstructionMonitoring(revoked.id, false)
  return yield* toInstruction(revoked)
})

export const instructionEvaluateGates = Effect.fn("Instructions.evaluateGates")(function* (
  actor: StaffActor,
  instructionId: string,
) {
  const row = yield* requireInstructionRow(actor, instructionId)
  const listing = yield* findListingForInstruction(actor.organisationId, row.id)
  return yield* evaluateGatesFor(row, listing, "public")
})

export const runCoolingOffChecks = Effect.fn("Instructions.runCoolingOffChecks")(function* () {
  const db = yield* Database
  const audit = yield* Audit
  const transaction = yield* Transaction
  const at = yield* now
  const rows = yield* db
    .select()
    .from(instructions)
    .where(
      and(
        isNull(instructions.revokedAt),
        lte(instructions.coolingOffEndsAt, at),
        sql`NOT EXISTS (SELECT 1 FROM ${auditEvents} WHERE ${auditEvents.entityType} = 'instruction' AND ${auditEvents.entityId} = ${instructions.id} AND ${auditEvents.action} = ${COOLING_OFF_ENDED})`,
      ),
    )
    .limit(JOBS.batchSize)
    .pipe(Effect.orDie)
  yield* Effect.forEach(
    rows,
    (row) =>
      transaction.run(
        Effect.gen(function* () {
          yield* audit.record({
            organisationId: row.organisationId,
            actorUserId: null,
            entityType: "instruction",
            entityId: row.id,
            action: COOLING_OFF_ENDED,
          })
          yield* emitEvent(
            row.organisationId,
            row.branchId,
            "instruction",
            row.id,
            COOLING_OFF_ENDED,
          )
        }),
      ),
    { discard: true },
  )
  return rows.length
})
