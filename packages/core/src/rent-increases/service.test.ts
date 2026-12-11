import { assert, describe, layer } from "@effect/vitest"
import { Clock, Effect, Layer, Schema } from "effect"

import { OrganisationId } from "@proply/contracts/appraisal"
import { RentReviewSetup, TenancyId, type ReviewAction } from "@proply/contracts/rent-increases"
import { Database, eq, instructions, tenancyTerms } from "@proply/db"
import { createCharge, getTenancyBalances } from "../accounting"
import { withBooks } from "../accounting/fixtures"
import { hasDatabase } from "../appraisal/services/test-fixtures"
import { ScenarioServices } from "../appraisal/services/test-scenarios"
import { RentReviewBilling, RentReviewBillingLive } from "./billing"
import { proposal, terms } from "./fixtures"
import { processRequests, uncontestedExpirySweep } from "./jobs"
import { reviewLink } from "./links"
import { getReview, listReviews, portalDocument, portalReview, staffDocument } from "./queries"
import { changeReview, createReview, respondReview } from "./service"
import { configureReview, previewReview } from "./source"

const scenario = Layer.merge(ScenarioServices(), RentReviewBillingLive)

describe.skipIf(!hasDatabase)("rent review transactions", () => {
  layer(scenario, { excludeTestServices: true })("workflow", (test) => {
    test.effect(
      "serves a real Form 4A, isolates parties, freezes on referral and reverses a late discovery",
      () =>
        withBooks((b) =>
          Effect.gen(function* () {
            const db = yield* Database
            const actor = b.actor
            const tenancyId = TenancyId.make(b.tenancyId)
            const dispatchedAt = "2026-12-11T10:00:00.000Z"
            let time = Date.parse(dispatchedAt)
            const current = yield* Clock.Clock
            const clock: Clock.Clock = {
              sleep: (d) => current.sleep(d),
              currentTimeNanosUnsafe: () => BigInt(time) * 1000000n,
              currentTimeNanos: Effect.sync(() => BigInt(time) * 1000000n),
              monotonicTimeNanosUnsafe: () => current.monotonicTimeNanosUnsafe(),
              monotonicTimeNanos: current.monotonicTimeNanos,
              currentTimeMillis: Effect.sync(() => time),
              currentTimeMillisUnsafe: () => time,
            }
            yield* db
              .update(instructions)
              .set({ ownershipVerifiedAt: new Date(time), signedAt: new Date(time) })
              .where(eq(instructions.id, b.instructionId))
            yield* db.insert(tenancyTerms).values({
              id: "term_" + b.tenancyId,
              tenancyId,
              startDate: "2026-01-01",
              rentPence: 100001n,
            })
            const setup = Schema.decodeUnknownSync(Schema.toType(RentReviewSetup))({
              ...terms,
              tenancyId,
              idempotencyKey: "setup",
              periodAnchor: "2026-01-01",
              emailConsents: [],
              doNotEmail: [],
              authorityReference: "Agreement",
            })
            yield* Effect.gen(function* () {
              yield* configureReview(actor, setup)
              const preview = yield* previewReview(actor, {
                tenancyId,
                method: "hand_delivery",
                dispatchedAt,
              })
              const effectiveDate = preview.earliestValidEffectiveDate
              const open = { tenancyId, idempotencyKey: "open" }
              let result = yield* createReview(actor, open)
              const { caseId } = result
              assert.deepEqual(yield* createReview(actor, open), result)
              assert.equal(
                (yield* Effect.flip(createReview(actor, { ...open, idempotencyKey: "duplicate" })))
                  .code,
                "ACTIVE_RENT_INCREASE_CASE_EXISTS",
              )
              assert.equal(
                (yield* Effect.flip(
                  createReview(actor, { ...open, tenancyId: TenancyId.make("ten_bad") }),
                )).code,
                "IDEMPOTENCY_CONFLICT",
              )
              assert.equal(
                (yield* listReviews(actor, { tenancyId })).items[0]?.currentRentPence,
                100001n,
              )
              for (const denied of [
                { ...actor, branchIds: [] },
                { ...actor, organisationId: OrganisationId.make("other") },
              ]) {
                assert.equal((yield* Effect.flip(getReview(denied, caseId))).status, 404)
                assert.equal((yield* listReviews(denied, {})).items.length, 0)
                assert.equal((yield* Effect.flip(createReview(denied, open))).status, 404)
              }
              const cmd = (action: ReviewAction) => ({
                ...result,
                idempotencyKey: "cmd" + result.version,
                action,
              })
              const run = (action: ReviewAction) => changeReview(actor, cmd(action))
              result = yield* run({
                type: "proposal",
                proposal: { ...proposal, plannedDispatchAt: dispatchedAt, effectiveDate },
              })
              result = yield* run({ type: "request-approval" })
              const link = yield* reviewLink(actor, { caseId, partyId: b.owner, revoke: false })
              if (!link) return yield* Effect.die("Expected owner link")
              const decision = {
                token: link.token,
                idempotencyKey: "approve",
                action: { type: "landlord-decision", decision: { decision: "approve" } },
              } as const
              assert.isTrue((yield* portalReview(link.token)).canRespond)
              assert.equal(
                (yield* Effect.flip(
                  respondReview({ ...decision, action: { type: "tenant-accept" } }),
                )).code,
                "LINK_INACTIVE",
              )
              result = yield* respondReview(decision)
              assert.deepEqual(yield* respondReview(decision), result)
              assert.equal(
                (yield* Effect.flip(respondReview({ ...decision, idempotencyKey: "again" }))).code,
                "LINK_INACTIVE",
              )
              result = yield* run({ type: "sign", signature: "Agent" })
              const signed = (yield* getReview(actor, caseId)).documents.find(
                (d) => d.kind === "signed_form_4a",
              )
              if (!signed) return yield* Effect.die("Expected notice")
              const evidence = (yield* staffDocument(actor, caseId, signed.id)).base64
              const serve = {
                type: "serve",
                dispatchedAt,
                witness: "Witness",
                formHash: signed.hash,
                evidence,
                proof: [{ partyId: b.lead, receipt: "Delivered", tracking: null }],
              } as const
              assert.equal(
                (yield* Effect.flip(run({ ...serve, formHash: "invalid" }))).code,
                "SERVICE_PROOF_REQUIRED",
              )
              result = yield* run(serve)
              const served = yield* getReview(actor, caseId)
              assert.equal(served.documents.filter((d) => d.kind === "evidence").length, 1)
              const tenant = yield* reviewLink(actor, { caseId, partyId: b.lead, revoke: false })
              if (!tenant) return yield* Effect.die("Expected tenant link")
              const view = yield* portalReview(tenant.token)
              assert.isNull(view.projection)
              assert.equal(view.comparables.length, 0)
              assert.deepEqual(
                view.documents.map((d) => d.kind),
                ["signed_form_4a"],
              )
              assert.equal((yield* portalDocument(tenant.token, signed.id)).hash, signed.hash)
              const privateFile = served.documents.find((d) => d.kind === "evidence")
              if (!privateFile) return yield* Effect.die("Expected proof")
              assert.equal(
                (yield* Effect.flip(portalDocument(tenant.token, privateFile.id))).status,
                410,
              )
              yield* reviewLink(actor, { caseId, partyId: b.lead, revoke: true })
              assert.equal((yield* Effect.flip(portalReview(tenant.token))).status, 410)
              time = Date.parse(effectiveDate + "T10:00:00Z")
              yield* uncontestedExpirySweep()
              const scheduled = yield* getReview(actor, caseId)
              assert.equal(scheduled.state.status, "ScheduledForEffectiveDate")
              result = { caseId, version: scheduled.version }
              const apply = cmd({ type: "apply" })
              const balances = () => getTenancyBalances(actor, { branchId: b.branchId, tenancyId })
              yield* createCharge(actor, {
                tenancyId,
                branchId: b.branchId,
                idempotencyKey: "rent",
                kind: "rent_demand",
                dueDate: effectiveDate,
                amountPence: 100001n,
                description: "Rent",
                vat: "exempt",
                inclusive: true,
              })
              assert.equal((yield* balances()).tenantPence, 100001n)
              const failed = yield* Effect.flip(
                changeReview(actor, apply).pipe(
                  Effect.provideService(RentReviewBilling, {
                    apply: () => Effect.succeed({ revisionId: "wrong" }),
                  }),
                ),
              )
              assert.equal(failed.code, "BILLING_UNAVAILABLE")
              assert.equal((yield* getReview(actor, caseId)).revisions.length, 0)
              assert.equal((yield* balances()).tenantPence, 100001n)
              result = yield* changeReview(actor, apply)
              assert.deepEqual(yield* changeReview(actor, apply), result)
              yield* processRequests()
              const read = () => db.query.tenancies.findFirst({ where: { id: tenancyId } })
              assert.equal((yield* read())?.rentPence, 111115n)
              assert.equal((yield* getReview(actor, caseId)).revisions.length, 1)
              assert.equal((yield* balances()).tenantPence, 111115n)
              const referral = cmd({
                type: "tribunal-referral",
                referral: {
                  reference: "FTT-1",
                  partyId: b.lead,
                  submittedDate: "2026-12-18",
                  lateAcceptanceReference: null,
                },
                evidence,
              })
              result = yield* changeReview(actor, referral)
              assert.deepEqual(yield* changeReview(actor, referral), result)
              assert.equal((yield* read())?.rentPence, 100001n)
              assert.isNull((yield* read())?.lastRentIncreaseEffectiveDate)
              assert.equal((yield* getReview(actor, caseId)).state.status, "ChallengedAtTribunal")
              assert.equal((yield* getReview(actor, caseId)).revisions.length, 2)
              assert.equal((yield* balances()).tenantPence, 100001n)
              assert.equal((yield* Effect.flip(run({ type: "apply" }))).code, "INVALID_TRANSITION")
            }).pipe(Effect.provideService(Clock.Clock, clock))
          }),
        ),
    )
  })
})
