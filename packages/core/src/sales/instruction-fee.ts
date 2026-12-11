import { Effect } from "effect"
import {
  Forbidden,
  PreconditionFailed,
  SalesTerms,
  type StaffActor,
} from "@proply/contracts/appraisal"
import { SALES } from "@proply/contracts/sales"
import { Database, type instructions } from "@proply/db"
import { decodeStored } from "../platform"
import { londonDate } from "../appraisal/domain/dates"
import { preconditionFailed } from "../appraisal/domain/failures"
import { access, denied, missing, once, propertyLock } from "../accounting/shared"
import { issue } from "../accounting/invoices"
import { credit, debit } from "../accounting/ledger"
import { calculateFee } from "./domain"

export const postSignedSalesFee = Effect.fn("Sales.postSignedFee")(function* (
  actor: StaffActor,
  row: typeof instructions.$inferSelect,
) {
  if (row.kind !== "sales" || !row.signedAt) return
  const terms = yield* decodeStored(SalesTerms, { table: "instructions", rowId: row.id })(
    row.terms,
  ).pipe(
    Effect.catch(() =>
      preconditionFailed("INVALID_TRANSITION", "Check the sales fee terms before signing."),
    ),
  )
  if (!terms.upfrontFeePence) return
  const partyId = row.ownerPartyIds[0]
  if (!partyId)
    return yield* preconditionFailed("INVALID_TRANSITION", "Identify the vendor before signing.")
  const totals = calculateFee(terms.upfrontFeePence, {
    feeType: "fixed",
    fixedFeePence: terms.upfrontFeePence,
    feeRatePpm: 0,
    vatType: terms.vatType,
    vatRateBps: SALES.vatRateBps,
  })
  const dueDate = londonDate(row.signedAt)
  yield* Effect.gen(function* () {
    const ctx = yield* access(actor, row.branchId)
    if (ctx.organisationId !== row.organisationId) return yield* denied()
    return yield* once(
      ctx,
      "sales:upfront:" + row.id,
      "sales_upfront_fee",
      { partyId, dueDate, ...totals },
      Effect.gen(function* () {
        const db = yield* Database
        const vendor = yield* db.query.parties
          .findFirst({ where: { id: partyId, organisationId: ctx.organisationId } })
          .pipe(Effect.orDie)
        if (!vendor) return yield* missing("Vendor")
        yield* propertyLock(ctx, row.propertyId)
        const totalPence = BigInt(totals.grossPence)
        const vatPence = BigInt(totals.vatPence)
        return yield* issue(
          ctx,
          {
            propertyId: row.propertyId,
            linkedId: row.id,
            partyId,
            kind: "sales_upfront_fee",
            dueDate,
            description: "Sales instruction " + row.reference + " upfront fee",
            totalPence,
            vatPence,
          },
          [
            debit("sales_receivable", totalPence, undefined, partyId),
            credit("agency_commission", BigInt(totals.netPence)),
            credit("vat_control", vatPence),
          ],
        )
      }),
    )
  }).pipe(
    Effect.mapError((error) =>
      error.status === 403
        ? new Forbidden({
            reason:
              "An accounts user, manager or administrator must record a signature with an upfront fee.",
          })
        : new PreconditionFailed({
            code: "INVALID_TRANSITION",
            message: error.message,
            details: [],
            gates: [],
            riskCodes: [],
          }),
    ),
  )
})
