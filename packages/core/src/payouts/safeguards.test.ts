import { assert, describe, layer } from "@effect/vitest"
import { Effect } from "effect"
import type { PayoutCommand } from "@proply/contracts/payouts"
import {
  Database,
  eq,
  instructions,
  tenancies,
  parties,
  payoutBanks,
  payoutItems,
  user,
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
  postMaintenanceInvoice,
  recordReceipt,
  reconcileStatement,
  reverseReceipt,
} from "../accounting"
import {
  myTopUps,
  myStatementPdf,
  getClosingStatus,
  payoutAction,
  payoutDesk,
  payoutFile,
} from "./index"
import { draftDue } from "./jobs"
import { makeId } from "./shared"

type Books = Parameters<Parameters<typeof withBooks>[0]>[0]
const phone = "+447700900123"
const environment = envLayer({ PAYOUT_ENCRYPTION_KEY: "cd".repeat(32) })
const agreement = Effect.fn(function* (b: Books, joint = false, vacant = false) {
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
  if (vacant)
    yield* db
      .update(tenancies)
      .set({ status: "cancelled" })
      .where(eq(tenancies.id, tenancyId))
      .pipe(Effect.orDie)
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
  const generate = () => act({ _tag: "generateStatement", propertyId, cutoff: today, final: false })
  return { checker, db, view, act, other, generate, today }
})
const setup = Effect.fn(function* (b: Books, joint = false) {
  const fixture = yield* agreement(b, joint)
  const { today } = fixture
  const { actor, branchId, tenancyId } = b
  const common = { branchId, tenancyId }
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
  return { ...fixture, receipt }
})

describe.skipIf(!hasDatabase)("payout safeguards", () =>
  layer(ScenarioServices(), { excludeTestServices: true })("payouts", (test) => {
    test.effect(
      "funds a vacant property against its signed instruction and matches each cleared bank movement once",
      () =>
        withBooks((b) =>
          Effect.gen(function* () {
            const { actor, organisationId, branchId, propertyId, owner } = b
            const { view, act, db, today, generate } = yield* agreement(b, false, true)
            assert.equal((yield* view()).properties[0]?.propertyId, propertyId)
            const supplier = makeId()
            yield* db
              .insert(parties)
              .values({
                id: supplier,
                organisationId,
                displayName: "Vacant property supplier",
                kind: "company",
                email: supplier + "@example.test",
                phone,
              })
              .pipe(Effect.orDie)
            yield* postMaintenanceInvoice(actor, {
              branchId,
              propertyId,
              idempotencyKey: "void",
              blockId: null,
              tenancyId: null,
              landlordId: owner,
              workOrderId: "order",
              contractorId: supplier,
              supplierInvoiceNumber: "invoice",
              documentId: "doc",
              entryDate: today,
              netPence: 15000n,
              vatPence: 3000n,
              landlordPence: 12000n,
              tenantPence: 0n,
              agencyPence: 6000n,
              blockPence: 0n,
              costCodeId: null,
              markupNetPence: 0n,
              markupVatPence: 0n,
            })
            yield* reconcileStatement(actor, {
              branchId,
              bank: "client_account",
              paymentIds: [],
              statementDate: today,
              closingPence: 0n,
              idempotencyKey: "recon",
              zeroMovement: true,
            })
            const cost = (yield* view()).deductions[0]
            if (!cost) return yield* Effect.die("Missing deduction")
            yield* act({
              _tag: "reviewDeduction",
              propertyId,
              itemId: cost.itemId,
              evidence: "Approved to pay",
              decision: "approved",
              allowable: true,
            })
            yield* generate()
            const draft = (yield* view()).statements[0]
            if (!draft) return yield* Effect.die("Missing draft")
            assert.equal(draft.snapshot.breakdown.available, -12000n)
            const details = { statementId: draft.id, revision: draft.revision }
            const receipt = {
              _tag: "recordClearedTopUp",
              ...details,
              amount: 6000n,
              bankMovementId: "BANK-01",
              paymentDate: today,
            } as const
            assert.include(yield* Effect.flip(act(receipt)), { code: "INVALID_TRANSITION" })
            yield* act({ _tag: "requestLandlordTopUp", ...details })
            assert.include(yield* Effect.flip(act({ ...receipt, amount: 12001n })), {
              code: "INVALID_INPUT",
            })
            assert.include(
              yield* Effect.flip(act({ _tag: "deleteDraftStatement", statementId: draft.id })),
              { code: "INVALID_TRANSITION" },
            )
            const request = { branchId, key: makeId(), command: receipt }
            const first = yield* payoutAction(actor, request)
            assert.deepEqual(yield* payoutAction(actor, request), first)
            const partial = (yield* view()).statements[0]
            if (!partial) return yield* Effect.die("Missing partial")
            assert.equal(partial.snapshot.breakdown.available, -6000n)
            assert.include(yield* Effect.flip(act(receipt)), { code: "VERSION_CONFLICT" })
            const second = { ...receipt, revision: partial.revision }
            assert.include(yield* Effect.flip(act(second)), { code: "INVALID_TRANSITION" })
            yield* act({ ...second, bankMovementId: "BANK-02" })
            const cleared = (yield* view()).statements[0]
            if (!cleared) return yield* Effect.die("Missing cleared")
            assert.equal(cleared.status, "draft")
            assert.equal(cleared.snapshot.breakdown.available, 0n)
            assert.equal(cleared.snapshot.breakdown.fee, 0n)
            assert.lengthOf(cleared.snapshot.sources, 3)
            assert.isTrue(cleared.snapshot.sources.every((s) => s.tenancyId === null))
            yield* act({
              _tag: "finalizeStatement",
              statementId: cleared.id,
              revision: cleared.revision,
            })
            assert.equal((yield* view()).statements[0]?.status, "settled_zero")
            yield* reverseReceipt(actor, {
              branchId,
              paymentId: first.id,
              idempotencyKey: "reverse-topup",
              reason: "Bank reversal",
            })
            yield* generate()
            const correction = (yield* view()).statements.find((s) => s.id !== cleared.id)
            assert.equal(correction?.snapshot.breakdown.available, -6000n)
            assert.equal(correction?.hold, "negative_balance")
          }).pipe(Effect.provide(environment)),
        ),
    )
    test.effect("requires two authorised administrators at exactly the single payout limit", () =>
      withBooks((b) =>
        Effect.gen(function* () {
          const { view, act, generate, today, checker } = yield* setup(b)
          const director = yield* staffActor(b, "director", "admin")
          const { actor, branchId, tenancyId } = b
          yield* recordReceipt(actor, {
            branchId,
            tenancyId,
            kind: "landlord_receipt",
            paymentDate: today,
            reference: "ADDITIONAL",
            idempotencyKey: "additional",
            amountPence: 911999n,
          })
          yield* generate()
          const draft = (yield* view()).statements[0]
          if (!draft) return yield* Effect.die("Missing statement")
          assert.equal(draft.snapshot.breakdown.payout, 1000000n)
          yield* act({ _tag: "finalizeStatement", statementId: draft.id, revision: draft.revision })
          const { id: runId } = yield* act({
            _tag: "createPaymentRun",
            statementIds: [draft.id],
            rail: "bacs",
          })
          const submit = { _tag: "submitPaymentRun", runId } as const
          assert.include(yield* Effect.flip(act(submit)), { code: "APPROVAL_REQUIRED" })
          yield* act({ _tag: "setApprovalLimit", userId: actor.userId, limit: 1000000n }, director)
          yield* act(submit)
          const approve = { _tag: "approveAndExportBacs", runId } as const
          yield* act({ _tag: "setApprovalLimit", userId: checker.userId, limit: 1000000n })
          assert.include(yield* Effect.flip(act(approve, checker)), { code: "APPROVAL_REQUIRED" })
          yield* act({ _tag: "setApprovalLimit", userId: director.userId, limit: 999999n })
          assert.include(yield* Effect.flip(act(approve, director)), { code: "APPROVAL_REQUIRED" })
          yield* act({ _tag: "setApprovalLimit", userId: director.userId, limit: 1000000n })
          yield* act(approve, director)
        }).pipe(Effect.provide(environment)),
      ),
    )
    test.effect("defers a fee sweep until new cleared cash covers the debit carried forward", () =>
      withBooks((b) =>
        Effect.gen(function* () {
          const { view, act, generate, today } = yield* setup(b)
          const { actor, branchId, tenancyId } = b
          yield* createCharge(actor, {
            branchId,
            tenancyId,
            idempotencyKey: "setup",
            kind: "landlord_invoice",
            dueDate: today,
            amountPence: 100000n,
            description: "Setup",
            vat: "exempt",
            inclusive: true,
          })
          yield* generate()
          const draft = (yield* view()).statements[0]
          if (!draft) return yield* Effect.die("Missing statement")
          const statementId = draft.id
          const revision = draft.revision
          yield* act({
            _tag: "confirmDeficitCarryForward",
            statementId,
            revision,
            evidence: "Defer setup fee until cleared",
          })
          yield* act({ _tag: "finalizeStatement", statementId, revision })
          const first = (yield* view()).statements[0]
          assert.equal(first?.status, "settled_zero")
          assert.equal(first?.snapshot.breakdown.carry, -11999n)
          const sweep = { _tag: "createFeeSweepRun", statementIds: [statementId] } as const
          assert.include(yield* Effect.flip(act(sweep)), { code: "INSUFFICIENT_CLEARED_FUNDS" })
          yield* recordReceipt(actor, {
            branchId,
            tenancyId,
            kind: "landlord_receipt",
            paymentDate: today,
            reference: "RESTORE",
            idempotencyKey: "restore",
            amountPence: 11999n,
          })
          yield* generate()
          const next = (yield* view()).statements.find((s) => s.id !== statementId)
          if (!next) return yield* Effect.die("Missing next statement")
          assert.equal(next.snapshot.breakdown.opening, -11999n)
          assert.equal(next.snapshot.breakdown.carry, 0n)
          yield* act({ _tag: "finalizeStatement", statementId: next.id, revision: next.revision })
          yield* act(sweep)
        }).pipe(Effect.provide(environment)),
      ),
    )
    test.effect(
      "keeps a deficit held until the matching top-up clears and invalidates old figures",
      () =>
        withBooks((b) =>
          Effect.gen(function* () {
            const { db, view, act, generate, today } = yield* setup(b)
            const { owner, organisationId, tenancyId, propertyId, branchId, actor } = b
            const portal = makeId()
            yield* db
              .insert(user)
              .values({
                id: portal,
                name: "Olive",
                email: "olive." + organisationId + "@example.test",
                emailVerified: true,
              })
              .pipe(Effect.orDie)
            yield* act({
              _tag: "grantPortalAccess",
              partyId: owner,
              userId: portal,
              evidence: "Verified on file",
            })
            yield* createCharge(actor, {
              branchId,
              tenancyId,
              idempotencyKey: "setup",
              kind: "landlord_invoice",
              dueDate: today,
              amountPence: 100000n,
              description: "Setup",
              vat: "exempt",
              inclusive: true,
            })
            yield* generate()
            const draft = (yield* view()).statements[0]
            if (!draft) return yield* Effect.die("Missing statement")
            assert.equal(draft.hold, "negative_balance")
            assert.equal(draft.snapshot.breakdown.available, -11999n)
            const statementId = draft.id
            const revision = draft.revision
            yield* act({ _tag: "requestLandlordTopUp", statementId, revision })
            const invoice = yield* payoutFile(actor, { branchId, id: statementId, kind: "top_up" })
            assert.match(invoice.name, /^TOP-/)
            assert.equal((yield* myTopUps(portal))[0]?.amount, 11999n)
            assert.equal(
              (yield* myStatementPdf(portal, statementId, "top_up")).sha256,
              invoice.sha256,
            )
            assert.equal(
              (yield* Effect.flip(myStatementPdf(portal, statementId))).code,
              "NOT_FOUND",
            )
            const plan = yield* db.query.payoutSchedules
              .findFirst({ where: { propertyId } })
              .pipe(Effect.orDie)
            if (!plan) return yield* Effect.die("Missing plan")
            yield* recordReceipt(actor, {
              branchId,
              tenancyId,
              kind: "landlord_receipt",
              paymentDate: today,
              reference: invoice.name.replace(".pdf", ""),
              idempotencyKey: "topup",
              amountPence: 11999n,
            })
            yield* draftDue(plan, null)
            const updated = (yield* view()).statements[0]
            assert.equal(updated?.status, "draft")
            assert.isEmpty(yield* myTopUps(portal))
            assert.equal(updated?.snapshot.breakdown.available, 0n)
            assert.match(
              (yield* Effect.flip(act({ _tag: "finalizeStatement", statementId, revision })))
                .message,
              /changed/,
            )
            yield* act({
              _tag: "finalizeStatement",
              statementId,
              revision: updated?.revision ?? "",
            })
            assert.equal((yield* view()).statements[0]?.status, "settled_zero")
          }).pipe(Effect.provide(environment)),
        ),
    )
    test.effect("assigns an owner top-up to the referenced co-owner only", () =>
      withBooks((b) =>
        Effect.gen(function* () {
          const { db, view, act, generate, today } = yield* setup(b, true)
          const { owner, tenancyId, propertyId, branchId, actor } = b
          yield* createCharge(actor, {
            branchId,
            tenancyId,
            idempotencyKey: "jointsetup",
            kind: "landlord_invoice",
            dueDate: today,
            amountPence: 100000n,
            description: "Setup",
            vat: "exempt",
            inclusive: true,
          })
          yield* generate()
          const draft = (yield* view()).statements.find((s) => s.ownerId === owner)
          if (!draft) return yield* Effect.die("Missing statement")
          assert.equal(draft.snapshot.breakdown.available, -8399n)
          yield* act({
            _tag: "requestLandlordTopUp",
            statementId: draft.id,
            revision: draft.revision,
          })
          const invoice = yield* payoutFile(actor, { branchId, id: draft.id, kind: "top_up" })
          const plan = yield* db.query.payoutSchedules
            .findFirst({ where: { propertyId } })
            .pipe(Effect.orDie)
          if (!plan) return yield* Effect.die("Missing plan")
          yield* recordReceipt(actor, {
            branchId,
            tenancyId,
            kind: "landlord_receipt",
            paymentDate: today,
            reference: invoice.name.replace(".pdf", ""),
            idempotencyKey: "jointtopup",
            amountPence: 8399n,
          })
          yield* draftDue(plan, null)
          const rows = (yield* view()).statements
          assert.equal(rows.find((s) => s.ownerId === owner)?.snapshot.breakdown.available, 0n)
          assert.equal(rows.find((s) => s.ownerId !== owner)?.snapshot.breakdown.available, -3600n)
          assert.isFalse(
            rows.some(
              (s) =>
                s.ownerId !== owner &&
                s.snapshot.sources.some((i) => i.kind === "landlord_receipt"),
            ),
          )
        }).pipe(Effect.provide(environment)),
      ),
    )
    test.effect(
      "requires separate administrators and an exact name match for an emergency release",
      () =>
        withBooks((b) =>
          Effect.gen(function* () {
            const { view, act, checker, generate } = yield* setup(b)
            const first = yield* staffActor(b, "first", "admin")
            const second = yield* staffActor(b, "second", "admin")
            const bank = {
              _tag: "upsertBankAccount" as const,
              partyId: b.owner,
              holder: "Olive Owner",
              sortCode: "107999",
              accountNumber: "88837491",
            }
            const { id: bankId } = yield* act(bank)
            const verification = {
              _tag: "verifyBankAccountChange" as const,
              bankId,
              callbackPhone: phone,
              match: "exact_match" as const,
              evidence: "Verified",
              document: null,
            }
            yield* act(verification, checker)
            yield* generate()
            assert.equal((yield* view()).statements[0]?.hold, "bank_change_cooldown")
            const request: PayoutCommand = {
              _tag: "requestEarlyRelease",
              bankId,
              reason: "Time-sensitive payment",
            }
            assert.isTrue(yield* Effect.isFailure(act(request)))
            assert.isTrue(yield* Effect.isFailure(act(request, checker)))
            const { id: requestId } = yield* act(request, first)
            assert.equal(
              (yield* payoutDesk(second, b.branchId)).payees[0]?.earlyRelease?.request?.id,
              requestId,
            )
            const sign: PayoutCommand = {
              _tag: "approveEarlyRelease",
              bankId,
              requestId,
              reason: "Independently confirmed",
            }
            assert.isTrue(yield* Effect.isFailure(act(sign, first)))
            yield* act(sign, second)
            const draft = (yield* view()).statements[0]
            if (!draft) return yield* Effect.die("Missing draft")
            yield* act({ _tag: "releaseStatementHold", statementId: draft.id })
            assert.equal((yield* view()).statements[0]?.status, "draft")
            const replacement = yield* act(bank)
            yield* act(
              { ...verification, bankId: replacement.id, match: "close_match", document: "Proof" },
              first,
            )
            assert.isTrue(
              yield* Effect.isFailure(act({ ...request, bankId: replacement.id }, second)),
            )
          }).pipe(Effect.provide(environment)),
        ),
    )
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
