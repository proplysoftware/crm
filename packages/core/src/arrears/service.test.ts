import { assert, describe, layer } from "@effect/vitest"
import { Effect, Schema } from "effect"
import { Charge } from "@proply/contracts/accounting"
import { OrganisationId, type StaffActor } from "@proply/contracts/appraisal"
import { CaseDetail, Demand, type Action } from "@proply/contracts/arrears"
import {
  arrearsCommands,
  arrearsBankChecks,
  bankAccounts,
  Database,
  eq,
  tenancyParties,
  user,
  parties,
} from "@proply/db"
import { withBooks } from "../accounting/fixtures"
import {
  configureBilling,
  createCharge,
  recordReceipt,
  reverseReceipt,
  getTenancyBalances,
} from "../accounting"
import { hasDatabase } from "../appraisal/services/test-fixtures"
import { ScenarioServices, withScenarioOrganisation } from "../appraisal/services/test-scenarios"
import { defaultPolicy } from "./rules"
import {
  applyArrearsAbatement,
  confirmMorningBankFeed,
  executeArrears,
  reviewTenancy,
  recordRate,
} from "./service"
import { getArrearsCase, listArrears, residentRentAccounts } from "./queries"
import type { TenantScope } from "./store"

const date = (day: string, hour = "10") => new Date(day + "T" + hour + ":00:00Z")
const due = "2026-06-01"
const first = "2026-06-04"
interface Books extends TenantScope {
  actor: StaffActor
  lead: string
}
const setup = Effect.fn(function* (b: Books, delay = 2) {
  const db = yield* Database
  const { actor, tenancyId, branchId, organisationId } = b
  const common = { branchId, tenancyId }
  yield* db
    .update(tenancyParties)
    .set({ dateOfBirth: "1990-01-01" })
    .where(eq(tenancyParties.tenancyId, tenancyId))
    .pipe(Effect.orDie)
  yield* configureBilling(actor, {
    ...common,
    idempotencyKey: "billing",
    feeBps: 0,
    vatRegistered: false,
    autoBill: true,
  })
  const terms = {
    ...common,
    idempotencyKey: "rent",
    kind: "rent_demand",
    dueDate: due,
    description: "June rent",
    amountPence: 100001n,
    vat: "exempt",
    inclusive: true,
    showInArrearsAfterDays: delay,
  } as const
  assert.isTrue(Schema.is(Charge)(terms))
  yield* createCharge(actor, terms)
  yield* createCharge(actor, {
    ...terms,
    idempotencyKey: "extra",
    kind: "tenant_invoice",
    amountPence: 3000n,
    excludeFromArrears: true,
  })
  const bank = yield* db.query.bankAccounts
    .findFirst({ where: { organisationId, branchId, accountType: "client_account" } })
    .pipe(Effect.orDie)
  if (!bank) return yield* Effect.die("Missing bank")
  const check = (day: string) =>
    confirmMorningBankFeed(
      actor,
      { branchId, bankAccountId: bank.id, evidence: "Reconciled", idempotencyKey: "check-" + day },
      date(day),
    )
  const run = (day: string, hour = "10") => reviewTenancy(b, date(day, hour))
  const id = yield* run(first)
  const get = (day = first) => getArrearsCase(actor, id, date(day))
  const execute = (action: Action, key: string, day = first, as = actor) =>
    Effect.gen(function* () {
      const details = yield* get(day)
      const input = { id, version: details.summary.version, action, idempotencyKey: key }
      yield* executeArrears(as, input, date(day))
      return input
    })
  const pay = (amountPence: bigint, paymentDate: string, idempotencyKey: string) =>
    recordReceipt(actor, {
      ...common,
      kind: "rent_receipt",
      paymentDate,
      reference: tenancyId,
      amountPence,
      idempotencyKey,
    })
  const post = (day: string) =>
    Effect.gen(function* () {
      const details = yield* get(day)
      for (const delivery of details.deliveries.filter((d) => d.status === "pending"))
        yield* execute(
          { kind: "post", deliveryId: delivery.id, evidence: "Royal Mail proof" },
          "posted-" + delivery.id,
          day,
        )
    })
  return { id, get, run, check, execute, pay, post }
})
describe.skipIf(!hasDatabase)("arrears on the tenancy master and ledger", () =>
  layer(ScenarioServices(), { excludeTestServices: true })("collections", (test) => {
    test.effect("serialises simultaneous independent confirmations for the same bank and day", () =>
      withScenarioOrganisation((b) =>
        Effect.gen(function* () {
          const db = yield* Database
          const { branchId, organisationId } = b
          const bankAccountId = "bank_" + organisationId
          yield* db
            .insert(bankAccounts)
            .values({ id: bankAccountId, organisationId, branchId, accountType: "client_account" })
            .pipe(Effect.orDie)
          const request = confirmMorningBankFeed(
            b.actor,
            { branchId, bankAccountId, idempotencyKey: "bank", evidence: "Verified statement" },
            date(first),
          )
          const results = yield* Effect.all([request, request], { concurrency: 2 }).pipe(
            Effect.ensuring(
              Effect.gen(function* () {
                yield* db
                  .delete(arrearsCommands)
                  .where(eq(arrearsCommands.organisationId, organisationId))
                  .pipe(Effect.orDie)
                yield* db
                  .delete(arrearsBankChecks)
                  .where(eq(arrearsBankChecks.organisationId, organisationId))
                  .pipe(Effect.orDie)
                yield* db
                  .delete(bankAccounts)
                  .where(eq(bankAccounts.id, bankAccountId))
                  .pipe(Effect.orDie)
              }),
            ),
          )
          assert.equal(results.filter((r) => r.replayed).length, 1)
        }),
      ),
    )
    test.effect("restores one unsent notice after a hold and does not resend confirmed post", () =>
      withBooks((b) =>
        Effect.gen(function* () {
          const x = yield* setup(b)
          yield* x.check(first)
          yield* x.run(first)
          const pause = {
            kind: "hold",
            hold: { reason: "court_stay", reviewDate: "2026-06-10", note: "Order" },
            benefit: null,
          } as const
          const resume = { kind: "release", reason: "court_stay", note: "Lifted" } as const
          yield* x.execute(pause, "stay")
          yield* x.execute(resume, "lift")
          yield* x.run(first)
          yield* x.run(first)
          assert.equal((yield* x.get()).deliveries.filter((d) => d.status === "pending").length, 1)
          yield* x.post(first)
          yield* x.execute(pause, "stay2")
          yield* x.execute(resume, "lift2")
          yield* x.run(first)
          assert.equal((yield* x.get()).deliveries.filter((d) => d.status === "pending").length, 0)
        }),
      ),
    )
    test.effect(
      "honours the decant start and return day, grace instant, branch and manager release",
      () =>
        withBooks((b) =>
          Effect.gen(function* () {
            const x = yield* setup(b)
            const input = {
              organisationId: b.organisationId,
              branchId: b.branchId,
              tenancyId: b.tenancyId,
              decantId: "boundary",
              startDate: first,
              endDate: null,
              percentBps: 2500,
              resumeAfter: null,
              permanent: false,
            }
            assert.equal(
              (yield* Effect.flip(applyArrearsAbatement({ ...input, branchId: "other" })))._tag,
              "ArrearsError",
            )
            yield* applyArrearsAbatement(input)
            yield* x.check(first)
            yield* x.run(first)
            assert.include((yield* x.get()).summary.blockedBy, "decant_rent_abatement")
            const endDate = "2026-06-05"
            const release = {
              kind: "release",
              reason: "decant_rent_abatement",
              note: "Manager review",
            } as const
            yield* applyArrearsAbatement({
              ...input,
              endDate,
              resumeAfter: "2026-06-10T10:00:00.000Z",
              permanent: false,
            })
            assert.equal(
              (yield* Effect.flip(x.execute(release, "early", endDate)))._tag,
              "ArrearsError",
            )
            assert.equal(
              (yield* Effect.flip(x.execute(release, "early", "2026-06-09")))._tag,
              "ArrearsError",
            )
            const day = "2026-06-10"
            yield* x.check(day)
            yield* x.run(day)
            assert.equal((yield* x.get(day)).deliveries.length, 0)
            yield* x.execute(release, "release", day)
            yield* x.run(day)
            assert.equal((yield* x.get(day)).summary.stage, 1)
          }),
        ),
    )
    test.effect(
      "enforces the bank cutoff, serial replay, exact amounts, exclusions and branch access",
      () =>
        withBooks((b) =>
          Effect.gen(function* () {
            const x = yield* setup(b)
            const wait = yield* x.get()
            assert.equal(wait.summary.gate, "waiting")
            assert.equal(wait.summary.status, "current")
            assert.equal(wait.summary.principalPence, 100001n)
            assert.equal(wait.demands.length, 1)
            assert.isTrue(Schema.is(Demand)(wait.demands[0]))
            assert.equal(Schema.encodeSync(CaseDetail)(wait).rentPence, "100001")
            const pm = { ...b.actor, role: "property_manager" as const }
            assert.equal((yield* listArrears(pm, {}, date(first))).items.length, 1)
            assert.equal(
              (yield* Effect.flip(getArrearsCase({ ...pm, branchIds: [] }, x.id)))._tag,
              "Forbidden",
            )
            assert.equal(
              (yield* Effect.flip(
                getArrearsCase({ ...pm, organisationId: OrganisationId.make("elsewhere") }, x.id),
              ))._tag,
              "NotFound",
            )
            assert.equal(
              (yield* Effect.flip(getArrearsCase({ ...pm, role: "valuer" }, x.id)))._tag,
              "Forbidden",
            )
            assert.equal((yield* Effect.flip(getArrearsCase(pm, "missing")))._tag, "NotFound")
            yield* x.check(first)
            yield* x.run(first)
            yield* x.run(first)
            const ready = yield* x.get()
            assert.equal(ready.summary.stage, 1)
            assert.equal(ready.deliveries.length, 1)
            assert.equal(ready.deliveries[0]?.channel, "post")
            const hold = {
              kind: "hold",
              hold: {
                reason: "bank_error_investigation",
                reviewDate: "2026-06-09",
                note: "Bank error",
              },
              benefit: null,
            } as const
            assert.equal((yield* Effect.flip(x.execute(hold, "stop", first, pm)))._tag, "Forbidden")
            const input = yield* x.execute(hold, "stop")
            assert.isTrue((yield* executeArrears(b.actor, input, date(first))).replayed)
            assert.equal(
              (yield* Effect.flip(
                executeArrears(b.actor, { ...input, action: { kind: "sweep" } }, date(first)),
              ))._tag,
              "ArrearsError",
            )
            assert.equal((yield* x.get()).deliveries[0]?.status, "cancelled")
            yield* x.run("2026-06-05", "14")
            assert.equal((yield* x.get("2026-06-05")).summary.gate, "aborted")
            assert.equal((yield* Effect.flip(x.check("2026-06-05")))._tag, "ArrearsError")
          }),
        ),
    )
    for (const n of [365, 366])
      test.effect("reads WF08 grace " + n, () =>
        withBooks((b) =>
          Effect.gen(function* () {
            const x = yield* setup(b, n)
            yield* x.check(first)
            yield* x.run(first)
            assert.equal((yield* x.get()).demands[0]?.showInArrearsAfterDays, n)
            assert.equal((yield* x.get()).summary.stage, 0)
          }),
        ),
      )
    test.effect(
      "records real receipts, corrects a wrong reference and reopens at the original date",
      () =>
        withBooks((b) =>
          Effect.gen(function* () {
            const x = yield* setup(b)
            yield* x.check(first)
            yield* x.run(first)
            yield* x.post(first)
            yield* x.pay(20000n, due, "part")
            yield* x.run(first)
            const part = yield* x.get()
            assert.equal(part.summary.principalPence, 80001n)
            assert.equal(part.state.oldestDue, due)
            const receipt = yield* x.pay(80001n, due, "clear")
            yield* x.run(first)
            const clear = yield* x.get()
            assert.equal(clear.state.outcome, "cleared")
            assert.equal(clear.state.lateCount, 0)
            assert.isTrue(clear.history.some((h) => h.action === "arrears.chase.retracted"))
            yield* reverseReceipt(b.actor, {
              branchId: b.branchId,
              paymentId: receipt.id,
              reason: "Bounced",
              idempotencyKey: "reverse",
            })
            yield* x.run(first)
            assert.equal((yield* x.get()).state.oldestDue, due)
            assert.equal((yield* x.get()).state.outcome, "open")
          }),
        ),
    )
    test.effect(
      "keeps insurer indemnity off the rent ledger and reserves a tenant recovery once",
      () =>
        withBooks((b) =>
          Effect.gen(function* () {
            const x = yield* setup(b)
            yield* x.check(first)
            yield* x.run(first)
            yield* x.execute(
              {
                kind: "configure",
                policy: {
                  ...defaultPolicy,
                  evidence: ["AST-1"],
                  rgi: { policyNumber: "ABC", notifyWithinDays: 14, expires: "2026-12-01" },
                },
              },
              "rgi",
            )
            assert.equal((yield* x.get()).state.rgiDeadline, "2026-06-15")
            yield* x.execute({ kind: "notify", reference: "INS-123", notifiedOn: first }, "notify")
            yield* x.execute({ kind: "claim", reference: "CLAIM-123" }, "claim")
            const payload = yield* x.execute(
              { kind: "payout", reference: "BANK-1", amountPence: 100001n },
              "payout",
            )
            assert.isTrue((yield* executeArrears(b.actor, payload, date(first))).replayed)
            assert.equal((yield* getTenancyBalances(b.actor, b)).tenantPence, 103001n)
            yield* x.pay(50000n, first, "partial")
            yield* x.run(first)
            yield* x.run(first)
            const after = yield* x.get()
            assert.equal(after.summary.principalPence, 50001n)
            assert.equal(after.postings.length, 2)
            assert.equal((yield* getTenancyBalances(b.actor, b)).suspensePence, 50000n)
            yield* x.execute(
              { kind: "reimburse", amountPence: 50000n, reference: "BACS-1" },
              "reimburse",
            )
            assert.equal((yield* getTenancyBalances(b.actor, b)).suspensePence, 0n)
          }),
        ),
    )
    test.effect(
      "blocks automatic decant release, retains a second hold and refuses replayed activation",
      () =>
        withBooks((b) =>
          Effect.gen(function* () {
            const x = yield* setup(b)
            const input = {
              organisationId: b.organisationId,
              branchId: b.branchId,
              tenancyId: b.tenancyId,
              decantId: "dec",
              startDate: due,
              endDate: null,
              percentBps: 10000,
              resumeAfter: null,
              permanent: false,
            }
            yield* applyArrearsAbatement(input)
            yield* applyArrearsAbatement(input)
            yield* x.check(first)
            yield* x.run(first)
            const release = {
              kind: "release",
              reason: "decant_rent_abatement",
              note: "Reviewed",
            } as const
            assert.equal((yield* Effect.flip(x.execute(release, "release")))._tag, "ArrearsError")
            yield* applyArrearsAbatement({
              ...input,
              endDate: first,
              resumeAfter: "2026-06-09T10:00:00.000Z",
            })
            yield* applyArrearsAbatement(input)
            yield* x.execute(
              {
                kind: "hold",
                hold: { reason: "breathing_space", note: "Proof", reviewDate: "2026-07-20" },
                benefit: null,
              },
              "protect",
            )
            yield* x.execute(release, "release", "2026-06-09")
            yield* x.run(first)
            const row = yield* x.get()
            assert.deepEqual(row.summary.blockedBy, ["breathing_space"])
            assert.equal(row.deliveries.length, 0)
            assert.equal(row.state.abatements.length, 1)
          }),
        ),
    )
    test.effect("binds a verified user to the actual party and revokes access on move out", () =>
      withBooks((b) =>
        Effect.gen(function* () {
          const db = yield* Database
          const x = yield* setup(b)
          const email = b.lead + "@example.test"
          yield* db
            .insert(user)
            .values({ id: b.lead, name: "Tenant", email, emailVerified: true })
            .pipe(Effect.orDie)
          yield* db.update(parties).set({ email }).where(eq(parties.id, b.lead)).pipe(Effect.orDie)
          yield* x.execute(
            { kind: "link", partyId: b.lead, userId: b.lead, evidence: "Authenticated tenant" },
            "link",
          )
          assert.equal((yield* residentRentAccounts(b.lead)).length, 1)
          assert.equal((yield* residentRentAccounts("other")).length, 0)
          yield* db
            .update(tenancyParties)
            .set({ movedOutDate: first })
            .where(eq(tenancyParties.partyId, b.lead))
            .pipe(Effect.orDie)
          assert.equal((yield* residentRentAccounts(b.lead)).length, 0)
        }),
      ),
    )
    test.effect(
      "escalates only after evidence, posts capped interest once and reverses it on timely allocation",
      () =>
        withBooks((b) =>
          Effect.gen(function* () {
            const x = yield* setup(b)
            yield* x.execute(
              {
                kind: "configure",
                policy: {
                  ...defaultPolicy,
                  interestBasis: "from_due_date",
                  clauseEvidence: "AST section 3",
                },
              },
              "clause",
            )
            yield* recordRate(
              b.actor,
              {
                branchId: b.branchId,
                idempotencyKey: "bank-rate",
                rate: { effectiveDate: due, verifiedThrough: "2026-06-16", baseRateBps: 475 },
              },
              date("2026-06-16"),
            )
            yield* x.check(first)
            yield* x.run(first)
            yield* x.check("2026-06-08")
            yield* x.run("2026-06-08")
            assert.equal((yield* x.get()).state.stage, 1)
            yield* x.post("2026-06-08")
            for (const day of ["2026-06-11", "2026-06-15", "2026-06-16"]) {
              yield* x.check(day)
              yield* x.run(day)
              yield* x.post(day)
            }
            yield* x.run("2026-06-16")
            const accrued = yield* x.get("2026-06-16")
            assert.equal(accrued.state.stage, 3)
            assert.equal(accrued.interestPence, 294n)
            assert.equal(accrued.postings.length, 1)
            yield* x.pay(100001n, due, "matched")
            yield* x.run("2026-06-16")
            const cleared = yield* x.get("2026-06-16")
            assert.equal(cleared.interestPence, 0n)
            assert.equal(cleared.postings.length, 2)
          }),
        ),
    )
    test.effect("breaches once after two working days and never charges a fixed late fee", () =>
      withBooks((b) =>
        Effect.gen(function* () {
          const x = yield* setup(b)
          yield* x.check(first)
          yield* x.run(first)
          const pm = { ...b.actor, role: "property_manager" as const }
          const plan = {
            kind: "plan",
            replaceId: null,
            plan: {
              approval: "Landlord email",
              approvedOn: first,
              waiveInterest: true,
              instalments: [
                { dueDate: "2026-06-05", ongoingRentPence: 100001n, arrearsPence: 100001n },
              ],
            },
          } as const
          yield* x.execute(plan, "plan", first, pm)
          yield* x.check("2026-06-09")
          yield* x.run("2026-06-09")
          assert.isTrue((yield* x.get()).summary.hasPlan)
          yield* x.check("2026-06-10")
          yield* x.run("2026-06-10")
          yield* x.run("2026-06-10")
          const after = yield* x.get("2026-06-10")
          assert.equal(after.state.stage, 2)
          assert.equal(after.state.plans[0]?.status, "breached")
          assert.equal(after.history.filter((h) => h.action === "payment_plan.breached").length, 1)
          assert.equal(
            (yield* Effect.flip(
              createCharge(b.actor, {
                tenancyId: b.tenancyId,
                branchId: b.branchId,
                idempotencyKey: "fee",
                kind: "late_interest",
                amountPence: 1000n,
                dueDate: due,
                description: "Reminder fee",
                vat: "exempt",
                inclusive: true,
              }),
            ))._tag,
            "AccountingError",
          )
        }),
      ),
    )
    test.effect(
      "matches suspicious unallocated funds and never advances when the feed is stale",
      () =>
        withBooks((b) =>
          Effect.gen(function* () {
            const x = yield* setup(b)
            yield* x.check(first)
            yield* recordReceipt(b.actor, {
              branchId: b.branchId,
              tenancyId: b.tenancyId,
              kind: "rent_receipt",
              amountPence: 100001n,
              paymentDate: due,
              reference: "Wrong reference",
              allocations: [],
              idempotencyKey: "suspense",
            })
            yield* x.run(first)
            const held = yield* x.get()
            assert.equal(held.deliveries.length, 0)
            assert.include(held.summary.blockedBy, "pending_suspense_match")
            assert.isNotNull(held.state.suspenseUntil)
          }),
        ),
    )
  }),
)
