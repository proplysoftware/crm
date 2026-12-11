import { createHash } from "node:crypto"
import { Effect, Schema } from "effect"
import type { StaffActor } from "@proply/contracts/appraisal"
import { ContactInput } from "@proply/contracts/lettings"
import { Database, lettingRequests, parties } from "@proply/db"
import {
  findDuplicateParty,
  normaliseEmail,
  normalisePhone,
  phoneKey,
} from "../appraisal/services/properties"
import { partySummaryOf } from "../appraisal/services/read-models"
import { Audit, Ids, Outbox, Transaction, requireRole, requireBranchAccess } from "../platform"
import { conflict, invalid, market } from "./shared"

export const lettingsAddContact = Effect.fn("Lettings.addContact")(function* (
  actor: StaffActor,
  input: ContactInput,
) {
  yield* requireRole(actor, ["admin", "manager", "negotiator"])
  if (!Schema.is(ContactInput)(input)) return yield* invalid("Check the name and contact details.")
  const { kind, listingId, requestId, activeTenancyId } = input
  if (activeTenancyId) yield* requireRole(actor, ["admin", "manager"])
  const { organisationId, userId: actorId } = actor
  const email = normaliseEmail(input.email)
  const phone = normalisePhone(input.phone)
  if (phone !== null && !phoneKey(phone)) return yield* invalid("Check the phone number.")
  if (!email && !phone) return yield* invalid("Enter an email address or phone number.")
  const db = yield* Database
  const tx = yield* Transaction
  const digest = createHash("sha256")
    .update(JSON.stringify(Schema.encodeSync(ContactInput)(input)))
    .digest("hex")
  return yield* tx.run(
    Effect.gen(function* () {
      const q = db.$client
      yield* q`SELECT pg_advisory_xact_lock(hashtextextended(${organisationId + ":" + requestId},0))`.pipe(
        Effect.orDie,
      )
      const prior = yield* db.query.lettingRequests
        .findFirst({ where: { organisationId, requestId } })
        .pipe(Effect.orDie)
      if (prior) {
        yield* requireBranchAccess(actor, prior.branchId)
        if (prior.entityType !== "contact" || prior.actorId !== actorId || prior.digest !== digest)
          return yield* conflict("This request has already been used.")
        const contact = yield* db.query.parties
          .findFirst({ where: { organisationId, id: prior.entityId } })
          .pipe(Effect.orDie)
        if (!contact) return yield* conflict("This contact has been removed.")
        return yield* partySummaryOf(contact)
      }
      const { branchId } = yield* market(actor, listingId, false, Boolean(activeTenancyId))
      if (activeTenancyId) {
        const active = yield* db.query.tenancies
          .findFirst({
            where: {
              id: activeTenancyId,
              organisationId,
              branchId,
              listingId,
              status: "active",
              archivedAt: { isNull: true },
            },
            columns: { id: true },
          })
          .pipe(Effect.orDie)
        if (!active) return yield* invalid("Select an active tenancy for this payer.")
      }
      yield* q`SELECT pg_advisory_xact_lock(hashtextextended(${"letting-contact:" + organisationId},0))`.pipe(
        Effect.orDie,
      )
      const duplicate = yield* findDuplicateParty(organisationId, { email, phone })
      if (duplicate)
        return yield* conflict(
          "This email or phone is already in use. Search for the existing contact.",
          duplicate.id,
        )
      const id = yield* (yield* Ids).make("party")
      const [row] = yield* db
        .insert(parties)
        .values({
          organisationId,
          id,
          kind,
          displayName: input.displayName.trim(),
          email,
          phone,
          marketingConsent: false,
        })
        .returning()
        .pipe(Effect.orDie)
      if (!row) return yield* conflict("The contact could not be created.")
      yield* db
        .insert(lettingRequests)
        .values({
          organisationId,
          branchId,
          actorId,
          requestId,
          digest,
          entityId: id,
          entityType: "contact",
        })
        .pipe(Effect.orDie)
      yield* (yield* Audit).record({
        organisationId,
        actorUserId: actorId,
        entityType: "contact",
        entityId: id,
        action: "contact.created",
        detail: listingId,
      })
      yield* (yield* Outbox).enqueue({
        organisationId,
        branchId,
        entity: "contact",
        entityId: id,
        topic: "contact.created",
      })
      return yield* partySummaryOf(row)
    }),
  )
})
