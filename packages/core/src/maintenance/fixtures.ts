import { Effect } from "effect"
import { Database } from "@proply/db"
import { withScenarioOrganisation } from "../appraisal/services/test-scenarios"
import type { TestOrganisation } from "../appraisal/services/test-fixtures"

const tables = [
  "maintenance_postings",
  "maintenance_requests",
  "maintenance_grants",
  "maintenance_documents",
  "maintenance_drafts",
  "maintenance_appointments",
  "maintenance_issues",
  "maintenance_targets",
  "maintenance_renewals",
  "maintenance_suppliers",
  "maintenance_limits",
] as const
export const withRepairs = <A, E, R>(use: (org: TestOrganisation) => Effect.Effect<A, E, R>) =>
  withScenarioOrganisation((org) =>
    use(org).pipe(
      Effect.ensuring(
        Effect.gen(function* () {
          const sql = (yield* Database).$client
          for (const table of tables)
            yield* sql`DELETE FROM ${sql(table)} WHERE organisation_id=${org.organisationId}`
          yield* sql`DELETE FROM key_checkouts WHERE key_set_id IN (SELECT id FROM key_sets WHERE organisation_id=${org.organisationId})`
          yield* sql`DELETE FROM viewings WHERE organisation_id=${org.organisationId}`
          yield* sql`DELETE FROM viewing_site_visits WHERE id IN (SELECT id FROM diary_events WHERE organisation_id=${org.organisationId})`
          yield* sql`DELETE FROM diary_events WHERE organisation_id=${org.organisationId}`
          yield* sql`DELETE FROM key_sets WHERE organisation_id=${org.organisationId}`
          yield* sql`DELETE FROM tenancies WHERE organisation_id=${org.organisationId}`
          yield* sql`DELETE FROM compliance_events WHERE programme_id IN (SELECT id FROM compliance_programmes WHERE organisation_id=${org.organisationId})`
          yield* sql`DELETE FROM compliance_programmes WHERE organisation_id=${org.organisationId}`
          yield* sql`DELETE FROM compliance_programme_defs WHERE organisation_id=${org.organisationId}`
          yield* sql`DELETE FROM compliance_blocks WHERE organisation_id=${org.organisationId}`
        }).pipe(Effect.orDie),
      ),
    ),
  )
