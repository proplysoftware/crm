import { assert, describe, layer } from "@effect/vitest"
import { Effect } from "effect"
import { hasDatabase } from "../appraisal/services/test-fixtures"
import { ScenarioServices } from "../appraisal/services/test-scenarios"
import { withBooks } from "./fixtures"
import {
  applyRentChange,
  createCharge,
  recordReceipt,
  listStatementItems,
  postSalesCharge,
  postMaintenanceInvoice,
  adjustMaintenanceRecharge,
  getTenancyBalances,
} from "./index"

describe.skipIf(!hasDatabase)("cross-workflow accounting", () =>
  layer(ScenarioServices(), { excludeTestServices: true })("charges", (test) => {
    test.effect(
      "combines a vacant-period supplier bill with rent, honours split liability and rejects over-credit",
      () =>
        withBooks(({ actor, branchId, organisationId, tenancyId, propertyId, owner }) =>
          Effect.gen(function* () {
            const common = { branchId, propertyId }
            const dueDate = "2026-01-01"
            const work = {
              ...common,
              idempotencyKey: "supplier",
              blockId: null,
              tenancyId: null,
              landlordId: owner,
              workOrderId: "wo",
              contractorId: "supplier",
              supplierInvoiceNumber: "ref",
              documentId: "doc",
              entryDate: dueDate,
              netPence: 10000n,
              vatPence: 2000n,
              landlordPence: 12000n,
              tenantPence: 0n,
              agencyPence: 0n,
              blockPence: 0n,
              costCodeId: null,
              markupNetPence: 0n,
              markupVatPence: 0n,
            }
            const posted = yield* postMaintenanceInvoice(actor, work)
            assert.deepEqual(yield* postMaintenanceInvoice(actor, work), posted)
            yield* createCharge(actor, {
              tenancyId,
              branchId,
              idempotencyKey: "rent",
              kind: "rent_demand",
              dueDate,
              amountPence: 100001n,
              description: "Rent",
              vat: "exempt",
              inclusive: true,
            })
            const change = {
              ...common,
              organisationId,
              tenancyId,
              effectiveDate: dueDate,
              caseId: "change",
              revisionId: "one",
              previousRentPence: 100001n,
              newRentPence: 110001n,
              previousFeePence: 0n,
              previousVatPence: 0n,
              feePence: 0n,
              vatPence: 0n,
              reverses: null,
              transition: [],
            }
            yield* applyRentChange(actor, change)
            yield* applyRentChange(actor, change)
            assert.equal(
              (yield* getTenancyBalances(actor, { branchId, tenancyId })).tenantPence,
              110001n,
            )
            yield* recordReceipt(actor, {
              branchId,
              tenancyId,
              kind: "rent_receipt",
              reference: "January",
              paymentDate: dueDate,
              amountPence: 100001n,
              idempotencyKey: "payment",
            })
            const items = yield* listStatementItems(actor, common)
            assert.equal(items.length, 2)
            assert.isTrue(items.some((i) => i.tenancyId === null && i.amountPence === 12000n))
            const split = yield* postMaintenanceInvoice(actor, {
              ...work,
              tenancyId,
              supplierInvoiceNumber: "split",
              landlordPence: 0n,
              tenantPence: 12000n,
              idempotencyKey: "split",
            })
            yield* adjustMaintenanceRecharge(actor, {
              branchId,
              idempotencyKey: "waive",
              tenantInvoiceId: split.tenantInvoiceId ?? "",
              action: "waived",
              creditPence: 12000n,
              reason: "Agency cost",
            })
            const sales = {
              ...common,
              organisationId,
              propertySaleId: "sale",
              partyId: owner,
              netPence: 1000n,
              vatPence: 200n,
              dueDate,
              reference: "Sale",
              currencyCode: "GBP" as const,
            }
            const bill = yield* postSalesCharge(actor, {
              ...sales,
              kind: "sales_commission",
              idempotencyKey: "sale",
            })
            const note = { ...sales, kind: "sales_credit" as const, originalChargeId: bill.id }
            yield* postSalesCharge(actor, { ...note, idempotencyKey: "credit" })
            assert.equal(
              (yield* Effect.flip(postSalesCharge(actor, { ...note, idempotencyKey: "again" })))
                .status,
              422,
            )
          }),
        ),
    )
  }),
)
