import { Effect } from "effect"
import type { StaffActor } from "@proply/contracts/appraisal"
import type { AccountingError, AccountingWork } from "@proply/contracts/accounting"
import { LinkedRequest, type RepairError, type StaffCommand } from "@proply/contracts/maintenance"
import {
  Database,
  and,
  eq,
  inArray,
  or,
  sql,
  maintenanceIssues,
  workflowRequests,
} from "@proply/db"
import {
  isEnvelopeCompleted,
  pendingAccountingRequests,
  processAccountingRequest,
} from "../accounting"
import { budget, committed, conflict, fail, forbidden, note, type Repair } from "./domain"
import { createIssue } from "./intake"
import { notifyChanges } from "./notifications"
import { sourceTarget, verifyCurrent } from "./registry"
import { decode, digest, manager, readIssue, receipt, saveIssue, type Principal } from "./store"

const mapError = (error: AccountingError | RepairError) =>
  error["_tag"] === "RepairError" ? error : fail(error.message, "CONFLICT")
export const linkedRequests = Effect.fn("Repair.linkedRequests")(function* (
  actor: StaffActor,
  p: Principal,
) {
  if (!manager(p)) return []
  const branchId = p.branchId
  const remedies = yield* pendingAccountingRequests(actor, {
    branchId,
    kind: "agency_remedial_work",
  }).pipe(Effect.mapError(mapError))
  const authorities = yield* pendingAccountingRequests(actor, {
    branchId,
    kind: "landlord_works_authority",
  }).pipe(Effect.mapError(mapError))
  const db = yield* Database
  const t = maintenanceIssues
  const r = workflowRequests
  const matches = authorities.length
    ? yield* db
        .select({ requestId: r.id, id: t.id, reference: t.reference })
        .from(r)
        .innerJoin(
          t,
          and(
            eq(t.organisationId, r.organisationId),
            eq(t.branchId, r.branchId),
            or(
              eq(t.id, r.linkedEntityId),
              sql`${t.state}->'quotes' @> jsonb_build_array(jsonb_build_object('id',${r.linkedEntityId}))`,
            ),
          ),
        )
        .where(
          and(
            eq(r.organisationId, p.organisationId),
            eq(r.branchId, p.branchId),
            inArray(
              r.id,
              authorities.map((a) => a.id),
            ),
          ),
        )
        .pipe(Effect.orDie)
    : []
  const properties = remedies.length
    ? yield* db.query.properties
        .findMany({
          where: {
            organisationId: p.organisationId,
            branchId,
            archivedAt: { isNull: true },
            id: { in: remedies.map((x) => x.linkedEntityId) },
          },
          columns: { id: true },
        })
        .pipe(Effect.orDie)
    : []
  return yield* Effect.forEach([...remedies, ...authorities], (work) => {
    const match = matches.find((m) => m.requestId === work.id)
    return decode(LinkedRequest, {
      id: work.id,
      kind: work.kind,
      sourceId: work.sourceId,
      detail: work.detail,
      propertyId: properties.find((x) => x.id === work.linkedEntityId)?.id ?? null,
      issueId: match?.id ?? null,
      reference: match?.reference ?? null,
      quoteId: match && match.id !== work.linkedEntityId ? work.linkedEntityId : null,
    })
  })
})

type Review = Extract<StaffCommand, { _tag: "agencyRemedy" | "signedAuthority" }>
const apply = Effect.fn("Repair.applyRequest")(function* (
  actor: StaffActor,
  p: Principal,
  c: Review,
  work: AccountingWork,
  at: Date,
) {
  if (work.organisationId !== p.organisationId || work.branchId !== p.branchId || !p.userId)
    return yield* forbidden()
  if (c["_tag"] === "agencyRemedy") {
    if (work.kind !== "agency_remedial_work" || !work.detail?.trim()) return yield* forbidden()
    const target = yield* sourceTarget(actor, p, work.linkedEntityId, null)
    const result = yield* createIssue(
      p,
      {
        target,
        source: work.kind,
        sourceId: work.sourceId,
        title: c.title,
        description: c.description,
        priority: c.priority,
        hazard: "none",
      },
      at,
      digest(c),
    )
    return { id: result.issueId }
  }
  if (work.kind !== "landlord_works_authority") return yield* forbidden()
  const i: Repair = yield* readIssue(p, c.issueId, true)
  const owner = i.target.terms.landlordId
  if (
    !owner ||
    i.version !== c.version ||
    i.closedReason ||
    i.authority === "unverified" ||
    i.source === "viewing" ||
    i.source === "agency_remedial_work"
  )
    return yield* conflict()
  yield* verifyCurrent(p, i.target)
  const quote = i.quotes.find((q) => q.id === work.linkedEntityId)
  if (work.linkedEntityId !== i.id && !quote) return yield* forbidden()
  if (
    !(yield* isEnvelopeCompleted(actor, {
      branchId: p.branchId,
      envelopeId: work.sourceId,
      linkedEntityId: work.linkedEntityId,
      category: work.kind,
    }).pipe(Effect.mapError(mapError)))
  )
    return yield* fail("Complete and seal the authority before applying it.")
  const db = yield* Database
  const landlord = yield* db.query.parties
    .findFirst({
      where: { id: owner, organisationId: p.organisationId },
      columns: { email: true },
    })
    .pipe(Effect.orDie)
  const signers = yield* db.query.esignSigners
    .findMany({
      where: { envelopeId: work.sourceId, role: "landlord", status: "signed" },
      columns: { email: true, signedAt: true, signatureHash: true },
    })
    .pipe(Effect.orDie)
  if (
    !landlord?.email ||
    !signers.some(
      (s) =>
        s.signatureHash &&
        s.signedAt &&
        s.signedAt.getTime() >= Date.parse(i.createdAt) &&
        s.email.toLowerCase() === landlord.email?.toLowerCase(),
    )
  )
    return yield* fail("A signature from the current landlord is required.")
  if (quote) {
    if (
      !quote.amounts ||
      quote.allocation.kind !== "landlord" ||
      !["submitted", "awaiting_approval"].includes(quote.status) ||
      Date.parse(quote.deadline) <= at.getTime() ||
      budget(quote.amounts) > c.wal ||
      i.signedAuthorities?.some((a) => a.quoteId === quote.id)
    )
      return yield* fail("Check the quote, expiry and signed amount.")
    i.quotes = i.quotes.map((q) => (q.id === quote.id ? { ...q, status: "submitted" } : q))
  } else {
    if (c.wal < committed(i))
      return yield* fail("The signed limit does not cover existing commitments.")
    if (i.authority === "landlord_self_managed") i.authority = "one_off_authorised"
    i.overrideWal = c.wal
  }
  i.signedAuthorities = [
    ...(i.signedAuthorities ?? []),
    {
      requestId: work.id,
      envelopeId: work.sourceId,
      quoteId: quote?.id ?? null,
      wal: c.wal,
      approvedBy: p.userId,
      at: at.toISOString(),
      requestHash: digest(c),
    },
  ]
  const start = i.messages.length
  note(
    i,
    at,
    "landlord_visible",
    quote
      ? "Signed authority recorded for the quoted work."
      : "Signed authority recorded for this repair.",
  )
  yield* saveIssue(
    p,
    i,
    at,
    "maintenance.signed_authority",
    "maintenance.issue.status_changed",
    work.sourceId,
  )
  yield* notifyChanges(p, i, i.messages.slice(start))
  return { id: i.id }
})

export const reviewRequest = Effect.fn("Repair.reviewRequest")(function* (
  actor: StaffActor,
  p: Principal,
  c: Review,
  at: Date,
) {
  if (!manager(p)) return yield* forbidden()
  const kind = c["_tag"] === "agencyRemedy" ? "agency_remedial_work" : "landlord_works_authority"
  const { id } = yield* processAccountingRequest(
    actor,
    { id: c.requestId, kind, branchId: p.branchId },
    (work) => apply(actor, p, c, work, at),
  ).pipe(Effect.mapError(mapError))
  const i = yield* readIssue(p, id)
  if (c["_tag"] === "signedAuthority") {
    if (
      id !== c.issueId ||
      !i.signedAuthorities?.some((a) => a.requestId === c.requestId && a.requestHash === digest(c))
    )
      return yield* conflict()
  } else {
    const db = yield* Database
    if (
      !(yield* db.query.maintenanceIssues
        .findFirst({
          where: {
            id,
            organisationId: p.organisationId,
            branchId: p.branchId,
            source: kind,
            requestHash: digest(c),
          },
          columns: { id: true },
        })
        .pipe(Effect.orDie))
    )
      return yield* conflict()
  }
  return receipt(i.id, i.reference)
})
