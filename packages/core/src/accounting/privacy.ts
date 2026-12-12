import { Effect, Schema } from "effect"
import type { StaffActor } from "@proply/contracts/appraisal"
import { AnonymiseParty, Presence } from "@proply/contracts/accounting"
import {
  Database,
  and,
  eq,
  esignSigners,
  esignEnvelopes,
  inArray,
  invoiceLinks,
  isNull,
  lettingInvoices,
  or,
  parties,
  privacyActions,
  sql,
  tenancies,
  tenancyParties,
} from "@proply/db"
import { Storage } from "@proply/storage"
import { hasBranchAccess, now } from "../platform"
import { FINANCE, SIGNING } from "./config"
import { getTenancyBalances } from "./ledger"
import {
  atomic,
  denied,
  emit,
  fail,
  financial,
  hash,
  id,
  locked,
  missing,
  scope,
  unavailable,
} from "./shared"

const blocked = () =>
  fail(
    "Resolve active relationships, open cases, identification checks and balances before anonymising this party.",
    "PRIVACY_HOLD",
    412,
  )
export const anonymiseParty = Effect.fn(function* (
  actor: StaffActor,
  input: typeof AnonymiseParty.Type,
) {
  if (actor.role !== "admin") return yield* denied()
  const db = yield* Database
  const organisationId = actor.organisationId
  const branches = yield* db.query.branches
    .findMany({ where: { organisationId }, columns: { id: true } })
    .pipe(Effect.orDie)
  if (branches.some((b) => !hasBranchAccess(actor, b.id))) return yield* denied()
  return yield* financial(actor, AnonymiseParty, input, "anonymiseParty", (ctx) =>
    Effect.gen(function* () {
      const partyId = input.partyId
      const [p] = yield* db
        .select()
        .from(parties)
        .where(and(eq(parties.organisationId, organisationId), eq(parties.id, partyId)))
        .for("update")
        .pipe(Effect.orDie)
      if (!p || p.displayName !== input.confirmName) return yield* missing("Matching party")
      if (
        yield* db.query.privacyActions
          .findFirst({ where: { organisationId, partyId } })
          .pipe(Effect.orDie)
      )
        return yield* locked("This party already has a privacy request.")
      const tenanciesForParty = yield* db
        .select()
        .from(tenancies)
        .where(
          and(
            eq(tenancies.organisationId, organisationId),
            or(
              eq(tenancies.leadTenantId, partyId),
              eq(tenancies.landlordPartyId, partyId),
              eq(tenancies.depositPayerPartyId, partyId),
              inArray(
                tenancies.id,
                db
                  .select({ id: tenancyParties.tenancyId })
                  .from(tenancyParties)
                  .where(eq(tenancyParties.partyId, partyId)),
              ),
            ),
          ),
        )
        .orderBy(tenancies.id)
        .for("update")
        .pipe(Effect.orDie)
      for (const t of tenanciesForParty) {
        if (!["cancelled", "terminated"].includes(t.status)) return yield* blocked()
        const balances = yield* getTenancyBalances(actor, { branchId: t.branchId, tenancyId: t.id })
        if (Object.values(balances).some((n) => n !== 0n)) return yield* blocked()
      }
      const q = db.$client
      const [hold] = yield* q`SELECT EXISTS (
 SELECT 1 FROM parties WHERE organisation_id=${organisationId} AND id<>${partyId} AND lower(email)=lower(${p.email}::text)
 UNION ALL SELECT 1 FROM instructions WHERE organisation_id=${organisationId} AND ${partyId}=ANY(owner_party_ids) AND status NOT IN ('completed','withdrawn','revoked')
 UNION ALL SELECT 1 FROM verifications WHERE organisation_id=${organisationId} AND party_id=${partyId}
 UNION ALL SELECT 1 FROM complaints c WHERE c.organisation_id=${organisationId} AND c.closed_at IS NULL AND (
 c.linked_entity_id=${partyId} OR position(lower(${p.displayName}) in lower(c.contact))>0 OR position(lower(nullif(${p.email}::text,'')) in lower(c.contact))>0 OR position(nullif(${p.phone}::text,'') in c.contact)>0 OR
 EXISTS(SELECT 1 FROM tenancies t WHERE t.organisation_id=c.organisation_id AND c.linked_entity_id IN(t.id,t.property_id) AND (${partyId} IN(t.lead_tenant_id,t.landlord_party_id,t.deposit_payer_party_id) OR EXISTS(SELECT 1 FROM tenancy_parties tp WHERE tp.tenancy_id=t.id AND tp.party_id=${partyId}))))
 UNION ALL SELECT 1 FROM letting_invoices WHERE organisation_id=${organisationId} AND party_id=${partyId} AND balance_pence>0 AND status<>'cancelled'
 UNION ALL SELECT 1 FROM journal_lines l JOIN journal_entries j ON j.id=l.journal_entry_id WHERE j.organisation_id=${organisationId} AND j.tenancy_id IS NULL AND l.party_id=${partyId} AND l.account IN ('tenant_receivable','landlord_payable','deposit_held','suspense','sales_receivable') GROUP BY j.property_id,l.account HAVING SUM(l.debit_pence-l.credit_pence)<>0
 UNION ALL SELECT 1 FROM outbound_messages WHERE organisation_id=${organisationId} AND status IN('queued','sending') AND lower(to_address) IN(lower(${p.email}::text),${p.phone}::text)
 ) AS present`.pipe(
        Effect.flatMap(Schema.decodeUnknownEffect(Schema.Array(Presence))),
        Effect.orDie,
      )
      if (hold?.present !== false) return yield* blocked()
      const signers = p.email
        ? yield* db
            .select({ s: esignSigners, e: esignEnvelopes })
            .from(esignSigners)
            .innerJoin(esignEnvelopes, eq(esignEnvelopes.id, esignSigners.envelopeId))
            .where(
              and(
                eq(esignEnvelopes.organisationId, organisationId),
                sql`lower(${esignSigners.email})=lower(${p.email})`,
              ),
            )
            .orderBy(esignEnvelopes.id)
            .for("update")
            .pipe(Effect.orDie)
        : []
      const keys: string[] = []
      const actionId = id()
      const pseudonym = "Anonymised Party " + hash(actionId).slice(0, SIGNING.pseudonymLength)
      for (const { s, e } of signers) {
        if (
          ["in_progress", "created"].includes(e.status) ||
          (e.status === "completed" && (!e.signedKey || !e.triggeredAt)) ||
          s.name.toLowerCase() !== p.displayName.toLowerCase()
        )
          return yield* blocked()
        if (s.signatureKey) {
          if (!s.signatureKey.startsWith(organisationId + "/signatures/" + e.id + "/"))
            return yield* blocked()
          keys.push(s.signatureKey)
        }
      }
      const storage = yield* Storage
      if (keys.length && (!storage.enabled || !storage.remove))
        return yield* unavailable("Configure private file removal before anonymising signers.")
      const time = yield* now
      if (signers.length)
        yield* db
          .update(esignSigners)
          .set({
            name: pseudonym,
            email: actionId + "@example.invalid",
            tokenHash: null,
            copyHash: null,
            copyExpiresAt: null,
            viewedIp: null,
            viewedAgent: null,
            signedIp: null,
            signedAgent: null,
            signatureKey: null,
            signatureHash: null,
          })
          .where(
            inArray(
              esignSigners.id,
              signers.map((r) => r.s.id),
            ),
          )
          .pipe(Effect.orDie)
      yield* db
        .update(invoiceLinks)
        .set({ revokedAt: time })
        .where(
          and(
            eq(invoiceLinks.organisationId, organisationId),
            isNull(invoiceLinks.revokedAt),
            inArray(
              invoiceLinks.invoiceId,
              db
                .select({ id: lettingInvoices.id })
                .from(lettingInvoices)
                .where(
                  and(
                    eq(lettingInvoices.organisationId, organisationId),
                    eq(lettingInvoices.partyId, partyId),
                  ),
                ),
            ),
          ),
        )
        .pipe(Effect.orDie)
      if (tenanciesForParty.length)
        yield* db
          .update(tenancyParties)
          .set({ dateOfBirth: null })
          .where(
            and(
              eq(tenancyParties.partyId, partyId),
              inArray(
                tenancyParties.tenancyId,
                tenanciesForParty.map((t) => t.id),
              ),
            ),
          )
          .pipe(Effect.orDie)
      yield* db
        .update(parties)
        .set({ displayName: pseudonym, email: null, phone: null, marketingConsent: false })
        .where(and(eq(parties.organisationId, organisationId), eq(parties.id, partyId)))
        .pipe(Effect.orDie)
      yield* db
        .insert(privacyActions)
        .values({
          ...scope(ctx),
          id: actionId,
          partyId,
          userId: actor.userId,
          basis: input.basis,
          keys,
          completedAt: keys.length ? null : time,
        })
        .pipe(Effect.orDie)
      yield* emit(
        ctx,
        "contact",
        partyId,
        keys.length ? "person.purge.requested" : "person.anonymised",
        input.basis,
      )
      return actionId
    }),
  )
})

export const purgeSignatures = Effect.fn(function* () {
  const db = yield* Database
  const storage = yield* Storage
  const remove = storage.remove
  if (!storage.enabled || !remove) return 0
  const rows = yield* db
    .select({ id: privacyActions.id })
    .from(privacyActions)
    .where(isNull(privacyActions.completedAt))
    .orderBy(sql`${privacyActions.attemptedAt} asc nulls first`, privacyActions.createdAt)
    .limit(FINANCE.batch)
    .pipe(Effect.orDie)
  let done = 0
  for (const row of rows) {
    const count = yield* atomic(
      Effect.gen(function* () {
        const [r] = yield* db
          .select()
          .from(privacyActions)
          .where(and(eq(privacyActions.id, row.id), isNull(privacyActions.completedAt)))
          .for("update", { skipLocked: true })
          .pipe(Effect.orDie)
        if (!r) return 0
        const time = yield* now
        for (const key of r.keys) {
          if (!key.startsWith(r.organisationId + "/signatures/") || !(yield* remove(key))) {
            yield* db
              .update(privacyActions)
              .set({ attemptedAt: time })
              .where(eq(privacyActions.id, r.id))
              .pipe(Effect.orDie)
            return 0
          }
        }
        yield* db
          .update(privacyActions)
          .set({ attemptedAt: time, completedAt: time })
          .where(eq(privacyActions.id, r.id))
          .pipe(Effect.orDie)
        yield* emit(r, "contact", r.partyId, "person.anonymised", r.basis)
        return 1
      }),
    )
    done += count
  }
  return done
})
