import { describe, expect, it } from "@effect/vitest"

import type {
  ComparableEvidence,
  LegKind,
  LettingsLeg,
  LettingsReadiness,
  LettingsTerms,
  Pence,
  RentFrequency,
  SalesLeg,
  SalesTerms,
} from "@proply/contracts/appraisal"
import {
  ComparableId,
  IsoDate,
  IsoDateTime,
  Pence as PenceSchema,
  Postcode,
  ValuationLegId,
} from "@proply/contracts/appraisal"

import { DAY_MS, HOUR_MS } from "../../units"
import { addMs } from "./dates"
import { emptyLettingsReadiness } from "./pack"
import {
  approvalRequired,
  beforeYouCanLet,
  followUpDueDates,
  isHotViewing,
  missingForPublish,
  proposalRiskCodes,
  sellVsLet,
  staleValuation,
  unopenedAlertDue,
} from "./proposal"

const pence = (value: number): Pence => PenceSchema.make(value)
const VAT_BPS = 2_000

const salesTerms = (overrides: Partial<SalesTerms> = {}): SalesTerms => ({
  lowAmountPence: null,
  highAmountPence: null,
  recommendedAmountPence: pence(300_000_00),
  ownerExpectationPence: null,
  priceQualifier: "guide_price",
  agencyType: "sole",
  feeType: "percentage",
  feeValue: 1.5,
  vatType: "exc_vat",
  upfrontFeePence: null,
  contractLengthWeeks: 12,
  noticePeriodDays: 14,
  soleSellingRights: false,
  ...overrides,
})

const lettingsTerms = (overrides: Partial<LettingsTerms> = {}): LettingsTerms => ({
  lowRentPence: null,
  highRentPence: null,
  recommendedRentPence: pence(1_500_00),
  ownerExpectationPence: null,
  rentFrequency: "monthly",
  recommendedFurnishing: null,
  proposedServiceLevel: "fully_managed",
  managementFeeType: "percentage",
  managementFeeValue: 12,
  setupFeePence: null,
  renewalFeePence: null,
  inventoryFeePence: null,
  vatType: "exc_vat",
  ...overrides,
})

const legBase = {
  valuerUserId: null,
  legStatus: "completed" as const,
  introMessage: null,
  noComparablesReason: null,
  deferredUntil: null,
  deferralReason: null,
  cancellationReason: null,
  lostDetail: null,
  competitorListing: null,
  convertedInstructionId: null,
  updatedAt: IsoDateTime.make("2026-12-11T09:00:00.000Z"),
}

const salesLeg = (
  terms: SalesTerms = salesTerms(),
  noComparablesReason: string | null = null,
): SalesLeg => ({
  ...legBase,
  id: ValuationLegId.make("leg_sales"),
  kind: "sales",
  noComparablesReason,
  terms,
})

const lettingsLeg = (
  terms: LettingsTerms = lettingsTerms(),
  noComparablesReason: string | null = null,
): LettingsLeg => ({
  ...legBase,
  id: ValuationLegId.make("leg_lettings"),
  kind: "lettings",
  noComparablesReason,
  terms,
  estimatedAnnualRentPence: null,
  estimatedGrossYieldBps: null,
})

let comparableCounter = 0
const comparable = (
  legKind: LegKind,
  amountPence: number,
  adjustmentPence = 0,
  rentFrequency: RentFrequency | null = null,
): ComparableEvidence => {
  comparableCounter += 1
  return {
    id: ComparableId.make(`cmp_${comparableCounter}`),
    legKind,
    marketTransactionId: null,
    kind: legKind === "sales" ? "sold" : "let",
    source: "manual",
    providerName: null,
    address: `${comparableCounter} Example Road`,
    postcode: Postcode.make("SW1A 1AA"),
    propertyType: null,
    bedrooms: null,
    floorAreaSqFt: null,
    amountPence: pence(amountPence),
    rentFrequency,
    transactedOn: IsoDate.make("2026-06-01"),
    distanceMetres: null,
    adjustmentPence,
    adjustmentReason: null,
    attribution: null,
  }
}

describe("missingForPublish", () => {
  it("is empty for a complete sales leg with enough comparables", () => {
    expect(missingForPublish(salesLeg(), 3)).toEqual([])
  })

  it("lists every missing sales field", () => {
    const leg = salesLeg(
      salesTerms({ recommendedAmountPence: null, agencyType: null, feeType: null, feeValue: null }),
    )
    expect(missingForPublish(leg, 3)).toEqual([
      "terms.recommendedAmountPence",
      "terms.agencyType",
      "terms.feeType",
      "terms.feeValue",
    ])
  })

  it("needs comparables or a recorded reason", () => {
    expect(missingForPublish(salesLeg(), 2)).toEqual(["comparables"])
    expect(missingForPublish(salesLeg(salesTerms(), "   "), 2)).toEqual(["comparables"])
    expect(missingForPublish(salesLeg(salesTerms(), "Unique rural property"), 0)).toEqual([])
  })

  it("needs a management fee for managed lettings", () => {
    const leg = lettingsLeg(lettingsTerms({ managementFeeType: null, managementFeeValue: null }))
    expect(missingForPublish(leg, 3)).toEqual([
      "terms.managementFeeType",
      "terms.managementFeeValue",
    ])
  })

  it("accepts a set-up fee for let only", () => {
    const letOnly = lettingsTerms({
      proposedServiceLevel: "let_only",
      managementFeeType: null,
      managementFeeValue: null,
    })
    expect(missingForPublish(lettingsLeg({ ...letOnly, setupFeePence: pence(600_00) }), 3)).toEqual(
      [],
    )
    expect(missingForPublish(lettingsLeg(letOnly), 3)).toEqual(["terms.setupFeePence"])
  })

  it("needs a rent and service level", () => {
    const leg = lettingsLeg(
      lettingsTerms({ recommendedRentPence: null, proposedServiceLevel: null }),
    )
    expect(missingForPublish(leg, 3)).toEqual([
      "terms.recommendedRentPence",
      "terms.proposedServiceLevel",
    ])
  })
})

describe("proposalRiskCodes", () => {
  const noMinimums = {
    minimumSalesFeePercent: null,
    minimumLettingsFeePercent: null,
    vatRateBps: VAT_BPS,
  }
  const evidence = [
    comparable("sales", 260_000_00),
    comparable("sales", 280_000_00),
    comparable("sales", 260_000_00, 12_000_00),
  ]

  it("flags a figure more than ten percent above the adjusted range", () => {
    const leg = salesLeg(salesTerms({ recommendedAmountPence: pence(308_000_01) }))
    expect(proposalRiskCodes({ leg, comparables: evidence, ...noMinimums })).toEqual([
      "OVERVALUE_VS_EVIDENCE",
    ])
  })

  it("accepts a figure exactly ten percent above the range", () => {
    const leg = salesLeg(salesTerms({ recommendedAmountPence: pence(308_000_00) }))
    expect(proposalRiskCodes({ leg, comparables: evidence, ...noMinimums })).toEqual([])
  })

  it("flags thin evidence", () => {
    const leg = salesLeg(salesTerms(), "Few sales nearby")
    expect(proposalRiskCodes({ leg, comparables: evidence.slice(0, 2), ...noMinimums })).toEqual([
      "THIN_EVIDENCE",
    ])
    expect(proposalRiskCodes({ leg, comparables: [], ...noMinimums })).toEqual(["THIN_EVIDENCE"])
  })

  it("ignores comparables from the other leg", () => {
    const leg = salesLeg()
    const mixed = [...evidence.slice(0, 2), comparable("lettings", 1_500_00)]
    expect(proposalRiskCodes({ leg, comparables: mixed, ...noMinimums })).toEqual(["THIN_EVIDENCE"])
  })

  it("flags a sales fee below the branch minimum", () => {
    const minimum = {
      minimumSalesFeePercent: 1,
      minimumLettingsFeePercent: null,
      vatRateBps: VAT_BPS,
    }
    expect(
      proposalRiskCodes({
        leg: salesLeg(salesTerms({ feeValue: 0.9 })),
        comparables: evidence,
        ...minimum,
      }),
    ).toEqual(["FEE_BELOW_BRANCH_MINIMUM"])
    expect(
      proposalRiskCodes({
        leg: salesLeg(salesTerms({ feeValue: 1 })),
        comparables: evidence,
        ...minimum,
      }),
    ).toEqual([])
  })

  it("compares a fixed sales fee as a share of the price", () => {
    const minimum = {
      minimumSalesFeePercent: 1,
      minimumLettingsFeePercent: null,
      vatRateBps: VAT_BPS,
    }
    const leg = salesLeg(salesTerms({ feeType: "fixed", feeValue: 2_500_00 }))
    expect(proposalRiskCodes({ leg, comparables: evidence, ...minimum })).toEqual([
      "FEE_BELOW_BRANCH_MINIMUM",
    ])
  })

  it("removes VAT from a fee quoted including VAT before comparing", () => {
    const minimum = {
      minimumSalesFeePercent: 1.2,
      minimumLettingsFeePercent: 10,
      vatRateBps: VAT_BPS,
    }
    const salesIncVat = salesLeg(salesTerms({ feeValue: 1.38, vatType: "inc_vat" }))
    expect(proposalRiskCodes({ leg: salesIncVat, comparables: evidence, ...minimum })).toEqual([
      "FEE_BELOW_BRANCH_MINIMUM",
    ])
    const salesAboveMinimum = salesLeg(salesTerms({ feeValue: 1.5, vatType: "inc_vat" }))
    expect(
      proposalRiskCodes({ leg: salesAboveMinimum, comparables: evidence, ...minimum }),
    ).toEqual([])
    const salesExVat = salesLeg(salesTerms({ feeValue: 1.38, vatType: "exc_vat" }))
    expect(proposalRiskCodes({ leg: salesExVat, comparables: evidence, ...minimum })).toEqual([])
    const lets = [
      comparable("lettings", 1_500_00),
      comparable("lettings", 1_450_00),
      comparable("lettings", 1_550_00),
    ]
    const lettingsIncVat = lettingsLeg(
      lettingsTerms({ managementFeeValue: 11, vatType: "inc_vat" }),
    )
    expect(proposalRiskCodes({ leg: lettingsIncVat, comparables: lets, ...minimum })).toEqual([
      "FEE_BELOW_BRANCH_MINIMUM",
    ])
    const lettingsFixedIncVat = lettingsLeg(
      lettingsTerms({ managementFeeType: "fixed", managementFeeValue: 190_00, vatType: "inc_vat" }),
    )
    expect(proposalRiskCodes({ leg: lettingsFixedIncVat, comparables: lets, ...minimum })).toEqual(
      [],
    )
  })

  it("flags a lettings management fee below the branch minimum", () => {
    const minimum = {
      minimumSalesFeePercent: null,
      minimumLettingsFeePercent: 10,
      vatRateBps: VAT_BPS,
    }
    const lets = [
      comparable("lettings", 1_500_00),
      comparable("lettings", 1_450_00),
      comparable("lettings", 1_550_00),
    ]
    expect(
      proposalRiskCodes({
        leg: lettingsLeg(lettingsTerms({ managementFeeValue: 8 })),
        comparables: lets,
        ...minimum,
      }),
    ).toEqual(["FEE_BELOW_BRANCH_MINIMUM"])
    const fixed = lettingsLeg(
      lettingsTerms({ managementFeeType: "fixed", managementFeeValue: 100_00 }),
    )
    expect(proposalRiskCodes({ leg: fixed, comparables: lets, ...minimum })).toEqual([
      "FEE_BELOW_BRANCH_MINIMUM",
    ])
  })

  it("compares rents on an annual basis across frequencies", () => {
    const lets = [
      comparable("lettings", 300_00, 0, "weekly"),
      comparable("lettings", 1_300_00, 0, "monthly"),
      comparable("lettings", 1_200_00, 0, "four_weekly"),
    ]
    const leg = lettingsLeg(lettingsTerms({ recommendedRentPence: pence(1_500_00) }))
    expect(proposalRiskCodes({ leg, comparables: lets, ...noMinimums })).toEqual([
      "OVERVALUE_VS_EVIDENCE",
    ])
    const fair = lettingsLeg(lettingsTerms({ recommendedRentPence: pence(1_400_00) }))
    expect(proposalRiskCodes({ leg: fair, comparables: lets, ...noMinimums })).toEqual([])
  })

  it("reports every code in a fixed order", () => {
    const leg = salesLeg(
      salesTerms({ recommendedAmountPence: pence(400_000_00), feeValue: 0.5 }),
      "Few sales",
    )
    expect(
      proposalRiskCodes({
        leg,
        comparables: evidence.slice(0, 2),
        minimumSalesFeePercent: 1,
        minimumLettingsFeePercent: null,
        vatRateBps: VAT_BPS,
      }),
    ).toEqual(["OVERVALUE_VS_EVIDENCE", "THIN_EVIDENCE", "FEE_BELOW_BRANCH_MINIMUM"])
  })
})

describe("approvalRequired", () => {
  it("follows the branch rule", () => {
    expect(approvalRequired("off", ["OVERVALUE_VS_EVIDENCE"])).toBe(false)
    expect(approvalRequired("always", [])).toBe(true)
    expect(approvalRequired("on_risk", [])).toBe(false)
    expect(approvalRequired("on_risk", ["THIN_EVIDENCE"])).toBe(true)
  })
})

describe("sellVsLet", () => {
  it("nets fees including VAT from the sale price and the annual rent", () => {
    expect(sellVsLet(salesTerms(), lettingsTerms(), VAT_BPS)).toEqual({
      netSaleProceedsPence: 294_600_00,
      annualRentPence: 18_000_00,
      annualNetRentPence: 15_408_00,
      grossYieldBps: 600,
      netYieldBps: 514,
    })
  })

  it("does not add VAT to fees already quoted including VAT", () => {
    const result = sellVsLet(
      salesTerms({ feeValue: 1.8, vatType: "inc_vat" }),
      lettingsTerms({ managementFeeValue: 14.4, vatType: "inc_vat" }),
      VAT_BPS,
    )
    expect(result?.netSaleProceedsPence).toBe(294_600_00)
    expect(result?.annualNetRentPence).toBe(15_408_00)
  })

  it("treats a fixed sales fee as a total and a fixed management fee as per rent period", () => {
    const result = sellVsLet(
      salesTerms({ feeType: "fixed", feeValue: 3_000_00 }),
      lettingsTerms({ managementFeeType: "fixed", managementFeeValue: 100_00 }),
      VAT_BPS,
    )
    expect(result?.netSaleProceedsPence).toBe(296_400_00)
    expect(result?.annualNetRentPence).toBe(16_560_00)
  })

  it("annualises weekly rent", () => {
    const result = sellVsLet(
      salesTerms(),
      lettingsTerms({ recommendedRentPence: pence(350_00), rentFrequency: "weekly" }),
      VAT_BPS,
    )
    expect(result?.annualRentPence).toBe(18_200_00)
  })

  it("assumes no fee when none is proposed", () => {
    const result = sellVsLet(
      salesTerms({ feeType: null, feeValue: null }),
      lettingsTerms({ managementFeeType: null, managementFeeValue: null }),
      VAT_BPS,
    )
    expect(result?.netSaleProceedsPence).toBe(300_000_00)
    expect(result?.annualNetRentPence).toBe(18_000_00)
    expect(result?.netYieldBps).toBe(600)
  })

  it("is null without both recommended figures", () => {
    expect(
      sellVsLet(salesTerms({ recommendedAmountPence: null }), lettingsTerms(), VAT_BPS),
    ).toBeNull()
    expect(
      sellVsLet(salesTerms(), lettingsTerms({ recommendedRentPence: null }), VAT_BPS),
    ).toBeNull()
    expect(
      sellVsLet(salesTerms({ recommendedAmountPence: pence(0) }), lettingsTerms(), VAT_BPS),
    ).toBeNull()
  })
})

const ready = (): LettingsReadiness => ({
  ...emptyLettingsReadiness(),
  gasSupply: { value: true, provenance: "valuer_confirmed" },
  gasSafety: {
    value: { status: "valid", expiresOn: IsoDate.make("2027-05-01") },
    provenance: "valuer_confirmed",
  },
  eicr: {
    value: { status: "valid", expiresOn: IsoDate.make("2030-01-01") },
    provenance: "valuer_confirmed",
  },
  epc: {
    value: { band: "C", expiresOn: IsoDate.make("2030-01-01") },
    provenance: "valuer_confirmed",
  },
  smokeCoAlarms: { value: "valid", provenance: "valuer_confirmed" },
  licensing: {
    value: { requirement: "not_required", status: "not_needed" },
    provenance: "valuer_confirmed",
  },
  mortgageConsentToLet: { value: "not_needed", provenance: "owner_stated" },
  leaseSublet: { value: "not_needed", provenance: "owner_stated" },
})

const itemsOf = (list: ReadonlyArray<{ readonly item: string }>) => list.map((entry) => entry.item)

describe("beforeYouCanLet", () => {
  const today = "2026-12-11"

  it("is empty when everything is in place", () => {
    expect(beforeYouCanLet(ready(), today)).toEqual([])
  })

  it("lists the core certificates when nothing is known", () => {
    expect(itemsOf(beforeYouCanLet(null, today))).toEqual([
      "Gas safety certificate",
      "Electrical safety report (EICR)",
      "Energy performance certificate (EPC)",
      "Smoke and carbon monoxide alarms",
    ])
  })

  it("skips gas safety when there is no gas supply", () => {
    const readiness: LettingsReadiness = {
      ...ready(),
      gasSupply: { value: false, provenance: "owner_stated" },
      gasSafety: { value: { status: "missing", expiresOn: null }, provenance: "owner_stated" },
    }
    expect(beforeYouCanLet(readiness, today)).toEqual([])
  })

  it("treats a certificate expiring today as expired", () => {
    const readiness: LettingsReadiness = {
      ...ready(),
      gasSafety: {
        value: { status: "valid", expiresOn: IsoDate.make(today) },
        provenance: "valuer_confirmed",
      },
    }
    expect(itemsOf(beforeYouCanLet(readiness, today))).toEqual(["Gas safety certificate"])
  })

  it("warns about an EPC below band E", () => {
    const readiness: LettingsReadiness = {
      ...ready(),
      epc: {
        value: { band: "F", expiresOn: IsoDate.make("2030-01-01") },
        provenance: "valuer_confirmed",
      },
    }
    expect(itemsOf(beforeYouCanLet(readiness, today))).toEqual(["EPC rating below E"])
  })

  it("asks for a new EPC when it is missing or expired", () => {
    const missing: LettingsReadiness = {
      ...ready(),
      epc: { value: { band: null, expiresOn: null }, provenance: "owner_stated" },
    }
    expect(itemsOf(beforeYouCanLet(missing, today))).toEqual([
      "Energy performance certificate (EPC)",
    ])
    const expired: LettingsReadiness = {
      ...ready(),
      epc: {
        value: { band: "E", expiresOn: IsoDate.make("2026-01-01") },
        provenance: "valuer_confirmed",
      },
    }
    expect(itemsOf(beforeYouCanLet(expired, today))).toEqual([
      "Energy performance certificate (EPC)",
    ])
  })

  it("lists licences and consents that are needed", () => {
    const readiness: LettingsReadiness = {
      ...ready(),
      licensing: {
        value: { requirement: "selective", status: "needed" },
        provenance: "valuer_confirmed",
      },
      mortgageConsentToLet: { value: "needed", provenance: "owner_stated" },
      leaseSublet: { value: "needed", provenance: "owner_stated" },
    }
    expect(itemsOf(beforeYouCanLet(readiness, today))).toEqual([
      "Property licence",
      "Consent to let from your mortgage lender",
      "Permission to sublet from your freeholder",
    ])
  })

  it("accepts an obtained licence and flags a needed one of unknown type", () => {
    const obtained: LettingsReadiness = {
      ...ready(),
      licensing: {
        value: { requirement: "mandatory_hmo", status: "obtained" },
        provenance: "valuer_confirmed",
      },
    }
    expect(beforeYouCanLet(obtained, today)).toEqual([])
    const unknownType: LettingsReadiness = {
      ...ready(),
      licensing: {
        value: { requirement: "unknown", status: "needed" },
        provenance: "owner_stated",
      },
    }
    expect(itemsOf(beforeYouCanLet(unknownType, today))).toEqual(["Property licence"])
  })

  it("says what to do for each item", () => {
    for (const entry of beforeYouCanLet(null, today)) expect(entry.action.length).toBeGreaterThan(0)
  })
})

const publishedAt = new Date("2026-12-11T10:00:00Z")

describe("followUpDueDates", () => {
  it("follows the fixed days, then monthly until the valuation goes stale", () => {
    expect(followUpDueDates(publishedAt).map((date) => date.toISOString())).toEqual([
      "2026-12-12T10:00:00.000Z",
      "2026-12-14T10:00:00.000Z",
      "2026-12-18T10:00:00.000Z",
      "2026-12-25T10:00:00.000Z",
      "2027-01-24T10:00:00.000Z",
    ])
  })
})

describe("isHotViewing", () => {
  const now = new Date("2026-12-12T10:00:00Z")

  it("is hot with three views inside 24 hours", () => {
    expect(isHotViewing([addMs(now, -24 * HOUR_MS), addMs(now, -HOUR_MS), now], now)).toBe(true)
  })

  it("is not hot with fewer views or views outside the window", () => {
    expect(isHotViewing([addMs(now, -HOUR_MS), now], now)).toBe(false)
    expect(isHotViewing([addMs(now, -25 * HOUR_MS), addMs(now, -HOUR_MS), now], now)).toBe(false)
  })
})

describe("unopenedAlertDue", () => {
  it("is due 48 hours after publishing when still unopened", () => {
    expect(unopenedAlertDue(publishedAt, null, addMs(publishedAt, 47 * HOUR_MS))).toBe(false)
    expect(unopenedAlertDue(publishedAt, null, addMs(publishedAt, 48 * HOUR_MS))).toBe(true)
  })

  it("is not due once opened", () => {
    expect(
      unopenedAlertDue(publishedAt, addMs(publishedAt, HOUR_MS), addMs(publishedAt, 72 * HOUR_MS)),
    ).toBe(false)
  })
})

describe("staleValuation", () => {
  it("is stale after sixty days", () => {
    expect(staleValuation(publishedAt, addMs(publishedAt, 59 * DAY_MS))).toBe(false)
    expect(staleValuation(publishedAt, addMs(publishedAt, 60 * DAY_MS))).toBe(true)
  })
})
