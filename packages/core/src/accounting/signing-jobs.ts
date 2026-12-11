import { Effect, Result } from "effect"
import {
  Database,
  and,
  eq,
  esignEnvelopes,
  esignSigners,
  instructions,
  isNull,
  lte,
  or,
  workflowRequests,
} from "@proply/db"
import { queueMessages } from "../appraisal/services/messages"
import { instructionRecordSigned } from "../appraisal/services/instructions"
import { Ids, now, toStaffActor } from "../platform"
import { SIGNING, FINANCE } from "./config"
import { stamp } from "./pdf"
import { atomic, denied, emit, id, hash as hashToken, scope, type Scope } from "./shared"
import { closeEnvelope, getEnvelope, mail } from "./signing"

interface Job extends Scope {
  id: string
}
export const processEnvelope = (row: Job) =>
  atomic(
    Effect.gen(function* () {
      const db = yield* Database
      const ctx = { ...scope(row), userId: null }
      const { env, doc, signers } = yield* getEnvelope(ctx, row.id)
      const time = yield* now
      if (env.status === "in_progress" && env.expiresAt && env.expiresAt <= time) {
        yield* closeEnvelope(ctx, env, "expired", "The signing period ended.")
        return 1
      }
      if (env.status !== "completed" || !env.completedAt || env.triggeredAt) return 0
      if (!env.signedKey) {
        const result = yield* stamp(doc, env, signers)
        for (const signer of signers) {
          const token = yield* (yield* Ids).token
          yield* mail(ctx, signer.email, doc.title, "doc", token, signer.id)
          yield* db
            .update(esignSigners)
            .set({
              copyHash: hashToken(token),
              copyExpiresAt: new Date(time.getTime() + SIGNING.copyExpiry),
            })
            .where(eq(esignSigners.id, signer.id))
            .pipe(Effect.orDie)
        }
        yield* db
          .update(esignEnvelopes)
          .set({ ...result, lastAttemptAt: time, failure: null })
          .where(eq(esignEnvelopes.id, env.id))
          .pipe(Effect.orDie)
        const members = yield* db.query.staffMemberships
          .findMany({ where: { organisationId: ctx.organisationId } })
          .pipe(Effect.orDie)
        const ids = members
          .filter(
            (m) =>
              m.branchIds.includes(ctx.branchId) &&
              (m.userId === doc.createdBy || ["admin", "manager"].includes(m.role)),
          )
          .map((m) => m.userId)
        const recipients = ids.length
          ? yield* db.query.user.findMany({ where: { id: { in: ids } } }).pipe(Effect.orDie)
          : []
        yield* queueMessages(
          recipients.map((u) => ({ email: u.email, phone: null })),
          ["email"],
          {
            organisationId: ctx.organisationId,
            template: "accounts_notice",
            relatedEntity: "esign_envelope",
            relatedId: env.id,
            subject: "Signed document ready",
            body:
              "Open Documents and search for envelope " +
              env.id +
              " to download the signed copy and certificate.",
          },
        )
        yield* emit(ctx, "document", env.id, "esign.envelope.completed", result.postSignSha256)
      }
      if (doc.category.endsWith("_instruction_agreement")) {
        const [instruction] = yield* db
          .select()
          .from(instructions)
          .where(
            and(
              eq(instructions.id, doc.linkedEntityId),
              eq(instructions.branchId, doc.branchId),
              eq(instructions.organisationId, doc.organisationId),
            ),
          )
          .for("update")
          .pipe(Effect.orDie)
        const member = yield* db.query.staffMemberships
          .findFirst({ where: { organisationId: doc.organisationId, userId: doc.createdBy } })
          .pipe(Effect.orDie)
        if (!instruction || !member || !member.branchIds.includes(doc.branchId))
          return yield* denied()
        const result = yield* Effect.result(
          atomic(
            instructionRecordSigned(yield* toStaffActor(member), {
              instructionId: instruction.id,
              signingChannel: "distance",
              ownerIsConsumer: instruction.ownerIsConsumer,
              signedAt: env.completedAt.toISOString(),
              earlyStartWaiver: false,
              evidenceNote: "Signed envelope " + env.id,
            }),
          ),
        )
        if (Result.isFailure(result)) {
          yield* db
            .update(esignEnvelopes)
            .set({
              failure: "Review the linked instruction before applying the signed terms.",
              lastAttemptAt: time,
            })
            .where(eq(esignEnvelopes.id, env.id))
            .pipe(Effect.orDie)
          return 1
        }
      } else if (doc.category !== "general" && doc.category !== "complaint_evidence") {
        yield* db
          .insert(workflowRequests)
          .values({
            ...scope(ctx),
            id: id(),
            kind: doc.category,
            linkedEntityId: doc.linkedEntityId,
            sourceId: env.id,
          })
          .onConflictDoNothing()
          .pipe(Effect.orDie)
      }
      yield* db
        .update(esignEnvelopes)
        .set({ triggeredAt: time, failure: null, lastAttemptAt: time })
        .where(eq(esignEnvelopes.id, env.id))
        .pipe(Effect.orDie)
      return 1
    }),
  )
export const runSigning = Effect.fn(function* () {
  const db = yield* Database
  const time = yield* now
  const rows = yield* db
    .select()
    .from(esignEnvelopes)
    .where(
      or(
        and(eq(esignEnvelopes.status, "in_progress"), lte(esignEnvelopes.expiresAt, time)),
        and(
          eq(esignEnvelopes.status, "completed"),
          isNull(esignEnvelopes.triggeredAt),
          or(
            isNull(esignEnvelopes.lastAttemptAt),
            lte(esignEnvelopes.lastAttemptAt, new Date(time.getTime() - SIGNING.retry)),
          ),
        ),
      ),
    )
    .limit(FINANCE.batch)
    .pipe(Effect.orDie)
  let count = 0
  for (const row of rows) {
    const result = yield* Effect.result(processEnvelope(row))
    if (Result.isSuccess(result)) count += result.success
    else if (row.status === "completed")
      yield* db
        .update(esignEnvelopes)
        .set({ lastAttemptAt: time, failure: "Document processing failed. The worker will retry." })
        .where(and(eq(esignEnvelopes.id, row.id), isNull(esignEnvelopes.triggeredAt)))
        .pipe(Effect.orDie)
  }
  return count
})
