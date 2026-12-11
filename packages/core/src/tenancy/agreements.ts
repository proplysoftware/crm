import { Effect } from "effect"
import type { StaffActor } from "@proply/contracts/appraisal"
import type { Source } from "@proply/contracts/tenancy"
import { and, eq, documents, esignEnvelopes, inArray, isNotNull, Database } from "@proply/db"
import { isEnvelopeCompleted } from "../accounting"
import { evidence } from "./rules"

export const checkAgreement = Effect.fn("Tenancy.agreement")(function* (
  actor: StaffActor,
  s: Source,
  envelopeId: string | null,
  category: "mutual_surrender" | "tenancy_renewal_addendum",
  linkedEntityId = s.tenancyId,
) {
  const invalid = () =>
    evidence(
      "Choose an unused completed agreement for this tenancy, signed by the landlord and all tenants.",
    )
  if (!envelopeId) return yield* invalid()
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
  const tenants = s.parties.filter(
    (p) => !p.movedOutDate && (p.role === "tenant" || p.role === "lead_tenant"),
  )
  const people = yield* db.query.parties
    .findMany({
      where: {
        organisationId: s.organisationId,
        id: { in: [s.landlordPartyId, ...tenants.map((t) => t.partyId)] },
      },
    })
    .pipe(Effect.orDie)
  if (
    !tenants.length ||
    people.length !== tenants.length + 1 ||
    people.some(
      (person) =>
        !person.email ||
        !signers.some(
          (signer) =>
            signer.role === (person.id === s.landlordPartyId ? "landlord" : "tenant") &&
            signer.email.toLowerCase() === person.email?.toLowerCase(),
        ),
    )
  )
    return yield* invalid()
  const sql = db.$client
  const used =
    yield* sql`select 1 from tenancy_lifecycle_events where organisation_id=${s.organisationId} and tenancy_id=${s.tenancyId}
 and ((command ->> 'kind' = 'mutual_surrender' and command ->> 'agreement'=${envelopeId}) or command ->> 'signedAgreement'=${envelopeId}) limit 1`.pipe(
      Effect.orDie,
    )
  if (used.length) return yield* invalid()
})

export const signedDocuments = Effect.fn("Tenancy.documents")(function* (s: Source) {
  const db = yield* Database
  return yield* db
    .select({ id: esignEnvelopes.id, title: documents.title, category: documents.category })
    .from(esignEnvelopes)
    .innerJoin(documents, eq(documents.id, esignEnvelopes.documentId))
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
        inArray(documents.category, [
          "tenancy_agreement_ast",
          "tenancy_renewal_addendum",
          "mutual_surrender",
        ]),
      ),
    )
    .pipe(Effect.orDie)
})
