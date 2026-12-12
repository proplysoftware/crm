import { Option, Schema } from "effect"
import { arrearsClient, rentPence } from "@proply/client/arrears"
import {
  Action,
  BankCheck,
  RateInput,
  type CaseDetail,
  type CaseSummary,
} from "@proply/contracts/arrears"
import { apiOrigin } from "../lib/rpc"
export const arrears = arrearsClient(apiOrigin)

export const actions = {
  configure: "Collection settings",
  escalate: "Advance stage",
  hold: "Place hold",
  release: "Release hold",
  benefit: "Update benefits",
  plan: "Agree payment plan",
  notify: "Record insurer notification",
  claim: "Record claim submission",
  payout: "Record insurer receipt",
  reimburse: "Record insurer repayment",
  accrue: "Post accrued interest",
  waive: "Waive interest",
  notice: "Confirm Section 8 service",
  possession: "Record possession claim",
  write_off: "Write off rent",
  transfer: "Transfer to recovery",
  post: "Confirm posting",
  link: "Manage portal access",
  sweep: "Review account",
  bank: "Confirm bank check",
  rate: "Record Bank Rate",
} as const satisfies Record<Action["kind"] | "bank" | "rate", string>
export type Operation = keyof typeof actions
export interface Draft {
  kind: Operation
  idempotencyKey: string
  detail: CaseDetail
  deliveryId?: string
}
export const words = (value: string) => value.replaceAll("_", " ")
export const stageLabel = (item: CaseSummary) =>
  item.hasPlan
    ? "Payment plan"
    : item.status === "open"
      ? [
          "Grace period",
          "Reminder",
          "Formal notice",
          "Guarantor review",
          "Final demand",
          "Legal review",
        ][item.stage]
      : words(item.status)
export const bands = [
  { max: 7, label: "0–7 days" },
  { max: 14, label: "8–14 days" },
  { max: 30, label: "15–30 days" },
  { max: 60, label: "31–60 days" },
  { max: Infinity, label: "Over 60 days" },
] as const
export const band = (item: CaseSummary) => bands.find((b) => item.ageDays <= b.max)?.label
const readAction = (draft: Draft, data: FormData) => {
  const { kind, detail } = draft
  const text = (key: string) => String(data.get(key) ?? "").trim()
  const optional = (key: string) => text(key) || null
  const pence = (key: string) => rentPence(text(key)).toString()
  const reason = text("reason")
  const evidence = text("evidence")
  const reference = text("reference")
  const benefit = () => ({
    claimReference: text("claimReference"),
    pendingPence: pence("pending"),
    expectedFourWeeklyPence: pence("expected"),
    nextExpectedDate: optional("nextExpectedDate"),
    monthlyTopUpPence: pence("topUp"),
  })
  switch (kind) {
    case "configure": {
      const policy = detail.policy
      const guarantees = detail.parties
        .filter((p) => p.role === "guarantor" && text("guarantee-" + p.id))
        .map((p) => ({
          partyId: p.id,
          evidence: text("guarantee-" + p.id),
          limitPence: optional("limit-" + p.id) ? pence("limit-" + p.id) : null,
        }))
      return {
        kind,
        policy: {
          ...policy,
          interestBasis: text("basis"),
          clauseEvidence: optional("clause"),
          bankInstructions: optional("instructions"),
          rgi: text("policy")
            ? {
                policyNumber: text("policy"),
                notifyWithinDays: Number(text("notifyWithinDays")),
                expires: text("expires"),
              }
            : null,
          guarantees,
          blockedEmails: data.getAll("blocked").map(String),
          evidence: text("documents")
            .split(/\r?\n/)
            .map((line) => line.trim())
            .filter(Boolean),
        },
      }
    }
    case "hold":
      return {
        kind,
        hold: { reason, note: text("note"), reviewDate: text("reviewDate") },
        benefit: reason.startsWith("uc_") ? benefit() : null,
      }
    case "release":
      return { kind, reason, note: text("note") }
    case "benefit":
      return { kind, benefit: data.has("clear") ? null : benefit(), evidence }
    case "plan":
      return {
        kind,
        replaceId: detail.state.plans.find((p) => p.status === "active")?.id ?? null,
        plan: {
          approval: text("approval"),
          approvedOn: text("approvedOn"),
          waiveInterest: data.has("waive"),
          instalments: data.getAll("dueDate").map((d, i) => ({
            dueDate: String(d),
            ongoingRentPence: detail.rentPence.toString(),
            arrearsPence: pence("amount" + i),
          })),
        },
      }
    case "post":
      return { kind, evidence, deliveryId: draft.deliveryId }
    case "notify":
      return { kind, reference, notifiedOn: text("notifiedOn") }
    case "claim":
      return { kind, reference }
    case "payout":
      return { kind, reference, amountPence: pence("amount") }
    case "reimburse":
      return { kind, reference, cycleId: text("cycleId"), amountPence: pence("amount") }
    case "waive":
      return { kind, reason }
    case "write_off":
    case "transfer":
      return { kind, reason, authorisation: text("authorisation") }
    case "link":
      return { kind, partyId: text("partyId"), userId: optional("userId"), evidence }
    case "notice":
      return {
        kind,
        notice: {
          ground: Number(text("ground")),
          landlordInstruction: text("instruction"),
          certificate: evidence,
          serviceDate: text("serviceDate"),
          expiryDate: text("expiryDate"),
          servedPartyIds: data.getAll("served").map(String),
        },
      }
    case "possession":
      return {
        kind,
        proceedings: {
          claim: reference,
          solicitor: text("solicitor"),
          hearingDate: text("hearingDate"),
          occupationConfirmed: data.has("occupied"),
        },
      }
    case "sweep":
    case "escalate":
    case "accrue":
      return { kind }
    case "bank":
    case "rate":
      return null
  }
}
const issue = "Check the required fields, dates, evidence and payment amounts."
export async function submitArrears(draft: Draft, data: FormData) {
  const { kind, idempotencyKey, detail } = draft
  const { id, version, branchId, bankAccountId } = detail.summary
  if (kind === "bank") {
    const value = Schema.decodeUnknownOption(BankCheck)({
      branchId,
      bankAccountId,
      idempotencyKey,
      evidence: String(data.get("evidence") ?? "").trim(),
    })
    if (Option.isNone(value)) throw new Error(issue)
    return arrears((c) => c.ArrearsConfirmMorningBankFeed(value.value))
  }
  if (kind === "rate") {
    const value = Schema.decodeUnknownOption(RateInput)({
      branchId,
      idempotencyKey,
      rate: {
        effectiveDate: data.get("effectiveDate"),
        verifiedThrough: data.get("verifiedThrough"),
        baseRateBps: Number(data.get("baseRateBps")),
      },
    })
    if (Option.isNone(value)) throw new Error(issue)
    return arrears((c) => c.ArrearsRecordBoeBaseRate(value.value))
  }
  const action = Schema.decodeUnknownOption(Action)(readAction(draft, data))
  if (Option.isNone(action)) throw new Error(issue)
  return arrears((c) => c.ArrearsExecute({ id, version, idempotencyKey, action: action.value }))
}
