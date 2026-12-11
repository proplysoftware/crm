import { assert, describe, layer } from "@effect/vitest"
import { Effect } from "effect"
import type { PayoutCommand } from "@proply/contracts/payouts"
import {
  Database,
  eq,
  instructions,
  parties,
  payoutBanks,
  payoutItems,
  propertyOwners,
  verifications,
} from "@proply/db"
import { hasDatabase } from "../appraisal/services/test-fixtures"
import { ScenarioServices, staffActor } from "../appraisal/services/test-scenarios"
import { envLayer } from "../integrations/testing"
import { withBooks } from "../accounting/fixtures"
import {
  configureBilling,
  createCharge,
  recordReceipt,
  reconcileStatement,
  reverseReceipt,
} from "../accounting"
import { getClosingStatus, payoutAction, payoutDesk, payoutFile } from "./index"
import { makeId } from "./shared"

type Books = Parameters<Parameters<typeof withBooks>[0]>[0]
const phone = "+447700900123"
const environment = envLayer({ PAYOUT_ENCRYPTION_KEY: "cd".repeat(32) })
const setup = Effect.fn(function* (b: Books, joint = false) {
  const { actor, branchId, tenancyId, propertyId, instructionId, owner, organisationId } = b
  const checker = yield* staffActor(b, "checker", "manager")
  const db = yield* Database
  const act = (command: PayoutCommand, who = actor) =>
    payoutAction(who, { branchId, command, key: makeId() })
  const view = () => payoutDesk(actor, branchId)
  const common = { branchId, tenancyId }
  yield* configureBilling(actor, {
    ...common,
    idempotencyKey: "billing",
    feeBps: 1000,
    vatRegistered: true,
    autoBill: true,
  })
  const today = (yield* view()).today
  yield* db
    .update(instructions)
    .set({ signedAt: new Date() })
    .where(eq(instructions.id, instructionId))
    .pipe(Effect.orDie)
  yield* db.update(parties).set({ phone }).where(eq(parties.id, owner)).pipe(Effect.orDie)
  const other = makeId()
  if (joint) {
    yield* db
      .insert(parties)
      .values({
        id: other,
        organisationId,
        displayName: "Co-owner",
        kind: "person",
        email: other + "@example.test",
        phone,
      })
      .pipe(Effect.orDie)
    yield* db
      .update(propertyOwners)
      .set({ sharePercent: 70 })
      .where(eq(propertyOwners.propertyId, propertyId))
      .pipe(Effect.orDie)
    yield* db
      .insert(propertyOwners)
      .values({ propertyId, partyId: other, sharePercent: 30, role: "owner" })
      .pipe(Effect.orDie)
  }
  const terms = { partyId: owner, tax: "uk_resident" as const, exemption: null, exemptFrom: null }
  yield* act({
    _tag: "configureSchedule",
    cadence: "on_receipt",
    firstDue: today,
    region: "england-and-wales",
    minimumBalance: 0n,
    threshold: 100n,
    emitZero: false,
    propertyId,
    instructionId,
    depositResolved: true,
    owners: joint ? [terms, { ...terms, tax: "overseas_withholding", partyId: other }] : [terms],
  })
  yield* db
    .insert(verifications)
    .values({
      id: makeId(),
      organisationId,
      partyId: owner,
      instructionId,
      subjectRole: "owner",
      use: "owner_aml",
      provider: "manual",
      status: "passed",
      identity: "passed",
      sanctions: "clear",
      expiresOn: "2099-01-01",
    })
    .pipe(Effect.orDie)
  const { id: bankId } = yield* act({
    _tag: "upsertBankAccount",
    partyId: owner,
    holder: "Olive Owner",
    sortCode: "089999",
    accountNumber: "66374958",
  })
  yield* act(
    {
      _tag: "verifyBankAccountChange",
      bankId,
      callbackPhone: phone,
      match: "exact_match",
      evidence: "verified",
      document: null,
    },
    checker,
  )
  yield* db
    .update(payoutBanks)
    .set({ cooldownUntil: new Date(0) })
    .where(eq(payoutBanks.id, bankId))
    .pipe(Effect.orDie)
  yield* createCharge(actor, {
    ...common,
    idempotencyKey: "rent",
    kind: "rent_demand",
    dueDate: "2026-01-01",
    amountPence: 100001n,
    description: "Rent",
    vat: "exempt",
    inclusive: true,
  })
  const receipt = yield* recordReceipt(actor, {
    ...common,
    idempotencyKey: "paid",
    kind: "rent_receipt",
    paymentDate: today,
    reference: "RENT",
    amountPence: 100001n,
  })
  yield* reconcileStatement(actor, {
    branchId,
    bank: "client_account",
    paymentIds: [receipt.id],
    statementDate: today,
    closingPence: 100001n,
    idempotencyKey: "recon",
    zeroMovement: false,
  })
  const generate = () => act({ _tag: "generateStatement", propertyId, cutoff: today, final: false })
  return { checker, db, view, act, other, receipt, generate, today }
})

describe.skipIf(!hasDatabase)("payout safeguards", () =>
  layer(ScenarioServices(), { excludeTestServices: true })("payouts", (test) => {
    test.effect(
      "keeps the second share held and blocks an approved export after a bank change",
      () =>
        withBooks((b) =>
          Effect.gen(function* () {
            const { checker, db, act, view, other, generate } = yield* setup(b, true)
            yield* generate()
            const { statements } = yield* view()
            const a = statements.find((s) => s.ownerId === b.owner)
            const second = statements.find((s) => s.ownerId === other)
            if (!a || !second) return yield* Effect.die("Missing co-owner statements")
            assert.equal(a.status, "draft")
            assert.equal(second.hold, "aml_missing")
            assert.equal(a.snapshot.breakdown.payout, 61601n)
            assert.equal(second.snapshot.breakdown.tax, 5280n)
            yield* act({ _tag: "finalizeStatement", statementId: a.id, revision: a.revision })
            assert.match(
              (yield* Effect.flip(act({ _tag: "deleteDraftStatement", statementId: second.id })))
                .message,
              /co-owner/,
            )
            const payment: PayoutCommand = {
              _tag: "createPaymentRun",
              statementIds: [a.id],
              rail: "faster_payments",
            }
            const { id: cancelled } = yield* act(payment)
            yield* act({ _tag: "submitPaymentRun", runId: cancelled })
            yield* act(
              { _tag: "rejectPaymentRun", runId: cancelled, reason: "Verify details" },
              checker,
            )
            const { id: runId } = yield* act(payment)
            yield* act({ _tag: "submitPaymentRun", runId })
            yield* act({ _tag: "setApprovalLimit", userId: checker.userId, limit: 100000n })
            yield* act({ _tag: "approveAndExportBacs", runId }, checker)
            const file = { branchId: b.branchId, kind: "export" as const, id: runId }
            const csv = yield* payoutFile(b.actor, file)
            const line = yield* db.query.payoutItems
              .findFirst({ where: { runId } })
              .pipe(Effect.orDie)
            if (!line) return yield* Effect.die("No approved item")
            yield* db
              .update(payoutItems)
              .set({ reference: "ALTERED" })
              .where(eq(payoutItems.id, line.id))
              .pipe(Effect.orDie)
            assert.match((yield* Effect.flip(payoutFile(b.actor, file))).message, /approved export/)
            yield* db
              .update(payoutItems)
              .set({ reference: line.reference })
              .where(eq(payoutItems.id, line.id))
              .pipe(Effect.orDie)
            yield* act({ _tag: "setApprovalLimit", userId: checker.userId, limit: 0n })
            assert.match((yield* Effect.flip(payoutFile(b.actor, file))).message, /independent/)
            yield* act({ _tag: "setApprovalLimit", userId: checker.userId, limit: 100000n })
            yield* act({
              _tag: "upsertBankAccount",
              partyId: b.owner,
              holder: "Olive Owner",
              sortCode: "107999",
              accountNumber: "88837491",
            })
            assert.match(
              (yield* Effect.flip(payoutFile(b.actor, file))).message,
              /bank verification/,
            )
            assert.match(
              (yield* Effect.flip(
                act({
                  _tag: "confirmPaymentRun",
                  runId,
                  sha256: csv.sha256,
                  bankReference: "INVALID",
                }),
              )).message,
              /bank verification/,
            )
            assert.equal((yield* view()).statements.find((s) => s.id === a.id)?.status, "finalized")
            assert.equal((yield* view()).statements.find((s) => s.id === second.id)?.status, "held")
          }).pipe(Effect.provide(environment)),
        ),
    )
    test.effect(
      "nets actual receipt and fee reversals without creating a fee sweep or leaving a false balance",
      () =>
        withBooks((b) =>
          Effect.gen(function* () {
            const { act, view, receipt, generate } = yield* setup(b)
            yield* reverseReceipt(b.actor, {
              branchId: b.branchId,
              paymentId: receipt.id,
              idempotencyKey: "reverse",
              reason: "Returned receipt",
            })
            yield* generate()
            const draft = (yield* view()).statements[0]
            if (!draft) return yield* Effect.die("Missing statement")
            assert.equal(draft.snapshot.breakdown.payout, 0n)
            assert.equal(draft.snapshot.breakdown.fee, 0n)
            assert.equal(draft.snapshot.breakdown.vat, 0n)
            yield* act({
              _tag: "finalizeStatement",
              statementId: draft.id,
              revision: draft.revision,
            })
            assert.equal((yield* view()).statements[0]?.status, "settled_zero")
            assert.match(
              (yield* Effect.flip(act({ _tag: "createFeeSweepRun", statementIds: [draft.id] })))
                .message,
              /payable items/,
            )
            assert.equal(
              (yield* getClosingStatus(b.actor, {
                branchId: b.branchId,
                propertyId: b.propertyId,
                tenancyId: b.tenancyId,
              })).unstatedPence,
              0n,
            )
          }).pipe(Effect.provide(environment)),
        ),
    )
  }),
)
