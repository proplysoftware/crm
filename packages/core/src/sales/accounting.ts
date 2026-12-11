import { Context, Effect, Option, Schema } from "effect"
import { Forbidden, type StaffActor } from "@proply/contracts/appraisal"
import { Id, SalesError, type FeeTotal, type PropertySale } from "@proply/contracts/sales"
import type { Database } from "@proply/db"
import type { Audit, Ids, Outbox, Transaction } from "../platform"
import { fail } from "./domain"
import type { SalesContext } from "./context"

interface SalesPosting {
  organisationId: string
  branchId: string
  propertySaleId: string
  dueDate: string
  idempotencyKey: string
}
interface Charge extends SalesPosting {
  propertyId: string
  partyId: string
  kind: "sales_commission" | "auction_reservation_fee" | "sales_adjustment" | "sales_credit"
  netPence: bigint
  vatPence: bigint
  currencyCode: string
  reference: string
  originalChargeId?: string
}
type Posting = Effect.Effect<
  { readonly id: string },
  unknown,
  Database | Audit | Ids | Outbox | Transaction
>
export class SalesLedger extends Context.Service<
  SalesLedger,
  {
    readonly postSalesCharge: (actor: StaffActor, input: Charge) => Posting
    readonly updateSalesDueDate: (
      actor: StaffActor,
      input: SalesPosting & { chargeId: string },
    ) => Posting
  }
>()("@proply/core/SalesLedger") {}

const unavailable = () =>
  new SalesError({
    status: 503,
    code: "LEDGER_UNAVAILABLE",
    message: "The accounting service is unavailable. No changes were made.",
    warnings: [],
  })
const accountingPath: string = "@proply/core/accounting"
const ledger = Effect.gen(function* () {
  const override = yield* Effect.serviceOption(SalesLedger)
  if (Option.isSome(override)) return override.value
  const module: Partial<SalesLedger["Service"]> = yield* Effect.tryPromise({
    try: () => import(accountingPath),
    catch: unavailable,
  })
  if (
    typeof module.postSalesCharge !== "function" ||
    typeof module.updateSalesDueDate !== "function"
  )
    return yield* unavailable()
  return SalesLedger.of({
    postSalesCharge: module.postSalesCharge,
    updateSalesDueDate: module.updateSalesDueDate,
  })
})
const posted = (posting: Posting) =>
  posting.pipe(
    Effect.mapError((error) =>
      error instanceof Forbidden
        ? error
        : new SalesError({
            status: 409,
            code: "POSTING_REJECTED",
            message: "Accounting rejected the posting. Check the account and authorisation.",
            warnings: [],
          }),
    ),
    Effect.flatMap((r) => Schema.decodeUnknownEffect(Id)(r.id).pipe(Effect.mapError(unavailable))),
  )
export const postFee = Effect.fn("Sales.postFee")(function* (
  ctx: SalesContext,
  sale: PropertySale,
  kind: Charge["kind"],
  amount: FeeTotal,
  dueDate: string,
) {
  if (!amount.grossPence) return null
  const api = yield* ledger
  const partyId =
    kind === "auction_reservation_fee" ? sale.buyerPartyId : ctx.instruction.ownerPartyIds[0]
  if (!partyId) return yield* fail("VENDOR_REQUIRED", "Assign a vendor before invoicing.")
  const reference = `${sale.id}:${kind}:${sale.version}`
  return yield* posted(
    api.postSalesCharge(ctx.actor, {
      ...ctx.scope,
      propertySaleId: sale.id,
      propertyId: sale.propertyId,
      partyId,
      kind,
      netPence: BigInt(amount.netPence),
      vatPence: BigInt(amount.vatPence),
      currencyCode: sale.currencyCode,
      dueDate,
      reference,
      idempotencyKey: reference,
      ...(sale.progression.chargeId && kind !== "sales_commission"
        ? { originalChargeId: sale.progression.chargeId }
        : {}),
    }),
  )
})
export const updateDue = Effect.fn("Sales.updateDue")(function* (
  ctx: SalesContext,
  sale: PropertySale,
  dueDate: string,
) {
  const chargeId = sale.progression.chargeId
  if (!chargeId || sale.progression.targetCompletionDate === dueDate) return
  const api = yield* ledger
  yield* posted(
    api.updateSalesDueDate(ctx.actor, {
      ...ctx.scope,
      propertySaleId: sale.id,
      chargeId,
      dueDate,
      idempotencyKey: `${sale.id}:due:${sale.version}`,
    }),
  )
})
