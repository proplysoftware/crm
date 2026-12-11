import { assert, describe, layer } from "@effect/vitest"
import { Effect } from "effect"
import { hasDatabase } from "../appraisal/services/test-fixtures"
import { ScenarioServices } from "../appraisal/services/test-scenarios"
import { withBooks } from "./fixtures"
import {
  applyAbatement,
  applyRentChange,
  configureBilling,
  createCharge,
  getTenancyBalances,
  listStatementItems,
  outstandingRent,
  recordReceipt,
  reverseReceipt,
  activateScheduledAbatement,
  setRentAbatement,
} from "./index"
import { billDueRent } from "./jobs"

describe.skipIf(!hasDatabase)("rent credits", () =>
  layer(ScenarioServices(), { excludeTestServices: true })("holds", (test) => {
    test.effect(
      "holds scheduled and manual demands until return and applies covered days once",
      () =>
        withBooks(({ actor, organisationId, branchId, tenancyId }) =>
          Effect.gen(function* () {
            const loc = { branchId, tenancyId }
            yield* configureBilling(actor, {
              ...loc,
              idempotencyKey: "cfg",
              autoBill: true,
              vatRegistered: true,
              feeBps: 1000,
            })
            const a = {
              ...loc,
              organisationId,
              decantId: "case",
              startDate: "2026-01-08",
              endDate: null,
              percentBps: 10000,
              permanent: false,
            }
            yield* activateScheduledAbatement(a)
            yield* billDueRent()
            assert.lengthOf(yield* outstandingRent(actor, loc), 0)
            const charge = {
              ...loc,
              kind: "rent_demand" as const,
              amountPence: 100001n,
              dueDate: "2026-01-01",
              description: "Rent",
              idempotencyKey: "rent",
              vat: "exempt" as const,
              inclusive: true,
            }
            assert.equal((yield* Effect.flip(createCharge(actor, charge))).status, 409)
            const ended = { ...a, endDate: "2026-01-22" }
            yield* setRentAbatement(actor, ended)
            yield* setRentAbatement(actor, ended)
            yield* activateScheduledAbatement(a)
            yield* billDueRent()
            assert.equal((yield* outstandingRent(actor, loc))[0]?.balancePence, 50001n)
          }),
        ),
    )
    test.effect(
      "applies exact revision fee and VAT to a paid supplement without a second fixed fee",
      () =>
        withBooks(({ actor, tenancyId, propertyId, organisationId, branchId }) =>
          Effect.gen(function* () {
            const common = { branchId, tenancyId }
            const dueDate = "2026-01-01"
            yield* configureBilling(actor, {
              ...common,
              idempotencyKey: "config",
              feeBps: 1000,
              autoBill: true,
              vatRegistered: true,
            })
            yield* createCharge(actor, {
              ...common,
              idempotencyKey: "rent",
              kind: "rent_demand",
              description: "Rent",
              amountPence: 100001n,
              dueDate,
              inclusive: true,
              vat: "exempt",
            })
            const receipt = {
              ...common,
              paymentDate: dueDate,
              reference: "Bank",
              kind: "rent_receipt" as const,
              idempotencyKey: "bank",
              amountPence: 100001n,
            }
            yield* recordReceipt(actor, receipt)
            const change = {
              ...common,
              propertyId,
              organisationId,
              caseId: "case",
              revisionId: "fixed",
              effectiveDate: dueDate,
              previousRentPence: 100001n,
              newRentPence: 120001n,
              previousFeePence: 10000n,
              feePence: 10000n,
              previousVatPence: 2000n,
              vatPence: 2000n,
              reverses: null,
              transition: [],
            }
            yield* applyRentChange(actor, change)
            yield* recordReceipt(actor, {
              ...receipt,
              amountPence: 20000n,
              idempotencyKey: "topup",
            })
            const fees = () =>
              listStatementItems(actor, { branchId, propertyId }).pipe(
                Effect.map((items) =>
                  items.filter((i) => i.kind === "fee").reduce((n, i) => n + i.amountPence, 0n),
                ),
              )
            assert.equal(yield* fees(), 12000n)
            yield* applyRentChange(actor, {
              ...change,
              previousRentPence: 120001n,
              newRentPence: 120001n,
              revisionId: "revised",
              feePence: 9000n,
              vatPence: 1800n,
            })
            assert.equal(yield* fees(), 10800n)
          }),
        ),
    )
    for (const mode of ["abatement", "reverse", "withdraw"] as const)
      test.effect("repairs cleared fees and protects tenant credit on " + mode, () =>
        withBooks(({ actor, organisationId, propertyId, tenancyId, branchId }) =>
          Effect.gen(function* () {
            const loc = { branchId, tenancyId }
            const dueDate = "2026-01-01"
            yield* configureBilling(actor, {
              ...loc,
              idempotencyKey: "cfg",
              autoBill: true,
              vatRegistered: true,
              feeBps: 1000,
            })
            const { id } = yield* createCharge(actor, {
              ...loc,
              kind: "rent_demand",
              amountPence: 100001n,
              dueDate,
              description: "Rent",
              idempotencyKey: "rent",
              vat: "exempt",
              inclusive: true,
            })
            const payment = yield* recordReceipt(actor, {
              ...loc,
              amountPence: 100001n,
              kind: "rent_receipt",
              paymentDate: dueDate,
              reference: "Rent",
              idempotencyKey: "receive",
            })
            const fees = () =>
              listStatementItems(actor, { branchId, propertyId }).pipe(
                Effect.map((rows) =>
                  rows
                    .filter((r) => r.kind === "fee")
                    .reduce(
                      (s, r) => ({ amount: s.amount + r.amountPence, vat: s.vat + r.vatPence }),
                      { amount: 0n, vat: 0n },
                    ),
                ),
              )
            const change = {
              ...loc,
              organisationId,
              propertyId,
              revisionId: "credit",
              caseId: "case",
              effectiveDate: dueDate,
              previousRentPence: 100001n,
              newRentPence: 50001n,
              previousFeePence: 10000n,
              previousVatPence: 2000n,
              feePence: 5000n,
              vatPence: 1000n,
              transition: [],
              reverses: null,
            }
            if (mode === "abatement")
              yield* applyAbatement(actor, {
                ...loc,
                invoiceId: id,
                amountPence: 50000n,
                idempotencyKey: "credit",
                reason: "Return",
              })
            else yield* applyRentChange(actor, change)
            assert.deepEqual(yield* fees(), { amount: 6000n, vat: 1000n })
            assert.equal((yield* getTenancyBalances(actor, loc)).suspensePence, 50000n)
            if (mode === "reverse") {
              const reverse = {
                branchId,
                paymentId: payment.id,
                idempotencyKey: "reverse",
                reason: "Bank returned the payment",
              }
              const result = yield* reverseReceipt(actor, reverse)
              assert.deepEqual(yield* reverseReceipt(actor, reverse), result)
              assert.equal((yield* outstandingRent(actor, loc))[0]?.balancePence, 50001n)
              const balances = yield* getTenancyBalances(actor, loc)
              assert.equal(balances.suspensePence, 0n)
              assert.equal(balances.tenantPence, 50001n)
              assert.deepEqual(yield* fees(), { amount: 0n, vat: 0n })
            }
            if (mode === "withdraw") {
              const revert = {
                ...change,
                revisionId: "withdraw",
                reverses: "credit",
                previousRentPence: 50001n,
                newRentPence: 100001n,
                previousFeePence: 5000n,
                previousVatPence: 1000n,
                feePence: 10000n,
                vatPence: 2000n,
              }
              yield* applyRentChange(actor, revert)
              yield* applyRentChange(actor, revert)
              assert.lengthOf(yield* outstandingRent(actor, loc), 0)
              assert.equal((yield* getTenancyBalances(actor, loc)).suspensePence, 0n)
              assert.deepEqual(yield* fees(), { amount: 12000n, vat: 2000n })
            }
          }),
        ),
      )
  }),
)
