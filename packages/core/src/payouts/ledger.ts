import { Effect } from "effect"
import type { StaffActor } from "@proply/contracts/appraisal"
import type { AccountingError, Journal, Line } from "@proply/contracts/accounting"
import {
  bankPosition,
  claimStatementItems,
  getAvailableBalance,
  listStatementItems,
  postJournal,
  recordReceipt,
} from "../accounting"
import { failure, conflict, insufficient, missing } from "./domain"

export type { Journal }
export interface PropertyScope {
  readonly branchId: string
  readonly propertyId: string
}
type Leg = Omit<Line, "debitPence" | "creditPence">
export const transfer = (amount: bigint, debit: Leg, credit: Leg): Journal["lines"] => [
  { ...debit, debitPence: amount, creditPence: 0n },
  { ...credit, debitPence: 0n, creditPence: amount },
]
const mapFailure = (error: AccountingError) => {
  if (error.code === "INSUFFICIENT_CLEARED_FUNDS") return insufficient()
  if (error.status === 404 || error.status === 403) return missing()
  if (error.status === 409) return conflict(error.message)
  return failure("ACCOUNTING_UNAVAILABLE", error.message)
}
function accounting<I, A, R>(
  service: (actor: StaffActor, input: I) => Effect.Effect<A, AccountingError, R>,
) {
  return (actor: StaffActor, input: I) => service(actor, input).pipe(Effect.mapError(mapFailure))
}
type Wrapped<T extends (...args: never[]) => Effect.Effect<unknown, unknown, unknown>> = (
  ...args: Parameters<T>
) => Effect.Effect<
  Effect.Success<ReturnType<T>>,
  ReturnType<typeof mapFailure>,
  Effect.Services<ReturnType<T>>
>
export interface Ledger {
  readonly items: Wrapped<typeof listStatementItems>
  readonly balance: Wrapped<typeof getAvailableBalance>
  readonly bank: Wrapped<typeof bankPosition>
  readonly claim: Wrapped<typeof claimStatementItems>
  readonly post: Wrapped<typeof postJournal>
  readonly receive: Wrapped<typeof recordReceipt>
}
export const ledger: Ledger = {
  items: accounting(listStatementItems),
  balance: accounting(getAvailableBalance),
  bank: accounting(bankPosition),
  claim: accounting(claimStatementItems),
  post: accounting(postJournal),
  receive: accounting(recordReceipt),
} as const
