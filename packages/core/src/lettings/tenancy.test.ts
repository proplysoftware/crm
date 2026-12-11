import { assert, describe, it, layer } from "@effect/vitest"
import { Effect, Schema } from "effect"
import { BranchId, Forbidden, NotFound, OrganisationId } from "@proply/contracts/appraisal"
import { Day, RentInterval, TenancySnapshot } from "@proply/contracts/lettings"
import { Database, eq, parties, tenancies, tenancyParties } from "@proply/db"
import { hasDatabase } from "../appraisal/services/test-fixtures"
import {
  instruct,
  pricedValuation,
  ScenarioServices,
  withScenarioOrganisation,
} from "../appraisal/services/test-scenarios"
import {
  annualRent,
  depositCaps,
  firstDemand,
  getTenancy,
  getTenancyForDecant,
  listActiveOccupiers,
} from "./tenancy"

const fourWeekly = {
  rentPence: 100001n,
  rentFrequencyUnit: "weekly",
  rentFrequencyCount: 4,
} as const
const start = "2026-01-31"
it("keeps indivisible interval totals through activation, annualisation and JSON", () => {
  for (const [terms, annual, next] of [
    [fourWeekly, 1300013n, "2026-02-28"],
    [
      { ...fourWeekly, rentFrequencyCount: 1, rentFrequencyUnit: "monthly" },
      1200012n,
      "2026-02-28",
    ],
  ] as const) {
    const rent = annualRent(terms)
    assert.equal(rent.numerator, annual * rent.denominator)
    assert.deepEqual(firstDemand("ten_a", start, terms), {
      amountPence: 100001n,
      dueDate: start,
      nextDueDate: next,
      idempotencyKey: "rent:ten_a:2026-01-31",
    })
    assert.equal(Schema.encodeSync(RentInterval)(terms).rentPence, "100001")
  }
  assert.deepEqual(depositCaps(fourWeekly), { holdingPence: 25000n, depositPence: 125001n })
  assert.equal(depositCaps({ ...fourWeekly, rentPence: 384616n }).depositPence, 576924n)
  assert.isFalse(Schema.is(Day)("2026-02-29"))
  assert.isFalse(Schema.is(RentInterval)({ ...fourWeekly, rentFrequencyCount: 0 }))
})

describe.skipIf(!hasDatabase)("tenancy master", () => {
  layer(ScenarioServices(), { excludeTestServices: true })("active tenancies", (test) => {
    test.effect("scopes reads and lists only adult occupiers", () =>
      withScenarioOrganisation((org) =>
        Effect.gen(function* () {
          const db = yield* Database
          const priced = yield* pricedValuation(org, { valuationType: "lettings" })
          const created = yield* instruct(org, priced, ["lettings"])
          const listing = yield* db.query.listings
            .findFirst({ where: { instructionId: created.lettings ?? "" } })
            .pipe(Effect.orDie)
          if (!listing) return yield* Effect.die("Missing listing")
          const id = "ten_" + org.organisationId
          const lead = id + "_lead"
          const scope = {
            organisationId: org.organisationId,
            branchId: org.branchId,
            propertyId: priced.propertyId,
          }
          yield* db.insert(parties).values(
            [lead, id + "_child", id + "_g"].map((key) => ({
              id: key,
              kind: "person",
              displayName: key,
              organisationId: org.organisationId,
            })),
          )
          yield* db.insert(tenancies).values({
            ...scope,
            id,
            reference: id,
            instructionId: listing.instructionId,
            listingId: listing.id,
            landlordPartyId: priced.ownerPartyId,
            leadTenantId: lead,
            tenancyType: "assured_periodic",
            status: "active",
            startDate: start,
            firstRentDueDate: start,
            originalTermStartDate: start,
            ...fourWeekly,
            depositPence: 0n,
            depositHeldBy: "agent",
            serviceLevel: "fully_managed",
          })
          yield* Effect.gen(function* () {
            yield* db.insert(tenancyParties).values([
              { tenancyId: id, partyId: lead, role: "lead_tenant", dateOfBirth: "1991-01-01" },
              {
                tenancyId: id,
                partyId: id + "_child",
                role: "permitted_occupier",
                dateOfBirth: "2021-04-05",
              },
              { tenancyId: id, partyId: id + "_g", role: "guarantor" },
            ])
            const snapshot = yield* getTenancy(org.actor, id)
            assert.equal(snapshot.rentPence, 100001n)
            assert.equal(Schema.encodeSync(TenancySnapshot)(snapshot).rentPence, "100001")
            assert.deepEqual(yield* listActiveOccupiers(org.actor, scope), [
              { tenancyId: id, partyIds: [lead] },
            ])
            assert.deepEqual(
              yield* listActiveOccupiers(org.actor, { ...scope, visitDate: "2026-01-30" }),
              [],
            )
            yield* db
              .update(tenancyParties)
              .set({ movedInDate: "2030-04-10", movedOutDate: "2030-09-01" })
              .where(eq(tenancyParties.partyId, lead))
            const visit = { ...scope, visitDate: "2030-04-10" }
            assert.deepEqual(yield* listActiveOccupiers(org.actor, visit), [
              { tenancyId: id, partyIds: [lead] },
            ])
            assert.deepEqual(
              yield* listActiveOccupiers(org.actor, { ...visit, visitDate: "2030-04-09" }),
              [{ tenancyId: id, partyIds: [] }],
            )
            yield* db
              .update(tenancies)
              .set({ vacateDate: "2030-04-11" })
              .where(eq(tenancies.id, id))
            assert.deepEqual(
              yield* listActiveOccupiers(org.actor, { ...visit, visitDate: "2030-04-12" }),
              [],
            )
            const manager = { ...org.actor, role: "property_manager" as const }
            assert.deepEqual(yield* listActiveOccupiers(manager, visit), [
              { tenancyId: id, partyIds: [lead] },
            ])
            assert.instanceOf(yield* Effect.flip(getTenancy(manager, id)), Forbidden)
            const projected = yield* getTenancyForDecant(manager, id)
            assert.equal(projected.rentPence, 100001n)
            assert.sameMembers(
              projected.parties.map((p) => p.partyId),
              [lead, id + "_child"],
            )
            assert.notProperty(projected, "tenantBankReference")
            assert.notProperty(projected, "managementFeeValue")
            assert.notProperty(projected.parties[0], "dateOfBirth")
            assert.instanceOf(
              yield* Effect.flip(getTenancyForDecant({ ...manager, branchIds: [] }, id)),
              Forbidden,
            )
            assert.instanceOf(
              yield* Effect.flip(getTenancyForDecant({ ...manager, role: "accounts" }, id)),
              Forbidden,
            )
            assert.instanceOf(
              yield* Effect.flip(
                getTenancyForDecant(
                  { ...manager, organisationId: OrganisationId.make("other") },
                  id,
                ),
              ),
              NotFound,
            )
            yield* db.update(tenancies).set({ status: "ending" }).where(eq(tenancies.id, id))
            assert.instanceOf(yield* Effect.flip(getTenancyForDecant(manager, id)), NotFound)
            const sale = BranchId.make("br_booking")
            assert.instanceOf(
              yield* Effect.flip(
                listActiveOccupiers(
                  { ...org.actor, branchIds: [sale] },
                  { ...visit, branchId: sale },
                ),
              ),
              Forbidden,
            )
            assert.deepEqual(
              yield* listActiveOccupiers(
                { ...org.actor, branchIds: [sale, ...org.actor.branchIds] },
                { ...visit, branchId: sale },
              ),
              [{ tenancyId: id, partyIds: [lead] }],
            )
            assert.instanceOf(
              yield* Effect.flip(listActiveOccupiers({ ...org.actor, role: "accounts" }, visit)),
              Forbidden,
            )
            assert.instanceOf(
              yield* Effect.flip(getTenancy({ ...org.actor, branchIds: [] }, id)),
              Forbidden,
            )
            assert.instanceOf(
              yield* Effect.flip(
                getTenancy({ ...org.actor, organisationId: OrganisationId.make("other") }, id),
              ),
              NotFound,
            )
          }).pipe(
            Effect.ensuring(db.delete(tenancies).where(eq(tenancies.id, id)).pipe(Effect.orDie)),
          )
        }),
      ),
    )
  })
})
