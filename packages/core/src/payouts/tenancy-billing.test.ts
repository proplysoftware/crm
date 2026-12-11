import { assert, describe, layer } from "@effect/vitest"
import { Effect } from "effect"
import type { Charge, Receipt } from "@proply/contracts/accounting"
import { Database, eq, tenancies } from "@proply/db"
import { billDueRent } from "../accounting/jobs"
import {
  configureBilling,
  listTenancyInvoices,
  createCharge,
  outstandingRent,
  recordReceipt,
} from "../accounting"
import { withBooks } from "../accounting/fixtures"
import { hasDatabase } from "../appraisal/services/test-fixtures"
import { ScenarioServices } from "../appraisal/services/test-scenarios"
import { firstDemand, getTenancy } from "../lettings"
import { ledger } from "./ledger"

describe.skipIf(!hasDatabase)("rent collection and landlord statements", () =>
  layer(ScenarioServices(), { excludeTestServices: true })("tenancy billing", (test) => {
    test.effect(
      "collects the last occupied day once when a scheduled demand falls on move-out",
      () =>
        withBooks(({ actor, branchId, tenancyId, propertyId }) =>
          Effect.gen(function* () {
            const db = yield* Database
            const account = { branchId, tenancyId }
            const due = "2026-01-01"
            yield* db
              .update(tenancies)
              .set({ status: "ending", vacateDate: due })
              .where(eq(tenancies.id, tenancyId))
            yield* configureBilling(actor, {
              ...account,
              idempotencyKey: "last-rent",
              feeBps: 0,
              vatRegistered: false,
              autoBill: true,
            })
            yield* billDueRent()
            yield* billDueRent()
            const invoices = yield* listTenancyInvoices(actor, account)
            assert.lengthOf(invoices, 1)
            assert.equal(invoices[0]?.periodStartDate, due)
            assert.equal(invoices[0]?.periodEndDate, due)
            assert.equal(invoices[0]?.totalPence, 3562n)
            assert.isNull((yield* getTenancy(actor, tenancyId)).nextRentDueDate)
            const receipt: Receipt = {
              ...account,
              kind: "rent_receipt",
              idempotencyKey: "last-payment",
              reference: "Final day",
              paymentDate: due,
              amountPence: 3562n,
            }
            yield* recordReceipt(actor, receipt)
            yield* recordReceipt(actor, receipt)
            assert.isEmpty(yield* outstandingRent(actor, account))
            const items = yield* ledger.items(actor, { branchId, propertyId })
            assert.deepEqual(
              items.filter((item) => item.kind === "rent").map((item) => item.amountPence),
              [3562n],
            )
          }),
        ),
    )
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
