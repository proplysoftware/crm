import { describe, expect, it } from "@effect/vitest"

import type {
  AppointmentStatus,
  LegKind,
  LegStatus,
  OverallOutcome,
} from "@proply/contracts/appraisal"

import { annualRentPence, deriveOverallOutcome, grossYieldBps } from "./outcome"

describe("annualRentPence", () => {
  it("multiplies by the number of rent periods in a year", () => {
    expect(annualRentPence(150_000, "monthly")).toBe(1_800_000)
    expect(annualRentPence(40_000, "weekly")).toBe(2_080_000)
    expect(annualRentPence(120_000, "four_weekly")).toBe(1_560_000)
  })
})

describe("grossYieldBps", () => {
  it("returns annual rent over sale price in basis points", () => {
    expect(grossYieldBps(30_000_000, 1_800_000)).toBe(600)
    expect(grossYieldBps(25_000_000, 1_000_000)).toBe(400)
  })

  it("rounds to a whole basis point", () => {
    expect(grossYieldBps(33_333_333, 1_000_000)).toBe(300)
    expect(grossYieldBps(45_000_000, 1_700_000)).toBe(378)
  })

  it("is null when either figure is missing or the price is zero", () => {
    expect(grossYieldBps(null, 1_800_000)).toBeNull()
    expect(grossYieldBps(30_000_000, null)).toBeNull()
    expect(grossYieldBps(0, 1_800_000)).toBeNull()
  })
})

const legs = (sales: LegStatus | null, lettings: LegStatus | null) => {
  const result: Array<{ readonly kind: LegKind; readonly legStatus: LegStatus }> = []
  if (sales !== null) result.push({ kind: "sales", legStatus: sales })
  if (lettings !== null) result.push({ kind: "lettings", legStatus: lettings })
  return result
}

describe("deriveOverallOutcome", () => {
  const cases: ReadonlyArray<{
    readonly name: string
    readonly appointment: AppointmentStatus
    readonly sales: LegStatus | null
    readonly lettings: LegStatus | null
    readonly expected: OverallOutcome
  }> = [
    {
      name: "fresh dual valuation",
      appointment: "booked",
      sales: "pending",
      lettings: "pending",
      expected: "open",
    },
    {
      name: "completed legs not yet published",
      appointment: "completed",
      sales: "completed",
      lettings: "completed",
      expected: "open",
    },
    {
      name: "one leg published",
      appointment: "completed",
      sales: "awaiting_response",
      lettings: "pending",
      expected: "awaiting_response",
    },
    {
      name: "both instructed",
      appointment: "completed",
      sales: "instructed",
      lettings: "instructed",
      expected: "instructed_both",
    },
    {
      name: "instructed and lost",
      appointment: "completed",
      sales: "instructed",
      lettings: "lost",
      expected: "partially_instructed",
    },
    {
      name: "instructed and deferred",
      appointment: "completed",
      sales: "deferred",
      lettings: "instructed",
      expected: "partially_instructed",
    },
    {
      name: "instructed and pending",
      appointment: "completed",
      sales: "instructed",
      lettings: "pending",
      expected: "partially_instructed",
    },
    {
      name: "instructed and awaiting",
      appointment: "completed",
      sales: "instructed",
      lettings: "awaiting_response",
      expected: "partially_instructed",
    },
    {
      name: "dual with the sales leg cancelled",
      appointment: "completed",
      sales: "cancelled",
      lettings: "instructed",
      expected: "instructed_lettings",
    },
    {
      name: "dual with the lettings leg cancelled",
      appointment: "completed",
      sales: "instructed",
      lettings: "cancelled",
      expected: "instructed_sales",
    },
    {
      name: "single sales leg instructed",
      appointment: "completed",
      sales: "instructed",
      lettings: null,
      expected: "instructed_sales",
    },
    {
      name: "single lettings leg instructed",
      appointment: "completed",
      sales: null,
      lettings: "instructed",
      expected: "instructed_lettings",
    },
    {
      name: "both lost",
      appointment: "completed",
      sales: "lost",
      lettings: "lost",
      expected: "lost",
    },
    {
      name: "lost with the other leg cancelled",
      appointment: "completed",
      sales: "lost",
      lettings: "cancelled",
      expected: "lost",
    },
    {
      name: "deferred and lost",
      appointment: "completed",
      sales: "deferred",
      lettings: "lost",
      expected: "deferred",
    },
    {
      name: "all deferred",
      appointment: "completed",
      sales: "deferred",
      lettings: null,
      expected: "deferred",
    },
    {
      name: "lost and awaiting response",
      appointment: "completed",
      sales: "lost",
      lettings: "awaiting_response",
      expected: "awaiting_response",
    },
    {
      name: "lost and completed",
      appointment: "completed",
      sales: "lost",
      lettings: "completed",
      expected: "open",
    },
    {
      name: "cancelled appointment",
      appointment: "cancelled",
      sales: "pending",
      lettings: "pending",
      expected: "cancelled",
    },
    {
      name: "cancelled appointment with an instructed leg",
      appointment: "cancelled",
      sales: "instructed",
      lettings: null,
      expected: "instructed_sales",
    },
    {
      name: "every leg cancelled",
      appointment: "completed",
      sales: "cancelled",
      lettings: "cancelled",
      expected: "cancelled",
    },
    {
      name: "no-show keeps legs open",
      appointment: "not_attended",
      sales: "pending",
      lettings: null,
      expected: "open",
    },
  ]

  for (const testCase of cases) {
    it(testCase.name, () => {
      expect(
        deriveOverallOutcome(testCase.appointment, legs(testCase.sales, testCase.lettings)),
      ).toBe(testCase.expected)
    })
  }
})
