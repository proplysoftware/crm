import type {
  ApprovalRule,
  CertificateStatus,
  ComparableEvidence,
  FeeType,
  LettingsLeg,
  LettingsReadiness,
  LettingsTerms,
  ProposalRiskCode,
  SalesLeg,
  SalesTerms,
  SellVsLet,
  VatType,
} from "@proply/contracts/appraisal"
import { BasisPoints, Pence } from "@proply/contracts/appraisal"

import { COMPARABLES, MONEY, PROPOSAL } from "../config"
import { DAY_MS } from "../../units"
import { adjustedRange } from "./comparables"
import { addMs, msBetween } from "./dates"
import { annualRentPence, grossYieldBps } from "./outcome"
import { emptyLettingsReadiness } from "./pack"

const hasText = (value: string | null): boolean => value !== null && value.trim().length > 0

export const missingForPublish = (
  leg: SalesLeg | LettingsLeg,
  comparableCount: number,
): ReadonlyArray<string> => {
  const missing: Array<string> = []
  const require = (present: boolean, path: string) => {
    if (!present) missing.push(path)
  }

  if (leg.kind === "sales") {
    require(leg.terms.recommendedAmountPence !== null, "terms.recommendedAmountPence")
    require(leg.terms.agencyType !== null, "terms.agencyType")
    require(leg.terms.feeType !== null, "terms.feeType")
    require(leg.terms.feeValue !== null, "terms.feeValue")
  } else {
    const terms = leg.terms
    require(terms.recommendedRentPence !== null, "terms.recommendedRentPence")
    require(terms.proposedServiceLevel !== null, "terms.proposedServiceLevel")
    const hasManagementFee = terms.managementFeeType !== null && terms.managementFeeValue !== null
    if (terms.proposedServiceLevel === "let_only") {
      require(hasManagementFee || terms.setupFeePence !== null, "terms.setupFeePence")
    } else {
      require(terms.managementFeeType !== null, "terms.managementFeeType")
      require(terms.managementFeeValue !== null, "terms.managementFeeValue")
    }
  }

  require(comparableCount >= COMPARABLES.minPerLeg ||
    hasText(leg.noComparablesReason), "comparables")
  return missing
}

const percentOf = (part: number, whole: number) => (part * MONEY.percentPerWhole) / whole

const salesFeePercent = (terms: SalesTerms): number | null => {
  if (terms.feeType === null || terms.feeValue === null) return null
  if (terms.feeType === "percentage") return terms.feeValue
  const price = terms.recommendedAmountPence
  return price === null || price <= 0 ? null : percentOf(terms.feeValue, price)
}

const managementFeePercent = (terms: LettingsTerms): number | null => {
  if (terms.managementFeeType === null || terms.managementFeeValue === null) return null
  if (terms.managementFeeType === "percentage") return terms.managementFeeValue
  const rent = terms.recommendedRentPence
  return rent === null || rent <= 0 ? null : percentOf(terms.managementFeeValue, rent)
}

const comparableFigures = (
  leg: SalesLeg | LettingsLeg,
  comparables: ReadonlyArray<ComparableEvidence>,
) => {
  if (leg.kind === "sales") {
    return {
      recommended: leg.terms.recommendedAmountPence,
      evidence: comparables.map((comparable) => ({
        amountPence: comparable.amountPence,
        adjustmentPence: comparable.adjustmentPence,
      })),
    }
  }
  const frequency = leg.terms.rentFrequency
  const rent = leg.terms.recommendedRentPence
  return {
    recommended: rent === null ? null : annualRentPence(rent, frequency),
    evidence: comparables.map((comparable) => ({
      amountPence: annualRentPence(comparable.amountPence, comparable.rentFrequency ?? frequency),
      adjustmentPence: annualRentPence(
        comparable.adjustmentPence,
        comparable.rentFrequency ?? frequency,
      ),
    })),
  }
}

const withoutVat = (percent: number, vatType: VatType, vatRateBps: number) =>
  vatType === "inc_vat"
    ? (percent * MONEY.basisPointsPerWhole) / (MONEY.basisPointsPerWhole + vatRateBps)
    : percent

export const proposalRiskCodes = (input: {
  readonly leg: SalesLeg | LettingsLeg
  readonly comparables: ReadonlyArray<ComparableEvidence>
  readonly minimumSalesFeePercent: number | null
  readonly minimumLettingsFeePercent: number | null
  readonly vatRateBps: number
}): ReadonlyArray<ProposalRiskCode> => {
  const { leg } = input
  const comparables = input.comparables.filter((comparable) => comparable.legKind === leg.kind)
  const codes: Array<ProposalRiskCode> = []

  const { recommended, evidence } = comparableFigures(leg, comparables)
  const range = adjustedRange(evidence)
  if (
    recommended !== null &&
    range !== null &&
    recommended * MONEY.percentPerWhole >
      range.highPence * (MONEY.percentPerWhole + PROPOSAL.overvalueReviewPercent)
  ) {
    codes.push("OVERVALUE_VS_EVIDENCE")
  }

  if (comparables.length < COMPARABLES.minPerLeg) codes.push("THIN_EVIDENCE")

  const quotedPercent =
    leg.kind === "sales" ? salesFeePercent(leg.terms) : managementFeePercent(leg.terms)
  const feePercent =
    quotedPercent === null ? null : withoutVat(quotedPercent, leg.terms.vatType, input.vatRateBps)
  const minimum =
    leg.kind === "sales" ? input.minimumSalesFeePercent : input.minimumLettingsFeePercent
  if (feePercent !== null && minimum !== null && feePercent < minimum)
    codes.push("FEE_BELOW_BRANCH_MINIMUM")

  return codes
}

export const approvalRequired = (
  rule: ApprovalRule,
  riskCodes: ReadonlyArray<ProposalRiskCode>,
): boolean => {
  if (rule === "off") return false
  if (rule === "always") return true
  return riskCodes.length > 0
}

const withVat = (amount: number, vatType: VatType, vatRateBps: number) =>
  vatType === "inc_vat"
    ? amount
    : (amount * (MONEY.basisPointsPerWhole + vatRateBps)) / MONEY.basisPointsPerWhole

const feeAmount = (
  feeType: FeeType | null,
  feeValue: number | null,
  base: number,
  fixedAmount: (value: number) => number,
): number => {
  if (feeType === null || feeValue === null) return 0
  return feeType === "percentage"
    ? (base * feeValue) / MONEY.percentPerWhole
    : fixedAmount(feeValue)
}

export const sellVsLet = (
  sales: SalesTerms,
  lettings: LettingsTerms,
  vatRateBps: number,
): SellVsLet | null => {
  const price = sales.recommendedAmountPence
  const rent = lettings.recommendedRentPence
  if (price === null || rent === null || price <= 0) return null

  const annualRent = annualRentPence(rent, lettings.rentFrequency)
  const saleFee = withVat(
    feeAmount(sales.feeType, sales.feeValue, price, (value) => value),
    sales.vatType,
    vatRateBps,
  )
  const managementFee = withVat(
    feeAmount(lettings.managementFeeType, lettings.managementFeeValue, annualRent, (value) =>
      annualRentPence(value, lettings.rentFrequency),
    ),
    lettings.vatType,
    vatRateBps,
  )

  const annualNetRent = Math.max(0, Math.round(annualRent - managementFee))
  return {
    netSaleProceedsPence: Pence.make(Math.max(0, Math.round(price - saleFee))),
    annualRentPence: Pence.make(annualRent),
    annualNetRentPence: Pence.make(annualNetRent),
    grossYieldBps: BasisPoints.make(grossYieldBps(price, annualRent) ?? 0),
    netYieldBps: BasisPoints.make(grossYieldBps(price, annualNetRent) ?? 0),
  }
}

interface Certificate {
  readonly status: CertificateStatus
  readonly expiresOn: string | null
}

const certificateInPlace = (certificate: Certificate | null, today: string): boolean => {
  if (certificate === null) return false
  if (certificate.status === "not_applicable") return true
  return (
    certificate.status === "valid" &&
    (certificate.expiresOn === null || certificate.expiresOn > today)
  )
}

const LICENSABLE = new Set(["mandatory_hmo", "additional", "selective"])
const BELOW_MEES_BANDS = new Set(["F", "G"])

export const beforeYouCanLet = (
  readiness: LettingsReadiness | null,
  today: string,
): ReadonlyArray<{ readonly item: string; readonly action: string }> => {
  const facts = readiness ?? emptyLettingsReadiness()
  const items: Array<{ readonly item: string; readonly action: string }> = []

  if (facts.gasSupply.value !== false && !certificateInPlace(facts.gasSafety.value, today)) {
    items.push({
      item: "Gas safety certificate",
      action: "Send us a current certificate, or we can book a Gas Safe registered engineer.",
    })
  }

  if (!certificateInPlace(facts.eicr.value, today)) {
    items.push({
      item: "Electrical safety report (EICR)",
      action: "Send us a current report, or we can book a qualified electrician.",
    })
  }

  const epc = facts.epc.value
  const epcCurrent =
    epc !== null && epc.band !== null && (epc.expiresOn === null || epc.expiresOn > today)
  if (!epcCurrent) {
    items.push({
      item: "Energy performance certificate (EPC)",
      action: "We can book an accredited energy assessor.",
    })
  }
  if (epc !== null && epc.band !== null && BELOW_MEES_BANDS.has(epc.band)) {
    items.push({
      item: "EPC rating below E",
      action:
        "Improve the rating to E or register an exemption before letting. We can recommend an assessor.",
    })
  }

  const alarms = facts.smokeCoAlarms.value
  if (alarms !== "valid" && alarms !== "not_applicable") {
    items.push({
      item: "Smoke and carbon monoxide alarms",
      action: "Fit and test the alarms before the tenancy starts. We can arrange a contractor.",
    })
  }

  const licensing = facts.licensing.value
  if (
    licensing !== null &&
    licensing.status !== "obtained" &&
    (LICENSABLE.has(licensing.requirement) || licensing.status === "needed")
  ) {
    items.push({
      item: "Property licence",
      action: "Apply to the council. We can help with the application.",
    })
  }

  if (facts.mortgageConsentToLet.value === "needed") {
    items.push({
      item: "Consent to let from your mortgage lender",
      action: "Ask your lender for consent to let.",
    })
  }

  if (facts.leaseSublet.value === "needed") {
    items.push({
      item: "Permission to sublet from your freeholder",
      action: "Ask your freeholder or managing agent for written consent.",
    })
  }

  return items
}

export const followUpDueDates = (publishedAt: Date): ReadonlyArray<Date> => {
  const dates = PROPOSAL.followUpDays.map((days) => addMs(publishedAt, days * DAY_MS))
  let next = addMs(dates[dates.length - 1] ?? publishedAt, PROPOSAL.monthlyFollowUpMs)
  while (msBetween(publishedAt, next) < PROPOSAL.staleMs) {
    dates.push(next)
    next = addMs(next, PROPOSAL.monthlyFollowUpMs)
  }
  return dates
}

export const isHotViewing = (viewTimes: ReadonlyArray<Date>, now: Date): boolean =>
  viewTimes.filter((viewedAt) => {
    const age = msBetween(viewedAt, now)
    return age >= 0 && age <= PROPOSAL.hotViewWindowMs
  }).length >= PROPOSAL.hotViewCount

export const unopenedAlertDue = (publishedAt: Date, openedAt: Date | null, now: Date): boolean =>
  openedAt === null && msBetween(publishedAt, now) >= PROPOSAL.unopenedAlertMs

export const staleValuation = (publishedAt: Date, now: Date): boolean =>
  msBetween(publishedAt, now) >= PROPOSAL.staleMs
