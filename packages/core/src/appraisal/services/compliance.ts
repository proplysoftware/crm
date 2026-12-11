import { Effect } from "effect"

import {
  type ComplianceHoldStatus,
  NotFound,
  type NominatedOfficerDecision,
  RestrictedVerificationDetail,
  type StaffActor,
} from "@proply/contracts/appraisal"
import { complianceHolds, Database, eq } from "@proply/db"

import { Audit } from "../../platform/audit"
import { hasBranchAccess, requireBranchAccess, requirePermission } from "../../platform/policy"
import { decodeStored } from "../../platform/stored"
import { now } from "../../platform/time"
import { Transaction } from "../../platform/transaction"
import { reviewSanctionsMatch } from "../domain"
import { preconditionFailed } from "../domain/failures"
import {
  addNote,
  declineInstruction,
  emitRestricted,
  findInstructionRow,
  holdOf,
  loadInstructionModels,
  placeHold,
  requireInstructionRow,
} from "./instruction-state"
import {
  applyOutcome,
  findVerificationRow,
  setInstructionMonitoring,
  toVerification,
} from "./verifications"

const OFFICER = "nominated_officer"

const DECISION_OUTCOME: {
  readonly [D in NominatedOfficerDecision]: {
    readonly status: ComplianceHoldStatus
    readonly requiresConsentRequest: boolean
  }
} = {
  no_grounds: { status: "released", requiresConsentRequest: false },
  sar_filed_seek_consent: { status: "active", requiresConsentRequest: false },
  sar_filed_stop: { status: "declined", requiresConsentRequest: false },
  consent_granted: { status: "released", requiresConsentRequest: true },
  consent_refused: { status: "declined", requiresConsentRequest: true },
}

export const complianceReportSuspicion = Effect.fn("Compliance.reportSuspicion")(function* (
  actor: StaffActor,
  input: { readonly instructionId: string; readonly reportText: string },
) {
  const transaction = yield* Transaction
  yield* transaction.run(
    Effect.gen(function* () {
      const row = yield* requireInstructionRow(actor, input.instructionId)
      const hold = yield* placeHold(row, actor.userId, input.reportText)
      yield* emitRestricted(
        row.organisationId,
        row.branchId,
        "instruction",
        row.id,
        "compliance.internal_report_made",
      )
      yield* addNote({
        organisationId: row.organisationId,
        entityType: "compliance_hold",
        entityId: hold.id,
        kind: "internal_report",
        body: input.reportText,
        restricted: true,
        authorUserId: actor.userId,
      })
    }),
  )
  return { reported: true }
})

export const complianceListHolds = Effect.fn("Compliance.listHolds")(function* (
  actor: StaffActor,
  status: ComplianceHoldStatus | undefined,
) {
  yield* requirePermission(actor, OFFICER)
  const db = yield* Database
  const rows = yield* db.query.complianceHolds
    .findMany({
      where: {
        organisationId: actor.organisationId,
        ...(status === undefined ? {} : { status }),
      },
      orderBy: { createdAt: "desc" },
    })
    .pipe(Effect.orDie)
  return yield* Effect.forEach(rows, holdOf)
})

export const complianceDecide = Effect.fn("Compliance.decide")(function* (
  actor: StaffActor,
  input: {
    readonly holdId: string
    readonly decision: NominatedOfficerDecision
    readonly note: string
  },
) {
  yield* requirePermission(actor, OFFICER)
  const db = yield* Database
  const audit = yield* Audit
  const transaction = yield* Transaction
  const result = yield* transaction.run(
    Effect.gen(function* () {
      const hold = yield* db.query.complianceHolds
        .findFirst({ where: { id: input.holdId, organisationId: actor.organisationId } })
        .pipe(Effect.orDie)
      if (hold === undefined)
        return yield* new NotFound({ entity: "compliance_hold", id: input.holdId })
      if (hold.status !== "active") {
        return yield* preconditionFailed("INVALID_TRANSITION", "This hold is already closed.", [
          hold.status,
        ])
      }
      const outcome = DECISION_OUTCOME[input.decision]
      const consentRequested = hold.decision === "sar_filed_seek_consent"
      const outOfOrder =
        (outcome.requiresConsentRequest && !consentRequested) ||
        (input.decision === "sar_filed_seek_consent" && consentRequested)
      if (outOfOrder) {
        return yield* preconditionFailed(
          "INVALID_TRANSITION",
          "That decision does not follow the current state of this hold.",
          [hold.decision ?? "none", input.decision],
        )
      }
      const at = yield* now
      const [updated] = yield* db
        .update(complianceHolds)
        .set({
          status: outcome.status,
          decision: input.decision,
          decisionNote: input.note,
          consentRequestedAt:
            input.decision === "sar_filed_seek_consent" ? at : hold.consentRequestedAt,
          closedAt: outcome.status === "active" ? null : at,
        })
        .where(eq(complianceHolds.id, hold.id))
        .returning()
        .pipe(Effect.orDie)
      if (updated === undefined)
        return yield* new NotFound({ entity: "compliance_hold", id: hold.id })
      const instruction = yield* findInstructionRow(actor.organisationId, hold.instructionId)
      yield* audit.record({
        organisationId: actor.organisationId,
        actorUserId: actor.userId,
        entityType: "compliance_hold",
        entityId: hold.id,
        action: "compliance.sar_decision_recorded",
        detail: `${input.decision}: ${input.note}`,
        restricted: true,
      })
      yield* emitRestricted(
        actor.organisationId,
        instruction.branchId,
        "instruction",
        instruction.id,
        "compliance.sar_decision_recorded",
      )
      if (outcome.status === "released") {
        yield* emitRestricted(
          actor.organisationId,
          instruction.branchId,
          "instruction",
          instruction.id,
          "compliance.hold_released",
        )
      }
      if (outcome.status === "declined") {
        yield* declineInstruction(instruction, actor.userId)
      }
      return {
        hold: updated,
        declinedInstructionId: outcome.status === "declined" ? instruction.id : null,
      }
    }),
  )
  if (result.declinedInstructionId !== null) {
    yield* setInstructionMonitoring(result.declinedInstructionId, false)
  }
  return yield* holdOf(result.hold)
})

export const complianceReviewSanctions = Effect.fn("Compliance.reviewSanctions")(function* (
  actor: StaffActor,
  input: { readonly verificationId: string; readonly confirmed: boolean; readonly note: string },
) {
  yield* requirePermission(actor, OFFICER)
  const audit = yield* Audit
  const transaction = yield* Transaction
  const updated = yield* transaction.run(
    Effect.gen(function* () {
      const row = yield* findVerificationRow(actor.organisationId, input.verificationId)
      if (row.instructionId !== null) {
        const instruction = yield* findInstructionRow(actor.organisationId, row.instructionId)
        yield* requireBranchAccess(actor, instruction.branchId)
      }
      const verification = yield* toVerification(row, true)
      yield* reviewSanctionsMatch({
        status: verification.status,
        confirmed: input.confirmed,
        identity: verification.identity,
        pepFlag: verification.pepFlag,
      })
      yield* addNote({
        organisationId: row.organisationId,
        entityType: "verification",
        entityId: row.id,
        kind: "sanctions_review",
        body: input.note,
        restricted: true,
        authorUserId: actor.userId,
      })
      yield* audit.record({
        organisationId: row.organisationId,
        actorUserId: actor.userId,
        entityType: "verification",
        entityId: row.id,
        action: input.confirmed
          ? "compliance.sanctions_match_confirmed"
          : "compliance.sanctions_cleared",
        restricted: true,
      })
      return yield* applyOutcome(
        row,
        {
          identity: verification.identity,
          sanctions: input.confirmed ? "confirmed_match" : "clear",
          pepFlag: verification.pepFlag,
          summary: null,
        },
        actor.userId,
      )
    }),
  )
  if (input.confirmed && updated.instructionId !== null) {
    yield* setInstructionMonitoring(updated.instructionId, false)
  }
  return yield* toVerification(updated, true)
})

export const complianceListSanctionsReviews = Effect.fn("Compliance.listSanctionsReviews")(
  function* (actor: StaffActor) {
    yield* requirePermission(actor, OFFICER)
    const db = yield* Database
    const rows = yield* db.query.verifications
      .findMany({
        where: { organisationId: actor.organisationId, status: "sanctions_review" },
        orderBy: { createdAt: "asc" },
      })
      .pipe(Effect.orDie)
    const instructionIds = [
      ...new Set(rows.flatMap((row) => (row.instructionId === null ? [] : [row.instructionId]))),
    ]
    const instructionRows =
      instructionIds.length === 0
        ? []
        : yield* db.query.instructions
            .findMany({
              where: { organisationId: actor.organisationId, id: { in: instructionIds } },
            })
            .pipe(Effect.orDie)
    const visible = instructionRows.filter((row) => hasBranchAccess(actor, row.branchId))
    const models = yield* loadInstructionModels(actor.organisationId, visible)
    return yield* Effect.forEach(
      rows.flatMap((row) => {
        const instruction = models.find((model) => model.id === row.instructionId)
        return instruction === undefined ? [] : [{ row, instruction }]
      }),
      ({ row, instruction }) =>
        Effect.map(toVerification(row, true), (verification) => ({ verification, instruction })),
    )
  },
)

export const complianceGetVerificationDetail = Effect.fn("Compliance.getVerificationDetail")(
  function* (actor: StaffActor, verificationId: string) {
    yield* requirePermission(actor, OFFICER)
    const row = yield* findVerificationRow(actor.organisationId, verificationId)
    return yield* decodeStored(RestrictedVerificationDetail, {
      table: "verifications",
      rowId: row.id,
    })({
      verificationId: row.id,
      sanctions: row.sanctions,
      providerSummary: row.providerSummary,
      reportDocumentName: row.reportDocumentName,
    }).pipe(Effect.orDie)
  },
)
