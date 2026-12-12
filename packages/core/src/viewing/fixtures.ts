import { Effect } from "effect"
import {
  Database,
  eq,
  keySets,
  listings,
  parties,
  tenancies,
  tenancyParties,
  instructions,
} from "@proply/db"
import {
  instruct,
  pricedValuation,
  withScenarioOrganisation,
} from "../appraisal/services/test-scenarios"
import type { TestOrganisation } from "../appraisal/services/test-fixtures"

const scenario = Effect.fn("Viewings.fixture")(function* (org: TestOrganisation) {
  const db = yield* Database
  const priced = yield* pricedValuation(org, { valuationType: "sales_and_lettings" })
  yield* instruct(org, priced, ["sales", "lettings"])
  yield* db
    .update(instructions)
    .set({ status: "active" })
    .where(eq(instructions.organisationId, org.organisationId))
  const rows = yield* db
    .update(listings)
    .set({ status: "available", onMarket: true, marketFrom: "2025-01-01" })
    .where(eq(listings.organisationId, org.organisationId))
    .returning()
  const sale = rows.find((r) => r.kind === "sale"),
    letting = rows.find((r) => r.kind === "letting")
  if (!sale || !letting) return yield* Effect.die("Missing listings")
  const { organisationId, branchId } = org
  const applicantPartyId = "app_" + organisationId,
    tenant = "tenant_" + organisationId,
    keySetId = "ks_" + organisationId
  yield* db.insert(parties).values(
    [applicantPartyId, tenant].map((id) => ({
      id,
      kind: "person",
      displayName: id,
      email: id + "@example.test",
      organisationId,
    })),
  )
  const scope = { organisationId, branchId, propertyId: priced.propertyId }
  yield* db.insert(keySets).values({ ...scope, id: keySetId, tag: "K100" })
  const tenancyId = "ten_" + organisationId
  const occupy = Effect.gen(function* () {
    yield* db.insert(tenancies).values({
      ...scope,
      id: tenancyId,
      reference: tenancyId,
      instructionId: letting.instructionId,
      listingId: letting.id,
      landlordPartyId: priced.ownerPartyId,
      leadTenantId: tenant,
      tenancyType: "assured_periodic",
      status: "active",
      startDate: "2025-01-01",
      firstRentDueDate: "2025-01-01",
      originalTermStartDate: "2025-01-01",
      rentPence: 100001n,
      rentFrequencyUnit: "weekly",
      rentFrequencyCount: 4,
      depositPence: 0n,
      depositHeldBy: "agent",
      serviceLevel: "fully_managed",
    })
    yield* db
      .insert(tenancyParties)
      .values({ tenancyId, partyId: tenant, role: "lead_tenant", dateOfBirth: "1990-01-01" })
  })
  return {
    ...org,
    ...scope,
    applicantPartyId,
    sale,
    letting,
    keySetId,
    tenancyId,
    tenant,
    occupy,
    owner: priced.ownerPartyId,
  }
})
export type Fixture = Effect.Success<ReturnType<typeof scenario>>
export const withViewings = <A, E, R>(use: (fixture: Fixture) => Effect.Effect<A, E, R>) =>
  withScenarioOrganisation((org) =>
    Effect.flatMap(scenario(org), use).pipe(
      Effect.ensuring(
        Effect.gen(function* () {
          const db = yield* Database,
            sql = db.$client
          const orgId = org.organisationId
          const keys = sql`select id from key_sets where organisation_id=${orgId}`
          const views = sql`select id from viewings where organisation_id=${orgId}`
          yield* sql`delete from key_checkouts where key_set_id in (${keys})`
          yield* sql`delete from viewing_tokens where viewing_id in (${views})`
          yield* sql`delete from viewing_feedback where viewing_id in (${views})`
          yield* sql`delete from viewings where organisation_id=${orgId}`
          const ids = sql`select id from listings where organisation_id=${orgId}`
          for (const table of [
            "viewing_site_visits",
            "viewing_defaults",
            "viewing_enquiries",
            "interested_applicants",
            "property_matches",
          ])
            yield* sql`delete from ${sql(table)} where listing_id in (${ids})`
          for (const table of [
            "maintenance_issues",
            "maintenance_targets",
            "diary_events",
            "requirements",
            "key_sets",
            "tenancies",
            "lettings_offers",
            "sales_offers",
            "sales_requests",
          ])
            yield* sql`delete from ${sql(table)} where organisation_id=${orgId}`
        }).pipe(Effect.orDie),
      ),
    ),
  )
