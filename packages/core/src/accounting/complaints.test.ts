import { assert, describe, it, layer } from "@effect/vitest"
import { Effect } from "effect"
import { Database } from "@proply/db"
import { hasDatabase } from "../appraisal/services/test-fixtures"
import { ScenarioServices, staffActor } from "../appraisal/services/test-scenarios"
import { withBooks } from "./fixtures"
import {
  complaintCommand,
  listComplaints,
  complaintPack,
  hasComplaintHold,
  accountsView,
  pendingAccountingRequests,
  processAccountingRequest,
} from "./index"
import { deadlines, sweepComplaints } from "./complaints"

it("skips regional holidays and weekends without extending the eight-week clock", () => {
  assert.equal(deadlines("2026-12-23", "england_wales").ackDue, "2026-12-30")
  assert.equal(deadlines("2026-12-31", "scotland").ackDue, "2027-01-07")
  assert.equal(deadlines("2026-12-31", "england_wales").ackDue, "2027-01-06")
  assert.equal(deadlines("2026-12-31", "scotland").finalDue, "2027-02-25")
})
describe.skipIf(!hasDatabase)("complaints", () =>
  layer(ScenarioServices(), { excludeTestServices: true })("complaints", (test) => {
    test.effect(
      "requires an independent reviewer, enforces approval limits and permanently closes an award",
      () =>
        withBooks((org) =>
          Effect.gen(function* () {
            const { branchId, actor, propertyId } = org
            const reviewer = yield* staffActor(org, "reviewer", "manager")
            const intake = {
              branchId,
              idempotencyKey: "log",
              action: "log" as const,
              category: "maintenance" as const,
              contact: "Resident",
              summary: "Water ingress",
              receivedAt: "2026-01-07T09:00:00.000Z",
              channel: "email" as const,
              parentComplaintId: null,
              linkedEntityId: propertyId,
            }
            const { id } = yield* complaintCommand(actor, intake)
            const c = { branchId, complaintId: id }
            assert.isTrue(yield* hasComplaintHold(actor, intake))
            yield* sweepComplaints()
            const before = (yield* listComplaints(actor, branchId)).cases[0]
            yield* sweepComplaints()
            assert.equal(
              (yield* listComplaints(actor, branchId)).cases[0]?.events.length,
              before?.events.length,
            )
            yield* complaintCommand(actor, {
              ...c,
              action: "acknowledge",
              investigatorUserId: actor.userId,
              evidence: "ACK",
              idempotencyKey: "ack",
            })
            yield* complaintCommand(actor, {
              ...c,
              action: "investigate",
              detail: "Survey",
              idempotencyKey: "start",
            })
            yield* complaintCommand(actor, {
              ...c,
              action: "stage_1",
              findings: "Leak confirmed",
              rootCause: "Roof",
              evidence: "Response",
              idempotencyKey: "one",
            })
            const action = {
              ...c,
              idempotencyKey: "work",
              action: "remedial_work" as const,
              detail: "Repair the roof",
            }
            yield* complaintCommand(actor, action)
            yield* complaintCommand(actor, action)
            const query = { branchId, kind: "agency_remedial_work" as const }
            assert.equal(
              (yield* Effect.flip(pendingAccountingRequests({ ...actor, role: "accounts" }, query)))
                .status,
              403,
            )
            const pending = yield* pendingAccountingRequests(actor, query)
            assert.lengthOf(pending, 1)
            const input = { ...query, id: pending[0]?.id ?? "" }
            const run = () =>
              processAccountingRequest(actor, input, (w) => {
                assert.equal(w.detail, action.detail)
                assert.equal(w.linkedEntityId, propertyId)
                return Effect.succeed({ id: "maintenance_issue" })
              })
            yield* Effect.flip(
              processAccountingRequest(actor, input, () => Effect.fail("downstream unavailable")),
            )
            assert.lengthOf(yield* pendingAccountingRequests(actor, query), 1)
            const applied = yield* run()
            assert.deepEqual(
              yield* processAccountingRequest(actor, input, () => Effect.die("ran twice")),
              applied,
            )
            assert.lengthOf(yield* pendingAccountingRequests(actor, query), 0)
            assert.equal(
              (yield* listComplaints(actor, branchId)).cases[0]?.events.find(
                (e) => e.action === "remedial_work",
              )?.work?.resultId,
              applied.id,
            )
            const escalation = {
              ...c,
              action: "escalate" as const,
              reason: "New evidence",
              idempotencyKey: "escalate",
            }
            assert.equal(
              (yield* Effect.flip(
                complaintCommand(actor, { ...escalation, reviewerUserId: actor.userId }),
              )).code,
              "INDEPENDENCE",
            )
            yield* complaintCommand(actor, { ...escalation, reviewerUserId: reviewer.userId })
            const response = {
              ...c,
              action: "final" as const,
              scheme: "tpo" as const,
              evidence: "Letter",
              referralNoticeIncluded: true as const,
              idempotencyKey: "review",
            }
            assert.equal((yield* Effect.flip(complaintCommand(actor, response))).status, 403)
            yield* complaintCommand(reviewer, response)
            yield* complaintCommand(actor, {
              ...c,
              action: "refer",
              scheme: "tpo",
              caseId: "TPO1",
              idempotencyKey: "refer",
            })
            const award = {
              ...c,
              action: "adjudicate" as const,
              outcome: "upheld" as const,
              directions: "Award fulfilled",
              amountPence: 10000n,
              evidence: "Office transfer 141",
              idempotencyKey: "close",
            }
            assert.equal((yield* Effect.flip(complaintCommand(reviewer, award))).status, 403)
            yield* complaintCommand(actor, award)
            yield* complaintCommand(actor, award)
            assert.isFalse(yield* hasComplaintHold(actor, intake))
            const view = yield* accountsView(actor, branchId)
            assert.equal(view.banks.find((b) => b.bank === "office_account")?.balance, -10000n)
            assert.equal(view.banks.find((b) => b.bank === "client_account")?.balance, 0n)
            const closed = (yield* listComplaints(actor, branchId)).cases[0]
            assert.equal(closed?.status, "adjudicated_closed")
            assert.equal(closed?.finalDue, before?.finalDue)
            assert.equal(
              (yield* Effect.flip(complaintCommand(actor, { ...award, idempotencyKey: "repeat" })))
                .status,
              409,
            )
            assert.isTrue((yield* complaintPack(actor, branchId, id)).pdf.startsWith("JVBER"))
            const db = yield* Database
            assert.equal((yield* db.query.bankPayments.findMany({ where: { branchId } })).length, 1)
          }),
        ),
    )
  }),
)
