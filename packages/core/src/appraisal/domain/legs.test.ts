import { assert, describe, expect, it } from "@effect/vitest"
import { Effect, Exit } from "effect"

import type { LegStatus } from "@proply/contracts/appraisal"
import { Conflict, PreconditionFailed } from "@proply/contracts/appraisal"

import type { LegAction } from "./legs"
import {
  checkLegAction,
  competitorLockInEndsOn,
  legStatusAfterTermsUpdate,
  reapproachDueOn,
} from "./legs"

const actions: ReadonlyArray<LegAction> = [
  "update_terms",
  "publish",
  "instruct",
  "defer",
  "mark_lost",
  "cancel",
]

const allowed: ReadonlyArray<{
  readonly status: LegStatus
  readonly actions: ReadonlyArray<LegAction>
}> = [
  { status: "pending", actions: ["update_terms", "instruct", "defer", "mark_lost", "cancel"] },
  {
    status: "completed",
    actions: ["update_terms", "publish", "instruct", "defer", "mark_lost", "cancel"],
  },
  {
    status: "awaiting_response",
    actions: ["update_terms", "publish", "instruct", "defer", "mark_lost"],
  },
  { status: "deferred", actions: ["update_terms", "instruct", "defer", "mark_lost"] },
  { status: "lost", actions: ["defer", "mark_lost"] },
]

describe("checkLegAction", () => {
  for (const action of actions) {
    it.effect(`rejects ${action} on an instructed leg with a conflict`, () =>
      Effect.gen(function* () {
        const error = yield* Effect.flip(checkLegAction("instructed", action))
        assert.instanceOf(error, Conflict)
        assert.strictEqual(error.code, "LEG_ALREADY_INSTRUCTED")
      }),
    )

    it.effect(`rejects ${action} on a cancelled leg`, () =>
      Effect.gen(function* () {
        const error = yield* Effect.flip(checkLegAction("cancelled", action))
        assert.instanceOf(error, PreconditionFailed)
        assert.strictEqual(error.code, "INVALID_TRANSITION")
      }),
    )
  }

  for (const row of allowed) {
    for (const action of actions) {
      const permitted = row.actions.includes(action)
      it.effect(`${permitted ? "allows" : "rejects"} ${action} from ${row.status}`, () =>
        Effect.gen(function* () {
          const exit = yield* Effect.exit(checkLegAction(row.status, action))
          assert.strictEqual(Exit.isSuccess(exit), permitted)
        }),
      )
    }
  }

  it.effect("reports an incomplete leg when publishing a pending leg", () =>
    Effect.gen(function* () {
      const error = yield* Effect.flip(checkLegAction("pending", "publish"))
      assert.instanceOf(error, PreconditionFailed)
      assert.strictEqual(error.code, "REPORT_LEG_INCOMPLETE")
    }),
  )

  it.effect("lets a deferred leg be instructed later", () =>
    Effect.gen(function* () {
      yield* checkLegAction("deferred", "instruct")
    }),
  )
})

describe("legStatusAfterTermsUpdate", () => {
  it("completes a pending leg once it has a recommended figure", () => {
    expect(legStatusAfterTermsUpdate("pending", true)).toBe("completed")
    expect(legStatusAfterTermsUpdate("pending", false)).toBe("pending")
  })

  it("returns a completed leg to pending when the figure is cleared", () => {
    expect(legStatusAfterTermsUpdate("completed", false)).toBe("pending")
    expect(legStatusAfterTermsUpdate("completed", true)).toBe("completed")
  })

  it("keeps published, deferred and lost legs where they are", () => {
    expect(legStatusAfterTermsUpdate("awaiting_response", true)).toBe("awaiting_response")
    expect(legStatusAfterTermsUpdate("awaiting_response", false)).toBe("awaiting_response")
    expect(legStatusAfterTermsUpdate("deferred", true)).toBe("deferred")
    expect(legStatusAfterTermsUpdate("lost", true)).toBe("lost")
  })
})

describe("competitorLockInEndsOn", () => {
  it("adds the contract length in weeks to the London date of loss", () => {
    expect(competitorLockInEndsOn(new Date("2026-12-11T10:00:00Z"), 12)).toBe("2027-03-05")
  })

  it("uses the London date when the loss is recorded late on a BST evening", () => {
    expect(competitorLockInEndsOn(new Date("2026-07-01T23:30:00Z"), 1)).toBe("2026-07-09")
  })

  it("is null without a contract length", () => {
    expect(competitorLockInEndsOn(new Date("2026-12-11T10:00:00Z"), null)).toBeNull()
    expect(competitorLockInEndsOn(new Date("2026-12-11T10:00:00Z"), -1)).toBeNull()
  })

  it("ends on the day of loss for a contract with no lock-in", () => {
    expect(competitorLockInEndsOn(new Date("2026-12-11T10:00:00Z"), 0)).toBe("2026-12-11")
  })
})

describe("reapproachDueOn", () => {
  it("falls due the re-approach lead time before the lock-in ends", () => {
    expect(reapproachDueOn("2027-03-05")).toBe("2027-02-19")
  })
})
