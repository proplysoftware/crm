import { Effect } from "effect"
import type { StaffActor } from "@proply/contracts/appraisal"
import type { Action, TenancySnapshot } from "@proply/contracts/lettings"
import { and, Database, documents, eq, esignEnvelopes } from "@proply/db"
import { envelopeCommand, envelopeFile, isEnvelopeCompleted } from "../accounting"
import { liable } from "./people"
import { blocked, corporate, people, type PropertyScope } from "./shared"

export const agreements = Effect.fn("Lettings.agreements")(function* (
  t: TenancySnapshot,
  lock = false,
) {
  const db = yield* Database
  const q = db
    .select({ envelope: esignEnvelopes, document: documents })
    .from(esignEnvelopes)
    .innerJoin(documents, eq(documents.id, esignEnvelopes.documentId))
    .where(
      and(
        eq(esignEnvelopes.organisationId, t.organisationId),
        eq(esignEnvelopes.branchId, t.branchId),
        eq(documents.organisationId, t.organisationId),
        eq(documents.branchId, t.branchId),
        eq(documents.linkedEntityId, t.id),
      ),
    )
  const rows = yield* (lock ? q.for("update") : q).pipe(Effect.orDie)
  return rows.filter((r) =>
    ["tenancy_agreement_ast", "guarantor_deed"].includes(r.document.category),
  )
})

export const unsigned = Effect.fn("Lettings.unsigned")(function* (t: TenancySnapshot) {
  const rows = yield* agreements(t, true)
  if (
    rows.some(
      ({ envelope }) => !["voided", "declined", "expired", "cancelled"].includes(envelope.status),
    )
  )
    return yield* blocked(
      "Resolve the existing agreement or deed in Documents before changing this tenancy.",
    )
})

export const voidUnsigned = Effect.fn("Lettings.void")(function* (
  actor: StaffActor,
  t: TenancySnapshot,
  reason: string,
) {
  const rows = yield* agreements(t, true)
  if (rows.some(({ envelope }) => envelope.status === "completed"))
    return yield* blocked("An agreement has been signed. Resolve it before cancellation.")
  for (const { envelope } of rows)
    if (["created", "in_progress"].includes(envelope.status))
      yield* envelopeCommand(actor, {
        action: "void",
        reason,
        branchId: t.branchId,
        envelopeId: envelope.id,
        idempotencyKey: "void:" + envelope.id,
      })
})
export const verifySignatures = Effect.fn("Lettings.signatures")(function* (
  actor: StaffActor,
  t: TenancySnapshot,
  source: PropertyScope,
  action: Action<"activate">,
) {
  const db = yield* Database
  const rows = yield* agreements(t, true)
  const updated = yield* db.query.auditEvents
    .findFirst({
      where: {
        organisationId: t.organisationId,
        entityId: t.id,
        entityType: "tenancy",
        action: "tenancy.updated",
      },
      orderBy: { createdAt: "desc" },
    })
    .pipe(Effect.orDie)
  const verify = Effect.fn(function* (category: string, id: string | null, ids: readonly string[]) {
    const match = rows.find((r) => r.envelope.id === id && r.document.category === category)
    const env = match?.envelope
    if (
      !match ||
      !env ||
      !(yield* isEnvelopeCompleted(actor, {
        branchId: t.branchId,
        linkedEntityId: t.id,
        envelopeId: env.id,
        category,
      })) ||
      !env.completedAt ||
      !env.postSignSha256 ||
      !env.auditSha256 ||
      (updated && updated.createdAt > match.document.createdAt)
    )
      return yield* blocked(
        "Select a completed, sealed agreement and any required deed for the current tenancy terms.",
      )
    yield* envelopeFile(actor, t.branchId, env.id, "signed")
    yield* envelopeFile(actor, t.branchId, env.id, "certificate")
    const signed = yield* db.query.esignSigners
      .findMany({ where: { envelopeId: env.id } })
      .pipe(Effect.orDie)
    const required = yield* people(actor, ids)
    const emails = new Set(required.map((p) => p.email?.trim().toLowerCase()))
    const missing = required.some((person) => {
      const email = person.email?.trim().toLowerCase()
      const role =
        category === "guarantor_deed"
          ? "guarantor"
          : source.instruction.ownerPartyIds.includes(person.id)
            ? "landlord"
            : "tenant"
      return (
        !email || !signed.some((s) => s.email.trim().toLowerCase() === email && s.role === role)
      )
    })
    if (
      missing ||
      emails.size !== ids.length ||
      signed.some(
        (s) => !s.signedAt || s.status !== "signed" || s.preSignSha256 !== match.document.sha256,
      )
    )
      return yield* blocked(
        "Check all required signatures and party email addresses on the executed documents.",
      )
  })
  const tenants = t.parties.filter(liable).map((p) => p.partyId)
  const guarantors = t.parties.filter((p) => p.role === "guarantor").map((p) => p.partyId)
  const signers = corporate(t) && action.representativeId ? [action.representativeId] : tenants
  yield* verify("tenancy_agreement_ast", action.agreementId, [
    ...source.instruction.ownerPartyIds,
    ...signers,
  ])
  if (guarantors.length) yield* verify("guarantor_deed", action.deedId, guarantors)
  else if (action.deedId) return yield* blocked("Only attach a deed for a named guarantor.")
})
