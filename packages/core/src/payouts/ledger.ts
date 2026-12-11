import { Context, Effect, Layer, Option, Schema } from "effect"
import type { StaffActor } from "@proply/contracts/appraisal"
import {
  BankPosition,
  Funds,
  Posting,
  StatementItems,
  type PayoutError,
} from "@proply/contracts/payouts"
import type { Database } from "@proply/db"
import type { Audit, Outbox, Transaction, Ids, Tasks } from "../platform"
import { failure } from "./domain"

export interface PropertyScope {
  readonly branchId: string
  readonly propertyId: string
}
interface BankQuery {
  readonly branchId: string
  readonly bank: "client_account" | "office_account"
  readonly entryId?: string
}
interface Claim extends PropertyScope {
  readonly statementId: string
  readonly itemIds: readonly string[]
}
interface Leg {
  readonly account: "client_bank" | "landlord_payable" | "contractor_payable" | "suspense"
  readonly bank?: "client_account" | "office_account"
  readonly partyId?: string
  readonly tag?: "hmrc_nrl_payable" | "bacs_return_suspense"
}
export interface Journal extends PropertyScope {
  readonly tenancyId: string | null
  readonly idempotencyKey: string
  readonly entryDate: string
  readonly sourceType:
    | "landlord_payout"
    | "contractor_payout"
    | "agency_fee_transfer"
    | "nrl_withholding"
    | "bacs_return"
  readonly sourceId: string
  readonly description: string
  readonly lines: readonly (Leg & { readonly debitPence: bigint; readonly creditPence: bigint })[]
}
export const transfer = (amount: bigint, debit: Leg, credit: Leg): Journal["lines"] => [
  { ...debit, debitPence: amount, creditPence: 0n },
  { ...credit, debitPence: 0n, creditPence: amount },
]
type DataServices = Database | Audit | Outbox | Transaction | Ids | Tasks
type Call<I, A> = (actor: StaffActor, input: I) => Effect.Effect<A, PayoutError, DataServices>
export interface Ledger {
  readonly enabled: boolean
  readonly items: Call<PropertyScope, typeof StatementItems.Type>
  readonly balance: Call<PropertyScope, typeof Funds.Type>
  readonly bank: Call<BankQuery, typeof BankPosition.Type>
  readonly claim: Call<Claim, void>
  readonly post: Call<Journal, typeof Posting.Type>
}

export const unavailable = () =>
  failure(
    "ACCOUNTING_UNAVAILABLE",
    "The tenancy or accounting service is unavailable. No payout was posted.",
  )
const disabled = () => Effect.fail(unavailable())
export const disabledLedger: Ledger = {
  enabled: false,
  items: disabled,
  balance: disabled,
  bank: disabled,
  claim: disabled,
  post: disabled,
}

type ServiceCall<I> = (actor: StaffActor, input: I) => Effect.Effect<unknown, unknown, DataServices>
const call = <I>() =>
  Schema.declare<ServiceCall<I>>((u): u is ServiceCall<I> => typeof u === "function")
const AccountingModule = Schema.Struct({
  listStatementItems: call<PropertyScope>(),
  getAvailableBalance: call<PropertyScope>(),
  bankPosition: call<BankQuery>(),
  claimStatementItems: call<Claim>(),
  postJournal: call<Journal>(),
})
function connect<I, A>(method: ServiceCall<I>, schema: Schema.Decoder<A>): Call<I, A> {
  return (actor, input) =>
    method(actor, input).pipe(
      Effect.mapError(() =>
        failure(
          "ACCOUNTING_UNAVAILABLE",
          "Accounting rejected the operation. Check the ledger, source items and funds.",
        ),
      ),
      Effect.flatMap((result) =>
        Schema.decodeUnknownEffect(schema)(result).pipe(Effect.mapError(unavailable)),
      ),
    )
}
const accountingPath = "@proply/core/accounting"
export class PayoutLedger extends Context.Service<PayoutLedger, Ledger>()(
  "@proply/core/payouts/PayoutLedger",
) {
  static readonly layer = Layer.effect(
    PayoutLedger,
    Effect.gen(function* () {
      const mod = yield* Effect.tryPromise(() => import(accountingPath)).pipe(
        Effect.flatMap(Schema.decodeUnknownEffect(AccountingModule)),
        Effect.option,
      )
      if (Option.isNone(mod)) return disabledLedger
      const api = mod.value
      return PayoutLedger.of({
        enabled: true,
        items: connect(api.listStatementItems, StatementItems),
        balance: connect(api.getAvailableBalance, Funds),
        bank: connect(api.bankPosition, BankPosition),
        claim: connect(api.claimStatementItems, Schema.Void),
        post: connect(api.postJournal, Posting),
      })
    }),
  )
}
