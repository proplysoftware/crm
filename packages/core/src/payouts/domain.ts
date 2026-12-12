import { PayoutError, type Breakdown, type OwnerTerms } from "@proply/contracts/payouts"
import { PAYOUTS as C } from "./config"

export const failure = (code: PayoutError["code"], message: string) =>
  new PayoutError({ code, message })
export const invalid = (message: string) => failure("INVALID_INPUT", message)
export const conflict = (message: string) => failure("INVALID_TRANSITION", message)
export const missing = () => failure("NOT_FOUND", "This record is not available in this branch.")
export const insufficient = () =>
  failure(
    "INSUFFICIENT_CLEARED_FUNDS",
    "Cleared property funds do not cover payments and reserves.",
  )
export const sum = (values: readonly bigint[]) => values.reduce((a, b) => a + b, 0n)
export const rate = (value: bigint, bps: bigint) => (value * bps + C.totalBps / 2n) / C.totalBps

interface Share {
  readonly partyId: string
  readonly shareBps: number
}
export interface Beneficiary extends Share, OwnerTerms {
  readonly loss: bigint
  readonly heldFloat: bigint
  readonly heldRetention: bigint
  readonly carry: bigint
}
export interface WaterfallInput {
  readonly owners: readonly Beneficiary[]
  readonly date: string
  readonly rent: bigint
  readonly other: bigint
  readonly ownerReceipts?: ReadonlyMap<string, bigint>
  readonly taxableOther: bigint
  readonly fee: bigint
  readonly vat: bigint
  readonly expenses: bigint
  readonly allowable: bigint
  readonly minimumBalance: bigint
  readonly retention: bigint
  readonly threshold: bigint
  readonly final: boolean
}

export const sharesValid = (owners: readonly Share[]) =>
  new Set(owners.map((o) => o.partyId)).size === owners.length &&
  owners.every((o) => Number.isSafeInteger(o.shareBps) && o.shareBps > 0) &&
  sum(owners.map((o) => BigInt(o.shareBps))) === C.totalBps

export function apportion(total: bigint, owners: readonly Share[]): bigint[] {
  if (!sharesValid(owners)) throw invalid("Ownership must total 100% in whole basis points.")
  const magnitude = total < 0n ? -total : total
  const parts = owners.map(({ partyId, shareBps }, index) => {
    const weighted = magnitude * BigInt(shareBps)
    return { partyId, index, value: weighted / C.totalBps, remainder: weighted % C.totalBps }
  })
  let spare = magnitude - sum(parts.map((p) => p.value))
  const ordered = parts.toSorted((a, b) =>
    a.remainder === b.remainder
      ? a.partyId < b.partyId
        ? -1
        : 1
      : a.remainder > b.remainder
        ? -1
        : 1,
  )
  for (const part of ordered) {
    if (spare === 0n) break
    part.value += 1n
    spare -= 1n
  }
  return parts.map((p) => (total < 0n ? -p.value : p.value))
}

export const withholds = (owner: OwnerTerms, date: string) =>
  owner.tax !== "uk_resident" &&
  !(
    owner.tax === "overseas_exempt" &&
    owner.exemption &&
    owner.exemptFrom &&
    owner.exemptFrom <= date
  )

export function computeLandlordPayoutWaterfall(input: WaterfallInput): Breakdown[] {
  const split = (value: bigint) => apportion(value, input.owners)
  const rent = split(input.rent),
    other = split(input.other),
    taxableOther = split(input.taxableOther)
  const fees = split(input.fee),
    vats = split(input.vat),
    expenses = split(input.expenses),
    allowable = split(input.allowable)
  const floats = split(input.final ? 0n : input.minimumBalance),
    retentions = split(input.retention)
  return input.owners.map((owner, i) => {
    const fee = fees[i] ?? 0n,
      vat = vats[i] ?? 0n,
      opening = owner.carry
    const otherFunds = (other[i] ?? 0n) + (input.ownerReceipts?.get(owner.partyId) ?? 0n)
    const preTax = opening + (rent[i] ?? 0n) + otherFunds - fee - vat - (expenses[i] ?? 0n)
    const withholding = withholds(owner, input.date)
    const taxable =
      (rent[i] ?? 0n) + (taxableOther[i] ?? 0n) - fee - vat - (allowable[i] ?? 0n) - owner.loss
    const tax = withholding && taxable > 0n ? rate(taxable, C.taxRate) : 0n
    const loss = withholding ? (taxable < 0n ? -taxable : 0n) : owner.loss
    const float = floats[i] ?? 0n,
      retention = retentions[i] ?? 0n
    const floatDelta = float - owner.heldFloat,
      retentionDelta = retention - owner.heldRetention
    const available = preTax - tax - floatDelta - retentionDelta
    const payout = available > 0n && (input.final || available >= input.threshold) ? available : 0n
    const outcome =
      available < 0n
        ? "Deficit_TopUpRequired"
        : available === 0n
          ? "ZeroHold"
          : payout === 0n
            ? "BelowThresholdCarryForward"
            : "PayoutEligible"
    return {
      rent: rent[i] ?? 0n,
      other: otherFunds,
      opening,
      fee,
      vat,
      expenses: expenses[i] ?? 0n,
      preTax,
      taxable,
      tax,
      loss,
      floatDelta,
      float,
      retentionDelta,
      retention,
      available,
      payout,
      carry: available - payout,
      outcome,
    }
  })
}

export const pounds = (pence: bigint) => {
  const magnitude = pence < 0n ? -pence : pence
  return (
    (pence < 0n ? "-" : "") +
    String(magnitude / 100n) +
    "." +
    String(magnitude % 100n).padStart(2, "0")
  )
}
