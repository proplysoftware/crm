import { assert, describe, layer } from "@effect/vitest"
import { Effect } from "effect"
import { Database, eq, tenancies } from "@proply/db"
import { hasDatabase } from "../appraisal/services/test-fixtures"
import { ScenarioServices } from "../appraisal/services/test-scenarios"
import { withBooks } from "./fixtures"
import { applyRentChange, createCharge, listTenancyInvoices, outstandingRent } from "./index"

describe.skipIf(!hasDatabase)("final rent", () =>
  layer(ScenarioServices(), { excludeTestServices: true })("inclusive", (test) => {
    for (const [vacate, expected] of [
      ["2026-01-01", 3562n],
      ["2026-01-14", 49864n],
    ] as const) {
      test.effect("caps a four-week demand through " + vacate + " and restores exactly once", () =>
        withBooks(({ actor, tenancyId, propertyId, organisationId, branchId }) =>
          Effect.gen(function* () {
            const db = yield* Database
            yield* db
              .update(tenancies)
              .set({ vacateDate: vacate, status: "ending" })
              .where(eq(tenancies.id, tenancyId))
            const common = { branchId, tenancyId }
            const input = {
              ...common,
              amountPence: 100001n,
              kind: "rent_demand" as const,
              dueDate: "2026-01-01",
              vat: "exempt" as const,
              description: "Rent demand",
              idempotencyKey: "period",
              inclusive: true,
            }
            const a = yield* createCharge(actor, input)
            assert.deepEqual(yield* createCharge(actor, input), a)
            assert.equal((yield* listTenancyInvoices(actor, common))[0]?.periodEndDate, vacate)
            assert.equal((yield* outstandingRent(actor, common))[0]?.balancePence, expected)
            assert.equal(
              (yield* Effect.flip(
                createCharge(actor, { ...input, idempotencyKey: "next", dueDate: "2026-01-29" }),
              )).status,
              422,
            )
            yield* db
              .update(tenancies)
              .set({ vacateDate: null, status: "active" })
              .where(eq(tenancies.id, tenancyId))
            const change = {
              ...common,
              propertyId,
              organisationId,
              caseId: "notice",
              revisionId: "withdrawal",
              previousRentPence: expected,
              newRentPence: 100001n,
              effectiveDate: "2026-01-01",
              transition: [],
              previousFeePence: 0n,
              previousVatPence: 0n,
              feePence: 0n,
              vatPence: 0n,
              reverses: null,
            }
            yield* applyRentChange(actor, change)
            yield* applyRentChange(actor, change)
            const due = yield* outstandingRent(actor, common)
            assert.equal(
              due.reduce((n, b) => n + b.balancePence, 0n),
              100001n,
            )
          }),
        ),
      )
    }
  }),
)
