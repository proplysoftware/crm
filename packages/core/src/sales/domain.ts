import { Effect, Schema } from "effect"
import type { SalesTerms, StaffActor, Tenure } from "@proply/contracts/appraisal"
import {
  SALES,
  SalesError,
  SaleFee,
  type FeeTotal,
  type PropertySale,
  type ChainMember,
  type ChainSummary,
  type MilestonePatch,
  type SalesOffer,
} from "@proply/contracts/sales"
import { requireRole } from "../platform"
import { londonDate } from "../appraisal/domain/dates"

export const fail = (
  code: string,
  message: string,
  status: SalesError["status"] = 409,
  warnings: readonly string[] = [],
) => Effect.fail(new SalesError({ code, message, status, warnings }))
export const invalid = (message: string) => fail("INVALID_INPUT", message, 422)
export const invalidSale = () =>
  fail("INVALID_SALE_TRANSITION", "This action is unavailable at this stage of the sale.")
export const invalidOffer = () =>
  fail("INVALID_OFFER_TRANSITION", "This action is unavailable at this stage of the offer.")
export const manager = (actor: StaffActor) => requireRole(actor, ["manager", "admin"])
export const openOffers = ["pending", "revised", "relayed_to_vendor", "financially_verified"]
export const intakeStates = [
  "available",
  "instructed",
  "under_offer",
  "under_offer_marketing",
  "sold_stc",
  "reserved",
]
export const liveStates = ["in_progress", "exchanged", "completed"]
export const isLeasehold = (tenure: string) =>
  ["leasehold", "leasehold_with_share_of_freehold", "share_of_freehold"].includes(tenure)

interface Acknowledgement {
  readonly acknowledgeWarnings?: boolean
  readonly overrideNote?: string
}
export const checkWarnings = Effect.fn("Sales.warnings")(function* (
  actor: StaffActor,
  input: Acknowledgement,
  warnings: readonly string[],
  elevated = false,
) {
  if (!warnings.length) return
  if (!input.acknowledgeWarnings || (elevated && !input.overrideNote))
    return yield* fail(
      warnings[0] ?? "WARNING",
      elevated
        ? "A manager must acknowledge these warnings with a reason."
        : "Check the dates and acknowledge these warnings to continue.",
      412,
      warnings,
    )
  if (elevated) yield* manager(actor)
})
export const feeFromInstruction = (
  terms: SalesTerms,
  vatRateBps: number = SALES.vatRateBps,
): SaleFee | null => {
  if (terms.feeType === null || terms.feeValue === null) return null
  const percentage = terms.feeType === "percentage"
  const rate = percentage ? Math.round(terms.feeValue * SALES.basisPoints) : 0
  if (percentage && rate / SALES.basisPoints !== terms.feeValue) return null
  const fee = {
    feeType: terms.feeType,
    feeRatePpm: rate,
    fixedFeePence: percentage ? 0 : terms.feeValue,
    vatType: terms.vatType,
    vatRateBps,
  }
  return Schema.is(SaleFee)(fee) ? fee : null
}
const scale = (amount: number, rate: number, whole: number) =>
  Number((BigInt(amount) * BigInt(rate) + BigInt(whole) / 2n) / BigInt(whole))
export const calculateFee = (price: number, fee: SaleFee): FeeTotal => {
  const base =
    fee.feeType === "percentage" ? scale(price, fee.feeRatePpm, SALES.rateScale) : fee.fixedFeePence
  const netPence =
    fee.vatType === "inc_vat"
      ? scale(base, SALES.basisPoints, SALES.basisPoints + fee.vatRateBps)
      : base
  const vatPence =
    fee.vatType === "inc_vat" ? base - netPence : scale(base, fee.vatRateBps, SALES.basisPoints)
  return { netPence, vatPence, grossPence: netPence + vatPence }
}
export const zeroFee: FeeTotal = { netPence: 0, vatPence: 0, grossPence: 0 }
export const difference = (a: FeeTotal, b: FeeTotal): FeeTotal => ({
  netPence: a.netPence - b.netPence,
  vatPence: a.vatPence - b.vatPence,
  grossPence: a.grossPence - b.grossPence,
})
export const splitCredit = (grossPence: number, total: FeeTotal): FeeTotal => {
  const netPence = scale(grossPence, total.netPence, total.grossPence)
  return { grossPence, netPence, vatPence: grossPence - netPence }
}
export const cashCleared = (offer: SalesOffer, price: number) => {
  const q = offer.terms.qualification
  return (
    (offer.terms.fundingType === "cash" ||
      (offer.terms.fundingType === "chain_dependent" && q?.cashFromProceeds === true)) &&
    (q?.proofOfFundsVerifiedPence ?? 0) >= price
  )
}
interface Milestones extends MilestonePatch {
  readonly tenure?: Tenure
  readonly mortgageMilestoneStatus?: string
  readonly cashConfirmed?: boolean
  readonly contractsExchangedAt?: string | null
  readonly completedAt?: string | null
}
export const countMilestones = (m: Milestones) =>
  [
    m.draftContractIssuedAt,
    m.surveyCompletedAt || m.surveyWaivedAt,
    m.mortgageOfferReceivedAt ||
      m.mortgageMilestoneStatus === "not_applicable_cash" ||
      m.cashConfirmed,
    m.localSearchesCompletedAt && (!isLeasehold(m.tenure ?? "") || m.leaseholdEnquiriesClearedAt),
    m.contractsExchangedAt,
    m.completedAt,
  ].filter(Boolean).length
export const progress = (sale: PropertySale) => {
  const completedCount = countMilestones({
    ...sale.progression,
    contractsExchangedAt: sale.contractsExchangedAt,
    completedAt: sale.completedAt,
  })
  return { completedCount, progressRatio: Number((completedCount / SALES.steps).toFixed(2)) }
}
export const dateWarnings = (sale: PropertySale, auction: boolean) => {
  const p = sale.progression
  const warnings: string[] = []
  if (
    !auction &&
    [
      p.draftContractIssuedAt,
      p.surveyCompletedAt,
      p.surveyWaivedAt,
      p.mortgageOfferReceivedAt,
      p.localSearchesCompletedAt,
      p.lpe1ReceivedAt,
      p.leaseholdEnquiriesClearedAt,
      sale.contractsExchangedAt,
      sale.completedAt,
    ].some((d) => d && d < p.acceptedDate)
  )
    warnings.push("MILESTONE_BEFORE_ACCEPTANCE")
  if (
    p.memorandumSentAt &&
    p.surveyCompletedAt &&
    p.surveyCompletedAt < londonDate(new Date(p.memorandumSentAt))
  )
    warnings.push("SURVEY_BEFORE_MEMORANDUM")
  const expiry = p.mortgageOfferExpiresAt
  if (
    expiry &&
    [sale.contractsExchangedAt, p.targetCompletionDate, p.targetExchangeDate].some(
      (d) => d && d > expiry,
    )
  )
    warnings.push("EXCHANGE_AFTER_MORTGAGE_EXPIRY")
  if (
    p.targetExchangeDate &&
    p.targetCompletionDate &&
    p.targetExchangeDate > p.targetCompletionDate
  )
    warnings.push("TARGET_EXCHANGE_AFTER_COMPLETION")
  if (sale.completedAt && sale.contractsExchangedAt && sale.completedAt < sale.contractsExchangedAt)
    warnings.push("COMPLETION_BEFORE_EXCHANGE")
  return warnings
}
export const orderChain = (
  members: readonly ChainMember[],
  lower: readonly string[],
  upper: readonly string[],
) => {
  const ids = [...lower, ...upper]
  const external = new Map(members.filter((m) => !m.isSubjectAnchor).map((m) => [m.id, m]))
  if (
    ids.length !== external.size ||
    new Set(ids).size !== ids.length ||
    ids.some((id) => !external.has(id))
  )
    return null
  return ids.map((id, i) => ({
    id,
    position: i < lower.length ? i - lower.length : i - lower.length + 1,
  }))
}
const score = (m: ChainMember) =>
  m.memberStatus === "fallen_through"
    ? -1
    : countMilestones({ ...m, contractsExchangedAt: null, completedAt: null })
export const summaryOfChain = (chain: readonly ChainMember[]): ChainSummary => {
  const lower = chain.filter((m) => m.position < 0)
  const upper = chain.filter((m) => m.position > 0)
  const links = [...lower, ...upper]

  const weakest = links.toSorted((a, b) => score(a) - score(b))[0]
  return {
    totalLinks: chain.length,
    lowerCount: lower.length,
    upperCount: upper.length,
    isChainCompleteAtBothEnds:
      (!lower.length || !!lower[0]?.endOfChainReason) &&
      (!upper.length || !!upper.at(-1)?.endOfChainReason),
    weakestMilestoneLinkId: weakest?.id ?? null,
    chainReadyForExchange: links.every((m) => score(m) === 4),
    immediateLinkBroken: links.some(
      (m) => Math.abs(m.position) === 1 && m.memberStatus === "fallen_through",
    ),
  }
}
