import { assert, describe, layer } from "@effect/vitest"
import { Effect, Result } from "effect"
import { OrganisationId } from "@proply/contracts/appraisal"
import {
  Database,
  eq,
  lettingChecks,
  lettingRequests,
  tenancyApplications,
  lettingsOffers,
} from "@proply/db"
import { hasDatabase } from "../appraisal/services/test-fixtures"
import { withViewings } from "../viewing/fixtures"
import { lettingsAct } from "./commands"
import { prepare, services, verifyApplicant, withLetting } from "./fixtures"
import { getTenancy } from "./tenancy"
import { createCharge } from "../accounting"

describe.skipIf(!hasDatabase)("Lettings conversion", () =>
  layer(services, { excludeTestServices: true })("offer to tenancy", (test) => {
    test.effect(
      "converts one application under simultaneous accepts, preserves participants and isolates staff",
      () =>
        withViewings((org) =>
          Effect.gen(function* () {
            const db = yield* Database
            const f = yield* prepare(org)
            const { act, terms, listingId, partyId, organisationId, actor } = f
            yield* Effect.gen(function* () {
              const { id: offer } = yield* act({
                _tag: "createOffer",
                listingId,
                ...terms,
                applicantPartyId: partyId,
                pets: true,
                smokers: false,
                conditions: "Pet agreed",
              })
              yield* act({
                _tag: "relayOffer",
                id: offer,
                version: 1,
                deliveryProof: "owner confirmation",
              })
              yield* act({
                _tag: "counterOffer",
                id: offer,
                version: 2,
                ...terms,
                pets: true,
                smokers: false,
                conditions: null,
              })
              const { id } = yield* act({
                _tag: "acceptOffer",
                id: offer,
                version: 3,
                depositPence: 1000n,
              })
              yield* Effect.flip(act({ _tag: "acceptApplication", id, version: 1 }))
              yield* act({
                _tag: "updateApplication",
                id,
                version: 1,
                ...f.proposal,
                members: [
                  ...f.proposal.members,
                  { role: "permitted_occupier", partyId: f.tenant, dateOfBirth: "2018-01-01" },
                ],
              })
              yield* verifyApplicant(f, "application", id, 2)
              const accept = { _tag: "acceptApplication", id, version: 5 } as const
              const req = { requestId: crypto.randomUUID(), action: accept }
              yield* Effect.flip(lettingsAct({ ...actor, branchIds: [] }, req))
              yield* Effect.flip(
                lettingsAct({ ...actor, organisationId: OrganisationId.make("other") }, req),
              )
              const results = yield* Effect.all(
                [Effect.result(act(accept)), Effect.result(act(accept))],
                { concurrency: 2 },
              )
              assert.lengthOf(results.filter(Result.isSuccess), 1)
              const rows = yield* db.query.tenancies.findMany({ where: { organisationId } })
              assert.lengthOf(rows, 1)
              const tenancyId = rows[0]?.id ?? ""
              const t = yield* getTenancy(actor, tenancyId)
              assert.lengthOf(t.parties, 2)
              assert.equal(t.applicationId, id)
              const duplicate = yield* Effect.flip(act(accept))
              if ("existingId" in duplicate) assert.equal(duplicate.existingId, tenancyId)
              assert.lengthOf(yield* db.query.tenancyTerms.findMany({ where: { tenancyId } }), 1)
              const cancel = {
                _tag: "cancel",
                id: tenancyId,
                version: 1,
                reason: "Not proceeding",
                reopenListing: true,
              } as const
              yield* act(cancel)
              const cancelled = yield* getTenancy(actor, tenancyId)
              assert.equal(cancelled.status, "cancelled")
              assert.isNull(cancelled.nextRentDueDate)
              assert.isNull(cancelled.nextPayLandlordDueDate)
            }).pipe(
              Effect.ensuring(
                Effect.gen(function* () {
                  yield* db
                    .delete(lettingRequests)
                    .where(eq(lettingRequests.organisationId, organisationId))
                  yield* db
                    .delete(lettingChecks)
                    .where(eq(lettingChecks.organisationId, organisationId))
                  yield* db
                    .delete(tenancyApplications)
                    .where(eq(tenancyApplications.organisationId, organisationId))
                  yield* db
                    .delete(lettingsOffers)
                    .where(eq(lettingsOffers.organisationId, organisationId))
                }).pipe(Effect.orDie),
              ),
            )
          }),
        ),
    )
    test.effect("prevents cancelling a tenancy with ledger exposure", () =>
      withLetting((f) =>
        Effect.gen(function* () {
          const { id } = yield* f.act({
            _tag: "createTenancy",
            listingId: f.listingId,
            ...f.proposal,
            ...f.options,
          })
          const { id: invoiceId } = yield* createCharge(f.actor, {
            tenancyId: id,
            branchId: f.branchId,
            kind: "deposit_invoice",
            amountPence: 50000n,
            vat: "exempt",
            inclusive: true,
            description: "Deposit",
            dueDate: f.date,
            idempotencyKey: "deposit",
          })
          const snapshot = yield* getTenancy(f.actor, id)
          const error = yield* Effect.flip(
            f.act({
              _tag: "cancel",
              id,
              version: snapshot.version,
              reason: "Unpaid",
              reopenListing: true,
            }),
          )
          assert.isTrue("details" in error && error.details.includes(invoiceId))
          assert.equal((yield* getTenancy(f.actor, id)).status, "open")
        }),
      ),
    )
  }),
)
