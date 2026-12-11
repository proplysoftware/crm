import { assert, describe, layer } from "@effect/vitest"
import { Effect } from "effect"
import { Database, eq, tenancies } from "@proply/db"
import { addLondonDays } from "../appraisal/domain/dates"
import { hasDatabase } from "../appraisal/services/test-fixtures"
import { services, withLetting } from "./fixtures"
import { getHolding } from "./holding"
import { runLettingReminders, startProtection } from "./reminders"
import { getTenancy } from "./tenancy"

describe.skipIf(!hasDatabase)("Lettings deadlines", () =>
  layer(services, { excludeTestServices: true })("deadlines", (test) => {
    test.effect(
      "keeps the entire last protection day available and catches direct ledger receipts",
      () =>
        withLetting((f) =>
          Effect.gen(function* () {
            const { actor, date, organisationId, branchId } = f
            const db = yield* Database
            yield* f.occupy
            const subject = { id: f.tenancyId, reference: "TEN1", organisationId, branchId }
            const received = addLondonDays(date, -29)
            yield* db
              .update(tenancies)
              .set({ depositReceivedAt: new Date(received), tdpDeadlineAt: date })
              .where(eq(tenancies.id, f.tenancyId))
            yield* startProtection(subject, received)
            yield* runLettingReminders()
            assert.isFalse((yield* getTenancy(actor, f.tenancyId)).tdpStatutoryBreach)
            const rows = yield* db.query.lettingReminders.findMany({
              where: { subjectId: f.tenancyId, kind: "breach" },
            })
            assert.equal(rows[0]?.dueOn, addLondonDays(date, 1))
          }),
        ),
    )
    test.effect(
      "starts missing reminders for a deposit paid directly in accounts and escalates once",
      () =>
        withLetting((f) =>
          Effect.gen(function* () {
            const db = yield* Database
            yield* f.occupy
            yield* db
              .update(tenancies)
              .set({
                depositReceivedAt: new Date(addLondonDays(f.date, -30)),
                tdpDeadlineAt: addLondonDays(f.date, -1),
              })
              .where(eq(tenancies.id, f.tenancyId))
            yield* runLettingReminders()
            assert.isTrue((yield* getTenancy(f.actor, f.tenancyId)).tdpStatutoryBreach)
            const rows = () =>
              db.query.lettingReminders.findMany({ where: { subjectId: f.tenancyId } })
            const before = yield* rows()
            yield* runLettingReminders()
            assert.deepEqual(yield* rows(), before)
          }),
        ),
    )
    test.effect("expires a holding payment, rejects retention after expiry and refunds once", () =>
      withLetting((f) =>
        Effect.gen(function* () {
          const { act, proposal, listingId, date } = f
          const { id } = yield* act({ _tag: "createApplication", listingId, ...proposal })
          yield* act({
            _tag: "recordHoldingDeposit",
            id,
            version: 1,
            receivedOn: addLondonDays(date, -14),
            amountPence: 10000n,
            paymentReference: "receipt",
          })
          yield* runLettingReminders()
          const hd = yield* getHolding(id)
          assert.equal(hd?.status, "refund_due")
          assert.equal(hd?.refundDue, addLondonDays(date, 6))
          yield* Effect.flip(
            act({
              _tag: "closeApplication",
              id,
              version: 3,
              retain: true,
              cause: "applicant_withdrew",
              reason: "Withdrawn",
              groundEvidence: "email",
              reopenListing: true,
            }),
          )
          const refund = {
            _tag: "refundHolding",
            id,
            version: 3,
            paymentReference: "refund",
          } as const
          const key = crypto.randomUUID()
          yield* act(refund, key)
          yield* act(refund, key)
          yield* Effect.flip(act({ ...refund, version: 4 }))
          assert.equal((yield* getHolding(id))?.status, "refunded")
        }),
      ),
    )
    test.effect("blocks landlord retention and requires notice before retaining", () =>
      withLetting((f) =>
        Effect.gen(function* () {
          const { act, proposal, listingId, date } = f
          const { id } = yield* act({ _tag: "createApplication", listingId, ...proposal })
          yield* act({
            _tag: "recordHoldingDeposit",
            id,
            version: 1,
            receivedOn: date,
            amountPence: 10000n,
            paymentReference: "receipt",
          })
          const action = {
            _tag: "closeApplication",
            id,
            version: 2,
            retain: true,
            cause: "applicant_withdrew",
            reason: "Withdrawn",
            groundEvidence: "email",
            reopenListing: true,
          } as const
          yield* Effect.flip(act({ ...action, cause: "landlord_term_change" }))
          yield* act(action)
          const pending = yield* getHolding(id)
          assert.equal(pending?.status, "notice_due")
          yield* act({ _tag: "serveRetentionNotice", id, version: 3, evidence: "signed delivery" })
          assert.equal((yield* getHolding(id))?.status, "retained_for_default")
        }),
      ),
    )
  }),
)
