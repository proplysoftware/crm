import { describe, expect, it } from "@effect/vitest"

import {
  addLondonDays,
  addLondonMonths,
  isoNow,
  londonDate,
  londonDayStart,
  msBetween,
} from "./dates"

describe("londonDate", () => {
  it("uses the UTC date in winter", () => {
    expect(londonDate(new Date("2026-01-15T23:30:00Z"))).toBe("2026-01-15")
  })

  it("rolls over to the next day late in the evening during BST", () => {
    expect(londonDate(new Date("2026-07-01T23:30:00Z"))).toBe("2026-07-02")
  })

  it("stays on GMT until 01:00 UTC on the day BST starts", () => {
    expect(londonDate(new Date("2026-03-28T23:30:00Z"))).toBe("2026-03-28")
    expect(londonDate(new Date("2026-03-29T00:59:59Z"))).toBe("2026-03-29")
    expect(londonDate(new Date("2026-03-29T23:30:00Z"))).toBe("2026-03-30")
  })

  it("returns to GMT after 01:00 UTC on the day BST ends", () => {
    expect(londonDate(new Date("2026-10-24T23:30:00Z"))).toBe("2026-10-25")
    expect(londonDate(new Date("2026-10-25T23:30:00Z"))).toBe("2026-10-25")
  })
})

describe("addLondonDays", () => {
  it("crosses month, year and leap day boundaries", () => {
    expect(addLondonDays("2028-02-28", 1)).toBe("2028-02-29")
    expect(addLondonDays("2026-12-31", 1)).toBe("2027-01-01")
    expect(addLondonDays("2026-03-01", -1)).toBe("2026-02-28")
  })

  it("is pure calendar arithmetic across a clock change", () => {
    expect(addLondonDays("2026-03-28", 1)).toBe("2026-03-29")
    expect(addLondonDays("2026-10-24", 2)).toBe("2026-10-26")
  })

  it("rejects malformed dates", () => {
    expect(() => addLondonDays("11/12/2026", 1)).toThrow(RangeError)
  })
})

describe("addLondonMonths", () => {
  it("clamps to the last day of a shorter month", () => {
    expect(addLondonMonths("2026-03-31", -1)).toBe("2026-02-28")
    expect(addLondonMonths("2028-01-31", 1)).toBe("2028-02-29")
  })

  it("moves across years", () => {
    expect(addLondonMonths("2026-12-11", -18)).toBe("2025-06-11")
    expect(addLondonMonths("2026-12-11", -24)).toBe("2024-12-11")
  })
})

describe("londonDayStart", () => {
  it("returns London midnight as a UTC instant in winter and summer", () => {
    expect(londonDayStart("2026-01-15").toISOString()).toBe("2026-01-15T00:00:00.000Z")
    expect(londonDayStart("2026-07-01").toISOString()).toBe("2026-06-30T23:00:00.000Z")
  })

  it("handles both clock change days", () => {
    expect(londonDayStart("2026-03-29").toISOString()).toBe("2026-03-29T00:00:00.000Z")
    expect(londonDayStart("2026-03-30").toISOString()).toBe("2026-03-29T23:00:00.000Z")
    expect(londonDayStart("2026-10-25").toISOString()).toBe("2026-10-24T23:00:00.000Z")
    expect(londonDayStart("2026-10-26").toISOString()).toBe("2026-10-26T00:00:00.000Z")
  })
})

describe("isoNow", () => {
  it("formats the instant as an ISO UTC string", () => {
    expect(isoNow(new Date("2026-12-11T09:15:00Z"))).toBe("2026-12-11T09:15:00.000Z")
  })
})

describe("msBetween", () => {
  it("returns the signed gap in milliseconds", () => {
    const a = new Date("2026-12-11T09:00:00Z")
    const b = new Date("2026-12-11T10:00:00Z")
    expect(msBetween(a, b)).toBe(3_600_000)
    expect(msBetween(b, a)).toBe(-3_600_000)
  })
})
