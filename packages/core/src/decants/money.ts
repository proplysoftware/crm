import type { DecantPosting, ExpenseRecord, Action } from "@proply/contracts/decants"
import { days, fail, finish, limits, schedule, type Draft } from "./rules"

type Line = DecantPosting["lines"][number]
type Account = Line["account"]
type Source = DecantPosting["sourceType"]
const line = (
  account: Account,
  debitPence: bigint,
  creditPence: bigint,
  partyId?: string,
  bank?: Line["bank"],
): Line => ({
  account,
  debitPence,
  creditPence,
  ...(partyId ? { partyId } : {}),
  ...(bank ? { bank } : {}),
})
export function budget(item: Draft, extra: bigint) {
  if (item.committedSpendPence + extra > item.approvedBudgetCapPence)
    throw fail("CAP_EXCEEDED", "The total commitment exceeds the approved budget.")
  if (
    item.overrideUntil &&
    item.committedSpendPence + extra > limits.emergencyOutOfHoursFloatCapPence
  )
    throw fail("CAP_EXCEEDED", "The emergency office float is exhausted.")
}
export function policyWarning(item: Draft, stamp: string) {
  const policy = item.policy
  const projected = item.committedSpendPence + (item.extension?.incrementalCostPence ?? 0n)
  if (
    policy &&
    projected * BigInt(limits.fullRentAbatementBps) >=
      policy.policyAlternativeAccommLimitPence * BigInt(limits.insurerCapWarningThresholdBps)
  ) {
    if (!item.tasks.some((t) => t.kind === "policy"))
      schedule(item, "policy", "Check the remaining insurer allowance", stamp)
  } else finish(item, "policy")
}
export function expenseGuard(item: Draft, expense: Extract<Action, { _tag: "logExpense" }>) {
  if (item.liability !== "cleared" && expense.category === "disturbance_payment")
    throw fail("LEDGER_BLOCKED", "Resolve liability before a discretionary payment.")
  if (
    item.expenses.some((e) => e.receipt === expense.receipt && e.status !== "rejected") ||
    item.placements.some((p) => p.bookingRef === expense.receipt)
  )
    throw fail("IDEMPOTENCY_CONFLICT", "This receipt or booking has already been recorded.")
  if (expense.category === "accommodation")
    throw fail(
      "DOUBLE_CHARGE",
      "Record accommodation through the stay or its extension to avoid a second charge.",
    )
  const allowance =
    BigInt(item.tenancy.adultPartyIds.length) * limits.defaultAdultSubsistenceDailyCapPence +
    BigInt(item.intake.childCount) * limits.defaultChildSubsistenceDailyCapPence
  const cap =
    expense.category === "subsistence_allowance"
      ? allowance
      : expense.category === "pet_boarding"
        ? limits.defaultPetBoardingDailyCapPence
        : null
  if (cap !== null) {
    const claimed = new Map<number, bigint>()
    const allocate = (claim: Pick<ExpenseRecord, "amountPence" | "days" | "incurredOn">) => {
      const last = days(expense.incurredOn, claim.incurredOn)
      const duration = BigInt(claim.days)
      for (let offset = 0; offset < claim.days; offset++) {
        const day = last - offset
        if (day > 0 || day <= -expense.days) continue
        const amount =
          claim.amountPence / duration + (BigInt(offset) < claim.amountPence % duration ? 1n : 0n)
        claimed.set(day, (claimed.get(day) ?? 0n) + amount)
      }
    }
    for (const existing of item.expenses)
      if (existing.category === expense.category && existing.status !== "rejected")
        allocate(existing)
    allocate(expense)
    if ([...claimed.values()].some((amount) => amount > cap))
      throw fail("CAP_EXCEEDED", "The claim exceeds the daily allowance.")
  }
  if (expense.category === "utility_reimbursement" && !expense.tenantReimbursement)
    throw fail("INVALID_INPUT", "Utility reimbursements must go to the tenant.")
}
export function journal(item: Draft, entryDate: string) {
  const requests: DecantPosting[] = []
  const party = item.tenancy.landlordPartyId
  const add = (sourceType: Source, description: string, lines: Line[]) => {
    const amounts = lines.filter((l) => l.debitPence || l.creditPence)
    if (!amounts.length) return
    if (
      amounts.some((l) => l.debitPence < 0n || l.creditPence < 0n) ||
      amounts.reduce((n, l) => n + l.debitPence - l.creditPence, 0n) !== 0n
    )
      throw fail("LEDGER_BLOCKED", "Journal does not balance.")
    requests.push({
      sourceType,
      sourceId: item.id,
      branchId: item.branchId,
      propertyId: item.propertyId,
      tenancyId: item.tenancyId,
      entryDate,
      description: item.reference + " " + description,
      idempotencyKey: `${item.id}:${item.version}:${requests.length}`,
      lines: amounts,
    })
  }
  const allocate = (
    amount: bigint,
    insurer: bigint,
    payer: NonNullable<ExpenseRecord["payer"]>,
    tenant: boolean,
    payee: string,
  ) => {
    if (
      insurer > amount ||
      insurer < 0n ||
      (payer === "buildings_insurer" && insurer !== amount) ||
      (payer === "split" && (insurer === 0n || insurer === amount)) ||
      (!["split", "buildings_insurer"].includes(payer) && insurer !== 0n)
    )
      throw fail("INVALID_INPUT", "Match the insurer amount to the payer allocation.")
    if (
      insurer &&
      (!item.policy ||
        item.insurerDuePence + insurer > item.policy.policyAlternativeAccommLimitPence)
    )
      throw fail("CAP_EXCEEDED", "Confirm insurer cover and policy limits first.")
    item.insurerDuePence += insurer
    add("decant_expense", "Displacement cost", [
      line("insurer_receivable", insurer, 0n),
      payer === "agency"
        ? line("agency_expense", amount - insurer, 0n)
        : line("landlord_payable", amount - insurer, 0n, party),
      line(
        tenant ? "tenant_reimbursement_payable" : "contractor_payable",
        0n,
        amount,
        tenant ? item.tenancy.adultPartyIds[0] : payee,
      ),
    ])
  }
  return {
    requests,
    accommodation(amount: bigint, reference: string) {
      if (!amount) return
      budget(item, amount)
      const funding = item.request?.funding
      if (!funding) throw fail("EVIDENCE_REQUIRED", "Authorise the budget first.")
      if (item.overrideUntil) {
        item.floatPence += amount
        add("decant_float", "Emergency accommodation", [
          line("office_float", amount, 0n),
          line("client_bank", 0n, amount, undefined, "office_account"),
        ])
      } else if (funding === "buildings_insurer" || funding === "split") {
        const excess = item.policy?.policyExcessPence ?? 0n
        const previous =
          item.placements.reduce(
            (sum, p) => sum + BigInt(days(p.checkInDate, p.checkoutDate)) * p.nightlyRatePence,
            0n,
          ) - item.floatPence
        const outstanding = excess > previous ? excess - previous : 0n
        const insurer = amount > outstanding ? amount - outstanding : 0n
        allocate(
          amount,
          insurer,
          insurer === 0n ? "landlord" : insurer === amount ? "buildings_insurer" : "split",
          false,
          reference,
        )
      } else allocate(amount, 0n, funding, false, reference)
      item.committedSpendPence += amount
    },
    approve(expense: ExpenseRecord, input: Extract<Action, { _tag: "approveExpense" }>) {
      budget(item, expense.amountPence)
      allocate(
        expense.amountPence,
        input.insurerPence,
        input.payer,
        expense.tenantReimbursement,
        expense.payee,
      )
      item.committedSpendPence += expense.amountPence
    },
    reimburse(expense: ExpenseRecord) {
      add("decant_expense", "Tenant reimbursement", [
        line(
          "tenant_reimbursement_payable",
          expense.amountPence,
          0n,
          item.tenancy.adultPartyIds[0],
        ),
        line(
          "client_bank",
          0n,
          expense.amountPence,
          undefined,
          expense.payer === "agency" ? "office_account" : "client_account",
        ),
      ])
    },
    settle(input: Extract<Action, { _tag: "settleInsurerClaim" }>) {
      const total = item.insurerDuePence + item.floatPence
      if (input.amountPence > total)
        throw fail("LEDGER_BLOCKED", "The settlement exceeds the receivable.")
      const office = input.amountPence < item.floatPence ? input.amountPence : item.floatPence
      const shortfall = total - input.amountPence
      const debits = [
        line("client_bank", office, 0n, undefined, "office_account"),
        line("client_bank", input.amountPence - office, 0n, undefined, "client_account"),
      ]
      if (shortfall > 0n && input.shortfall !== "receivable")
        debits.push(
          input.shortfall === "agency"
            ? line("agency_expense", shortfall, 0n)
            : line("landlord_payable", shortfall, 0n, party),
        )
      add("decant_settlement", "Insurer settlement", [
        ...debits,
        line("office_float", 0n, item.floatPence),
        line("insurer_receivable", 0n, item.insurerDuePence),
        line("insurer_receivable", input.shortfall === "receivable" ? shortfall : 0n, 0n),
      ])
      item.settled = true
    },
  }
}
