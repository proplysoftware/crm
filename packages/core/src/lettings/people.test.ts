import { assert, describe, layer } from "@effect/vitest"
import { Effect } from "effect"
import { addLondonDays, addLondonMonths } from "../appraisal/domain/dates"
import { hasDatabase } from "../appraisal/services/test-fixtures"
import { services, verifyApplicant, withLetting } from "./fixtures"
import { checksFor } from "./people"

describe.skipIf(!hasDatabase)("Household checks", () =>
  layer(services, { excludeTestServices: true })("application decisions", (test) => {
    test.effect("requires a passed guarantor and checks the time-limited verification window", () =>
      withLetting((f) =>
        Effect.gen(function* () {
          const { listingId, act, partyId, tenant, date } = f
          const { id } = yield* act({
            _tag: "createApplication",
            listingId,
            ...f.proposal,
            members: [
              ...f.proposal.members,
              { partyId: tenant, role: "guarantor", dateOfBirth: "1985-01-01" },
            ],
          })
          const subject = { kind: "application", id, partyId } as const
          const start = {
            ...subject,
            _tag: "startReferencing",
            contactProof: "invitation",
            rerun: false,
          } as const
          const outcome = {
            ...subject,
            _tag: "recordReference",
            checkedOn: date,
            evidence: "report",
            outcome: "conditional_guarantor_required",
            annualIncomePence: 100000n,
          } as const
          yield* act({ ...start, version: 1 })
          yield* act({ ...outcome, version: 2 })
          const check = {
            ...subject,
            _tag: "rightToRent",
            version: 3,
            method: "home_office_share_code",
            outcome: "time_limited",
            expiresOn: addLondonDays(date, 60),
            evidence: "online result",
          } as const
          yield* Effect.flip(act({ ...check, checkedOn: addLondonDays(date, -29) }))
          const checkedOn = addLondonDays(date, -28)
          yield* act({ ...check, checkedOn })
          const checks = yield* checksFor(f.actor, id)
          assert.equal(
            checks.find((c) => c.kind === "right_to_rent")?.followUpOn,
            addLondonMonths(checkedOn, 12),
          )
          yield* Effect.flip(act({ _tag: "acceptApplication", id, version: 4 }))
          yield* act({ ...start, partyId: tenant, version: 4 })
          yield* act({
            ...outcome,
            partyId: tenant,
            version: 5,
            outcome: "passed",
            annualIncomePence: 9000000n,
          })
          assert.equal((yield* act({ _tag: "acceptApplication", id, version: 6 })).kind, "tenancy")
        }),
      ),
    )
    test.effect("requires a Right to Rent check for each adult permitted occupier", () =>
      withLetting((f) =>
        Effect.gen(function* () {
          const { listingId, act, tenant, date } = f
          const { id } = yield* act({
            _tag: "createApplication",
            listingId,
            ...f.proposal,
            members: [
              ...f.proposal.members,
              {
                partyId: tenant,
                role: "permitted_occupier",
                dateOfBirth: addLondonMonths(date, -18 * 12),
              },
            ],
          })
          yield* verifyApplicant(f, "application", id, 1)
          yield* Effect.flip(act({ _tag: "acceptApplication", id, version: 4 }))
          yield* act({
            _tag: "rightToRent",
            id,
            kind: "application",
            partyId: tenant,
            version: 4,
            method: "uk_irish_passport",
            evidence: "passport",
            checkedOn: date,
            expiresOn: null,
            outcome: "unlimited",
          })
          assert.equal((yield* act({ _tag: "acceptApplication", id, version: 5 })).kind, "tenancy")
        }),
      ),
    )
  }),
)
