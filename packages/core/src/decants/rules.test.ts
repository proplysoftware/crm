import { describe, expect, it } from "vitest"
import { Schema } from "effect"
import { Day, Amount } from "@proply/contracts/decants"
import { rentCredit, checkPlan } from "./rules"

describe("decant calculations", () => {
  it("uses the entire four-week interval without rounding to weekly rent", () => {
    const tenancy = {
      totalPence: 100001n,
      periodStartDate: "2026-03-15",
      periodEndDate: "2026-04-11",
    }
    expect(rentCredit(tenancy, "2026-03-15", "2026-04-12", 10000)).toBe(100001n)
    expect(rentCredit(tenancy, "2026-03-15", "2026-04-12", 2500)).toBe(25000n)
  })
  it("prorates monthly rent exactly once", () => {
    expect(
      rentCredit(
        { totalPence: 150000n, periodStartDate: "2026-01-01", periodEndDate: "2026-01-31" },
        "2026-01-01",
        "2026-01-15",
        10000,
      ),
    ).toBe(67741n)
  })
  it("rejects rolled dates, fractions and unsafe JSON numbers", () => {
    expect(Schema.is(Day)("2027-02-29")).toBe(false)
    expect(Schema.decodeUnknownSync(Amount)("9007199254740993")).toBe(9007199254740993n)
    for (const value of [1200, "-1", "10.25"])
      expect(() => Schema.decodeUnknownSync(Amount)(value)).toThrow()
  })
  it("rejects rent on self-funded stays and in-place life-safety hazards", () => {
    const plan = {
      funding: "landlord" as const,
      estimatedCostPence: 100n,
      displacementStartDate: "2026-01-01",
    }
    expect(() =>
      checkPlan(
        { ...plan, rentTreatmentModel: "model_a_full_abatement", rentAbatementBps: 0 },
        "EmergencyTemporaryDecant",
        "none",
      ),
    ).toThrow()
    expect(() =>
      checkPlan(
        { ...plan, rentTreatmentModel: "model_c_partial_abatement", rentAbatementBps: 2500 },
        "PlannedTemporaryDecant",
        "immediate_danger",
      ),
    ).toThrow()
  })
})
