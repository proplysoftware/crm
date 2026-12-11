import { Effect, Schema } from "effect"
import { decodeSalesHttp } from "@proply/contracts/sales/http"
import { describe, it, expect } from "vitest"
import { SaleDate, SalesRequest, type ChainMember, type SaleFee } from "@proply/contracts/sales"
import {
  calculateFee,
  countMilestones,
  summaryOfChain,
  orderChain,
  splitCredit,
  feeFromInstruction,
} from "./domain"
import { defaultSalesTerms } from "../appraisal/services/read-models"

const link = (position: number): ChainMember => ({
  id: String(position),
  isSubjectAnchor: position === 0,
  position,
  memberStatus: "in_progress",
  propertyAddress: "High St",
  sellingAgencyName: "Agency",
  agreedPricePence: 1000,
  currencyCode: "GBP",
  completedCount: 4,
  draftContractIssuedAt: "2026-01-01",
  surveyCompletedAt: "2026-01-02",
  cashConfirmed: true,
  localSearchesCompletedAt: "2026-01-03",
})

const fee: SaleFee = {
  feeType: "percentage",
  feeRatePpm: 15550,
  fixedFeePence: 0,
  vatType: "exc_vat",
  vatRateBps: 2000,
}
describe("sales contracts", () => {
  it("routes an exchange patch through the dedicated command and rejects forced state", async () => {
    const params = { saleId: "sale" }
    const dates = { contractsExchangedAt: "2026-04-21", targetCompletionDate: "2026-04-22" }
    const request = await Effect.runPromise(
      decodeSalesHttp("updateMilestones", params, dates, "payment", "3"),
    )
    expect(request).toEqual({
      command: { _tag: "exchangeContracts", ...params, ...dates },
      expectedVersion: 3,
      idempotencyKey: "payment",
    })
    await Effect.runPromise(
      Effect.flip(decodeSalesHttp("updateMilestones", params, { status: "completed" })),
    )
    await Effect.runPromise(
      Effect.flip(
        decodeSalesHttp("updateMilestones", params, { ...dates, completedAt: "2026-04-22" }),
      ),
    )
  })
  it("checks the calendar without rollover", () => {
    for (const d of ["2025-02-29", "2026-02-31", "2026-13-01", "26/10/26", "2027-1-5"])
      expect(Schema.is(SaleDate)(d)).toBe(false)
    expect(Schema.is(SaleDate)("2024-02-29")).toBe(true)
  })
  it("rejects fractional minor units and invalid currency", () => {
    const command = {
      _tag: "createOffer",
      listingId: "l",
      buyer: { partyId: "a" },
      fundingType: "cash",
      currencyCode: "GBP",
      amountPence: 100,
    }
    expect(Schema.is(SalesRequest)({ command })).toBe(true)
    for (const change of [{ amountPence: 99 }, { amountPence: 100.5 }, { currencyCode: "ZZZ" }])
      expect(Schema.is(SalesRequest)({ command: { ...command, ...change } })).toBe(false)
  })
})
describe("sales fees", () => {
  it("converts instruction rates only once and rounds exact half pennies up", () => {
    expect(
      feeFromInstruction({
        ...defaultSalesTerms(),
        feeType: "percentage",
        feeValue: 1.555,
        vatType: "exc_vat",
      }),
    ).toEqual(fee)
    expect(calculateFee(25000000, fee)).toEqual({
      netPence: 388750,
      vatPence: 77750,
      grossPence: 466500,
    })
    expect(calculateFee(101, { ...fee, feeRatePpm: 500000 }).netPence).toBe(51)
    expect(calculateFee(999999999999999, { ...fee, feeRatePpm: 999999 }).netPence).toBe(
      999998999999999,
    )
  })
  it("allocates an inclusive fixed fee and partial credit without losing pennies", () => {
    const total = calculateFee(12345, {
      ...fee,
      feeType: "fixed",
      fixedFeePence: 100,
      vatType: "inc_vat",
    })
    expect(total).toEqual({ netPence: 83, vatPence: 17, grossPence: 100 })
    expect(splitCredit(60, total)).toEqual({ netPence: 50, vatPence: 10, grossPence: 60 })
    expect(splitCredit(100, total)).toEqual(total)
  })
})
describe("sales progression", () => {
  it("counts only cleared milestones", () => {
    const date = "2026-01-01"
    const milestones = {
      draftContractIssuedAt: date,
      surveyWaivedAt: date,
      localSearchesCompletedAt: date,
      lpe1RequestedAt: date,
      mortgageMilestoneStatus: "not_applicable_cash",
      tenure: "leasehold",
    } as const
    expect(countMilestones(milestones)).toBe(3)
    expect(
      countMilestones({
        ...milestones,
        leaseholdEnquiriesClearedAt: date,
        contractsExchangedAt: date,
        completedAt: date,
      }),
    ).toBe(6)
  })
  it("refuses omitted, duplicate and anchor ids and finds broken neighbours", () => {
    const chain = [link(-2), link(-1), link(0), link(1)]
    expect(orderChain(chain, ["-1", "-2"], ["1"])?.map((l) => l.position)).toEqual([-2, -1, 1])
    for (const bad of [["-1"], ["0", "-1"], ["-1", "-1"]])
      expect(orderChain(chain, bad, ["1"])).toBeNull()
    expect(summaryOfChain(chain).chainReadyForExchange).toBe(true)
    expect(
      summaryOfChain([...chain.slice(0, 3), { ...link(1), memberStatus: "fallen_through" }])
        .immediateLinkBroken,
    ).toBe(true)
  })
})
