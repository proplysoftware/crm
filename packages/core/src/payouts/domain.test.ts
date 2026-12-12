import { describe, it, expect } from "vitest"
import { Schema } from "effect"
import { BusinessDate } from "@proply/contracts/payouts"
import {
  computeLandlordPayoutWaterfall,
  apportion,
  rate,
  type WaterfallInput,
  type Beneficiary,
} from "./domain"
import { nrlPeriod } from "./tax"
import { nextDue, workingCutoff, cutoffPassed, scheduledCutoff } from "./schedule"

const owner: Beneficiary = {
  partyId: "a",
  shareBps: 10000,
  tax: "overseas_withholding",
  exemption: null,
  exemptFrom: null,
  loss: 0n,
  carry: 0n,
  heldFloat: 0n,
  heldRetention: 0n,
}
const example: WaterfallInput = {
  owners: [owner],
  date: "2026-03-30",
  rent: 120000n,
  other: 0n,
  taxableOther: 0n,
  fee: 12000n,
  vat: 2400n,
  expenses: 18000n,
  allowable: 18000n,
  minimumBalance: 20000n,
  retention: 0n,
  threshold: 100n,
  final: false,
}
const calculate = (changes: Partial<WaterfallInput> = {}) =>
  computeLandlordPayoutWaterfall({ ...example, ...changes })
describe("landlord settlement", () => {
  it("reproduces example A and retains only the change in float", () => {
    expect(calculate()[0]).toMatchObject({ tax: 17520n, payout: 50080n, floatDelta: 20000n })
    expect(
      calculate({ owners: [{ ...owner, heldFloat: 20000n }], expenses: 0n, allowable: 0n })[0],
    ).toMatchObject({ floatDelta: 0n, payout: 84480n })
  })
  it("apportions each category and withholds separately for the overseas owner in example B", () => {
    const result = calculate({
      owners: [
        { ...owner, tax: "uk_resident", shareBps: 7000, heldFloat: 14000n },
        { ...owner, partyId: "b", shareBps: 3000, heldFloat: 6000n },
      ],
      rent: 200000n,
      fee: 20000n,
      vat: 4000n,
      expenses: 30000n,
      allowable: 30000n,
    })
    expect(result.map((x) => [x.tax, x.payout])).toEqual([
      [0n, 102200n],
      [8760n, 35040n],
    ])
  })
  it("preserves exact four-week receipt totals, large amounts, ties and signed reversals", () => {
    expect(calculate({ rent: 100001n })[0]?.rent).toBe(100001n)
    const pair = [
      { partyId: "z", shareBps: 5000 },
      { partyId: "a", shareBps: 5000 },
    ]
    expect(apportion(-3n, pair)).toEqual([-1n, -2n])
    expect(apportion(10000000000000001n, pair)).toEqual([5000000000000000n, 5000000000000001n])
    expect(rate(5n, 1000n)).toBe(1n)
    expect(() => apportion(1n, [owner, owner])).toThrow()
  })
  it("handles retention release, carried loss, exemption start and final pennies", () => {
    expect(
      calculate({ minimumBalance: 0n, owners: [{ ...owner, heldFloat: 100n, loss: 88000n }] })[0],
    ).toMatchObject({ payout: 87700n, tax: 0n, loss: 400n })
    const owners: Beneficiary[] = [
      { ...owner, tax: "overseas_exempt", exemption: "HMRC", exemptFrom: "2026-04-01" },
    ]
    expect(calculate({ owners })[0]?.tax).toBe(17520n)
    expect(calculate({ owners, date: "2026-04-01" })[0]?.tax).toBe(0n)
    const dust = { rent: 1n, fee: 0n, vat: 0n, expenses: 0n, allowable: 0n, minimumBalance: 0n }
    expect(calculate(dust)[0]).toMatchObject({ carry: 1n, payout: 0n })
    expect(calculate({ ...dust, final: true })[0]?.payout).toBe(1n)
    expect(calculate({ ...dust, rent: 0n })[0]?.outcome).toBe("ZeroHold")
    expect(
      calculate({
        expenses: 220000n,
        allowable: 0n,
        owners: [{ ...owner, tax: "uk_resident" }],
        minimumBalance: 0n,
      })[0],
    ).toMatchObject({ carry: -114400n, payout: 0n })
  })
})
describe("London calendar", () => {
  it("keeps a fixed 28th after a non-leap February", () => {
    expect(nextDue("2026-02-28", "monthly_eom", "2026-01-28")).toBe("2026-03-28")
    expect(nextDue("2026-02-28", "monthly_eom", "2026-01-31")).toBe("2026-03-31")
  })
  it("uses published regional dates when offline and refuses uncovered years", () => {
    expect(scheduledCutoff("2026-08-31", "england-and-wales", null)).toBe("2026-08-28")
    expect(scheduledCutoff("2026-08-31", "scotland", null)).toBe("2026-08-31")
    expect(scheduledCutoff("2039-01-10", "northern-ireland", null)).toBeNull()
    expect(scheduledCutoff("2026-08-31", "scotland", ["2026-08-31"])).toBe("2026-08-28")
  })
  it("keeps the nominal date stable across DST, weekends, holidays and February", () => {
    expect(Schema.is(BusinessDate)("2026-02-29")).toBe(false)
    expect(nextDue("2026-01-31", "monthly_eom")).toBe("2026-02-28")
    expect(nextDue("2026-02-28", "monthly_eom")).toBe("2026-03-31")
    expect(nextDue("2026-12-25", "quarter_days")).toBe("2027-03-25")
    expect(nextDue("2026-12-15", "twice_monthly")).toBe("2027-01-01")
    expect(nextDue("2026-12-15", "move_in_only")).toBeNull()
    expect(workingCutoff("2026-08-31", new Set(["2026-08-31"]))).toBe("2026-08-28")
    expect(cutoffPassed("2026-08-28", "monthly_eom", new Date("2026-08-28T13:59Z"))).toBe(false)
    expect(cutoffPassed("2026-08-28", "monthly_eom", new Date("2026-08-28T14:00Z"))).toBe(true)
  })
})

it("closes the scheme year on 31 March and starts the next on 1 April", () => {
  expect(nrlPeriod("2026-03-31")).toEqual({
    yearEnd: "2026-03-31",
    due: "2026-07-05",
    quarter: "2026-03-31",
  })
  expect(nrlPeriod("2026-04-01")).toEqual({
    yearEnd: "2027-03-31",
    due: "2027-07-05",
    quarter: "2026-06-30",
  })
})
