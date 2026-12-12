import { Schema } from "effect"
import { it, expect } from "vitest"
import { RentChange as InvoiceChange } from "@proply/contracts/accounting"
import { RentChange } from "@proply/contracts/rent-increases"
import { accountingChange, buildChange, project, splitPeriod } from "./billing"
import { review, terms } from "./fixtures"

const outcome = {
  basis: "statutory_uncontested_deemed",
  effectiveDate: "2026-11-01",
  rentPence: 111115n,
} as const
it("round-trips an indivisible four-weekly total through both contract codecs", () => {
  const change = buildChange(
    { ...review, source: { ...terms, frequency: "four_weekly", periodAnchor: "2025-11-02" } },
    outcome,
  )
  const json = Schema.encodeSync(RentChange)(change)
  expect(json.previousRentPence).toBe("100001")
  const input = accountingChange(Schema.decodeUnknownSync(RentChange)(json))
  if (!input) throw new Error("Missing billing")
  const encoded = Schema.encodeSync(InvoiceChange)(input)
  expect(Schema.decodeUnknownSync(InvoiceChange)(encoded)).toEqual(input)
  expect(encoded).toMatchObject({
    previousRentPence: "100001",
    newRentPence: "111115",
    previousFeePence: "10000",
    feePence: "11112",
    previousVatPence: "2000",
    vatPence: "2222",
    transition: [],
  })
  expect(accountingChange(buildChange(review, outcome))?.revisionId).toBe(input.revisionId)
  const corrected = buildChange({ ...review, version: 6 }, outcome, change)
  expect(accountingChange(corrected)).toMatchObject({
    reverses: change.revisionId,
    previousRentPence: 111115n,
    newRentPence: 100001n,
  })
  expect(corrected.lastIncrease).toBeNull()
})
it("excludes let only and handles fixed VAT-inclusive fees", () => {
  expect(
    accountingChange(
      buildChange({ ...review, source: { ...terms, serviceLevel: "let_only" } }, outcome),
    ),
  ).toBeNull()
  expect(project({ ...terms, fixedFeePence: 12000n, vatInclusive: true }, 100001n)).toMatchObject({
    feePence: 10000n,
    vatPence: 2000n,
    netPence: 88001n,
  })
})
it("splits only the affected period on a hardship order", () => {
  expect(
    splitPeriod(terms, { ...outcome, basis: "tribunal", effectiveDate: "2026-11-11" }),
  ).toEqual([
    { from: "2026-11-01", through: "2026-11-10", rentPence: 32877n },
    { from: "2026-11-11", through: "2026-11-30", rentPence: 73062n },
  ])
})
it("includes the last day when the effective date is the move-out date", () => {
  const t = { ...terms, vacateDate: outcome.effectiveDate }
  expect(splitPeriod(t, outcome)).toEqual([
    { from: outcome.effectiveDate, through: outcome.effectiveDate, rentPence: 3653n },
  ])
  expect(splitPeriod({ ...t, vacateDate: "2026-11-02" }, outcome)).toEqual([
    { from: outcome.effectiveDate, through: "2026-11-02", rentPence: 7306n },
  ])
  expect(splitPeriod({ ...t, vacateDate: "2026-11-30" }, outcome)).toEqual([])
})
it("restores the original whole-period price when a mid-period hardship order is reversed", () => {
  const order = { ...outcome, effectiveDate: "2026-11-11", basis: "tribunal" } as const
  const applied = buildChange(review, order)
  const correction = buildChange(
    { ...review, version: review.version + 1, state: { ...review.state, status: "Invalidated" } },
    order,
    applied,
  )
  expect(correction.billing?.transition).toEqual([])
  expect(correction.newRentPence).toBe(100001n)
})
