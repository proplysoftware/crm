import { describe, expect, it } from "@effect/vitest"
import { Schema } from "effect"
import {
  OwnerViewingFeedbackReport,
  RecordFeedback,
  Convert,
  PublicAction,
} from "@proply/contracts/viewing"
import {
  followUpDueAt,
  parseInstant,
  validDay,
  listingGuard,
  shouldReview,
  summarize,
} from "./domain"

describe("viewing dates", () => {
  it("rejects calendar rollover, missing offsets and invalid times", () => {
    for (const input of [
      "2026-02-31T14:00Z",
      "2026-01-30T24:00Z",
      "2026-01-01T12:00",
      "2026-03-29T01:30:00",
    ])
      expect(parseInstant(input)).toBeNull()
    expect(validDay("2028-02-29")).toBe(true)
    expect(validDay("2026-02-29")).toBe(false)
  })
  it("keeps 09:00 London across both clock changes and supports zero days", () => {
    expect(followUpDueAt(new Date("2026-03-28T23:30Z"), 1)?.toISOString()).toBe(
      "2026-03-29T08:00:00.000Z",
    )
    expect(followUpDueAt(new Date("2026-10-24T19:00Z"), 1)?.toISOString()).toBe(
      "2026-10-25T09:00:00.000Z",
    )
    expect(followUpDueAt(new Date("2026-06-30T23:10Z"), 0)?.toISOString()).toBe(
      "2026-07-01T08:00:00.000Z",
    )
    expect(followUpDueAt(new Date(), null)).toBeNull()
  })
})
describe("viewing rules", () => {
  it("keeps soft overrides separate from closed and wrong-kind listings", () => {
    expect(listingGuard("sale", "under_offer_marketing", true)).toBe("allow")
    expect(listingGuard("letting", "let_marketing", true)).toBe("allow")
    expect(listingGuard("sale", "sold_stc", true)).toBe("override")
    expect(listingGuard("letting", "available", false)).toBe("override")
    for (const status of [
      "let",
      "exchanged",
      "completed",
      "externally_sold",
      "appraisal",
      "let_marketing",
      "unrecognised",
    ])
      expect(listingGuard("sale", status, true)).toBe("block")
  })
  it("removes private fields in both directions", () => {
    const feedback = {
      vendorSafeSummary: "Good location",
      sharedWithOwnerAt: "2026-01-01T00:00Z",
      internalNotes: "private",
      applicantComments: "private",
      phone: "private",
    }
    expect(
      Object.keys(Schema.decodeUnknownSync(OwnerViewingFeedbackReport)(feedback)).toSorted(),
    ).toEqual(["sharedWithOwnerAt", "vendorSafeSummary"])
    expect(Schema.decodeUnknownSync(PublicAction)({ action: "submit_feedback", feedback })).toEqual(
      { action: "submit_feedback", feedback: { applicantComments: "private" } },
    )
    expect(
      Schema.is(RecordFeedback)({
        viewingId: "1",
        outcome: "not_known",
        feedback: { internalNotes: "a".repeat(2001) },
      }),
    ).toBe(false)
    expect(
      Schema.is(Convert)({
        viewingId: "1",
        terms: { listingKind: "sale", amountPence: -5, currencyCode: "GBP", fundingType: "cash" },
      }),
    ).toBe(false)
  })
  it("counts only linked offers, unique attendees and rated feedback", () => {
    const row = {
      status: "attended",
      provisional: false,
      applicantPartyId: "p",
      parentViewingId: null,
      cancelledBy: null,
      convertedOfferId: null,
      feedback: { pricePerception: "overpriced" as const, objections: ["size", "size"] as const },
      ownerReport: null,
    }
    const rollup = summarize("l", [
      row,
      { ...row, parentViewingId: "v", convertedOfferId: "offer" },
      row,
      row,
      { ...row, status: "no_show" },
      { ...row, status: "cancelled", cancelledBy: "office" },
    ])
    expect(rollup.uniqueAttendedApplicants).toBe(1)
    expect(rollup.viewingToOfferRateBps).toBe(10000)
    expect(rollup.noShowRateBps).toBe(2000)
    expect(rollup.topObjections).toEqual([{ tag: "size", count: 4 }])
    expect(shouldReview(rollup, 0)).toBe(true)
    expect(shouldReview(summarize("l", [row, row, row]), 100)).toBe(false)
  })
})

it("rejects bad currencies, dates and out-of-range amounts at conversion", () => {
  const terms = { listingKind: "sale", currencyCode: "GBP", fundingType: "cash", amountPence: 100 }
  for (const change of [
    { currencyCode: "ZZZ" },
    { amountPence: 1_000_000_000_000_001 },
    { proposedCompletionDate: "2026-02-29" },
  ]) {
    expect(Schema.is(Convert)({ viewingId: "v", terms: { ...terms, ...change } })).toBe(false)
  }
})
