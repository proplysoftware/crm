import { Effect } from "effect"
import type { StaffActor } from "@proply/contracts/appraisal"
import type {
  Action,
  Deduction,
  Response,
  Settlement,
  Source,
  State,
} from "@proply/contracts/tenancy"
import { addLondonDays as days, londonDate } from "../appraisal/domain/dates"
import { TENANCY_LIFECYCLE_CONFIG as C } from "./lifecycle-config"
import { LifecycleDependencies, scopeOf, unpaidRent, type DepositPosting } from "./ports"
import { claimable, evidence, invalid, unique } from "./rules"
import { digest } from "./store"

const sum = (lines: readonly Deduction[]) => lines.reduce((n, l) => n + l.amountPence, 0n)

export const propose = Effect.fn("Settlement.propose")(function* (
  actor: StaffActor,
  s: Source,
  state: State,
  lines: readonly Deduction[],
  at: Date,
) {
  const checkout = state.checkout
  if (!checkout || state.stage !== "check_out_completed")
    return yield* invalid("Complete check-out first.")
  if (!unique(lines.map((l) => l.id)) || sum(lines) > s.depositPence)
    return yield* evidence("Check the deduction references and the deposit limit.")
  const rent = lines.some((l) => l.kind === "arrears") ? yield* unpaidRent(actor, s) : []
  for (const line of lines) {
    if (line.kind === "arrears") {
      const invoice = rent.find((i) => i.id === line.invoiceId)
      if (
        !invoice ||
        sum(lines.filter((l) => l.invoiceId === line.invoiceId)) > invoice.balancePence ||
        s.depositHeldBy === "landlord"
      )
        return yield* evidence("Match arrears to an outstanding agency rent invoice.")
    }
    if (line.kind === "missing_keys" && !checkout.keys.some((k) => k.status === "lost"))
      return yield* evidence("No keys were recorded lost.")
    if (line.defectId || line.kind === "dilapidations" || line.kind === "cleaning") {
      const defect = checkout.defects.find((d) => d.id === line.defectId)
      if (!defect || sum(lines.filter((l) => l.defectId === line.defectId)) > claimable(defect))
        return yield* evidence(
          "Match deductions to recorded damage, allowing for wear and asset age.",
        )
    }
  }
  const empty = s.depositPence === 0n
  const agreed = lines.length === 0
  return {
    lines,
    stage: empty ? "released" : agreed ? "agreed" : "proposed",
    agreedAt: agreed ? at.toISOString() : null,
    dueOn: agreed && !empty ? days(londonDate(at), C.releaseDays) : null,
    response: null,
    caseReference: null,
    awardDocument: null,
    awards: [],
    reservedPence: 0n,
    paidPence: 0n,
    receipts: [],
    releasedAt: empty ? at.toISOString() : null,
    alert: null,
  } satisfies Settlement
})

export const respond = Effect.fn("Settlement.respond")(function* (
  s: Source,
  d: Settlement | null,
  response: Response,
  at: Date,
) {
  if (!d || d.stage !== "proposed")
    return yield* invalid("This settlement has already been answered.")
  const disputed = response.disputed
  if (
    !unique(disputed) ||
    disputed.some((id) => !d.lines.some((l) => l.id === id)) ||
    (disputed.length && !response.reason)
  )
    return yield* evidence("Choose the disputed lines and provide a reason.")
  const agreedAt = at.toISOString()
  const decision = {
    ...d,
    response: { disputed, reason: response.reason },
    stage: disputed.length ? "disputed" : "agreed",
    agreedAt,
    dueOn: days(londonDate(at), C.releaseDays),
  } satisfies Settlement
  return amountDue(releasePlan(s, decision)) ? decision : { ...decision, dueOn: null }
})
export const adjudicate = Effect.fn("Settlement.adjudicate")(function* (
  d: Settlement | null,
  c: Action<"adjudicate">,
  at: Date,
) {
  if (!d || d.stage !== "disputed" || !d.response || !d.caseReference)
    return yield* invalid("Record the dispute with the deposit scheme first.")
  const ids = d.response.disputed
  if (c.awards.length !== ids.length || !unique(c.awards.map((a) => a.lineId)))
    return yield* evidence("Allocate every disputed line exactly once.")
  for (const award of c.awards) {
    const line = d.lines.find((l) => l.id === award.lineId)
    if (!line || !ids.includes(award.lineId) || award.amountPence > line.amountPence)
      return yield* evidence("The award exceeds the disputed amount.")
  }
  return {
    ...d,
    stage: "adjudicated",
    awardDocument: c.document,
    awards: c.awards,
    dueOn:
      d.paidPence > 0n || d.reservedPence > 0n || !d.dueOn
        ? days(londonDate(at), C.releaseDays)
        : d.dueOn,
    alert: null,
  } satisfies Settlement
})

export function releasePlan(
  s: Pick<Source, "depositPence" | "tdpScheme" | "depositHeldBy">,
  d: Settlement | null,
) {
  if (!d || d.stage === "proposed" || d.stage === "released") return null
  const disputed = d.lines.filter((l) => d.response?.disputed.includes(l.id))
  const first = d.lines.filter((l) => !d.response?.disputed.includes(l.id))
  const fromDispute = d.reservedPence > 0n
  const alreadyPaid = d.paidPence > 0n || fromDispute
  const issued =
    d.stage === "adjudicated"
      ? disputed.map((l) => ({
          ...l,
          amountPence: d.awards.find((a) => a.lineId === l.id)?.amountPence ?? 0n,
        }))
      : []
  const lines = [...(alreadyPaid ? [] : first), ...issued]
  const deductionsPence = sum(lines)
  const pending = d.stage === "disputed" ? sum(disputed) : 0n
  const reservePence =
    !alreadyPaid && s.depositHeldBy === "agent" && s.tdpScheme?.endsWith("_insured") ? pending : 0n
  const refundPence = s.depositPence - d.paidPence - pending - deductionsPence
  return { refundPence, deductionsPence, reservePence, lines, fromDispute }
}
export const amountDue = (plan: ReturnType<typeof releasePlan>) =>
  !!plan && plan.refundPence + plan.deductionsPence + plan.reservePence > 0n

export const release = Effect.fn("Settlement.release")(function* (
  actor: StaffActor,
  s: Source,
  d: Settlement | null,
  reference: string,
  at: Date,
) {
  const plan = releasePlan(s, d)
  if (!d || !d.agreedAt || !plan)
    return yield* invalid("Wait for the resident response or an award.")
  const { refundPence, deductionsPence, reservePence, lines, fromDispute } = plan
  const paidPence = d.paidPence + refundPence + deductionsPence
  if (
    refundPence < 0n ||
    refundPence + deductionsPence + reservePence === 0n ||
    paidPence > s.depositPence ||
    (d.stage !== "disputed" && paidPence !== s.depositPence)
  )
    return yield* invalid("No balanced release is due.")
  const receipts = [...d.receipts]
  if (s.depositHeldBy === "agent") {
    const ports = yield* LifecycleDependencies
    if (
      !s.tdpScheme?.endsWith("_insured") &&
      !s.tdpScheme?.endsWith("_custodial") &&
      s.tdpScheme !== "none"
    )
      return yield* invalid("Check the deposit scheme before release.")
    const scheme = s.tdpScheme?.endsWith("_custodial") ? "custodial" : "insured"
    const post = Effect.fn("Settlement.post")(function* (
      recipient: DepositPosting["recipient"],
      amountPence: bigint,
      key: string,
      invoiceId?: string,
    ) {
      if (!amountPence) return
      const result = yield* ports.releaseDeposit(actor, {
        ...scopeOf(s),
        recipient,
        amountPence,
        reference,
        scheme,
        fromDispute,
        ...(invoiceId ? { invoiceId } : {}),
        idempotencyKey: digest(["wf05", s.organisationId, s.tenancyId, d.stage, key].join("/")),
      })
      receipts.push(result.id)
    })
    yield* post("disputed", reservePence, "reserve")
    yield* post("tenant", refundPence, "refund")
    for (const line of lines)
      yield* post(
        line.kind === "arrears" ? "arrears" : "landlord",
        line.amountPence,
        "line/" + line.id,
        line.invoiceId ?? undefined,
      )
  }
  const finished = d.stage !== "disputed"
  return {
    ...d,
    stage: finished ? "released" : "disputed",
    paidPence,
    receipts,
    reservedPence: reservePence,
    releasedAt: finished ? at.toISOString() : null,
    dueOn: null,
    alert: null,
  } satisfies Settlement
})
