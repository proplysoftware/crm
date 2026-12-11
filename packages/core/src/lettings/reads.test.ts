import { assert, describe, layer } from "@effect/vitest"
import { Effect, Schema } from "effect"
import { OrganisationId } from "@proply/contracts/appraisal"
import { LettingDetail } from "@proply/contracts/lettings"
import { hasDatabase } from "../appraisal/services/test-fixtures"
import { services, withLetting, verifyApplicant } from "./fixtures"
import { lettingsGet, lettingsList, lettingsListings } from "./reads"

describe.skipIf(!hasDatabase)("Letting records", () =>
  layer(services, { excludeTestServices: true })("staff desk", (test) => {
    test.effect(
      "round-trips pence through RPC projections, hides evidence and scopes results",
      () =>
        withLetting((f) =>
          Effect.gen(function* () {
            const { listingId, partyId, actor, act, branchId } = f
            const listings = yield* lettingsListings(actor, "Scenario")
            assert.equal(listings[0]?.id, listingId)
            assert.equal(listings[0]?.pricePence, 200000n)
            const offer = yield* act({
              _tag: "createOffer",
              listingId,
              applicantPartyId: partyId,
              ...f.terms,
              pets: true,
              smokers: false,
              conditions: "No smoking",
            })
            const app = yield* act({
              _tag: "acceptOffer",
              id: offer.id,
              version: 1,
              depositPence: 125001n,
            })
            const result = yield* lettingsGet(actor, offer)
            assert.deepEqual(result.next, app)
            assert.equal(result.offer?.conditions, "No smoking")
            yield* act({
              _tag: "recordHoldingDeposit",
              id: app.id,
              amountPence: 20000n,
              version: 1,
              receivedOn: f.date,
              paymentReference: "bank-secret",
            })
            const data = yield* lettingsGet(actor, app)
            const encoded = Schema.encodeSync(LettingDetail)(data)
            assert.equal(encoded.holding?.amountPence, "20000")
            assert.notInclude(JSON.stringify(encoded), "bank-secret")
            assert.equal(data.previous?.id, offer.id)
            assert.equal(data.depositCap, 125001n)
            assert.isNotEmpty(data.blockers)
            const filter = { branchId, status: null, query: "Scenario", offset: 0, kind: app.kind }
            assert.equal((yield* lettingsList(actor, filter)).items[0]?.id, app.id)
            assert.equal(
              (yield* lettingsList(actor, { ...filter, kind: "offer" })).items[0]?.id,
              offer.id,
            )
            assert.isEmpty(
              (yield* lettingsList({ ...actor, branchIds: [] }, { ...filter, branchId: null }))
                .items,
            )
            yield* Effect.flip(lettingsGet({ ...actor, branchIds: [] }, offer))
            yield* Effect.flip(
              lettingsGet({ ...actor, organisationId: OrganisationId.make("other") }, app),
            )
            yield* Effect.flip(lettingsList({ ...actor, role: "property_manager" }, filter))
          }),
        ),
    )
    test.effect("shows the open tenancy with live move-in blockers", () =>
      withLetting((f) =>
        Effect.gen(function* () {
          const record = yield* f.act({
            _tag: "createTenancy",
            listingId: f.listingId,
            ...f.proposal,
            ...f.options,
          })
          yield* verifyApplicant(f, "tenancy", record.id, 1)
          const detail = yield* lettingsGet(f.actor, record)
          assert.equal(detail.members[0]?.dateOfBirth, "1990-01-01")
          assert.isTrue(detail.checks.some((c) => c.annualIncomePence === 7000000n))
          const limited = yield* lettingsGet({ ...f.actor, role: "accounts" }, record)
          assert.isNull(limited.members[0]?.dateOfBirth)
          assert.isNull(limited.tenancy?.parties[0]?.dateOfBirth)
          assert.isTrue(limited.checks.every((c) => c.annualIncomePence === null))
          assert.include(detail.blockers, "EPC missing")
          assert.equal(detail.tenancy?.rentPence, 100001n)
          const summary = yield* lettingsList(f.actor, {
            kind: "tenancy",
            branchId: null,
            query: detail.reference,
            status: "open",
            offset: 0,
          })
          assert.equal(summary.items[0]?.id, record.id)
        }),
      ),
    )
  }),
)
