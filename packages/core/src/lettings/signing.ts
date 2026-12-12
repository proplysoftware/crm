import { Effect } from "effect"
import type { Recipient } from "@proply/contracts/accounting"
import type { StaffActor } from "@proply/contracts/appraisal"
import type { Action, TenancySnapshot } from "@proply/contracts/lettings"
import { and, Database, documents, eq, esignEnvelopes, lettingMoveIns, tenancies } from "@proply/db"
import {
  acknowledgeAgreement,
  envelopeCommand,
  envelopeFile,
  isEnvelopeCompleted,
} from "../accounting"
import { londonDate } from "../appraisal/domain/dates"
import { adult, liable } from "./people"
import {
  blocked,
  corporate,
  people,
  type PropertyScope,
  record,
  link,
  stringValue,
  invalid,
} from "./shared"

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
  const verify = Effect.fn(function* (
    category: "tenancy_agreement_ast" | "guarantor_deed",
    id: string | null,
    ids: readonly string[],
  ) {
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
    yield* acknowledgeAgreement(actor, {
      branchId: t.branchId,
      kind: category,
      linkedEntityId: t.id,
      sourceId: env.id,
    })
    return londonDate(env.completedAt)
  })
  const tenants = t.parties.filter(liable).map((p) => p.partyId)
  const guarantors = t.parties.filter((p) => p.role === "guarantor").map((p) => p.partyId)
  const signers = corporate(t) && action.representativeId ? [action.representativeId] : tenants
  const signedOn = yield* verify("tenancy_agreement_ast", action.agreementId, [
    ...source.instruction.ownerPartyIds,
    ...signers,
  ])
  if (guarantors.length) yield* verify("guarantor_deed", action.deedId, guarantors)
  else if (action.deedId) return yield* blocked("Only attach a deed for a named guarantor.")
  return signedOn
})

export const invite = Effect.fn("Lettings.invite")(function* (
  actor: StaffActor,
  t: TenancySnapshot,
  source: PropertyScope,
  action: Action<"inviteSignatures" | "voidInvitation">,
  requestId: string,
) {
  const db = yield* Database
  const rows = yield* agreements(t, true)
  const branchId = t.branchId
  const target = link("tenancy", t.id)
  const update = db
    .update(tenancies)
    .set({ version: t.version + 1 })
    .where(eq(tenancies.id, t.id))
  if (action["_tag"] === "voidInvitation") {
    const { envelopeId, reason } = action
    if (!rows.some((r) => r.envelope.id === envelopeId))
      return yield* invalid("Choose a signing invitation for this tenancy.")
    yield* envelopeCommand(actor, {
      action: "void",
      branchId,
      envelopeId,
      reason,
      idempotencyKey: "void:" + requestId,
    })
    yield* update.pipe(Effect.orDie)
    return yield* record(actor, branchId, target, "tenancy.invitation.voided", envelopeId)
  }
  const { category, pdf, representativeId, writtenTermsProof } = action
  if (
    rows.some(
      (r) =>
        r.document.category === category &&
        ["created", "in_progress", "completed"].includes(r.envelope.status),
    )
  )
    return yield* blocked("This tenancy already has a live or completed document of that kind.")
  const deed = category === "guarantor_deed"
  if (!deed && !corporate(t) && !writtenTermsProof)
    return yield* blocked("Confirm written information was provided before inviting signatures.")
  const signers: Recipient[] = []
  const add = Effect.fn(function* (ids: readonly string[], role: Recipient["role"]) {
    if (!ids.length) return yield* invalid("Add all required signing parties first.")
    for (const p of yield* people(actor, ids)) {
      if (!p.email) return yield* blocked("Add a contact email for " + p.displayName + ".")
      if (!signers.some((s) => s.role === role && s.email.toLowerCase() === p.email?.toLowerCase()))
        signers.push({ name: p.displayName, email: p.email, role, signOrder: 1 })
    }
  })
  if (deed) {
    yield* add(
      t.parties.filter((p) => p.role === "guarantor").map((p) => p.partyId),
      "guarantor",
    )
  } else {
    yield* add(
      t.parties.filter(liable).map((p) => p.partyId),
      "tenant",
    )
    if (corporate(t)) {
      if (
        !representativeId ||
        !t.parties.some(
          (p) =>
            p.partyId === representativeId &&
            p.role === "permitted_occupier" &&
            adult(p, t.startDate),
        )
      )
        return yield* invalid("Select the authorised company representative.")
      yield* add([representativeId], "tenant")
    }
    yield* add(source.instruction.ownerPartyIds, "landlord")
  }
  const { id } = yield* envelopeCommand(actor, {
    action: "create",
    branchId,
    idempotencyKey: "create:" + requestId,
    draft: {
      category,
      linkedEntityId: t.id,
      pdf,
      signers,
      routingMode: "parallel",
      title: (deed ? "Guarantor deed " : "Tenancy agreement ") + t.reference,
    },
  })
  yield* envelopeCommand(actor, {
    action: "send",
    branchId,
    envelopeId: id,
    idempotencyKey: "send:" + requestId,
  })
  if (!deed)
    yield* db
      .update(lettingMoveIns)
      .set({ writtenTermsProof, representativeId })
      .where(eq(lettingMoveIns.tenancyId, t.id))
      .pipe(Effect.orDie)
  yield* update.pipe(Effect.orDie)
  return yield* record(
    actor,
    branchId,
    target,
    "tenancy.signing.requested",
    stringValue({ category, envelopeId: id, signers: signers.length }),
  )
})
