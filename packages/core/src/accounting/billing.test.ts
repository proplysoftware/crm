import { assert, describe, layer } from "@effect/vitest"
import { Effect, Schema } from "effect"
import { AccountsView, type Charge, type Receipt } from "@proply/contracts/accounting"
import { Database } from "@proply/db"
import { hasDatabase } from "../appraisal/services/test-fixtures"
import { ScenarioServices } from "../appraisal/services/test-scenarios"
import { withBooks } from "./fixtures"
import {
  accountsView,
  createCharge,
  configureBilling,
  recordReceipt,
  reverseReceipt,
  reconcileStatement,
  getAvailableBalance,
  allocatePayment,
  outstandingRent,
  remitDeposit,
  listStatementItems,
  claimStatementItems,
  releaseDeposit,
  postJournal,
} from "./index"
import { cash, debit } from "./ledger"

const date = "2026-01-01"
describe.skipIf(!hasDatabase)("tenant accounts", () =>
  layer(ScenarioServices(), { excludeTestServices: true })("billing", (test) => {
    test.effect(
      "credits a property-only landlord top-up without a fee, rejects foreign property and reverses",
      () =>
        withBooks(({ actor, branchId, propertyId }) =>
          Effect.gen(function* () {
            const input = {
              branchId,
              propertyId,
              tenancyId: null,
              kind: "landlord_receipt" as const,
              reference: "TOP-001",
              paymentDate: date,
              idempotencyKey: "topup",
              amountPence: 1000n,
            }
            assert.equal(
              (yield* Effect.flip(recordReceipt(actor, { ...input, propertyId: "unrelated" })))
                .status,
              404,
            )
            const receipt = yield* recordReceipt(actor, input)
            assert.deepEqual(yield* recordReceipt(actor, input), receipt)
            const items = yield* listStatementItems(actor, input)
            assert.lengthOf(items, 1)
            assert.equal(items[0]?.tenancyId, null)
            assert.equal(items[0]?.kind, "landlord_receipt")
            yield* reverseReceipt(actor, {
              branchId,
              paymentId: receipt.id,
              idempotencyKey: "return",
              reason: "Returned",
            })
            assert.equal((yield* getAvailableBalance(actor, input)).clearedPence, 0n)
          }),
        ),
    )
    test.effect(
      "keeps suspense separate, rolls back a bad split and reverses a statement-locked reconciled receipt via a contra",
      () =>
        withBooks(({ actor, branchId, tenancyId, propertyId }) =>
          Effect.gen(function* () {
            const common = { branchId, tenancyId }
            const property = { branchId, propertyId }
            const charge: Charge = {
              ...common,
              idempotencyKey: "rent",
              amountPence: 100001n,
              kind: "rent_demand",
              dueDate: date,
              description: "Rent",
              vat: "exempt",
              inclusive: true,
            }
            yield* configureBilling(actor, {
              ...common,
              idempotencyKey: "config",
              feeBps: 1000,
              vatRegistered: true,
              autoBill: true,
            })
            const rent = yield* createCharge(actor, charge)
            yield* createCharge(actor, {
              ...charge,
              idempotencyKey: "repair",
              kind: "tenant_invoice",
              amountPence: 18000n,
            })
            const view = yield* accountsView(actor, branchId)
            assert.equal(view.tenancies[0]?.nextDue, "2026-01-29")
            assert.equal((yield* getAvailableBalance(actor, property)).clearedPence, 0n)
            const pay: Receipt = {
              ...common,
              idempotencyKey: "pay",
              kind: "rent_receipt",
              reference: "Bank ref",
              paymentDate: date,
              amountPence: 130001n,
            }
            assert.equal(
              (yield* Effect.flip(
                recordReceipt(actor, {
                  ...pay,
                  allocations: [{ invoiceId: rent.id, amountPence: 120000n }],
                }),
              )).status,
              412,
            )
            assert.equal((yield* accountsView(actor, branchId)).payments.length, 0)
            const receipt = yield* recordReceipt(actor, pay)
            assert.deepEqual(yield* recordReceipt(actor, pay), receipt)
            const after = yield* accountsView(actor, branchId)
            assert.equal(after.payments[0]?.unallocatedPence, 12000n)
            assert.equal(
              after.invoices.find((i) => i.kind === "landlord_invoice")?.totalPence,
              12000n,
            )
            assert.equal((yield* getAvailableBalance(actor, property)).availablePence, 98001n)
            assert.equal((yield* outstandingRent(actor, common)).length, 0)
            const items = yield* listStatementItems(actor, property)
            const claim = { ...property, statementId: "one", itemIds: items.map((i) => i.id) }
            yield* claimStatementItems(actor, claim)
            assert.equal(
              (yield* Effect.flip(claimStatementItems(actor, { ...claim, statementId: "two" })))
                .status,
              409,
            )
            const recon = {
              branchId,
              bank: "client_account" as const,
              paymentIds: [receipt.id],
              statementDate: date,
              closingPence: 130001n,
              idempotencyKey: "recon",
              zeroMovement: false,
            }
            assert.equal(
              (yield* Effect.flip(reconcileStatement(actor, { ...recon, closingPence: 0n }))).code,
              "VARIANCE",
            )
            yield* reconcileStatement(actor, recon)
            assert.equal(
              (yield* Effect.flip(
                allocatePayment(actor, {
                  branchId,
                  idempotencyKey: "again",
                  paymentId: receipt.id,
                  allocations: [{ invoiceId: rent.id, amountPence: 1n }],
                }),
              )).code,
              "PAYMENT_LOCKED_RECONCILED",
            )
            yield* reverseReceipt(actor, {
              branchId,
              idempotencyKey: "undo",
              paymentId: receipt.id,
              reason: "Dishonoured",
            })
            const corrected = yield* accountsView(actor, branchId)
            Schema.encodeSync(AccountsView)(corrected)
            assert.equal(corrected.payments.length, 2)
            assert.isTrue(corrected.payments.some((p) => p.reversed && p.reconciled))
            assert.equal((yield* listStatementItems(actor, property)).length, 3)
            assert.equal((yield* outstandingRent(actor, common))[0]?.balancePence, 100001n)
            assert.equal((yield* getAvailableBalance(actor, property)).clearedPence, 0n)
            const db = yield* Database
            const q = db.$client
            const sealed = yield* Effect.result(
              q.withTransaction(q`UPDATE bank_payments SET amount_pence=1 WHERE id=${receipt.id}`),
            )
            assert.isTrue("failure" in sealed)
          }),
        ),
    )
    test.effect(
      "posts a contra and returns a swept fee without reopening the original bank payment",
      () =>
        withBooks(({ actor, tenancyId, branchId, propertyId }) =>
          Effect.gen(function* () {
            const common = { tenancyId, branchId }
            yield* configureBilling(actor, {
              ...common,
              idempotencyKey: "cfg",
              autoBill: false,
              feeBps: 1000,
              vatRegistered: true,
            })
            yield* createCharge(actor, {
              ...common,
              kind: "rent_demand",
              amountPence: 100000n,
              dueDate: date,
              idempotencyKey: "rent",
              description: "Rent",
              vat: "exempt",
              inclusive: true,
            })
            const receipt = yield* recordReceipt(actor, {
              ...common,
              kind: "rent_receipt",
              amountPence: 100000n,
              reference: "Rent",
              paymentDate: date,
              idempotencyKey: "r",
            })
            const fee = (yield* accountsView(actor, branchId)).invoices.find(
              (b) => b.kind === "landlord_invoice",
            )
            yield* postJournal(actor, {
              ...common,
              propertyId,
              sourceType: "agency_fee_transfer",
              sourceId: fee?.id ?? "",
              entryDate: date,
              description: "Sweep",
              idempotencyKey: "sweep",
              lines: [cash("client_account", -12000n), cash("office_account", 12000n)],
            })
            const request = {
              branchId,
              idempotencyKey: "contra",
              paymentId: receipt.id,
              reason: "Returned",
            }
            const result = yield* reverseReceipt(actor, request)
            assert.deepEqual(yield* reverseReceipt(actor, request), result)
            assert.isTrue(
              (yield* accountsView(actor, branchId)).banks.every((b) => b.balance === 0n),
            )
            assert.equal((yield* outstandingRent(actor, common))[0]?.balancePence, 100000n)
          }),
        ),
    )
    test.effect(
      "keeps deposits and unpaid accruals out of available cash and reserves disputed tranches",
      () =>
        withBooks(({ actor, branchId, tenancyId, propertyId }) =>
          Effect.gen(function* () {
            const common = { branchId, tenancyId }
            const charge: Charge = {
              ...common,
              idempotencyKey: "r",
              amountPence: 120000n,
              kind: "rent_demand",
              dueDate: date,
              description: "Rent",
              vat: "exempt",
              inclusive: true,
            }
            const rent = yield* createCharge(actor, charge)
            const deposit = yield* createCharge(actor, {
              ...charge,
              amountPence: 100000n,
              kind: "deposit_invoice",
              idempotencyKey: "dep",
            })
            const pay: Receipt = {
              ...common,
              idempotencyKey: "depCash",
              kind: "deposit_receipt",
              reference: "Deposit",
              paymentDate: date,
              amountPence: 100000n,
            }
            assert.equal(
              (yield* Effect.flip(
                recordReceipt(actor, {
                  ...pay,
                  allocations: [{ invoiceId: rent.id, amountPence: 1n }],
                }),
              )).code,
              "INVALID_ALLOCATION",
            )
            yield* recordReceipt(actor, pay)
            yield* recordReceipt(actor, {
              ...pay,
              kind: "rent_receipt",
              amountPence: 15000n,
              idempotencyKey: "rentCash",
            })
            assert.equal((yield* outstandingRent(actor, common))[0]?.balancePence, 105000n)
            assert.equal(
              (yield* getAvailableBalance(actor, { branchId, propertyId })).clearedPence,
              15000n,
            )
            assert.equal(
              (yield* Effect.flip(
                postJournal(actor, {
                  ...common,
                  propertyId,
                  idempotencyKey: "unsafe",
                  entryDate: date,
                  sourceType: "landlord_payout",
                  sourceId: "payout",
                  description: "Payout",
                  lines: [debit("landlord_payable", 18000n), cash("client_account", -18000n)],
                }),
              )).code,
              "INSUFFICIENT_CLEARED_FUNDS",
            )
            yield* remitDeposit(actor, {
              ...common,
              idempotencyKey: "protect",
              invoiceId: deposit.id,
              scheme: "DPS",
              reference: "123",
              insured: true,
              informationServed: true,
            })
            const tranche = {
              ...common,
              idempotencyKey: "dispute",
              recipient: "disputed" as const,
              scheme: "insured" as const,
              amountPence: 60000n,
              reference: "Case",
            }
            yield* releaseDeposit(actor, tranche)
            assert.equal(
              (yield* Effect.flip(releaseDeposit(actor, { ...tranche, idempotencyKey: "double" })))
                .status,
              409,
            )
            yield* releaseDeposit(actor, {
              ...tranche,
              idempotencyKey: "award",
              recipient: "arrears",
              invoiceId: rent.id,
              fromDispute: true,
            })
            assert.equal((yield* outstandingRent(actor, common))[0]?.balancePence, 45000n)
          }),
        ),
    )
  }),
)
