import { describe, expect, it } from "vitest"
import { Schema } from "effect"

import { CalendarDate } from "@proply/contracts/rent-increases"

import { addWorkingDays, anniversary, nextPeriod, previewDates } from "./dates"

const monthly = {
  originalTermStartDate: "2024-01-15",
  periodAnchor: "2024-01-15",
  frequency: "monthly",
  firstIncrease: null,
  lastIncrease: null,
} as const

describe("Form 4A dates", () => {
  it("rejects rolled and partial dates", () => {
    for (const date of ["2026-02-29", "2026-02-31", "2026-4-01", "2026-01-01Z"]) {
      expect(Schema.is(CalendarDate)(date)).toBe(false)
    }
    expect(Schema.is(CalendarDate)("2028-02-29")).toBe(true)
  })

  it("skips both Easter holidays for post", () => {
    expect(previewDates(monthly, "first_class_post", new Date("2026-04-02T12:00Z"))).toMatchObject({
      deemedServiceDate: "2026-04-08",
      earliestValidEffectiveDate: "2026-06-15",
    })
  })

  it("clamps at February then returns to the contractual anchor", () => {
    const terms = { ...monthly, periodAnchor: "2025-01-31", originalTermStartDate: "2025-01-31" }
    expect(
      previewDates(terms, "email_consented", new Date("2025-12-29T11:00Z"))
        .earliestValidEffectiveDate,
    ).toBe("2026-02-28")
    expect(nextPeriod(terms, "2026-03-01")).toBe("2026-03-31")
  })

  it("uses the London cutoff including the exact minute and BST", () => {
    const preview = (time: string) => previewDates(monthly, "email_consented", new Date(time))
    expect(preview("2026-06-12T15:29Z").deemedServiceDate).toBe("2026-06-12")
    expect(preview("2026-06-12T15:30Z").deemedServiceDate).toBe("2026-06-15")
    expect(preview("2026-06-12T15:45Z").earliestValidEffectiveDate).toBe("2026-08-15")
    expect(preview("2026-06-15T15:45Z").earliestValidEffectiveDate).toBe("2026-09-15")
    expect(preview("2026-12-24T16:30Z").deemedServiceDate).toBe("2026-12-29")
  })

  it("derives weekly periods from a date, including across DST", () => {
    const weekly = { ...monthly, frequency: "weekly", periodAnchor: "2026-03-23" } as const
    expect(nextPeriod(weekly, "2026-03-30")).toBe("2026-03-30")
    expect(nextPeriod({ ...weekly, frequency: "four_weekly" }, "2026-03-24")).toBe("2026-04-20")
    expect(addWorkingDays("2026-04-08", -2)).toBe("2026-04-02")
  })

  it("protects both the product's calendar year and the 53 week floor", () => {
    expect(
      anniversary({ ...monthly, firstIncrease: "2018-04-09", lastIncrease: "2025-04-03" }),
    ).toBe("2026-04-09")
    expect(
      anniversary({ ...monthly, lastIncrease: "2026-06-15", firstIncrease: "2026-06-15" }),
    ).toBe("2027-06-15")
  })
})
