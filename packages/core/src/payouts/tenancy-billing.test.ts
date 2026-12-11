import { assert, describe, layer } from "@effect/vitest"
import { Effect } from "effect"
import type { Charge, Receipt } from "@proply/contracts/accounting"
import { createCharge, outstandingRent, recordReceipt } from "../accounting"
import { withBooks } from "../accounting/fixtures"
import { hasDatabase } from "../appraisal/services/test-fixtures"
import { ScenarioServices } from "../appraisal/services/test-scenarios"
import { firstDemand, getTenancy } from "../lettings"
import { ledger } from "./ledger"

describe.skipIf(!hasDatabase)("rent collection and landlord statements", () =>
  layer(ScenarioServices(), { excludeTestServices: true })("tenancy billing", (test) => {
    test.effect(
      "bills a four-week interval once and exposes the cleared rent to one statement",
      () =>
        withBooks(({ actor, branchId, tenancyId, propertyId }) =>
          Effect.gen(function* () {
            const tenancy = yield* getTenancy(actor, tenancyId)
            const demand = firstDemand(tenancyId, tenancy.firstRentDueDate, tenancy)
            const account = { branchId, tenancyId }
            const property = { branchId, propertyId }
            const charge: Charge = {
              ...account,
              kind: "rent_demand",
              description: "First rent",
              idempotencyKey: demand.idempotencyKey,
              amountPence: demand.amountPence,
              dueDate: demand.dueDate,
              vat: "exempt",
              inclusive: true,
            }
            const invoice = yield* createCharge(actor, charge)
            assert.deepEqual(yield* createCharge(actor, charge), invoice)
            assert.equal((yield* getTenancy(actor, tenancyId)).nextRentDueDate, "2026-01-29")
            assert.equal((yield* outstandingRent(actor, account))[0]?.balancePence, 100001n)
            assert.equal((yield* ledger.balance(actor, property)).availablePence, 0n)
            const payment: Receipt = {
              ...account,
              kind: "rent_receipt",
              idempotencyKey: "first-receipt",
              reference: "January rent",
              paymentDate: demand.dueDate,
              amountPence: demand.amountPence,
            }
            const receipt = yield* recordReceipt(actor, payment)
            assert.deepEqual(yield* recordReceipt(actor, payment), receipt)
            assert.isEmpty(yield* outstandingRent(actor, account))
            const funds = yield* ledger.balance(actor, property)
            assert.equal(funds.clearedPence, 100001n)
            assert.equal(funds.availablePence, 100001n - tenancy.lettingMinimumBalancePence)
            const items = yield* ledger.items(actor, property)
            const rent = items.filter((item) => item.kind === "rent")
            assert.lengthOf(rent, 1)
            assert.equal(rent[0]?.tenancyId, tenancyId)
            assert.equal(rent[0]?.amountPence, 100001n)
            const claim = {
              ...property,
              itemIds: rent.map((item) => item.id),
              statementId: "first",
            }
            yield* Effect.flip(ledger.claim({ ...actor, branchIds: [] }, claim))
            yield* ledger.claim(actor, claim)
            yield* Effect.flip(ledger.claim(actor, { ...claim, statementId: "second" }))
            assert.isFalse(
              (yield* ledger.items(actor, property)).some((item) => item.kind === "rent"),
            )
          }),
        ),
    )
  }),
)
