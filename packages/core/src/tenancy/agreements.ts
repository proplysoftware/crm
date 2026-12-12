import { Effect } from "effect"
import type { StaffActor } from "@proply/contracts/appraisal"
import type { Source, State } from "@proply/contracts/tenancy"
import {
  and,
  eq,
  documents,
  esignEnvelopes,
  inArray,
  isNotNull,
  isNull,
  Database,
  workflowRequests,
} from "@proply/db"
import { isEnvelopeCompleted, processAccountingRequest } from "../accounting"
import { evidence } from "./rules"

export const applyAgreement = Effect.fn("Tenancy.applyAgreement")(function* (
  actor: StaffActor,
  s: Source,
  envelopeId: string | null,
  category: "mutual_surrender" | "tenancy_renewal_addendum" | "tenancy_assignment_deed",
  linkedEntityId = s.tenancyId,
  swap: State["swap"] = null,
) {
  const invalid = () =>
    evidence(
      swap
        ? "Select an unused assignment deed signed by the landlord, incoming and departing sharers, continuing tenants and guarantors."
        : "Choose an unused completed agreement for this tenancy, signed by the landlord and all tenants.",
    )
  if (!envelopeId || (category === "tenancy_assignment_deed") !== !!swap) return yield* invalid()
  const complete = yield* isEnvelopeCompleted(actor, {
    branchId: s.branchId,
    linkedEntityId,
    category,
    envelopeId,
  }).pipe(Effect.mapError(invalid))
  if (!complete) return yield* invalid()
  const db = yield* Database
  const signers = yield* db.query.esignSigners
    .findMany({ where: { envelopeId, signedAt: { isNotNull: true } } })
    .pipe(Effect.orDie)
  const roles = new Map<string, "landlord" | "tenant" | "guarantor">([
    [s.landlordPartyId, "landlord"],
  ])
  for (const party of s.parties) {
    if (party.movedOutDate) continue
    if (
      party.role === "tenant" ||
      party.role === "lead_tenant" ||
      party.partyId === swap?.outgoingId
    )
      roles.set(party.partyId, "tenant")
    if (swap && party.role === "guarantor") roles.set(party.partyId, "guarantor")
  }
  if (swap) roles.set(swap.incomingId, "tenant")
  const people = yield* db.query.parties
    .findMany({
      where: {
        organisationId: s.organisationId,
        id: { in: [...roles.keys()] },
      },
    })
    .pipe(Effect.orDie)
  if (
    roles.size < 2 ||
    people.length !== roles.size ||
    new Set(people.map((p) => p.email?.toLowerCase())).size !== people.length ||
    people.some(
      (person) =>
        !person.email ||
        !signers.some(
          (signer) =>
            signer.role === roles.get(person.id) &&
            signer.email.toLowerCase() === person.email?.toLowerCase(),
        ),
    )
  )
    return yield* invalid()
  const sql = db.$client
  const used =
    yield* sql`select 1 from tenancy_lifecycle_events where organisation_id=${s.organisationId} and tenancy_id=${s.tenancyId}
 and ((command ->> 'kind' = 'mutual_surrender' and command ->> 'agreement'=${envelopeId}) or command ->> 'signedAgreement'=${envelopeId} or command ->> 'deed'=${envelopeId}) limit 1`.pipe(
      Effect.orDie,
    )
  if (used.length) return yield* invalid()
  const [request] = yield* db
    .select({ id: workflowRequests.id })
    .from(workflowRequests)
    .where(
      and(
        eq(workflowRequests.organisationId, s.organisationId),
        eq(workflowRequests.branchId, s.branchId),
        eq(workflowRequests.kind, category),
        eq(workflowRequests.linkedEntityId, linkedEntityId),
        eq(workflowRequests.sourceId, envelopeId),
        isNull(workflowRequests.acknowledgedAt),
        isNull(workflowRequests.resultId),
      ),
    )
    .for("update")
    .pipe(Effect.orDie)
  if (!request) return yield* invalid()
  yield* processAccountingRequest(
    actor,
    { id: request.id, branchId: s.branchId, kind: category },
    (work) =>
      work.sourceId === envelopeId && work.linkedEntityId === linkedEntityId
        ? Effect.succeed({ id: s.tenancyId })
        : Effect.fail(invalid()),
  ).pipe(Effect.mapError(invalid))
})

export const signedDocuments = Effect.fn("Tenancy.documents")(function* (
  s: Source,
  pendingOnly = false,
) {
  const db = yield* Database
  return yield* db
    .select({ id: esignEnvelopes.id, title: documents.title, category: documents.category })
    .from(esignEnvelopes)
    .innerJoin(documents, eq(documents.id, esignEnvelopes.documentId))
    .leftJoin(
      workflowRequests,
      and(
        eq(workflowRequests.sourceId, esignEnvelopes.id),
        eq(workflowRequests.organisationId, s.organisationId),
        eq(workflowRequests.branchId, s.branchId),
        eq(workflowRequests.linkedEntityId, s.tenancyId),
        eq(workflowRequests.kind, documents.category),
      ),
    )
    .where(
      and(
        eq(documents.organisationId, s.organisationId),
        eq(documents.branchId, s.branchId),
        eq(documents.linkedEntityId, s.tenancyId),
        eq(esignEnvelopes.organisationId, s.organisationId),
        eq(esignEnvelopes.branchId, s.branchId),
        eq(esignEnvelopes.status, "completed"),
        isNotNull(esignEnvelopes.signedKey),
        isNotNull(esignEnvelopes.auditKey),
        pendingOnly
          ? and(
              isNotNull(workflowRequests.id),
              isNull(workflowRequests.acknowledgedAt),
              isNull(workflowRequests.resultId),
            )
          : undefined,
        inArray(documents.category, [
          "tenancy_agreement_ast",
          "tenancy_renewal_addendum",
          "tenancy_assignment_deed",
          "mutual_surrender",
        ]),
      ),
    )
    .pipe(Effect.orDie)
})
