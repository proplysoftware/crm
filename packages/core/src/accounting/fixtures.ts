import { Effect, Result } from "effect"
import { Database, parties, tenancies, tenancyParties } from "@proply/db"
import {
  instruct,
  pricedValuation,
  withScenarioOrganisation,
} from "../appraisal/services/test-scenarios"
import type { TestOrganisation } from "../appraisal/services/test-fixtures"
import { Transaction } from "../platform"
interface Books extends TestOrganisation {
  tenancyId: string
  propertyId: string
  lead: string
  owner: string
  instructionId: string
}
class Rollback {
  readonly _tag = "TestRollback"
}
export const withBooks = <E, R>(run: (b: Books) => Effect.Effect<void, E, R>) =>
  withScenarioOrganisation((org) =>
    Effect.gen(function* () {
      const db = yield* Database
      const tx = yield* Transaction
      const result = yield* Effect.result(
        tx.run(
          Effect.gen(function* () {
            const p = yield* pricedValuation(org, { valuationType: "lettings" })
            const instruction = yield* instruct(org, p, ["lettings"])
            const listing = yield* db.query.listings
              .findFirst({ where: { instructionId: instruction.lettings ?? "" } })
              .pipe(Effect.orDie)
            if (!listing) return yield* Effect.die("Missing listing")
            const tenancyId = "ten_" + org.organisationId
            const lead = tenancyId + "_lead"
            const start = "2026-01-01"
            yield* db
              .insert(parties)
              .values({
                id: lead,
                organisationId: org.organisationId,
                kind: "person",
                displayName: "Tenant",
              })
              .pipe(Effect.orDie)
            yield* db
              .insert(tenancies)
              .values({
                organisationId: org.organisationId,
                branchId: org.branchId,
                propertyId: p.propertyId,
                id: tenancyId,
                reference: tenancyId,
                instructionId: listing.instructionId,
                listingId: listing.id,
                landlordPartyId: p.ownerPartyId,
                leadTenantId: lead,
                tenancyType: "assured_periodic",
                status: "active",
                startDate: start,
                firstRentDueDate: start,
                nextRentDueDate: start,
                originalTermStartDate: start,
                rentPence: 100001n,
                rentFrequencyCount: 4,
                rentFrequencyUnit: "weekly",
                depositPence: 100000n,
                depositHeldBy: "agent",
                serviceLevel: "fully_managed",
                lettingMinimumBalancePence: 20000n,
              })
              .pipe(Effect.orDie)
            yield* db
              .insert(tenancyParties)
              .values({ tenancyId, partyId: lead, role: "lead_tenant" })
              .pipe(Effect.orDie)
            yield* run({
              ...org,
              tenancyId,
              lead,
              owner: p.ownerPartyId,
              propertyId: p.propertyId,
              instructionId: listing.instructionId,
            })
            yield* db.$client`SET CONSTRAINTS ALL IMMEDIATE`.pipe(Effect.orDie)
            return yield* Effect.fail(new Rollback())
          }),
        ),
      )
      if (Result.isFailure(result) && !(result.failure instanceof Rollback))
        return yield* Effect.fail(result.failure)
    }),
  )
