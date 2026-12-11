import { describe, expect, it } from "vitest"
import { Schema } from "effect"
import { DateOnly, Request, type Notice, Handover } from "@proply/contracts/tenancy"

import {
  depositCap,
  finalPeriod,
  fixedEnd,
  noticeProblem,
  periodStart,
  zeroBalanceProblem,
} from "./rules"

const rent = {
  rentPence: 100001n,
  rentFrequencyCount: 4,
  rentFrequencyUnit: "weekly",
  firstRentDueDate: "2026-01-01",
} as const
const tenant = {
  ...rent,
  jurisdiction: "england",
  protected: false,
  piServed: false,
  tenancyType: "assured_periodic",
  originalTermStartDate: "2026-01-01",
  endDate: null,
  depositPence: 0n,
} as const
const notice: Notice = {
  kind: "tenant_notice",
  servedOn: "2026-07-01",
  deemedOn: "2026-07-01",
  expiresOn: "2026-09-10",
  method: "email",
  grounds: [],
  evidence: "email",
  agreement: null,
  arrearsSchedule: null,
  excludedBenefitsPence: 0n,
}

describe("WF05 dates, rent and gates", () => {
  it("rejects overflow and negative pence at the boundary", () => {
    expect(Schema.is(DateOnly)("2026-02-31")).toBe(false)
    expect(Schema.is(DateOnly)("2028-02-29")).toBe(true)
    expect(() =>
      Schema.decodeUnknownSync(Request)({
        tenancyId: "ten_1",
        version: 1,
        idempotencyKey: "test-001",
        command: {
          _tag: "renew",
          months: 12,
          rentPence: "-1",
          feePence: "0",
          startDate: "2027-02-01",
          authority: "signed",
        },
      }),
    ).toThrow()
    expect(fixedEnd("2028-01-31", 1)).toBe("2028-02-29")
    expect(fixedEnd("2027-03-01", 12)).toBe("2028-02-29")
  })
  it("preserves a four-week total of 100001p and the original anchor", () => {
    expect(depositCap(tenant)).toBe(125001n)
    expect(
      finalPeriod({ ...rent, firstRentDueDate: "2027-12-31" }, "2028-01-04").finalRentPence,
    ).toBe(17769n)
    expect(finalPeriod(rent, "2026-01-28").finalRentPence).toBe(100001n)
    expect(finalPeriod(rent, "2026-01-29").finalPeriodStart).toBe("2026-01-29")
    expect(finalPeriod(rent, "2026-01-29").finalRentPence).toBe(3562n)
    const monthly = {
      ...rent,
      firstRentDueDate: "2026-01-31",
      rentFrequencyUnit: "monthly",
      rentFrequencyCount: 1,
    } as const
    expect(periodStart(monthly, "2026-03-30")).toBe("2026-02-28")
    expect(periodStart(monthly, "2026-03-31")).toBe("2026-03-31")
    expect(depositCap({ ...tenant, ...monthly, rentPence: 416667n })).toBe(576923n)
    expect(depositCap({ ...tenant, tenancyType: "company_let" })).toBeNull()
  })
  it("enforces England notice dates, tenancy regime and arrears evidence", () => {
    expect(noticeProblem(tenant, null, notice, "2026-07-01", 0n)).toBeNull()
    for (const expiresOn of ["2026-08-13", "2026-09-08"])
      expect(noticeProblem(tenant, null, { ...notice, expiresOn }, "2026-07-01", 0n)).toBeTruthy()
    expect(
      noticeProblem(tenant, null, { ...notice, kind: "section_21" }, "2026-07-01", 0n),
    ).toBeTruthy()
    const s8: Notice = { ...notice, kind: "section_8", grounds: ["8"], arrearsSchedule: "schedule" }
    const monthly = { ...tenant, rentFrequencyCount: 1, rentFrequencyUnit: "monthly" } as const
    expect(noticeProblem(monthly, null, s8, "2026-07-01", 300003n)).toBeNull()
    expect(
      noticeProblem(monthly, null, { ...s8, excludedBenefitsPence: 1n }, "2026-07-01", 300003n),
    ).toBeTruthy()
    expect(noticeProblem(monthly, null, { ...s8, grounds: ["1A"] }, "2026-07-01", 0n)).toBeTruthy()
  })
  it("never derives the statutory regime from a handover", () => {
    const form = {
      jurisdiction: "england",
      inventory: "signed",
      keySets: ["front"],
      utilities: ["gas"],
      noKeysReason: null,
      noMetersReason: null,
      licenceLimit: null,
      householdLimit: null,
      breakFrom: null,
      breakTo: null,
      noticeDays: null,
      authority: null,
      protection: null,
      prescribedInfo: null,
    }
    for (const jurisdiction of ["", "wales", "scotland", "other"]) {
      for (const handover of [null, Schema.decodeUnknownSync(Handover)(form)]) {
        expect(
          noticeProblem({ ...tenant, jurisdiction }, handover, notice, "2026-07-01", 0n),
        ).toContain("England")
        expect(
          noticeProblem(
            { ...tenant, jurisdiction },
            handover,
            { ...notice, kind: "section_8", grounds: ["14"] },
            "2026-07-01",
            0n,
          ),
        ).toContain("England")
      }
    }
    expect(
      noticeProblem(
        tenant,
        Schema.decodeUnknownSync(Handover)({ ...form, jurisdiction: "scotland" }),
        notice,
        "2026-07-01",
        0n,
      ),
    ).toBeNull()
  })
  it("blocks closure on each penny or pending item independently", () => {
    const cleared = {
      tenantPence: 0n,
      landlordPence: 0n,
      depositPence: 0n,
      suspensePence: 0n,
      unstatedPence: 0n,
      floatPence: 0n,
      draftStatements: 0,
      pendingRecharges: 0,
    }
    expect(zeroBalanceProblem(cleared)).toBeNull()
    for (const [key, value] of Object.entries(cleared))
      expect(
        zeroBalanceProblem({ ...cleared, [key]: typeof value === "number" ? 1 : -1n }),
      ).toContain(key)
  })
})
