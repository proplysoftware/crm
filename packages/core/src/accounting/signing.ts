import { Effect, Schema } from "effect"
import {
  EnvelopeCommand,
  EnvelopeList,
  SigningDecision,
  type EnvelopeDraft,
  type FileKind,
} from "@proply/contracts/accounting"
import type { StaffActor } from "@proply/contracts/appraisal"
import { Database, and, documents, eq, esignEnvelopes, esignSigners, inArray } from "@proply/db"
import { Storage } from "@proply/storage"
import { Ids, now } from "../platform"
import { OutboundMessaging } from "../integrations"
import { publicLinks, queueMessages } from "../appraisal/services/messages"
import { workStatus } from "./requests"
import { SIGNING } from "./config"
import { readFile, storeFile, validatePdf, type Document, type Envelope, type Signer } from "./pdf"
import {
  access,
  atomic,
  denied,
  emit,
  fail,
  hash,
  id,
  locked,
  manager,
  missing,
  once,
  scope,
  tenancy,
  unavailable,
  type Context,
  type Scope,
} from "./shared"

export const getEnvelope = Effect.fn(function* (ctx: Scope, envelopeId: string) {
  const db = yield* Database
  const [env] = yield* db
    .select()
    .from(esignEnvelopes)
    .where(
      and(
        eq(esignEnvelopes.id, envelopeId),
        eq(esignEnvelopes.organisationId, ctx.organisationId),
        eq(esignEnvelopes.branchId, ctx.branchId),
      ),
    )
    .for("update")
    .pipe(Effect.orDie)
  if (!env) return yield* missing("Envelope")
  const doc = yield* db.query.documents
    .findFirst({ where: { ...scope(ctx), id: env.documentId } })
    .pipe(Effect.orDie)
  if (!doc) return yield* missing("Document")
  const signers = yield* db.query.esignSigners
    .findMany({ where: { envelopeId }, orderBy: { signOrder: "asc", id: "asc" } })
    .pipe(Effect.orDie)
  return { env, doc, signers }
})
const visible = (actor: StaffActor, doc: Document) =>
  manager(actor) || doc.createdBy === actor.userId
export const listEnvelopes = Effect.fn(function* (actor: StaffActor, branchId: string) {
  const ctx = yield* access(actor, branchId, "document")
  const db = yield* Database
  const storage = yield* Storage
  const email = yield* OutboundMessaging
  const rows = yield* db
    .select({ env: esignEnvelopes, doc: documents })
    .from(esignEnvelopes)
    .innerJoin(documents, eq(documents.id, esignEnvelopes.documentId))
    .where(
      and(
        eq(esignEnvelopes.organisationId, ctx.organisationId),
        eq(esignEnvelopes.branchId, branchId),
        manager(actor) ? undefined : eq(documents.createdBy, actor.userId),
      ),
    )
    .orderBy(esignEnvelopes.createdAt)
    .pipe(Effect.orDie)
  const people = rows.length
    ? yield* db.query.esignSigners
        .findMany({
          where: { envelopeId: { in: rows.map((r) => r.env.id) } },
          orderBy: { signOrder: "asc" },
        })
        .pipe(Effect.orDie)
    : []
  const work = yield* workStatus(
    ctx,
    rows.map((r) => r.env.id),
  )
  return yield* Schema.decodeUnknownEffect(EnvelopeList)({
    enabled: storage.enabled && !!storage.read,
    emailEnabled: email.mode === "smtp",
    envelopes: rows.toReversed().map(({ env, doc }) => ({
      ...env,
      ready: !!env.signedKey,
      work: work.get(env.id) ?? null,
      title: doc.title,
      category: doc.category,
      linkedEntityId: doc.linkedEntityId,
      createdAt: env.createdAt.toISOString(),
      expiresAt: env.expiresAt?.toISOString() ?? null,
      signers: people.filter((s) => s.envelopeId === env.id),
    })),
  }).pipe(Effect.mapError(() => locked("Invalid envelope record.")))
})
const validateLink = Effect.fn(function* (ctx: Context, draft: EnvelopeDraft) {
  const db = yield* Database
  const { category, linkedEntityId, signers } = draft
  const validatePeople = Effect.fn(function* (
    personIds: readonly string[],
    roles: readonly string[],
  ) {
    const people = yield* db.query.parties
      .findMany({ where: { organisationId: ctx.organisationId, id: { in: [...personIds] } } })
      .pipe(Effect.orDie)
    if (
      !people.length ||
      people.length !== personIds.length ||
      people.some(
        (p) =>
          !p.email ||
          !signers.some(
            (s) => roles.includes(s.role) && s.email.toLowerCase() === p.email?.toLowerCase(),
          ),
      )
    )
      return yield* fail("Add every required signer using the email on their record.")
  })
  if (category.endsWith("_instruction_agreement")) {
    const instruction = yield* db.query.instructions
      .findFirst({ where: { ...scope(ctx), id: linkedEntityId } })
      .pipe(Effect.orDie)
    if (!instruction || !category.startsWith(instruction.kind + "_"))
      return yield* missing("Instruction")
    if (instruction.signedAt || instruction.revokedAt)
      return yield* locked("This instruction cannot be signed.")
    yield* validatePeople(instruction.ownerPartyIds, [
      instruction.kind === "sales" ? "vendor" : "landlord",
    ])
  } else if (
    ["tenancy_agreement_ast", "guarantor_deed", "tenancy_renewal_addendum"].includes(category)
  ) {
    const t = yield* tenancy(ctx, linkedEntityId)
    if (["terminated", "cancelled"].includes(t.status))
      return yield* locked("This tenancy has ended.")
    const roster = yield* db.query.tenancyParties
      .findMany({ where: { tenancyId: t.id, movedOutDate: { isNull: true } } })
      .pipe(Effect.orDie)
    if (category === "guarantor_deed")
      yield* validatePeople(
        roster.filter((r) => r.role === "guarantor").map((r) => r.partyId),
        ["guarantor"],
      )
    else {
      yield* validatePeople(
        roster.filter((r) => ["lead_tenant", "tenant"].includes(r.role)).map((r) => r.partyId),
        ["tenant"],
      )
      yield* validatePeople([t.landlordPartyId], ["landlord"])
    }
  }
})
const create = Effect.fn(function* (ctx: Context, draft: EnvelopeDraft) {
  const db = yield* Database
  if (!ctx.userId) return yield* denied()
  if (new Set(draft.signers.map((s) => s.email.toLowerCase())).size !== draft.signers.length)
    return yield* fail("Enter each email only once.")
  yield* validateLink(ctx, draft)
  const data = yield* validatePdf(draft.pdf)
  const envelopeId = id()
  const documentId = id()
  const storageKey = yield* storeFile(ctx.organisationId + "/documents/" + documentId, data)
  yield* db
    .insert(documents)
    .values({
      ...scope(ctx),
      id: documentId,
      storageKey,
      title: draft.title,
      category: draft.category,
      linkedEntityId: draft.linkedEntityId,
      sha256: hash(data),
      createdBy: ctx.userId,
    })
    .pipe(Effect.orDie)
  yield* db
    .insert(esignEnvelopes)
    .values({ ...scope(ctx), id: envelopeId, documentId, routingMode: draft.routingMode })
    .pipe(Effect.orDie)
  yield* db
    .insert(esignSigners)
    .values(draft.signers.map((s) => ({ ...s, id: id(), envelopeId })))
    .pipe(Effect.orDie)
  yield* emit(ctx, "document", envelopeId, "esign.envelope.created", documentId)
  return envelopeId
})
export const mail = Effect.fn(function* (
  ctx: Scope,
  email: string,
  title: string,
  path: "sign" | "doc",
  token: string,
  signerId: string,
) {
  if ((yield* OutboundMessaging).mode !== "smtp")
    return yield* unavailable("Configure email delivery to send signing links.")
  const link = (yield* publicLinks).residentUrl + "/" + path + "/" + token
  const invite = path === "sign"
  const count = yield* queueMessages([{ email, phone: null }], ["email"], {
    organisationId: ctx.organisationId,
    template: invite ? "signing_invite" : "signed_copy",
    subject: (invite ? "Please sign " : "Your signed copy of ") + title,
    body: (invite ? "Read and sign your document" : "Download your signed document") + "\n" + link,
    relatedEntity: "esign_signer",
    relatedId: signerId,
  })
  if (count !== 1) return yield* unavailable("Could not queue the signing link.")
})
const invite = Effect.fn(function* (
  ctx: Context,
  env: Envelope,
  doc: Document,
  signers: readonly Signer[],
  remind = false,
) {
  const db = yield* Database
  const pending = signers.filter((s) => s.status !== "signed")
  const order = Math.min(...pending.map((s) => s.signOrder))
  for (const s of pending) {
    if (env.routingMode === "sequential" && s.signOrder !== order) continue
    if (!remind && s.status !== "pending") continue
    const token = yield* (yield* Ids).token
    yield* mail(ctx, s.email, doc.title, "sign", token, s.id)
    yield* db
      .update(esignSigners)
      .set({
        tokenHash: hash(token),
        status: s.viewedAt ? "viewed" : "notified",
        notifiedAt: s.notifiedAt ?? (yield* now),
      })
      .where(eq(esignSigners.id, s.id))
      .pipe(Effect.orDie)
    yield* emit(
      ctx,
      "document",
      env.id,
      remind ? "esign.recipient.reminded" : "esign.recipient.notified",
      s.id,
    )
  }
})
export const closeEnvelope = Effect.fn(function* (
  ctx: Context,
  env: Envelope,
  status: "expired" | "declined" | "voided",
  reason: string,
) {
  const db = yield* Database
  yield* db
    .update(esignEnvelopes)
    .set({ status, reason })
    .where(eq(esignEnvelopes.id, env.id))
    .pipe(Effect.orDie)
  yield* db
    .update(esignSigners)
    .set({ status: "revoked", tokenHash: null })
    .where(
      and(
        eq(esignSigners.envelopeId, env.id),
        inArray(esignSigners.status, ["pending", "notified", "viewed"]),
      ),
    )
    .pipe(Effect.orDie)
  yield* emit(ctx, "document", env.id, "esign.envelope." + status, reason)
})
export const envelopeCommand = Effect.fn(function* (actor: StaffActor, cmd: EnvelopeCommand) {
  const ctx = yield* access(actor, cmd.branchId, "document")
  if (!Schema.is(EnvelopeCommand)(cmd))
    return yield* fail("Check your PDF, title, reference and signer details.")
  return yield* once(
    ctx,
    cmd.idempotencyKey,
    "envelope",
    cmd,
    Effect.gen(function* () {
      if (cmd.action === "create") return yield* create(ctx, cmd.draft)
      const db = yield* Database
      const { env, doc, signers } = yield* getEnvelope(ctx, cmd.envelopeId)
      if (!visible(actor, doc)) return yield* denied()
      const time = yield* now
      if (
        (env.expiresAt && env.expiresAt <= time) ||
        !["created", "in_progress"].includes(env.status)
      )
        return yield* locked("This envelope is closed.")
      if (cmd.action === "void") yield* closeEnvelope(ctx, env, "voided", cmd.reason)
      else {
        if (cmd.action === "send") {
          if (env.status !== "created") return yield* locked("Invitations have already been sent.")
          yield* readFile(doc.storageKey, doc.sha256)
          yield* db
            .update(esignEnvelopes)
            .set({
              status: "in_progress",
              sentAt: time,
              expiresAt: new Date(time.getTime() + SIGNING.expiry),
            })
            .where(eq(esignEnvelopes.id, env.id))
            .pipe(Effect.orDie)
          yield* emit(ctx, "document", env.id, "esign.envelope.sent", doc.sha256)
        } else if (env.status !== "in_progress") return yield* locked("Send the envelope first.")
        yield* invite(ctx, env, doc, signers, cmd.action === "remind")
      }
      return env.id
    }),
  )
})
const gone = () => fail("This signing link is no longer available.", "LINK_INACTIVE", 410)
const locate = Effect.fn(function* (token: string, copy = false) {
  const db = yield* Database
  const signer = yield* db.query.esignSigners
    .findFirst({ where: copy ? { copyHash: hash(token) } : { tokenHash: hash(token) } })
    .pipe(Effect.orDie)
  if (!signer) return yield* gone()
  const row = yield* db.query.esignEnvelopes
    .findFirst({ where: { id: signer.envelopeId } })
    .pipe(Effect.orDie)
  if (!row) return yield* gone()
  return { ...scope(row), userId: null, signerId: signer.id, envelopeId: row.id }
})
type Link = Effect.Success<ReturnType<typeof locate>>
const active = Effect.fn(function* (ctx: Link, token: string) {
  const { env, doc, signers } = yield* getEnvelope(ctx, ctx.envelopeId)
  const signer = signers.find((s) => s.id === ctx.signerId)
  const time = yield* now
  if (
    env.status !== "in_progress" ||
    !env.expiresAt ||
    env.expiresAt <= time ||
    !signer ||
    signer.tokenHash !== hash(token) ||
    !["notified", "viewed"].includes(signer.status)
  )
    return yield* gone()
  return { env, doc, signers, signer, time, expiresAt: env.expiresAt.toISOString() }
})
export interface Evidence {
  ip: string
  agent: string
}
const file = Effect.fn(function* (doc: Document, env: Envelope, kind: FileKind) {
  const [key, digest] =
    kind === "source"
      ? [doc.storageKey, doc.sha256]
      : kind === "signed"
        ? [env.signedKey, env.postSignSha256]
        : [env.auditKey, env.auditSha256]
  if (!key || !digest) return yield* locked("The PDF is still being prepared.")
  const data = yield* readFile(key, digest)
  return { title: doc.title, sha256: digest, pdf: Buffer.from(data).toString("base64") }
})
export const openSigning = (token: string, evidence: Evidence) =>
  atomic(
    Effect.gen(function* () {
      const ctx = yield* locate(token)
      const { env, doc, signer, time, expiresAt } = yield* active(ctx, token)
      const source = yield* file(doc, env, "source")
      if (!signer.viewedAt) {
        yield* (yield* Database)
          .update(esignSigners)
          .set({
            viewedAt: time,
            viewedIp: evidence.ip,
            viewedAgent: evidence.agent.slice(0, SIGNING.agentLimit),
            status: "viewed",
          })
          .where(eq(esignSigners.id, signer.id))
          .pipe(Effect.orDie)
        yield* emit(ctx, "document", env.id, "esign.recipient.viewed", signer.id)
      }
      return { ...source, name: signer.name, role: signer.role, expiresAt }
    }),
  )
export const decideSigning = Effect.fn(function* (
  token: string,
  key: string,
  decision: SigningDecision,
  evidence: Evidence,
) {
  if (!Schema.is(SigningDecision)(decision))
    return yield* fail("Read the document and confirm your decision.")
  const ctx = yield* locate(token)
  if (!key.trim()) return yield* fail("Idempotency-Key is required.", "IDEMPOTENCY_REQUIRED", 400)
  return yield* once(
    ctx,
    hash("sign:" + hash(token) + ":" + key),
    "decision",
    decision,
    Effect.gen(function* () {
      const { env, doc, signers, signer, time } = yield* active(ctx, token)
      const db = yield* Database
      if (!signer.viewedAt) return yield* locked("Open the document before signing.")
      if (decision.action === "decline") {
        yield* db
          .update(esignSigners)
          .set({ status: "declined" })
          .where(eq(esignSigners.id, signer.id))
          .pipe(Effect.orDie)
        yield* closeEnvelope(ctx, env, "declined", decision.reason)
        return signer.id
      }
      if (
        decision.documentHash !== doc.sha256 ||
        decision.signature.normalize("NFC") !== signer.name.normalize("NFC")
      )
        return yield* fail("Check your full name and document version.")
      yield* readFile(doc.storageKey, doc.sha256)
      const signature = Buffer.from(decision.signature)
      const signatureKey = yield* storeFile(
        ctx.organisationId + "/signatures/" + env.id,
        signature,
        "text/plain",
      )
      yield* db
        .update(esignSigners)
        .set({
          status: "signed",
          signedAt: time,
          signedIp: evidence.ip,
          signedAgent: evidence.agent.slice(0, SIGNING.agentLimit),
          signatureKey,
          signatureHash: hash(signature),
          consentVersion: SIGNING.consent,
          preSignSha256: doc.sha256,
        })
        .where(eq(esignSigners.id, signer.id))
        .pipe(Effect.orDie)
      yield* emit(ctx, "document", env.id, "esign.recipient.signed", signer.id)
      const rest = signers.filter((s) => s.id !== signer.id && s.status !== "signed")
      if (!rest.length) {
        yield* db
          .update(esignEnvelopes)
          .set({ status: "completed", completedAt: time })
          .where(eq(esignEnvelopes.id, env.id))
          .pipe(Effect.orDie)
        yield* emit(ctx, "document", env.id, "esign.stamp.requested")
      } else yield* invite(ctx, env, doc, rest)
      return signer.id
    }),
  )
})
export const publicCopy = (token: string) =>
  atomic(
    Effect.gen(function* () {
      const ctx = yield* locate(token, true)
      const { env, doc, signers } = yield* getEnvelope(ctx, ctx.envelopeId)
      const signer = signers.find((s) => s.copyHash === hash(token))
      if (!signer?.copyExpiresAt || signer.copyExpiresAt <= (yield* now)) return yield* gone()
      return yield* file(doc, env, "signed")
    }),
  )
export const envelopeFile = (
  actor: StaffActor,
  branchId: string,
  envelopeId: string,
  kind: FileKind,
) =>
  atomic(
    Effect.gen(function* () {
      const { env, doc } = yield* getEnvelope(
        yield* access(actor, branchId, "document"),
        envelopeId,
      )
      if (!visible(actor, doc)) return yield* denied()
      return yield* file(doc, env, kind)
    }),
  )
interface Check {
  branchId: string
  envelopeId: string
  linkedEntityId: string
  category: string
}
export const isEnvelopeCompleted = Effect.fn(function* (actor: StaffActor, input: Check) {
  const ctx = yield* access(actor, input.branchId, "document")
  const { env, doc } = yield* getEnvelope(ctx, input.envelopeId)
  return (
    env.status === "completed" &&
    !!env.signedKey &&
    !!env.auditKey &&
    doc.category === input.category &&
    doc.linkedEntityId === input.linkedEntityId
  )
})
