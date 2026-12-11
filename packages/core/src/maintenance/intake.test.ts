import { assert, describe, layer } from "@effect/vitest"
import { Effect } from "effect"
import { OrganisationId } from "@proply/contracts/appraisal"
import type { MaintenanceIntake } from "@proply/contracts/maintenance"
import { Database, complianceDefinitions, complianceEvents, complianceProgrammes } from "@proply/db"
import { hasDatabase } from "../appraisal/services/test-fixtures"
import { ScenarioServices, pricedValuation } from "../appraisal/services/test-scenarios"
import { intakeMaintenance, getRepairProgress, getMaintenanceCompletion } from "./intake"
import { withRepairs } from "./fixtures"

describe.skipIf(!hasDatabase)("maintenance intake", () => {
  layer(ScenarioServices(), { excludeTestServices: true })("source identity", (test) => {
    test.effect("scopes immutable concurrent requests and rolls back unapproved dispatch", () =>
      withRepairs((org) =>
        Effect.gen(function* () {
          const { actor, branchId, organisationId } = org
          const { propertyId } = yield* pricedValuation(org)
          const input: MaintenanceIntake = {
            branchId,
            source: "decant",
            sourceId: "decant:10:failed",
            title: "Repair ceiling",
            description: "Damage after leak",
            hazard: "none",
            priority: "urgent",
            propertyId,
            blockId: null,
          }
          const submit = () => intakeMaintenance(actor, input)
          const [a, b] = yield* Effect.all([submit(), submit()], { concurrency: "unbounded" })
          assert.deepEqual(a, b)
          assert.equal(
            (yield* Effect.flip(intakeMaintenance(actor, { ...input, title: "Changed" }))).code,
            "CONFLICT",
          )
          yield* Effect.flip(intakeMaintenance({ ...actor, branchIds: [] }, input))
          yield* Effect.flip(
            intakeMaintenance({ ...actor, organisationId: OrganisationId.make("other") }, input),
          )
          yield* Effect.flip(
            intakeMaintenance(actor, { ...input, sourceId: "missing", propertyId: "invalid" }),
          )
          yield* Effect.flip(
            intakeMaintenance(actor, { ...input, sourceId: "two", blockId: "other" }),
          )
          yield* Effect.flip(
            intakeMaintenance(actor, {
              ...input,
              sourceId: "forbidden",
              instruction: { trade: "general", contractorId: "foreign", authorisedLimitPence: 500 },
            }),
          )
          const db = yield* Database
          assert.lengthOf(
            yield* db.query.maintenanceIssues.findMany({ where: { organisationId } }),
            1,
          )
          const progress = yield* getRepairProgress(actor, { branchId, issueId: a.issueId })
          assert.isFalse(progress.completed)
          assert.equal(progress.propertyId, propertyId)
        }),
      ),
    )
    test.effect("checks the actual compliance event, organisation, branch and target", () =>
      withRepairs((org) =>
        Effect.gen(function* () {
          const { actor, branchId, organisationId } = org
          const { propertyId } = yield* pricedValuation(org)
          const db = yield* Database
          const event = "occ_" + organisationId
          const programme = "prg_" + organisationId
          const input: MaintenanceIntake = {
            branchId,
            source: "compliance",
            sourceId: "compliance:" + event + ":remedial",
            title: "Safety work",
            description: "Resolve defect",
            priority: "emergency",
            hazard: "electrical_hazard",
            propertyId,
            blockId: null,
          }
          yield* Effect.flip(intakeMaintenance(actor, input))
          yield* db
            .insert(complianceDefinitions)
            .values({ organisationId, id: programme, code: "eicr", settings: {} })
          yield* db.insert(complianceProgrammes).values({
            id: programme,
            organisationId,
            branchId,
            programmeDefId: programme,
            propertyId,
            serviceLevel: "fully_managed",
            mostRecentEventId: event,
          })
          yield* db.insert(complianceEvents).values({
            id: event,
            programmeId: programme,
            cycleNumber: 1,
            status: "pending",
            dueDate: "2027-01-01",
            instructionDate: "2026-12-01",
            data: {},
          })
          yield* Effect.flip(intakeMaintenance(actor, { ...input, propertyId: "different" }))
          const result = yield* intakeMaintenance(actor, input)
          assert.deepEqual(result, yield* intakeMaintenance(actor, input))
          assert.isNull(yield* getMaintenanceCompletion(actor, input))
        }),
      ),
    )
  })
})
