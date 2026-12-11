import { describe, expect, it } from "@effect/vitest"

import type { LaunchGateCode, MaterialInfoPartA } from "@proply/contracts/appraisal"
import { Pence } from "@proply/contracts/appraisal"

import { DAY_MS } from "../../units"
import { addMs } from "./dates"
import type { LaunchGateInput } from "./instruction"
import {
  coolingOffEndsAt,
  effectivelyOnMarket,
  evaluateLaunchGates,
  instructionStatusFor,
  materialInfoMissing,
} from "./instruction"

describe("coolingOffEndsAt", () => {
  it("does not apply to contracts signed on premises", () => {
    expect(
      coolingOffEndsAt({
        signedAt: new Date("2026-12-11T15:00:00Z"),
        channel: "on_premises",
        ownerIsConsumer: true,
      }),
    ).toBeNull()
  })

  it("does not apply to company owners acting in business", () => {
    expect(
      coolingOffEndsAt({
        signedAt: new Date("2026-12-11T15:00:00Z"),
        channel: "distance",
        ownerIsConsumer: false,
      }),
    ).toBeNull()
  })

  it("ends at the close of the fourteenth day after a distance signing", () => {
    expect(
      coolingOffEndsAt({
        signedAt: new Date("2026-12-11T15:00:00Z"),
        channel: "distance",
        ownerIsConsumer: true,
      })?.toISOString(),
    ).toBe("2026-12-26T00:00:00.000Z")
  })

  it("uses the London signing date for an off-premises signing late on a BST evening", () => {
    expect(
      coolingOffEndsAt({
        signedAt: new Date("2026-07-01T23:30:00Z"),
        channel: "off_premises",
        ownerIsConsumer: true,
      })?.toISOString(),
    ).toBe("2026-07-16T23:00:00.000Z")
  })

  it("ends at London midnight when the clocks change during the period", () => {
    expect(
      coolingOffEndsAt({
        signedAt: new Date("2026-10-20T10:00:00Z"),
        channel: "distance",
        ownerIsConsumer: true,
      })?.toISOString(),
    ).toBe("2026-11-04T00:00:00.000Z")
  })
})

const pence = (value: number) => Pence.make(value)

const saleInfo: MaterialInfoPartA = {
  priceOrRentPence: pence(450_000_00),
  priceQualifier: "guide_price",
  councilTaxBand: "D",
  tenure: "freehold",
  leaseYearsRemaining: null,
  groundRentPence: null,
  serviceChargePence: null,
  depositPence: null,
  rentFrequency: null,
}

const letInfo: MaterialInfoPartA = {
  priceOrRentPence: pence(1_800_00),
  priceQualifier: null,
  councilTaxBand: "C",
  tenure: null,
  leaseYearsRemaining: null,
  groundRentPence: null,
  serviceChargePence: null,
  depositPence: pence(2_076_00),
  rentFrequency: "monthly",
}

const emptyInfo: MaterialInfoPartA = {
  priceOrRentPence: null,
  priceQualifier: null,
  councilTaxBand: null,
  tenure: null,
  leaseYearsRemaining: null,
  groundRentPence: null,
  serviceChargePence: null,
  depositPence: null,
  rentFrequency: null,
}

describe("materialInfoMissing", () => {
  it("is empty for complete sale and letting details", () => {
    expect(materialInfoMissing("sale", saleInfo)).toEqual([])
    expect(materialInfoMissing("letting", letInfo)).toEqual([])
  })

  it("lists missing sale fields", () => {
    expect(materialInfoMissing("sale", emptyInfo)).toEqual([
      "priceOrRentPence",
      "councilTaxBand",
      "tenure",
    ])
    expect(
      materialInfoMissing("sale", { ...saleInfo, tenure: "unknown", councilTaxBand: " " }),
    ).toEqual(["councilTaxBand", "tenure"])
  })

  it("needs lease details for a leasehold sale", () => {
    expect(materialInfoMissing("sale", { ...saleInfo, tenure: "leasehold" })).toEqual([
      "leaseYearsRemaining",
      "groundRentPence",
      "serviceChargePence",
    ])
  })

  it("lists missing letting fields and ignores tenure", () => {
    expect(materialInfoMissing("letting", emptyInfo)).toEqual([
      "priceOrRentPence",
      "councilTaxBand",
      "depositPence",
      "rentFrequency",
    ])
  })
})

describe("effectivelyOnMarket", () => {
  const base = {
    archivedAt: null,
    onMarket: true,
    marketFrom: null,
    marketTo: null,
    today: "2026-12-11",
  }

  it("is on market with no date limits", () => {
    expect(effectivelyOnMarket(base)).toBe(true)
  })

  it("is off market when archived or switched off", () => {
    expect(effectivelyOnMarket({ ...base, archivedAt: new Date("2026-12-10T10:00:00Z") })).toBe(
      false,
    )
    expect(effectivelyOnMarket({ ...base, onMarket: false })).toBe(false)
  })

  it("respects the market from and to dates", () => {
    expect(effectivelyOnMarket({ ...base, marketFrom: "2026-12-12" })).toBe(false)
    expect(effectivelyOnMarket({ ...base, marketFrom: "2026-12-11" })).toBe(true)
    expect(effectivelyOnMarket({ ...base, marketTo: "2026-12-10" })).toBe(false)
    expect(effectivelyOnMarket({ ...base, marketTo: "2026-12-11" })).toBe(true)
  })
})

const now = new Date("2026-12-11T12:00:00Z")
const daysAgo = (days: number) => addMs(now, -days * DAY_MS)

const saleGates: LaunchGateInput = {
  target: "public",
  kind: "sale",
  now,
  signedAt: daysAgo(40),
  coolingOffEndsAt: daysAgo(25),
  earlyStartWaiverSignedAt: null,
  revokedAt: null,
  archivedAt: null,
  complianceHoldActive: false,
  owners: [{ partyId: "p1", kind: "person" }],
  requiredSubjects: [{ partyId: "p1", subjectRole: "owner" }],
  verifications: [{ partyId: "p1", status: "passed", expiresOn: "2027-11-01" }],
  ownershipVerified: true,
  serviceLevel: null,
  financeSetupCompleted: false,
  materialInfo: saleInfo,
  epc: { band: "D", currentRating: 60, expiresOn: "2030-01-01" },
  epcCommissionedAt: null,
  meesExemptionExpiresOn: null,
  licenceRequired: false,
  licenceHeld: false,
  hasPrimaryPhoto: true,
}

const letGates: LaunchGateInput = {
  ...saleGates,
  kind: "letting",
  serviceLevel: "fully_managed",
  financeSetupCompleted: true,
  materialInfo: letInfo,
}

const codes = (input: LaunchGateInput): ReadonlyArray<LaunchGateCode> =>
  evaluateLaunchGates(input).failed.map((failure) => failure.code)

describe("evaluateLaunchGates", () => {
  it("passes a ready sale and a ready letting", () => {
    expect(evaluateLaunchGates(saleGates)).toEqual({ passed: true, failed: [] })
    expect(evaluateLaunchGates(letGates)).toEqual({ passed: true, failed: [] })
  })

  it("needs a signed contract for discreet and public launch", () => {
    expect(codes({ ...saleGates, signedAt: null, coolingOffEndsAt: null })).toEqual([
      "INSTRUCTION_NOT_SIGNED",
    ])
    expect(
      codes({ ...saleGates, target: "discreet", signedAt: null, coolingOffEndsAt: null }),
    ).toEqual(["INSTRUCTION_NOT_SIGNED"])
  })

  it("treats a revoked instruction as not signed", () => {
    const result = evaluateLaunchGates({ ...saleGates, revokedAt: daysAgo(1) })
    expect(result.failed.map((failure) => failure.code)).toEqual(["INSTRUCTION_NOT_SIGNED"])
    expect(result.failed[0]?.detail).toContain("revoked")
    expect(codes({ ...saleGates, target: "discreet", revokedAt: daysAgo(1) })).toEqual([
      "INSTRUCTION_NOT_SIGNED",
    ])
  })

  it("holds public launch during cooling-off unless the owner waived it", () => {
    const inCoolingOff = {
      ...saleGates,
      signedAt: daysAgo(3),
      coolingOffEndsAt: addMs(now, 11 * DAY_MS),
    }
    expect(codes(inCoolingOff)).toEqual(["COOLING_OFF_HOLD_ACTIVE"])
    expect(codes({ ...inCoolingOff, earlyStartWaiverSignedAt: daysAgo(3) })).toEqual([])
    expect(codes({ ...inCoolingOff, target: "discreet" })).toEqual([])
    expect(codes({ ...inCoolingOff, coolingOffEndsAt: now })).toEqual([])
  })

  it("lists owners without a current pass", () => {
    const result = evaluateLaunchGates({
      ...saleGates,
      owners: [
        { partyId: "p1", kind: "person" },
        { partyId: "p2", kind: "person" },
      ],
      requiredSubjects: [
        { partyId: "p1", subjectRole: "owner" },
        { partyId: "p2", subjectRole: "owner" },
      ],
      verifications: [
        { partyId: "p1", status: "passed", expiresOn: "2027-11-01" },
        { partyId: "p2", status: "pending", expiresOn: null },
      ],
    })
    expect(result.failed.map((failure) => failure.code)).toEqual(["AML_INCOMPLETE_OWNERS"])
    expect(result.failed[0]?.detail).toContain("p2")
    expect(result.failed[0]?.detail).not.toContain("p1")
  })

  it("blocks on an expired owner check, even for a discreet launch", () => {
    const expired = {
      ...saleGates,
      verifications: [{ partyId: "p1", status: "passed" as const, expiresOn: "2026-12-11" }],
    }
    expect(codes(expired)).toEqual(["AML_INCOMPLETE_OWNERS"])
    expect(codes({ ...expired, target: "discreet" })).toEqual(["AML_INCOMPLETE_OWNERS"])
  })

  it("checks attorneys and executors acting for the owner", () => {
    expect(
      codes({
        ...saleGates,
        requiredSubjects: [
          ...saleGates.requiredSubjects,
          { partyId: "attorney", subjectRole: "attorney" },
        ],
      }),
    ).toEqual(["AML_INCOMPLETE_OWNERS"])
  })

  it("needs every person owner checked even if left off the subject list", () => {
    expect(
      codes({ ...saleGates, owners: [...saleGates.owners, { partyId: "p9", kind: "person" }] }),
    ).toEqual(["AML_INCOMPLETE_OWNERS"])
  })

  it("needs directors or beneficial owners for a company owner", () => {
    const company = {
      ...saleGates,
      owners: [{ partyId: "co1", kind: "company" as const }],
      requiredSubjects: [],
      verifications: [],
    }
    expect(codes(company)).toEqual(["UBO_VERIFICATION_REQUIRED"])
    const declared = {
      ...company,
      requiredSubjects: [
        { partyId: "d1", subjectRole: "director" as const },
        { partyId: "u1", subjectRole: "beneficial_owner" as const },
      ],
    }
    const result = evaluateLaunchGates({
      ...declared,
      verifications: [{ partyId: "d1", status: "passed", expiresOn: "2027-06-01" }],
    })
    expect(result.failed.map((failure) => failure.code)).toEqual(["UBO_VERIFICATION_REQUIRED"])
    expect(result.failed[0]?.detail).toContain("u1")
    expect(
      codes({
        ...declared,
        verifications: [
          { partyId: "d1", status: "passed", expiresOn: "2027-06-01" },
          { partyId: "u1", status: "manual_override", expiresOn: null },
        ],
      }),
    ).toEqual([])
  })

  it("needs ownership verified", () => {
    expect(codes({ ...saleGates, ownershipVerified: false })).toEqual(["OWNERSHIP_UNVERIFIED"])
  })

  it("needs finance set up for managed and rent collection lettings only", () => {
    expect(codes({ ...letGates, financeSetupCompleted: false })).toEqual([
      "LETTINGS_FINANCE_SETUP_INCOMPLETE",
    ])
    expect(
      codes({ ...letGates, serviceLevel: "rent_collection", financeSetupCompleted: false }),
    ).toEqual(["LETTINGS_FINANCE_SETUP_INCOMPLETE"])
    expect(codes({ ...letGates, serviceLevel: "let_only", financeSetupCompleted: false })).toEqual(
      [],
    )
  })

  it("returns the missing material information fields", () => {
    const result = evaluateLaunchGates({
      ...saleGates,
      materialInfo: { ...saleInfo, councilTaxBand: null },
    })
    expect(result.failed).toEqual([
      { code: "MATERIAL_INFO_PART_A_INCOMPLETE", detail: "councilTaxBand" },
    ])
  })

  it("lets a sale launch with an EPC commissioned in the last seven days", () => {
    const noEpc = { ...saleGates, epc: null }
    expect(codes({ ...noEpc, epcCommissionedAt: daysAgo(7) })).toEqual([])
    expect(codes({ ...noEpc, epcCommissionedAt: daysAgo(8) })).toEqual(["EPC_MISSING_OR_EXPIRED"])
    expect(codes(noEpc)).toEqual(["EPC_MISSING_OR_EXPIRED"])
    expect(
      codes({ ...saleGates, epc: { band: "D", currentRating: 60, expiresOn: "2026-12-11" } }),
    ).toEqual(["EPC_MISSING_OR_EXPIRED"])
  })

  it("does not give lettings the commissioned EPC grace", () => {
    expect(codes({ ...letGates, epc: null, epcCommissionedAt: daysAgo(1) })).toEqual([
      "EPC_MISSING_OR_EXPIRED",
    ])
  })

  it("lets a band F sale launch but blocks a band F letting", () => {
    const bandF = { band: "F" as const, currentRating: 30, expiresOn: "2030-01-01" }
    expect(codes({ ...saleGates, epc: bandF })).toEqual([])
    expect(codes({ ...letGates, epc: bandF })).toEqual(["MEES_BELOW_MINIMUM_BAND_E"])
  })

  it("accepts an active MEES exemption and rejects an expired one", () => {
    const bandG = {
      ...letGates,
      epc: { band: "G" as const, currentRating: 15, expiresOn: "2030-01-01" },
    }
    expect(codes({ ...bandG, meesExemptionExpiresOn: "2027-06-01" })).toEqual([])
    expect(codes({ ...bandG, meesExemptionExpiresOn: "2026-12-11" })).toEqual([
      "MEES_BELOW_MINIMUM_BAND_E",
    ])
  })

  it("uses the rating as well as the band for MEES", () => {
    expect(
      codes({ ...letGates, epc: { band: "E", currentRating: 38, expiresOn: "2030-01-01" } }),
    ).toEqual(["MEES_BELOW_MINIMUM_BAND_E"])
    expect(
      codes({ ...letGates, epc: { band: "E", currentRating: 39, expiresOn: "2030-01-01" } }),
    ).toEqual([])
  })

  it("needs a licence for a licensable letting only", () => {
    expect(codes({ ...letGates, licenceRequired: true })).toEqual(["LICENCE_REQUIRED_MISSING"])
    expect(codes({ ...letGates, licenceRequired: true, licenceHeld: true })).toEqual([])
    expect(codes({ ...saleGates, licenceRequired: true })).toEqual([])
  })

  it("blocks discreet and public launches while a property is held for a decant", () => {
    expect(codes({ ...letGates, decantHold: true })).toEqual(["DECANT_HOLD"])
    expect(codes({ ...saleGates, target: "discreet", decantHold: true })).toEqual(["DECANT_HOLD"])
  })

  it("blocks archived properties and active compliance holds for any launch", () => {
    expect(codes({ ...saleGates, archivedAt: daysAgo(1) })).toEqual(["PROPERTY_ARCHIVED"])
    expect(codes({ ...saleGates, target: "discreet", archivedAt: daysAgo(1) })).toEqual([
      "PROPERTY_ARCHIVED",
    ])
    expect(codes({ ...saleGates, complianceHoldActive: true })).toEqual(["COMPLIANCE_HOLD_ACTIVE"])
    expect(codes({ ...saleGates, target: "discreet", complianceHoldActive: true })).toEqual([
      "COMPLIANCE_HOLD_ACTIVE",
    ])
  })

  it("needs a primary photo for public launch only", () => {
    expect(codes({ ...saleGates, hasPrimaryPhoto: false })).toEqual(["PRIMARY_PHOTO_MISSING"])
    expect(codes({ ...saleGates, target: "discreet", hasPrimaryPhoto: false })).toEqual([])
  })

  it("reports every failed gate at once in a fixed order", () => {
    const everything: LaunchGateInput = {
      ...letGates,
      signedAt: daysAgo(2),
      coolingOffEndsAt: addMs(now, 12 * DAY_MS),
      owners: [
        { partyId: "p1", kind: "person" },
        { partyId: "co1", kind: "company" },
      ],
      verifications: [],
      ownershipVerified: false,
      financeSetupCompleted: false,
      materialInfo: emptyInfo,
      epc: { band: "F", currentRating: 30, expiresOn: "2026-01-01" },
      licenceRequired: true,
      archivedAt: daysAgo(1),
      complianceHoldActive: true,
      hasPrimaryPhoto: false,
    }
    const expected: ReadonlyArray<LaunchGateCode> = [
      "COOLING_OFF_HOLD_ACTIVE",
      "AML_INCOMPLETE_OWNERS",
      "UBO_VERIFICATION_REQUIRED",
      "OWNERSHIP_UNVERIFIED",
      "LETTINGS_FINANCE_SETUP_INCOMPLETE",
      "MATERIAL_INFO_PART_A_INCOMPLETE",
      "EPC_MISSING_OR_EXPIRED",
      "MEES_BELOW_MINIMUM_BAND_E",
      "LICENCE_REQUIRED_MISSING",
      "PROPERTY_ARCHIVED",
      "COMPLIANCE_HOLD_ACTIVE",
      "PRIMARY_PHOTO_MISSING",
    ]
    expect(codes(everything)).toEqual(expected)
    expect(codes({ ...everything, target: "discreet" })).toEqual([
      "AML_INCOMPLETE_OWNERS",
      "UBO_VERIFICATION_REQUIRED",
      "OWNERSHIP_UNVERIFIED",
      "LETTINGS_FINANCE_SETUP_INCOMPLETE",
      "PROPERTY_ARCHIVED",
      "COMPLIANCE_HOLD_ACTIVE",
    ])
  })
})

describe("instructionStatusFor", () => {
  const base = {
    revokedAt: null,
    completed: false,
    withdrawn: false,
    signedAt: null,
    contractSent: false,
    ownerComplianceClearedAt: null,
    listingLaunched: false,
  }

  it("moves through the lifecycle", () => {
    expect(instructionStatusFor(base)).toBe("draft")
    expect(instructionStatusFor({ ...base, contractSent: true })).toBe("contract_sent")
    const signed = { ...base, contractSent: true, signedAt: daysAgo(5) }
    expect(instructionStatusFor(signed)).toBe("owner_checks")
    const cleared = { ...signed, ownerComplianceClearedAt: daysAgo(2) }
    expect(instructionStatusFor(cleared)).toBe("pre_marketing")
    expect(instructionStatusFor({ ...cleared, listingLaunched: true })).toBe("active")
    expect(instructionStatusFor({ ...cleared, listingLaunched: true, withdrawn: true })).toBe(
      "withdrawn",
    )
    expect(instructionStatusFor({ ...cleared, listingLaunched: true, completed: true })).toBe(
      "completed",
    )
  })

  it("puts revocation above everything", () => {
    expect(
      instructionStatusFor({
        ...base,
        signedAt: daysAgo(5),
        completed: true,
        revokedAt: daysAgo(1),
      }),
    ).toBe("revoked")
  })
})
