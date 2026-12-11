import { assert, describe, it, layer } from "@effect/vitest"
import { Effect, Schema } from "effect"
import { Charge, Day, Journal } from "@proply/contracts/accounting"
import { OrganisationId } from "@proply/contracts/appraisal"
import { Database } from "@proply/db"
import { hasDatabase } from "../appraisal/services/test-fixtures"
import { ScenarioServices } from "../appraisal/services/test-scenarios"
import { withBooks } from "./fixtures"
import {
  balanced,
  cash,
  credit,
  debit,
  getAvailableBalance,
  postJournal,
  reverseJournal,
  vatAmounts,
} from "./ledger"

it("rounds VAT with exact integer arithmetic and validates calendar days", () => {
  assert.deepEqual(vatAmounts(3n, "standard", true), { net: 3n, vat: 0n, gross: 3n })
  assert.equal(vatAmounts(10n, "reduced", false).vat, 1n)
  assert.equal(vatAmounts(9007199254740993n, "standard", false).vat, 1801439850948199n)
  assert.isFalse(Schema.is(Day)("2026-02-29"))
  assert.isTrue(Schema.is(Day)("2028-02-29"))
  assert.isFalse(balanced([debit("tenant_receivable", 3n), credit("landlord_payable", 2n)]))
  for (const days of [365, 366])
    assert.isTrue(Schema.is(Charge.fields.showInArrearsAfterDays)(days))
})
describe.skipIf(!hasDatabase)("ledger", () =>
  layer(ScenarioServices(), { excludeTestServices: true })("posting", (test) => {
    test.effect(
      "replays exactly, rejects changed keys and unauthorised branches, guards the float and mirrors cash",
      () =>
        withBooks(({ actor, branchId, propertyId, tenancyId }) =>
          Effect.gen(function* () {
            const input: Journal = {
              branchId,
              propertyId,
              tenancyId,
              sourceType: "opening",
              sourceId: "opening",
              description: "Opening",
              entryDate: "2026-01-01",
              idempotencyKey: "one",
              lines: [cash("client_account", 100001n), credit("landlord_payable", 100001n)],
            }
            assert.deepEqual(
              Schema.decodeUnknownSync(Journal)(Schema.encodeSync(Journal)(input)),
              input,
            )
            const entry = yield* postJournal(actor, input)
            assert.deepEqual(yield* postJournal(actor, input), entry)
            assert.equal(
              (yield* Effect.flip(postJournal(actor, { ...input, description: "Changed" }))).status,
              409,
            )
            assert.equal(
              (yield* Effect.flip(postJournal({ ...actor, branchIds: [] }, input))).status,
              403,
            )
            assert.equal(
              (yield* Effect.flip(
                postJournal({ ...actor, organisationId: OrganisationId.make("wrong") }, input),
              )).status,
              404,
            )
            assert.equal(
              (yield* Effect.flip(postJournal({ ...actor, role: "valuer" }, input))).status,
              403,
            )
            assert.equal(
              (yield* getAvailableBalance(actor, { propertyId, branchId })).availablePence,
              80001n,
            )
            assert.equal(
              (yield* Effect.flip(
                postJournal(actor, {
                  ...input,
                  idempotencyKey: "overdraw",
                  sourceType: "landlord_payout",
                  lines: [debit("landlord_payable", 90000n), cash("client_account", -90000n)],
                }),
              )).status,
              412,
            )
            yield* reverseJournal(actor, {
              branchId,
              entryId: entry.id,
              idempotencyKey: "two",
              reason: "Returned",
            })
            assert.equal(
              (yield* getAvailableBalance(actor, { propertyId, branchId })).clearedPence,
              0n,
            )
            const db = yield* Database
            assert.equal((yield* db.query.bankPayments.findMany({ where: { branchId } })).length, 2)
            assert.equal(
              (yield* db.query.journalEntries.findMany({ where: { branchId } })).length,
              2,
            )
            assert.equal(
              (yield* db.query.outboxEvents.findMany({ where: { branchId, entity: "ledger" } }))
                .length,
              2,
            )
          }),
        ),
    )
  }),
)
