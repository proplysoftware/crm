import { assert, describe, it } from "@effect/vitest"
import { Effect, Exit } from "effect"

import {
  BranchId,
  Forbidden,
  OrganisationId,
  type StaffActor,
  UserId,
} from "@proply/contracts/appraisal"
import type { DomainEvent } from "@proply/contracts/events"

import { eventVisibleTo, requireBranchAccess, requirePermission, requireRole } from "./policy"

const negotiator: StaffActor = {
  userId: UserId.make("user_1"),
  organisationId: OrganisationId.make("org_1"),
  role: "negotiator",
  branchIds: [BranchId.make("br_north")],
  permissions: [],
}

const officer: StaffActor = {
  ...negotiator,
  userId: UserId.make("user_2"),
  role: "manager",
  permissions: ["nominated_officer", "approve_proposals"],
}

const changed = (
  overrides: Partial<Extract<DomainEvent, { kind: "entity.changed" }>>,
): DomainEvent => ({
  kind: "entity.changed",
  entity: "valuation",
  id: "val_1",
  branchId: "br_north",
  at: "2026-12-11T10:00:00.000Z",
  organisationId: "org_1",
  audience: "branch",
  ...overrides,
})

describe("Policy", () => {
  it.effect("allows branch access only for assigned branches", () =>
    Effect.gen(function* () {
      assert.isTrue(Exit.isSuccess(yield* Effect.exit(requireBranchAccess(negotiator, "br_north"))))
      const denied = yield* Effect.flip(requireBranchAccess(negotiator, "br_south"))
      assert.instanceOf(denied, Forbidden)
    }),
  )

  it.effect("checks permissions", () =>
    Effect.gen(function* () {
      const denied = yield* Effect.flip(requirePermission(negotiator, "approve_proposals"))
      assert.instanceOf(denied, Forbidden)
      assert.isTrue(
        Exit.isSuccess(yield* Effect.exit(requirePermission(officer, "approve_proposals"))),
      )
    }),
  )

  it.effect("checks roles", () =>
    Effect.gen(function* () {
      const denied = yield* Effect.flip(requireRole(negotiator, ["admin", "manager"]))
      assert.instanceOf(denied, Forbidden)
      assert.isTrue(Exit.isSuccess(yield* Effect.exit(requireRole(officer, ["admin", "manager"]))))
    }),
  )
})

describe("eventVisibleTo", () => {
  it("filters by organisation and branch", () => {
    assert.isTrue(eventVisibleTo(negotiator, changed({})))
    assert.isTrue(eventVisibleTo(negotiator, changed({ branchId: null })))
    assert.isFalse(eventVisibleTo(negotiator, changed({ branchId: "br_south" })))
    assert.isFalse(eventVisibleTo(negotiator, changed({ organisationId: "org_2" })))
    assert.isFalse(eventVisibleTo(negotiator, changed({ organisationId: undefined })))
  })

  it("sends restricted events only to nominated officers", () => {
    assert.isFalse(eventVisibleTo(negotiator, changed({ audience: "restricted" })))
    assert.isTrue(
      eventVisibleTo(officer, changed({ audience: "restricted", branchId: "br_south" })),
    )
  })

  it("keeps ledger and complaint notifications within the assigned roles", () => {
    assert.isFalse(eventVisibleTo(negotiator, changed({ entity: "complaint" })))
    assert.isFalse(eventVisibleTo(negotiator, changed({ entity: "ledger" })))
    assert.isTrue(eventVisibleTo(officer, changed({ entity: "complaint" })))
    assert.isFalse(eventVisibleTo(officer, changed({ entity: "complaint", branchId: "other" })))
    assert.isTrue(
      eventVisibleTo({ ...negotiator, role: "accounts" }, changed({ entity: "ledger" })),
    )
  })
  it("always sends heartbeats", () => {
    assert.isTrue(eventVisibleTo(negotiator, { kind: "heartbeat", at: "2026-12-11T10:00:00.000Z" }))
  })
})
