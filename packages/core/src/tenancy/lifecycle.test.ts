import { assert, describe, layer } from "@effect/vitest"
import { Effect, Layer, Schema as S } from "effect"
import { OrganisationId, type StaffActor } from "@proply/contracts/appraisal"
import { LifecycleView, type Action, type Command } from "@proply/contracts/tenancy"
import {
  Database,
  depositReviewLinks,
  eq,
  keySets,
  parties,
  tenancies,
  tenancyParties,
} from "@proply/db"
import { createCharge, getTenancyBalances, recordReceipt, remitDeposit } from "../accounting"
import { withBooks } from "../accounting/fixtures"
import { addLondonDays as days, londonDate } from "../appraisal/domain/dates"
import { hasDatabase } from "../appraisal/services/test-fixtures"
import { ScenarioServices } from "../appraisal/services/test-scenarios"
import { getTenancy } from "../lettings"
import { checkoutTenancyKeys, listTenancyKeys } from "../viewing"
import { sweepTenancy } from "./jobs"
import { LifecycleDependencies } from "./ports"
import { depositRespond, depositReview } from "./resident"
import { failure } from "./rules"
import { executeLifecycle, loadLifecycle } from "./service"

const today = londonDate(new Date())
const setup: Action<"setup"> = {
  _tag: "setup",
  inventory: "signed check-in",
  utilities: ["electric"],
  keySets: [],
  noKeysReason: "digital",
  noMetersReason: null,
  authority: null,
  protection: null,
  prescribedInfo: null,
  licenceLimit: null,
  householdLimit: null,
  breakFrom: null,
  breakTo: null,
  noticeDays: null,
}
const notice: Action<"notice"> = {
  _tag: "notice",
  kind: "mutual_surrender",
  servedOn: days(today, -2),
  deemedOn: days(today, -2),
  expiresOn: today,
  method: "hand",
  grounds: [],
  agreement: "signed surrender",
  arrearsSchedule: null,
  evidence: "proof",
  excludedBenefitsPence: 0n,
}
const checkout: Action<"checkout"> = {
  _tag: "checkout",
  vacatedAt: today,
  inspection: "report",
  waiver: null,
  proof: "return confirmation",
  possession: "surrender",
  forwardingAddress: "London",
  abandonment: null,
  keys: [],
  meters: [{ _tag: "inaccessible", utility: "electric", reason: "sealed cupboard" }],
  defects: [],
}
const line = {
  id: "d1",
  kind: "other",
  description: "Agreed repair",
  evidence: "private invoice 123",
  defectId: null,
  invoiceId: null,
  amountPence: 30000n,
} as const

const open = Effect.fn("test.open")(function* (
  actor: StaffActor,
  tenancyId: string,
  depositPence = 0n,
) {
  const db = yield* Database
  yield* db
    .update(tenancies)
    .set({ activatedAt: new Date(), depositPence, lettingMinimumBalancePence: 0n })
    .where(eq(tenancies.id, tenancyId))
  const view = () => loadLifecycle(actor, tenancyId)
  const run = (command: Command, idempotencyKey: string = crypto.randomUUID()) =>
    Effect.gen(function* () {
      const { version } = yield* getTenancy(actor, tenancyId)
      return yield* executeLifecycle(actor, { tenancyId, command, version, idempotencyKey })
    })
  return { view, run, db }
})

describe.skipIf(!hasDatabase)("WF05 lifecycle", () => {
  layer(Layer.merge(ScenarioServices(), LifecycleDependencies.live), { excludeTestServices: true })(
    "PostgreSQL",
    (test) => {
      test.effect(
        "locks access, rejects stale or changed requests, records a single audit and outbox event",
        () =>
          withBooks(({ actor, tenancyId }) =>
            Effect.gen(function* () {
              const { view, db } = yield* open(actor, tenancyId)
              const first = yield* view()
              assert.equal(first.source.rentPence, 100001n)
              assert.equal(S.encodeSync(LifecycleView)(first).source.rentPence, "100001")
              const input = {
                tenancyId,
                command: setup,
                version: first.source.version,
                idempotencyKey: "fixed-key",
              }
              for (const denied of [
                { ...actor, branchIds: [] },
                { ...actor, organisationId: OrganisationId.make("other") },
                { ...actor, role: "accounts" as const },
              ]) {
                yield* Effect.flip(executeLifecycle(denied, input))
              }
              yield* Effect.flip(loadLifecycle(actor, "ten_missing"))
              const one = yield* executeLifecycle(actor, input)
              assert.deepEqual(yield* executeLifecycle(actor, input), one)
              yield* Effect.flip(executeLifecycle(actor, { ...input, command: notice }))
              yield* Effect.flip(
                executeLifecycle(actor, { ...input, idempotencyKey: "different-key" }),
              )
              assert.lengthOf(
                yield* db.query.tenancyLifecycleEvents.findMany({ where: { tenancyId } }),
                1,
              )
              assert.lengthOf(
                yield* db.query.auditEvents.findMany({ where: { entityId: tenancyId } }),
                1,
              )
              assert.lengthOf(
                yield* db.query.outboxEvents.findMany({ where: { entityId: tenancyId } }),
                1,
              )
            }),
          ),
      )
      test.effect(
        "reconciles issued keys, checks meters and blocks closure when checks are unavailable",
        () =>
          withBooks(({ actor, branchId, propertyId, organisationId, lead, tenancyId }) =>
            Effect.gen(function* () {
              const { db, view, run } = yield* open(actor, tenancyId)
              const keySetId = "keys_" + tenancyId
              yield* db
                .insert(keySets)
                .values({ id: keySetId, branchId, organisationId, propertyId, tag: "Front" })
              yield* checkoutTenancyKeys(actor, {
                branchId,
                propertyId,
                tenancyId,
                keySetId,
                holderPartyId: lead,
                blockId: null,
              })
              yield* Effect.flip(run(setup))
              yield* run({ ...setup, keySets: [keySetId] })
              yield* run(notice)
              assert.isTrue(yield* sweepTenancy(actor, tenancyId))
              assert.isFalse(yield* sweepTenancy(actor, tenancyId))
              yield* Effect.flip(run(checkout))
              yield* Effect.flip(
                run({ ...checkout, meters: [], keys: [{ id: keySetId, status: "lost" }] }),
              )
              assert.lengthOf(yield* listTenancyKeys(actor, tenancyId), 1)
              yield* run({ ...checkout, keys: [{ id: keySetId, status: "lost" }] })
              assert.isEmpty(yield* listTenancyKeys(actor, tenancyId))
              assert.lengthOf(
                yield* db.query.maintenanceIssues.findMany({ where: { organisationId } }),
                1,
              )
              yield* run({ _tag: "propose", lines: [], authority: "landlord" })
              assert.equal((yield* view()).state.settlement?.stage, "released")
              const deps = yield* LifecycleDependencies
              yield* Effect.flip(
                run({ _tag: "terminate" }).pipe(
                  Effect.provideService(LifecycleDependencies, {
                    ...deps,
                    getClosingStatus: () => Effect.fail(failure("UNAVAILABLE", "offline")),
                  }),
                ),
              )
              yield* run({ _tag: "terminate" })
              assert.equal((yield* view()).state.stage, "terminated")
              assert.isNull((yield* getTenancy(actor, tenancyId)).nextRentDueDate)
              yield* Effect.flip(run(notice))
            }),
          ),
      )
      test.effect(
        "uses WF08 for insured dispute, rolls back partial postings and closes only after the award",
        () =>
          withBooks(({ actor, branchId, tenancyId }) =>
            Effect.gen(function* () {
              const { db, run, view } = yield* open(actor, tenancyId, 100000n)
              const scope = { branchId, tenancyId }
              const deposit = yield* createCharge(actor, {
                ...scope,
                idempotencyKey: "charge",
                kind: "deposit_invoice",
                dueDate: today,
                amountPence: 100000n,
                vat: "exempt",
                inclusive: true,
                description: "Deposit",
              })
              yield* recordReceipt(actor, {
                ...scope,
                idempotencyKey: "cash",
                kind: "deposit_receipt",
                reference: "Payment",
                paymentDate: today,
                amountPence: 100000n,
              })
              yield* remitDeposit(actor, {
                ...scope,
                idempotencyKey: "protect",
                scheme: "DPS",
                reference: "123",
                invoiceId: deposit.id,
                insured: true,
                informationServed: true,
              })
              yield* run(setup)
              yield* run(notice)
              yield* sweepTenancy(actor, tenancyId)
              yield* run(checkout)
              yield* Effect.flip(
                run({
                  _tag: "propose",
                  lines: [{ ...line, amountPence: 100001n }],
                  authority: "signed",
                }),
              )
              const receipt = yield* run({ _tag: "propose", lines: [line], authority: "signed" })
              const old = receipt.reviewUrl?.split("/").at(-1) ?? ""
              const review = yield* depositReview(old)
              assert.equal(review.refundPence, 70000n)
              assert.notProperty(review.lines[0] ?? {}, "evidence")
              const token = (yield* run({ _tag: "reviewLink" })).reviewUrl?.split("/").at(-1) ?? ""
              yield* Effect.flip(depositReview(old))
              const input = {
                token,
                idempotencyKey: "resident-key",
                response: { disputed: ["d1"], reason: "Already damaged" },
              }
              yield* depositRespond(input)
              yield* depositRespond(input)
              yield* Effect.flip(depositRespond({ ...input, idempotencyKey: "different" }))
              yield* Effect.flip(depositReview(token))
              const deps = yield* LifecycleDependencies
              const cmd: Action<"release"> = { _tag: "release", reference: "Bank evidence" }
              yield* Effect.flip(
                run(cmd).pipe(
                  Effect.provideService(LifecycleDependencies, {
                    ...deps,
                    releaseDeposit: (user, i) =>
                      i.recipient === "tenant"
                        ? Effect.fail(failure("ACCOUNTING_FAILED", "lost connection"))
                        : deps.releaseDeposit(user, i),
                  }),
                ),
              )
              assert.equal((yield* getTenancyBalances(actor, scope)).depositPence, 100000n)
              const version = (yield* view()).source.version
              const request = { tenancyId, version, idempotencyKey: "payment-one", command: cmd }
              yield* executeLifecycle(actor, request)
              yield* executeLifecycle(actor, request)
              assert.equal((yield* getTenancyBalances(actor, scope)).suspensePence, 30000n)
              yield* Effect.flip(run(cmd))
              yield* Effect.flip(run({ _tag: "terminate" }))
              yield* run({ _tag: "disputeFiled", caseReference: "DPS1" })
              yield* run({
                _tag: "adjudicate",
                awards: [{ lineId: "d1", amountPence: 0n }],
                document: "DPS ruling",
              })
              yield* run(cmd)
              assert.equal((yield* getTenancyBalances(actor, scope)).suspensePence, 0n)
              yield* run({ _tag: "terminate" })
              assert.equal((yield* getTenancy(actor, tenancyId)).status, "terminated")
              assert.lengthOf(
                yield* db
                  .select()
                  .from(depositReviewLinks)
                  .where(eq(depositReviewLinks.tenancyId, tenancyId)),
                2,
              )
            }),
          ),
      )
      test.effect("enforces the continuing lead, retains party history and withdraws notice", () =>
        withBooks(({ actor, lead, organisationId, tenancyId }) =>
          Effect.gen(function* () {
            const { run, db, view } = yield* open(actor, tenancyId)
            const other = "other_" + tenancyId,
              incoming = "new_" + tenancyId
            yield* db
              .insert(parties)
              .values(
                [other, incoming].map((id) => ({
                  id,
                  organisationId,
                  displayName: id,
                  kind: "person",
                })),
              )
            yield* db.insert(tenancyParties).values({ tenancyId, partyId: other, role: "tenant" })
            const swap: Action<"sharerSwap"> = {
              _tag: "sharerSwap",
              outgoingId: lead,
              incomingId: incoming,
              leadTenantId: other,
              consent: "letter",
              households: 2,
              feePence: 0n,
              reasonableCost: null,
              tenantRequest: null,
            }
            yield* Effect.flip(run({ ...swap, leadTenantId: incoming }))
            yield* Effect.flip(run({ ...swap, feePence: 5001n, tenantRequest: "letter" }))
            yield* run(swap)
            assert.equal((yield* view()).state.stage, "sharer_swap_in_progress")
            yield* run({
              _tag: "completeSwap",
              rightToRent: "verified passport",
              referencing: "approved",
              deed: "signed",
              expiresOn: null,
              depositTransfer: null,
            })
            const t = yield* getTenancy(actor, tenancyId)
            assert.equal(t.leadTenantId, other)
            assert.equal(t.parties.find((p) => p.partyId === lead)?.movedOutDate, today)
            yield* run(notice)
            yield* run({ _tag: "withdrawNotice", mutualConsent: "both signatures" })
            assert.equal((yield* view()).state.stage, "active")
            assert.isNull((yield* getTenancy(actor, tenancyId)).vacateDate)
          }),
        ),
      )
    },
  )
})
