import { assert, describe, expect, it } from "@effect/vitest"
import { Effect } from "effect"

import type {
  IdentityOutcome,
  SanctionsOutcome,
  VerificationStatus,
} from "@proply/contracts/appraisal"

import { DAY_MS } from "../../units"
import { addMs } from "./dates"
import {
  amlIdentityRequiredForLetting,
  ownersCleared,
  providerAllowedFor,
  resolveVerification,
  reviewSanctionsMatch,
  verificationReminderDue,
  verificationStatusFor,
} from "./verification"

describe("verificationStatusFor", () => {
  const cases: ReadonlyArray<{
    readonly identity: IdentityOutcome
    readonly sanctions: SanctionsOutcome
    readonly pepFlag: boolean
    readonly expected: VerificationStatus
  }> = [
    { identity: "passed", sanctions: "confirmed_match", pepFlag: false, expected: "failed" },
    {
      identity: "passed",
      sanctions: "possible_match",
      pepFlag: false,
      expected: "sanctions_review",
    },
    {
      identity: "failed",
      sanctions: "possible_match",
      pepFlag: false,
      expected: "sanctions_review",
    },
    { identity: "failed", sanctions: "clear", pepFlag: false, expected: "failed" },
    { identity: "refer", sanctions: "clear", pepFlag: false, expected: "refer" },
    { identity: "passed", sanctions: "clear", pepFlag: true, expected: "edd_required" },
    { identity: "passed", sanctions: "clear", pepFlag: false, expected: "passed" },
    { identity: "pending", sanctions: "clear", pepFlag: false, expected: "in_progress" },
    { identity: "passed", sanctions: "pending", pepFlag: false, expected: "in_progress" },
    { identity: "passed", sanctions: "pending", pepFlag: true, expected: "in_progress" },
  ]

  for (const testCase of cases) {
    it(`maps ${testCase.identity}, ${testCase.sanctions}${testCase.pepFlag ? ", PEP" : ""} to ${testCase.expected}`, () => {
      expect(verificationStatusFor(testCase)).toBe(testCase.expected)
    })
  }
})

const clearIdentityFailure = { identity: "failed" as const, sanctions: "clear" as const }
const referOutcome = { identity: "refer" as const, sanctions: "clear" as const }
const confirmedMatch = { identity: "passed" as const, sanctions: "confirmed_match" as const }
const passedOutcome = { identity: "passed" as const, sanctions: "clear" as const }

describe("resolveVerification", () => {
  it.effect("retries a referred check below the attempt limit", () =>
    Effect.gen(function* () {
      assert.strictEqual(yield* resolveVerification("refer", "retry", 1, referOutcome), "pending")
      assert.strictEqual(
        yield* resolveVerification("failed", "retry", 2, clearIdentityFailure),
        "pending",
      )
    }),
  )

  it.effect("stops retries at the attempt limit", () =>
    Effect.gen(function* () {
      const error = yield* Effect.flip(resolveVerification("refer", "retry", 3, referOutcome))
      assert.strictEqual(error.code, "INVALID_TRANSITION")
    }),
  )

  it.effect("never retries a confirmed sanctions match or a declined check", () =>
    Effect.gen(function* () {
      yield* Effect.flip(resolveVerification("failed", "retry", 1, confirmedMatch))
      yield* Effect.flip(resolveVerification("failed", "retry", 1, passedOutcome))
      yield* Effect.flip(resolveVerification("passed", "retry", 1, passedOutcome))
    }),
  )

  it.effect("approves or rejects enhanced due diligence only when it is required", () =>
    Effect.gen(function* () {
      assert.strictEqual(
        yield* resolveVerification("edd_required", "approve_edd", 1, passedOutcome),
        "passed",
      )
      assert.strictEqual(
        yield* resolveVerification("edd_required", "reject_edd", 1, passedOutcome),
        "failed",
      )
      yield* Effect.flip(resolveVerification("refer", "approve_edd", 1, referOutcome))
      yield* Effect.flip(resolveVerification("passed", "reject_edd", 1, passedOutcome))
    }),
  )

  it.effect("allows a manual override only after the attempt limit", () =>
    Effect.gen(function* () {
      assert.strictEqual(
        yield* resolveVerification("refer", "manual_override", 3, referOutcome),
        "manual_override",
      )
      assert.strictEqual(
        yield* resolveVerification("failed", "manual_override", 3, clearIdentityFailure),
        "manual_override",
      )
      yield* Effect.flip(resolveVerification("refer", "manual_override", 2, referOutcome))
    }),
  )

  it.effect("never overrides a sanctions match", () =>
    Effect.gen(function* () {
      yield* Effect.flip(resolveVerification("failed", "manual_override", 3, confirmedMatch))
      yield* Effect.flip(
        resolveVerification("sanctions_review", "manual_override", 3, {
          identity: "passed",
          sanctions: "possible_match",
        }),
      )
    }),
  )

  it.effect("declines anything that has not passed", () =>
    Effect.gen(function* () {
      const open: ReadonlyArray<VerificationStatus> = [
        "pending",
        "in_progress",
        "refer",
        "edd_required",
        "sanctions_review",
      ]
      for (const status of open) {
        assert.strictEqual(
          yield* resolveVerification(status, "decline", 1, passedOutcome),
          "failed",
        )
      }
      yield* Effect.flip(resolveVerification("passed", "decline", 1, passedOutcome))
    }),
  )
})

describe("reviewSanctionsMatch", () => {
  it.effect("fails a confirmed match", () =>
    Effect.gen(function* () {
      const status = yield* reviewSanctionsMatch({
        status: "sanctions_review",
        confirmed: true,
        identity: "passed",
        pepFlag: false,
      })
      assert.strictEqual(status, "failed")
    }),
  )

  it.effect("continues the normal path for a false positive", () =>
    Effect.gen(function* () {
      const cleared = yield* reviewSanctionsMatch({
        status: "sanctions_review",
        confirmed: false,
        identity: "passed",
        pepFlag: false,
      })
      assert.strictEqual(cleared, "passed")
      const pep = yield* reviewSanctionsMatch({
        status: "sanctions_review",
        confirmed: false,
        identity: "passed",
        pepFlag: true,
      })
      assert.strictEqual(pep, "edd_required")
    }),
  )

  it.effect("only applies to a check under sanctions review", () =>
    Effect.gen(function* () {
      const error = yield* Effect.flip(
        reviewSanctionsMatch({
          status: "passed",
          confirmed: false,
          identity: "passed",
          pepFlag: false,
        }),
      )
      assert.strictEqual(error.code, "INVALID_TRANSITION")
    }),
  )
})

describe("ownersCleared", () => {
  const today = "2026-12-11"
  const required = [{ partyId: "p1" }, { partyId: "p2" }]

  it("clears when every required person has a current pass", () => {
    expect(
      ownersCleared(
        required,
        [
          { partyId: "p1", status: "passed", expiresOn: "2027-12-11" },
          { partyId: "p2", status: "manual_override", expiresOn: null },
        ],
        today,
      ),
    ).toEqual({ cleared: true, blockingPartyIds: [] })
  })

  it("lists the people still blocking", () => {
    expect(
      ownersCleared(
        required,
        [
          { partyId: "p1", status: "passed", expiresOn: "2027-12-11" },
          { partyId: "p2", status: "pending", expiresOn: null },
        ],
        today,
      ),
    ).toEqual({ cleared: false, blockingPartyIds: ["p2"] })
  })

  it("treats expired checks as blocking", () => {
    expect(
      ownersCleared(
        required,
        [
          { partyId: "p1", status: "passed", expiresOn: today },
          { partyId: "p2", status: "expired", expiresOn: null },
        ],
        today,
      ).blockingPartyIds,
    ).toEqual(["p1", "p2"])
  })

  it("accepts any current pass among several checks and lists each person once", () => {
    expect(
      ownersCleared(
        [...required, { partyId: "p1" }],
        [
          { partyId: "p1", status: "failed", expiresOn: null },
          { partyId: "p1", status: "passed", expiresOn: "2027-01-01" },
        ],
        today,
      ),
    ).toEqual({ cleared: false, blockingPartyIds: ["p2"] })
  })
})

describe("amlIdentityRequiredForLetting", () => {
  const base = { frequency: "monthly" as const, eurGbpRate: 0.85, agencyKycPolicy: false }

  it("requires identity at or above ten thousand euros a month", () => {
    expect(amlIdentityRequiredForLetting({ ...base, rentPence: 8_500_00 })).toBe(true)
    expect(amlIdentityRequiredForLetting({ ...base, rentPence: 8_499_99 })).toBe(false)
  })

  it("annualises weekly rents before comparing", () => {
    expect(
      amlIdentityRequiredForLetting({ ...base, frequency: "weekly", rentPence: 1_962_00 }),
    ).toBe(true)
    expect(
      amlIdentityRequiredForLetting({ ...base, frequency: "weekly", rentPence: 1_961_00 }),
    ).toBe(false)
  })

  it("requires identity when the rate is unknown or the agency always checks", () => {
    expect(amlIdentityRequiredForLetting({ ...base, eurGbpRate: null, rentPence: 1_000_00 })).toBe(
      true,
    )
    expect(amlIdentityRequiredForLetting({ ...base, eurGbpRate: 0, rentPence: 1_000_00 })).toBe(
      true,
    )
    expect(
      amlIdentityRequiredForLetting({ ...base, agencyKycPolicy: true, rentPence: 1_000_00 }),
    ).toBe(true)
  })
})

describe("providerAllowedFor", () => {
  it("allows only certified providers for right to rent", () => {
    expect(providerAllowedFor("trustid", "right_to_rent")).toBe(true)
    expect(providerAllowedFor("manual", "right_to_rent")).toBe(true)
    expect(providerAllowedFor("didit", "right_to_rent")).toBe(false)
  })

  it("allows every provider for owner AML", () => {
    expect(providerAllowedFor("didit", "owner_aml")).toBe(true)
    expect(providerAllowedFor("trustid", "owner_aml")).toBe(true)
    expect(providerAllowedFor("manual", "owner_aml")).toBe(true)
  })
})

describe("verificationReminderDue", () => {
  const createdAt = new Date("2026-12-01T09:00:00Z")
  const at = (days: number) => addMs(createdAt, days * DAY_MS)

  it("reminds on day two and day five", () => {
    expect(
      verificationReminderDue({ createdAt, remindersSent: 0, completed: false, now: at(1) }),
    ).toBe(false)
    expect(
      verificationReminderDue({ createdAt, remindersSent: 0, completed: false, now: at(2) }),
    ).toBe(true)
    expect(
      verificationReminderDue({ createdAt, remindersSent: 1, completed: false, now: at(3) }),
    ).toBe(false)
    expect(
      verificationReminderDue({ createdAt, remindersSent: 1, completed: false, now: at(5) }),
    ).toBe(true)
    expect(
      verificationReminderDue({ createdAt, remindersSent: 2, completed: false, now: at(6) }),
    ).toBe(false)
  })

  it("stops once complete or once the link has expired", () => {
    expect(
      verificationReminderDue({ createdAt, remindersSent: 0, completed: true, now: at(2) }),
    ).toBe(false)
    expect(
      verificationReminderDue({ createdAt, remindersSent: 1, completed: false, now: at(7) }),
    ).toBe(false)
  })
})
