import { assert, describe, layer } from "@effect/vitest"
import { Effect } from "effect"
import { Forbidden, NotFound, OrganisationId } from "@proply/contracts/appraisal"
import { hasDatabase } from "../appraisal/services/test-fixtures"
import {
  pricedValuation,
  ScenarioServices,
  withScenarioOrganisation,
} from "../appraisal/services/test-scenarios"
import { getComplianceReadiness, getComplianceCertificate } from "./readiness"

describe.skipIf(!hasDatabase)("Compliance access", () => {
  layer(ScenarioServices(), { excludeTestServices: true })("Property checks", (test) => {
    test.effect(
      "fails closed on missing evidence and checks membership before returning records",
      () =>
        withScenarioOrganisation((org) =>
          Effect.gen(function* () {
            const { propertyId } = yield* pricedValuation(org, { valuationType: "lettings" })
            const scope = { propertyId }
            const readiness = yield* getComplianceReadiness(org.actor, scope)
            assert.lengthOf(readiness.moveInBlockers, 3)
            assert.deepEqual(readiness.lettingBlockers, ["EPC missing"])
            assert.deepEqual(readiness.certificates, [])
            assert.instanceOf(
              yield* Effect.flip(
                getComplianceReadiness(org.actor, { propertyId, tenancyId: "unknown" }),
              ),
              NotFound,
            )
            assert.instanceOf(
              yield* Effect.flip(getComplianceReadiness({ ...org.actor, branchIds: [] }, scope)),
              Forbidden,
            )
            assert.instanceOf(
              yield* Effect.flip(
                getComplianceReadiness(
                  { ...org.actor, organisationId: OrganisationId.make("org_other") },
                  scope,
                ),
              ),
              NotFound,
            )
            assert.instanceOf(
              yield* Effect.flip(
                getComplianceCertificate(
                  { ...org.actor, branchIds: [] },
                  { propertyId, blockId: null, certificateType: "epc" },
                ),
              ),
              Forbidden,
            )
          }),
        ),
    )
  })
})
