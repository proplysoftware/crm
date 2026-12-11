import { assert, describe, layer } from "@effect/vitest"
import { Clock, Effect, Schema } from "effect"
import { PDFDocument } from "pdf-lib"
import { OrganisationId, type StaffActor } from "@proply/contracts/appraisal"
import { LedgerEvent, PayoutDesk, type PayoutCommand } from "@proply/contracts/payouts"
import {
  Database,
  eq,
  instructions,
  parties,
  payoutBanks,
  payoutCommands,
  payoutLimits,
  user,
  verifications,
} from "@proply/db"
import { addLondonDays } from "../appraisal/domain/dates"
import { hasDatabase } from "../appraisal/services/test-fixtures"
import {
  ScenarioServices,
  staffActor,
  withScenarioOrganisation,
} from "../appraisal/services/test-scenarios"
import { envLayer } from "../integrations/testing"
import { withBooks } from "../accounting/fixtures"
import {
  configureBilling,
  createCharge,
  recordReceipt,
  reconcileStatement,
  postJournal,
  reverseJournal,
  postMaintenanceInvoice,
} from "../accounting"
import {
  getClosingStatus,
  payoutAction,
  payoutDesk,
  payoutFile,
  myStatements,
  myStatementPdf,
} from "./index"
import { Audit } from "../platform"
import { draftDue, prepareSweep } from "./jobs"
import { ledger, transfer } from "./ledger"
import { makeId } from "./shared"

const phone = "+447700900123"
const environment = envLayer({ PAYOUT_ENCRYPTION_KEY: "ab".repeat(32) })
const send =
  (branchId: string, actor: StaffActor) =>
  (command: PayoutCommand, key = makeId()) =>
    payoutAction(actor, { branchId, key, command })

describe.skipIf(!hasDatabase)("property disbursements", () =>
  layer(ScenarioServices(), { excludeTestServices: true })("client account", (test) => {
    test.effect(
      "serializes concurrent replays and rejects key substitution across transactions",
      () =>
        withScenarioOrganisation((b) =>
          Effect.gen(function* () {
            const db = yield* Database
            const checker = yield* staffActor(b, "reviewer", "manager")
            const audits: string[] = []
            const act = send(b.branchId, b.actor)
            const key = makeId()
            const limit: PayoutCommand = {
              _tag: "setApprovalLimit",
              userId: checker.userId,
              limit: 99n,
            }
            yield* Effect.gen(function* () {
              const results = yield* Effect.all([act(limit, key), act(limit, key)], {
                concurrency: 2,
              })
              assert.deepEqual(results[0], results[1])
              const where = { organisationId: b.organisationId }
              assert.equal(
                (yield* db.query.payoutCommands.findMany({ where }).pipe(Effect.orDie)).length,
                1,
              )
              assert.deepEqual(audits, ["accounts.approval_limit.changed"])
              assert.match(
                (yield* Effect.flip(act({ ...limit, limit: 101n }, key))).message,
                /different request/,
              )
            }).pipe(
              Effect.provideService(Audit, {
                record: (entry) =>
                  Effect.sync(() => {
                    audits.push(entry.action)
                  }),
              }),
              Effect.ensuring(
                Effect.gen(function* () {
                  yield* db
                    .delete(payoutCommands)
                    .where(eq(payoutCommands.organisationId, b.organisationId))
                    .pipe(Effect.orDie)
                  yield* db
                    .delete(payoutLimits)
                    .where(eq(payoutLimits.organisationId, b.organisationId))
                    .pipe(Effect.orDie)
                }),
              ),
            )
          }),
        ),
    )
    test.effect(
      "locks the exact four-week rent with a vacant period cost, pays through accounting, and quarantines a returned payment",
      () =>
        withBooks((b) =>
          Effect.gen(function* () {
            const { actor, branchId, tenancyId, propertyId, instructionId, owner, organisationId } =
              b
            const checker = yield* staffActor(b, "checker", "manager")
            const db = yield* Database
            const act = send(branchId, actor)
            const check = send(branchId, checker)
            const common = { branchId, tenancyId }
            const property = { branchId, propertyId }
            const view = () =>
              payoutDesk(actor, branchId).pipe(
                Effect.tap((v) => Effect.sync(() => Schema.encodeSync(PayoutDesk)(v))),
              )
            const statement = () =>
              view().pipe(
                Effect.map((v) => v.statements[0]),
                Effect.flatMap((s) => (s ? Effect.succeed(s) : Effect.die("Missing statement"))),
              )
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
            const supplier = makeId()
            yield* db
              .insert(parties)
              .values({
                id: supplier,
                organisationId,
                kind: "company",
                displayName: "Supplier",
                email: supplier + "@example.test",
                phone,
              })
              .pipe(Effect.orDie)
            const config: PayoutCommand = {
              _tag: "configureSchedule",
              cadence: "on_receipt",
              firstDue: today.slice(0, 8) + "01",
              region: "england-and-wales",
              minimumBalance: 20000n,
              threshold: 100n,
              emitZero: false,
              propertyId,
              instructionId,
              depositResolved: true,
              owners: [
                { partyId: owner, tax: "overseas_withholding", exemption: null, exemptFrom: null },
              ],
            }
            const key = makeId()
            const first = yield* act(config, key)
            assert.deepEqual(yield* act(config, key), first)
            assert.equal(
              (yield* Effect.flip(act({ ...config, minimumBalance: 0n }, key)))["_tag"],
              "PayoutError",
            )
            assert.equal(
              (yield* Effect.flip(send(branchId, { ...actor, branchIds: [] })(config)))["_tag"],
              "Forbidden",
            )
            assert.equal(
              (yield* Effect.flip(
                send(branchId, { ...actor, organisationId: OrganisationId.make("other") })(config),
              ))["_tag"],
              "PayoutError",
            )
            assert.equal(
              (yield* Effect.flip(payoutDesk({ ...actor, role: "valuer" }, branchId)))["_tag"],
              "Forbidden",
            )
            const generate: PayoutCommand = {
              _tag: "generateStatement",
              propertyId,
              cutoff: today,
              final: false,
            }
            assert.match((yield* Effect.flip(act(generate))).message, /bank feed/)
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
            yield* postMaintenanceInvoice(actor, {
              ...property,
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
            const receipt = yield* recordReceipt(actor, {
              ...common,
              idempotencyKey: "paid",
              kind: "rent_receipt",
              paymentDate: addLondonDays(today, -1),
              reference: "RENT",
              amountPence: 100001n,
            })
            yield* reconcileStatement(actor, {
              branchId,
              bank: "client_account",
              paymentIds: [receipt.id],
              statementDate: addLondonDays(today, -1),
              closingPence: 100001n,
              idempotencyKey: "recon",
              zeroMovement: false,
            })
            const plan = yield* db.query.payoutSchedules
              .findFirst({ where: { propertyId } })
              .pipe(Effect.orDie)
            if (!plan) return yield* Effect.die("Missing plan")
            assert.equal(yield* draftDue(plan, null), 1)
            assert.equal(yield* draftDue(plan, null), 0)
            const statementId = (yield* statement()).id
            assert.equal((yield* statement()).hold, "aml_missing")
            const release = () => act({ _tag: "releaseStatementHold", statementId })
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
            const register = Effect.fn(function* (partyId: string, replacement = false) {
              const { id: bankId } = yield* act({
                _tag: "upsertBankAccount",
                partyId,
                holder: partyId === owner ? "Olive Owner" : "Supplier",
                sortCode: replacement ? "107999" : "089999",
                accountNumber: replacement ? "88837491" : "66374958",
              })
              const verify: PayoutCommand = {
                _tag: "verifyBankAccountChange",
                bankId,
                callbackPhone: phone,
                match: "exact_match",
                evidence: "verified by phone",
                document: null,
              }
              assert.match((yield* Effect.flip(act(verify))).message, /different approver/)
              yield* check(verify)
              if (partyId === owner && !replacement) {
                yield* release()
                assert.equal((yield* statement()).hold, "bank_change_cooldown")
              }
              yield* db
                .update(payoutBanks)
                .set({ cooldownUntil: new Date(0) })
                .where(eq(payoutBanks.id, bankId))
                .pipe(Effect.orDie)
            })
            yield* register(owner)
            yield* release()
            assert.equal((yield* statement()).hold, "dispute_retention")
            const cost = (yield* view()).deductions[0]
            if (!cost) return yield* Effect.die("Missing contractor deduction")
            yield* act({
              _tag: "reviewDeduction",
              propertyId,
              itemId: cost.itemId,
              evidence: "Approved invoice",
              decision: "approved",
              allowable: true,
            })
            yield* register(supplier)
            yield* release()
            const draft = yield* statement()
            assert.equal(draft.status, "draft")
            assert.equal(
              draft.snapshot.sources.find((i) => i.kind === "contractor")?.tenancyId,
              null,
            )
            assert.equal(
              draft.snapshot.sources.find((i) => i.kind === "rent")?.tenancyId,
              tenancyId,
            )
            assert.equal(draft.snapshot.breakdown.rent, 100001n)
            assert.equal(draft.snapshot.breakdown.tax, 17600n)
            assert.equal(draft.snapshot.breakdown.payout, 38401n)
            const lock: PayoutCommand = {
              _tag: "finalizeStatement",
              statementId,
              revision: draft.revision,
            }
            const sources = yield* ledger.items(actor, property)
            assert.equal(sources.length, 3)
            const drain = yield* postJournal(actor, {
              ...property,
              tenancyId,
              sourceId: makeId(),
              sourceType: "landlord_payout",
              entryDate: today,
              idempotencyKey: "prior",
              description: "Existing withdrawal",
              lines: transfer(
                1000n,
                { account: "landlord_payable", partyId: owner },
                { account: "client_bank", bank: "client_account" },
              ),
            })
            assert.match((yield* Effect.flip(act(lock))).message, /Cleared/)
            assert.equal((yield* ledger.items(actor, property)).length, 3)
            assert.equal((yield* statement()).status, "draft")
            yield* reverseJournal(actor, {
              branchId,
              entryId: drain.id,
              idempotencyKey: "undo",
              reason: "Incorrect withdrawal",
            })
            const lockKey = makeId()
            yield* act(lock, lockKey)
            yield* act(lock, lockKey)
            assert.equal((yield* ledger.items(actor, property)).length, 0)
            const collision = yield* Effect.flip(
              ledger.claim(actor, {
                ...property,
                statementId: makeId(),
                itemIds: sources.map((s) => s.id),
              }),
            )
            assert.equal(collision.code, "INVALID_TRANSITION")
            const pdf = yield* payoutFile(actor, { branchId, kind: "statement", id: statementId })
            assert.isAbove(
              (yield* Effect.promise(() =>
                PDFDocument.load(Buffer.from(pdf.base64, "base64")),
              )).getPageCount(),
              0,
            )
            assert.equal((yield* statement()).sha256, pdf.sha256)
            assert.match(
              (yield* Effect.flip(act({ _tag: "deleteDraftStatement", statementId }))).message,
              /locked/,
            )
            const portal = makeId()
            yield* db
              .insert(user)
              .values({
                id: portal,
                name: "Olive Owner",
                email: "olive." + organisationId + "@example.test",
                emailVerified: true,
              })
              .pipe(Effect.orDie)
            assert.equal(
              (yield* view()).payees.find((p) => p.id === owner)?.portalCandidate,
              portal,
            )
            yield* act({
              _tag: "grantPortalAccess",
              partyId: owner,
              userId: portal,
              evidence: "Onboarding",
            })
            assert.isEmpty(yield* myStatements(portal))
            const payment: PayoutCommand = {
              _tag: "createPaymentRun",
              statementIds: [statementId],
              rail: "bacs",
            }
            const process = Effect.fn(function* (
              command: PayoutCommand,
              bankReference: string,
              initial = false,
            ) {
              const runId =
                command["_tag"] === "createFeeSweepRun"
                  ? (yield* statement()).sweepId
                  : (yield* act(command)).id
              if (!runId) return yield* Effect.die("Missing sweep")
              yield* act({ _tag: "submitPaymentRun", runId })
              const approve: PayoutCommand = { _tag: "approveAndExportBacs", runId }
              if (initial) {
                assert.match((yield* Effect.flip(act(approve))).message, /independent/)
                assert.match((yield* Effect.flip(check(approve))).message, /independent/)
                yield* act({ _tag: "setApprovalLimit", userId: checker.userId, limit: 100000n })
              }
              yield* check(approve)
              const csv = yield* payoutFile(actor, { branchId, kind: "export", id: runId })
              if (initial) assert.include(Buffer.from(csv.base64, "base64").toString(), "384.01")
              const confirm: Extract<
                PayoutCommand,
                { _tag: "confirmFeeSweep" | "confirmPaymentRun" }
              > = {
                _tag:
                  command["_tag"] === "createFeeSweepRun" ? "confirmFeeSweep" : "confirmPaymentRun",
                runId,
                sha256: csv.sha256,
                bankReference,
              }
              assert.match(
                (yield* Effect.flip(act({ ...confirm, sha256: "0".repeat(64) }))).message,
                /does not match/,
              )
              const ack = makeId()
              const completed = yield* act(confirm, ack)
              assert.deepEqual(yield* act(confirm, ack), completed)
              const sweep = command["_tag"] === "createFeeSweepRun"
              const receipts = yield* db.query.bankPayments
                .findMany({
                  where: {
                    branchId,
                    organisationId,
                    journalEntryId: { in: [...completed.related] },
                  },
                })
                .pipe(Effect.orDie)
              const [event] = yield* db.query.outboxEvents
                .findMany({
                  where: {
                    branchId,
                    organisationId,
                    entityId: runId,
                    topic: sweep
                      ? "accounts.fee_sweep.completed"
                      : "accounts.payment_run.completed",
                  },
                })
                .pipe(Effect.orDie)
              const report = Schema.decodeUnknownSync(LedgerEvent)(event?.payload)
              assert.sameMembers(
                [...(report.bankPaymentIds ?? [])],
                receipts.map((p) => p.id),
              )
              const posted = (yield* view()).runs.find((r) => r.id === runId)
              assert.equal(posted?.movementCount, receipts.length)
              assert.equal(posted?.reconciledCount, 0)
              if (sweep) assert.lengthOf(receipts, 2)
            })
            yield* process(payment, "BANK ONE", true)
            const remaining = yield* db.query.lettingInvoices
              .findFirst({ where: { id: cost.itemId } })
              .pipe(Effect.orDie)
            assert.equal(remaining?.balancePence, 6000n)
            const taxOwner = yield* db.query.payoutOwners
              .findFirst({ where: { propertyId, partyId: owner } })
              .pipe(Effect.orDie)
            assert.equal(taxOwner?.loss, 12000n)
            assert.equal(yield* prepareSweep(plan), 1)
            assert.equal(yield* prepareSweep(plan), 0)
            yield* process({ _tag: "createFeeSweepRun", statementIds: [statementId] }, "OFFICE")
            const paid = yield* statement()
            if (!paid.paymentId) return yield* Effect.die("Missing payment")
            assert.equal((yield* myStatementPdf(portal, statementId)).sha256, pdf.sha256)
            assert.equal(
              (yield* Effect.flip(myStatementPdf(makeId(), statementId))).code,
              "NOT_FOUND",
            )
            assert.deepEqual(yield* getClosingStatus(actor, { ...property, tenancyId }), {
              unstatedPence: 0n,
              floatPence: 20000n,
              draftStatements: 0,
            })
            assert.equal((yield* ledger.balance(actor, property)).clearedPence, 20000n)
            yield* act({
              _tag: "recordBacsReturn",
              paymentId: paid.paymentId,
              date: today,
              code: "A",
              bankReference: "BOUNCE",
            })
            assert.equal((yield* statement()).status, "returned")
            const reissue: PayoutCommand = {
              _tag: "reissuePayout",
              statementId,
              paymentId: paid.paymentId,
              rail: "bacs",
            }
            assert.match((yield* Effect.flip(act(reissue))).message, /bank verification/)
            assert.match(
              (yield* Effect.flip(
                act({
                  _tag: "upsertBankAccount",
                  partyId: owner,
                  holder: "Original name",
                  sortCode: "089999",
                  accountNumber: "66374958",
                }),
              )).message,
              /rejected/,
            )
            yield* register(owner, true)
            yield* process(reissue, "BANK TWO")
            yield* db
              .update(user)
              .set({ email: portal + "@example.test" })
              .where(eq(user.id, portal))
              .pipe(Effect.orDie)
            assert.isEmpty(yield* myStatements(portal))
            yield* db
              .update(user)
              .set({ email: "olive." + organisationId + "@example.test" })
              .where(eq(user.id, portal))
              .pipe(Effect.orDie)
            assert.equal((yield* myStatementPdf(portal, statementId)).sha256, pdf.sha256)
            yield* db
              .update(parties)
              .set({ email: "updated." + organisationId + "@example.test" })
              .where(eq(parties.id, owner))
              .pipe(Effect.orDie)
            assert.isEmpty(yield* myStatements(portal))
            assert.equal((yield* view()).payees.find((p) => p.id === owner)?.portalCandidate, null)
            yield* db
              .update(parties)
              .set({ email: "olive." + organisationId + "@example.test" })
              .where(eq(parties.id, owner))
              .pipe(Effect.orDie)
            const position = yield* ledger.bank(actor, { branchId, bank: "client_account" })
            if (!position.bankAccountId) return yield* Effect.die("No client bank")
            const payments = yield* db.query.bankPayments
              .findMany({
                where: {
                  branchId,
                  organisationId,
                  bankAccountId: position.bankAccountId,
                  reconciliationId: { isNull: true },
                },
              })
              .pipe(Effect.orDie)
            const reconcile = {
              branchId,
              bank: "client_account" as const,
              paymentIds: payments.map((movement) => movement.id),
              statementDate: today,
              closingPence: 37600n,
              idempotencyKey: "reconcile-posted-run",
              zeroMovement: false,
            }
            assert.isFalse((yield* statement()).reconciled)
            assert.equal(
              (yield* Effect.flip(
                reconcileStatement(actor, { ...reconcile, closingPence: 37601n }),
              )).code,
              "VARIANCE",
            )
            yield* reconcileStatement(actor, reconcile)
            assert.isTrue((yield* statement()).reconciled)
            const runs = (yield* view()).runs
            assert.isTrue(
              runs.every(
                (r) =>
                  r.movementCount > 0 &&
                  r.reconciledCount === (r.rail === "fee_sweep" ? 1 : r.movementCount),
              ),
            )
            assert.isTrue(
              yield* Effect.isFailure(
                getClosingStatus(actor, { ...property, tenancyId: "ten_invalid" }),
              ),
            )
            assert.isTrue(
              yield* Effect.isFailure(
                getClosingStatus(
                  { ...actor, organisationId: OrganisationId.make("org_other") },
                  { ...property, tenancyId },
                ),
              ),
            )
            const report = (yield* view()).taxReports[0]
            if (!report) return yield* Effect.die("No posted tax")
            assert.equal(report.tax, 17600n)
            assert.equal(report.quarters.length, 1)
            const certificate: PayoutCommand = {
              _tag: "issueTaxCertificate",
              statementId,
              yearEnd: report.yearEnd,
              tax: report.tax,
              ownerAddress: "Verified landlord address",
              agencyAddress: "Verified agency address",
              declaration: true,
            }
            assert.match((yield* Effect.flip(act(certificate))).message, /completed year/)
            const date = Date.parse(report.due)
            const clock = yield* Clock.Clock
            const issue = () =>
              act(certificate).pipe(
                Effect.provideService(Clock.Clock, {
                  currentTimeMillis: Effect.succeed(date),
                  currentTimeMillisUnsafe: () => date,
                  currentTimeNanosUnsafe: () => BigInt(date) * 1000000n,
                  currentTimeNanos: Effect.succeed(BigInt(date) * 1000000n),
                  monotonicTimeNanosUnsafe: () => clock.monotonicTimeNanosUnsafe(),
                  monotonicTimeNanos: clock.monotonicTimeNanos,
                  sleep: (duration) => clock.sleep(duration),
                }),
              )
            yield* issue()
            assert.match((yield* Effect.flip(issue())).message, /completed year/)
            const issued = yield* payoutFile(actor, { branchId, kind: "nrl6", id: statementId })
            assert.equal((yield* myStatementPdf(portal, statementId, "nrl6")).sha256, issued.sha256)
            assert.equal((yield* myStatements(portal))[0]?.taxCertificate, issued.name)
            yield* act({
              _tag: "grantPortalAccess",
              partyId: owner,
              userId: null,
              evidence: "Revoke",
            })
            assert.equal(
              (yield* Effect.flip(myStatementPdf(portal, statementId, "nrl6"))).code,
              "NOT_FOUND",
            )
            assert.equal((yield* ledger.balance(actor, property)).clearedPence, 20000n)
          }).pipe(Effect.provide(environment)),
        ),
      20000,
    )
  }),
)
