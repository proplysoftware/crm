import { Effect } from "effect"
import type { StaffActor } from "@proply/contracts/appraisal"
import {
  Credential,
  Renewal,
  RenewalDetails,
  RenewalRequest,
  RenewalSubmission,
  type StaffCommand,
  type Supplier,
  type Upload,
} from "@proply/contracts/maintenance"
import {
  Database,
  and,
  eq,
  isNull,
  maintenanceRenewals as requests,
  maintenanceSuppliers,
} from "@proply/db"
import { londonDate } from "../appraisal/domain/dates"
import { queueMessages } from "../appraisal/services/messages"
import { Ids, now } from "../platform"
import { REPAIRS as C } from "./config"
import { conflict, fail, forbidden, missing } from "./domain"
import { contractorOrigin } from "./links"
import { getSupplier } from "./registry"
import {
  atomic,
  audit,
  decode,
  digest,
  hash,
  lock,
  manager,
  publish,
  receipt,
  scopeOf,
  staffPrincipal,
  task,
  validateUpload,
  type Principal,
} from "./store"

type Kind = typeof Credential.Type
const binding = (s: Supplier, kind: Kind) =>
  digest([s.name, s.email, s.certificates.find((c) => c.kind === kind) ?? null])
const pending = Effect.fn("Repair.pendingRenewal")(function* (contractorId: string, kind: Kind) {
  const db = yield* Database
  return yield* db.query.maintenanceRenewals
    .findFirst({
      where: { contractorId, kind, submittedAt: { isNotNull: true }, reviewedAt: { isNull: true } },
      columns: { id: true },
    })
    .pipe(Effect.orDie)
})

export const inviteRenewal = Effect.fn("Repair.inviteRenewal")(function* (
  p: Principal,
  s: Supplier,
  kind: Kind,
  at: Date,
) {
  if (!s.active) return yield* forbidden()
  const db = yield* Database
  const ids = yield* Ids
  const id = yield* ids.make("repair")
  const token = yield* ids.token
  const path = "/company/" + token
  yield* db
    .insert(requests)
    .values({
      ...scopeOf(p),
      id,
      kind,
      contractorId: s.id,
      credentialHash: binding(s, kind),
      tokenHash: hash(token),
      expiresAt: new Date(at.getTime() + C.decisionTtl),
    })
    .pipe(Effect.orDie)
  yield* audit(p, id, "maintenance.renewal_requested", s.id + " " + kind)
  const expiry = s.certificates.find((c) => c.kind === kind)?.expiryDate
  yield* queueMessages([{ email: s.email, phone: null }], ["email"], {
    organisationId: p.organisationId,
    template: "maintenance_update",
    relatedEntity: "maintenance",
    relatedId: id,
    subject: "Supplier credential reminder",
    body:
      kind.replaceAll("_", " ") +
      (expiry ? " expires " + expiry : "") +
      ". Send your evidence for agency review using this private link.\n" +
      contractorOrigin().replace(/\/$/, "") +
      path,
  })
  return { path, token }
})

export const renewalLink = (actor: StaffActor, input: RenewalRequest) =>
  atomic(
    Effect.gen(function* () {
      const { branchId, contractorId, kind } = yield* decode(RenewalRequest, input)
      const p = yield* staffPrincipal(actor, branchId)
      if (!manager(p)) return yield* forbidden()
      const s = yield* getSupplier(p, contractorId)
      if (yield* pending(s.id, kind)) return yield* fail("Review the submitted credential first.")
      return yield* inviteRenewal(p, s, kind, yield* now)
    }),
  )
const access = Effect.fn("Repair.renewalAccess")(function* (token: string, write: boolean) {
  const db = yield* Database
  const query = db
    .select()
    .from(requests)
    .where(eq(requests.tokenHash, hash(token)))
  const [r] = yield* (write ? query.for("update") : query).pipe(Effect.orDie)
  if (!r || r.reviewedAt || r.expiresAt <= (yield* now)) return yield* forbidden()
  const kind = yield* decode(Credential, r.kind)
  const s = yield* getSupplier(r, r.contractorId)
  if (!s.active || binding(s, kind) !== r.credentialHash) return yield* forbidden()
  return { r, s, kind }
})
export const openRenewal = Effect.fn("Repair.openRenewal")(function* (token: string) {
  const { r, s, kind } = yield* access(token, false)
  if (r.submittedAt || (yield* pending(s.id, kind))) return yield* forbidden()
  return { name: s.name, kind }
})
export const submitRenewal = (token: string, input: RenewalSubmission) =>
  atomic(
    Effect.gen(function* () {
      const { r, s, kind } = yield* access(token, true)
      const { file, ...fields } = yield* decode(RenewalSubmission, input)
      const at = yield* now
      if (file.mediaType !== "application/pdf" || fields.expiryDate < londonDate(at))
        return yield* fail("Supply a current certificate as a PDF.")
      const state = { ...fields, name: file.name, sha256: yield* validateUpload(file) }
      if (r.submittedAt) {
        if (digest(r.state) !== digest(state)) return yield* conflict()
        return receipt(r.id)
      }
      yield* lock("credential:" + s.id + ":" + kind)
      if (yield* pending(s.id, kind)) return yield* conflict()
      const db = yield* Database
      yield* db
        .update(requests)
        .set({ state, submittedAt: at, content: file.content })
        .where(eq(requests.id, r.id))
        .pipe(Effect.orDie)
      const p: Principal = {
        ...scopeOf(r),
        role: "contractor",
        userId: null,
        actorId: r.id,
        partyId: s.id,
        subjectId: r.id,
        limit: 0,
      }
      yield* audit(p, r.id, "maintenance.renewal_submitted", state.sha256)
      yield* task(
        p,
        s.id,
        "credential:" + r.id,
        "Check " + kind.replaceAll("_", " ") + " evidence for " + s.name,
        false,
      )
      yield* publish(p, s.id, "maintenance.renewal_submitted")
      return receipt(r.id)
    }),
  )
export const activeRenewals = Effect.fn("Repair.activeRenewals")(function* (
  p: Principal,
  at: Date,
) {
  if (!manager(p)) return []
  const db = yield* Database
  const rows = yield* db.query.maintenanceRenewals
    .findMany({
      where: {
        ...scopeOf(p),
        reviewedAt: { isNull: true },
        OR: [{ submittedAt: { isNotNull: true } }, { expiresAt: { gt: at } }],
      },
      columns: {
        id: true,
        kind: true,
        contractorId: true,
        state: true,
        submittedAt: true,
        expiresAt: true,
      },
      orderBy: { createdAt: "desc" },
    })
    .pipe(Effect.orDie)
  return yield* Effect.forEach(rows, (r) =>
    decode(Renewal, {
      ...r,
      details: r.state,
      expiresAt: r.expiresAt.toISOString(),
      submittedAt: r.submittedAt?.toISOString() ?? null,
    }),
  )
})
export const renewalDocument = Effect.fn("Repair.renewalDocument")(function* (
  actor: StaffActor,
  branchId: string,
  id: string,
) {
  const p = yield* staffPrincipal(actor, branchId)
  if (!manager(p)) return yield* forbidden()
  const db = yield* Database
  const r = yield* db.query.maintenanceRenewals
    .findFirst({ where: { ...scopeOf(p), id } })
    .pipe(Effect.orDie)
  if (!r?.content) return yield* missing()
  const { sha256, name } = yield* decode(RenewalDetails, r.state)
  if (hash(Buffer.from(r.content, "base64")) !== sha256) return yield* conflict()
  return { name, mediaType: "application/pdf", content: r.content } satisfies Upload
})
export const reviewRenewal = Effect.fn("Repair.reviewRenewal")(function* (
  p: Principal,
  c: Extract<StaffCommand, { _tag: "reviewRenewal" }>,
  at: Date,
) {
  if (!manager(p) || !p.userId) return yield* forbidden()
  const db = yield* Database
  const [r] = yield* db
    .select()
    .from(requests)
    .where(
      and(
        eq(requests.id, c.id),
        eq(requests.organisationId, p.organisationId),
        eq(requests.branchId, p.branchId),
        isNull(requests.reviewedAt),
      ),
    )
    .for("update")
    .pipe(Effect.orDie)
  if (!r || !!r.submittedAt === (c.decision === "revoke")) return yield* conflict()
  const kind = yield* decode(Credential, r.kind)
  if (c.decision === "verify") {
    yield* lock("supplier:" + r.contractorId)
    const s = yield* getSupplier(p, r.contractorId)
    if (!s.active || r.credentialHash !== binding(s, kind)) return yield* conflict()
    const { reference, expiryDate, coverPence, sha256 } = yield* decode(RenewalDetails, r.state)
    if (
      !r.content ||
      hash(Buffer.from(r.content, "base64")) !== sha256 ||
      expiryDate < londonDate(at)
    )
      return yield* fail("Review the credential evidence and expiry date.")
    const state = {
      ...s,
      version: s.version + 1,
      certificates: [
        ...s.certificates.filter((x) => x.kind !== kind),
        { kind, reference, expiryDate, coverPence, verified: true },
      ],
    }
    const t = maintenanceSuppliers
    const updated = yield* db
      .update(t)
      .set({ state, version: state.version })
      .where(
        and(
          eq(t.id, s.id),
          eq(t.version, s.version),
          eq(t.organisationId, p.organisationId),
          eq(t.branchId, p.branchId),
        ),
      )
      .returning({ id: t.id })
      .pipe(Effect.orDie)
    if (!updated.length) return yield* conflict()
  }
  yield* db
    .update(requests)
    .set({
      reviewedAt: at,
      reviewedBy: p.userId,
      decision: c.decision,
      reason: c.reason,
    })
    .where(eq(requests.id, r.id))
    .pipe(Effect.orDie)
  yield* audit(p, r.id, "maintenance.renewal_" + c.decision, c.reason)
  yield* publish(p, r.contractorId, "maintenance.renewal_reviewed")
  return receipt(r.id)
})
