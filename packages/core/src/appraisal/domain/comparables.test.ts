import { describe, expect, it } from "@effect/vitest"

import type { ComparableSubject, MarketRow } from "./comparables"
import { adjustedRange, haversineMetres, rankComparables } from "./comparables"

const METRES_PER_DEGREE_LATITUDE = 111_194.93
const origin = { latitude: 51.5, longitude: -0.12 }
const north = (metres: number) => ({
  latitude: origin.latitude + metres / METRES_PER_DEGREE_LATITUDE,
  longitude: origin.longitude,
})

describe("haversineMetres", () => {
  it("is zero for the same point", () => {
    expect(haversineMetres(origin, origin)).toBe(0)
  })

  it("measures one degree of latitude", () => {
    expect(
      Math.round(haversineMetres({ latitude: 0, longitude: 0 }, { latitude: 1, longitude: 0 })),
    ).toBe(111_195)
  })

  it("measures London to Paris within a kilometre", () => {
    const distance = haversineMetres(
      { latitude: 51.5074, longitude: -0.1278 },
      { latitude: 48.8566, longitude: 2.3522 },
    )
    expect(Math.abs(distance - 343_550)).toBeLessThan(1_000)
  })
})

const now = new Date("2026-12-11T12:00:00Z")

const subject: ComparableSubject = {
  coordinates: origin,
  outwardCode: "SW1A",
  propertyType: "terraced",
  bedrooms: 3,
  kind: "sold",
}

let rowCounter = 0
const row = (overrides: Partial<MarketRow> & { readonly metres?: number }): MarketRow => {
  rowCounter += 1
  const { metres, ...rest } = overrides
  const point = north(metres ?? 100)
  return {
    id: `mt_${rowCounter}`,
    kind: "sold",
    source: "hmlr_ppd",
    address: `${rowCounter} Example Street`,
    postcode: "SW1A 1AA",
    latitude: point.latitude,
    longitude: point.longitude,
    propertyType: "terraced",
    bedrooms: 3,
    floorAreaSqFt: null,
    amountPence: 500_000_00,
    transactedOn: "2026-06-01",
    ...rest,
  }
}

const ids = (candidates: ReadonlyArray<{ readonly marketTransactionId: string }>) =>
  candidates.map((candidate) => candidate.marketTransactionId)

describe("rankComparables", () => {
  it("keeps only the leg's transaction kind", () => {
    const sold = row({ id: "sold" })
    const letRow = row({ id: "let", kind: "let" })
    expect(ids(rankComparables(subject, [sold, letRow], now, new Set()))).toEqual(["sold"])
  })

  it("keeps the lookback window and drops future dates", () => {
    const rows = [
      row({ id: "edge", transactedOn: "2025-06-11" }),
      row({ id: "old", transactedOn: "2025-06-10" }),
      row({ id: "future", transactedOn: "2026-12-12" }),
    ]
    expect(ids(rankComparables(subject, rows, now, new Set()))).toEqual(["edge"])
  })

  it("uses the first-pass radius when it finds enough", () => {
    const rows = [
      row({ id: "a", metres: 100 }),
      row({ id: "b", metres: 300 }),
      row({ id: "c", metres: 700 }),
      row({ id: "far", metres: 900 }),
    ]
    expect(ids(rankComparables(subject, rows, now, new Set()))).toEqual(["a", "b", "c"])
  })

  it("doubles the radius once when too few are found", () => {
    const rows = [
      row({ id: "a", metres: 100 }),
      row({ id: "b", metres: 700 }),
      row({ id: "widened", metres: 1_500 }),
      row({ id: "beyond", metres: 1_700 }),
    ]
    expect(ids(rankComparables(subject, rows, now, new Set()))).toEqual(["a", "b", "widened"])
  })

  it("does not widen a second time", () => {
    const rows = [row({ id: "a", metres: 100 }), row({ id: "beyond", metres: 2_000 })]
    expect(ids(rankComparables(subject, rows, now, new Set()))).toEqual(["a"])
  })

  it("falls back to the outward code when coordinates are missing", () => {
    const rows = [
      row({ id: "same", latitude: null, longitude: null, postcode: "sw1a2bb" }),
      row({ id: "other", latitude: null, longitude: null, postcode: "SW1B 2BB" }),
    ]
    const withoutCoordinates = rankComparables(
      { ...subject, coordinates: null },
      rows,
      now,
      new Set(),
    )
    expect(ids(withoutCoordinates)).toEqual(["same"])
    expect(withoutCoordinates[0]?.distanceMetres).toBeNull()
    expect(ids(rankComparables(subject, rows, now, new Set()))).toEqual(["same"])
  })

  it("ranks type and bedroom matches above closer weaker matches", () => {
    const rows = [
      row({ id: "close-flat", metres: 50, propertyType: "flat", bedrooms: 1 }),
      row({ id: "match", metres: 600 }),
      row({ id: "near-miss", metres: 600, bedrooms: 4 }),
    ]
    expect(ids(rankComparables(subject, rows, now, new Set()))).toEqual([
      "match",
      "near-miss",
      "close-flat",
    ])
  })

  it("puts own completions first at equal similarity", () => {
    const rows = [
      row({ id: "ppd", metres: 100, source: "hmlr_ppd", transactedOn: "2026-11-01" }),
      row({ id: "own", metres: 700, source: "agency_completed", transactedOn: "2025-07-01" }),
    ]
    expect(ids(rankComparables(subject, rows, now, new Set()))).toEqual(["own", "ppd"])
  })

  it("prefers closer and more recent records otherwise", () => {
    const rows = [
      row({ id: "older", metres: 200, transactedOn: "2025-08-01" }),
      row({ id: "newer", metres: 200, transactedOn: "2026-10-01" }),
      row({ id: "farther", metres: 750, transactedOn: "2026-10-01" }),
    ]
    expect(ids(rankComparables(subject, rows, now, new Set()))).toEqual([
      "newer",
      "older",
      "farther",
    ])
  })

  it("caps the number of candidates", () => {
    const rows = Array.from({ length: 40 }, (_, index) =>
      row({ id: `r${index}`, metres: 10 + index }),
    )
    expect(rankComparables(subject, rows, now, new Set())).toHaveLength(30)
  })

  it("marks selected rows and rounds the distance", () => {
    const rows = [row({ id: "picked", metres: 123.4 }), row({ id: "other", metres: 200 })]
    const candidates = rankComparables(subject, rows, now, new Set(["picked"]))
    const picked = candidates.find((candidate) => candidate.marketTransactionId === "picked")
    expect(picked?.alreadySelected).toBe(true)
    expect(picked?.distanceMetres).toBe(123)
    expect(
      candidates.find((candidate) => candidate.marketTransactionId === "other")?.alreadySelected,
    ).toBe(false)
  })

  it("skips rows with an unusable postcode", () => {
    const rows = [row({ id: "blank", postcode: "" }), row({ id: "good" })]
    expect(ids(rankComparables(subject, rows, now, new Set()))).toEqual(["good"])
  })

  it("scores unknown bedrooms and types without a match bonus", () => {
    const [candidate] = rankComparables(
      { ...subject, bedrooms: null, propertyType: null },
      [row({ id: "x", metres: 0, transactedOn: "2026-12-11" })],
      now,
      new Set(),
    )
    expect(candidate?.score).toBe(30)
  })
})

describe("adjustedRange", () => {
  it("is null without comparables", () => {
    expect(adjustedRange([])).toBeNull()
  })

  it("applies adjustments before taking the range", () => {
    expect(
      adjustedRange([
        { amountPence: 100_000_00, adjustmentPence: 10_000_00 },
        { amountPence: 200_000_00, adjustmentPence: -20_000_00 },
        { amountPence: 150_000_00, adjustmentPence: 0 },
      ]),
    ).toEqual({ lowPence: 110_000_00, highPence: 180_000_00 })
  })

  it("never goes below zero", () => {
    expect(adjustedRange([{ amountPence: 10_00, adjustmentPence: -20_00 }])).toEqual({
      lowPence: 0,
      highPence: 0,
    })
  })
})
