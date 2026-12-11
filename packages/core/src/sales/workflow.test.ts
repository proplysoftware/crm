import { assert, describe, layer } from "@effect/vitest"
import { Effect, Result } from "effect"
import { PDFDocument } from "pdf-lib"
import { Database } from "@proply/db"
import { SalesError, type SalesCommand, type ChainDetails } from "@proply/contracts/sales"
import { hasDatabase, ServicesTest } from "../appraisal/services/test-fixtures"
import { scenario, type Scenario } from "./fixtures"
import {
  executeSales,
  listOffers,
  listProgression,
  salesCatalog,
  salesOfferDetail,
  salesDetail,
  salesDocument,
  salesReports,
} from "./index"
import { Transaction } from "../platform"
import { Forbidden } from "@proply/contracts/appraisal"

const run = (s: Scenario, command: SalesCommand, idempotencyKey?: string) =>
  executeSales(s.actor, { command, ...(idempotencyKey ? { idempotencyKey } : {}) })
const create = (s: Scenario, amountPence = s.input.amountPence) =>
  run(s, {
    _tag: "createOffer",
    listingId: s.input.listingId,
    buyer: { partyId: s.input.applicantPartyId },
    currencyCode: "GBP",
    amountPence,
    fundingType: "cash",
  })
const reject = <A, E, R>(operation: Effect.Effect<A, E, R>, code: string) =>
  Effect.gen(function* () {
    const error = yield* Effect.flip(operation)
    assert.instanceOf(error, SalesError)
    assert.strictEqual(error instanceof SalesError ? error.code : null, code)
  })
const qualify = (s: Scenario, offerId: string) =>
  Effect.gen(function* () {
    yield* run(s, { _tag: "relayOfferToVendor", offerId, reference: "Letter 1" })
    const offer = yield* salesOfferDetail(s.actor, offerId)
    const check = offer.checks[0]
    assert.isDefined(check)
    if (check.status === "pending")
      yield* run(s, {
        _tag: "recordBuyerCheck",
        offerId,
        verificationId: check.id,
        evidenceNote: "Verified identity, sanctions and funds",
        identity: "passed",
        sanctions: "clear",
        pepFlag: false,
      })
    yield* run(s, {
      _tag: "verifyOfferFinances",
      offerId,
      evidenceRef: "Bank letter",
      proofOfFundsVerifiedPence: offer.offer.amountPence,
    })
  })
const accepted = (s: Scenario) =>
  Effect.gen(function* () {
    const { id: offerId } = yield* create(s)
    yield* qualify(s, offerId)
    const { id: saleId } = yield* run(s, { _tag: "acceptOffer", offerId })
    return { saleId, offerId }
  })
const firm = (s: Scenario, name: string) =>
  run(s, {
    _tag: "addSolicitor",
    firmName: name,
    contactName: "Alex Partner",
    address: "50 Baker Street",
    phone: null,
    email: "partner@example.test",
  })
const instruct = (s: Scenario, saleId: string) =>
  Effect.gen(function* () {
    const vendor = yield* firm(s, "Vendor Legal")
    const buyer = yield* firm(s, "Buyer Legal")
    yield* run(s, {
      _tag: "assignSolicitors",
      saleId,
      vendorSolicitorContactId: vendor.id,
      buyerSolicitorContactId: buyer.id,
    })
  })
const dispatch = (s: Scenario, saleId: string) =>
  Effect.gen(function* () {
    yield* run(s, { _tag: "issueMemorandumOfSale", saleId })
    const prepared = yield* salesDetail(s.actor, saleId)
    const docs = prepared.documents.filter(
      (d) => d.kind === "memorandum" && d.version === prepared.sale.progression.memorandumVersion,
    )
    assert.lengthOf(docs, 4)
    assert.isNull(prepared.sale.progression.memorandumSentAt)
    for (const d of docs) {
      const file = yield* salesDocument(s.actor, d.id)
      const pdf = yield* Effect.promise(() => PDFDocument.load(Buffer.from(file.pdf, "base64")))
      assert.isAtLeast(pdf.getPageCount(), 1)
      for (const delivery of d.deliveries)
        yield* run(s, {
          _tag: "confirmDelivery",
          saleId,
          deliveryId: delivery.id,
          reference: "Dispatch register 167",
        })
    }
    return yield* salesDetail(s.actor, saleId)
  })
const ready = (s: Scenario) =>
  Effect.gen(function* () {
    const { offerId, saleId } = yield* accepted(s)
    yield* instruct(s, saleId)
    const detail = yield* dispatch(s, saleId)
    assert.strictEqual(detail.summary.listingStatus, "sold_stc")
    const date = detail.today
    yield* run(s, {
      _tag: "updateMilestones",
      saleId,
      changes: {
        draftContractIssuedAt: date,
        surveyWaivedAt: date,
        localSearchesCompletedAt: date,
      },
    })
    return { offerId, saleId, date }
  })
const rollback = Symbol("rollback")
const withLedger = <E, R>(program: Effect.Effect<void, E, R>) =>
  Effect.gen(function* () {
    const tx = yield* Transaction
    const db = yield* Database
    const result = yield* Effect.result(
      tx.run(
        program.pipe(
          Effect.andThen(db.$client`SET CONSTRAINTS ALL IMMEDIATE`),
          Effect.andThen(Effect.fail(rollback)),
        ),
      ),
    )
    if (Result.isFailure(result) && result.failure !== rollback)
      return yield* Effect.fail(result.failure)
  })
const external: ChainDetails = {
  propertyAddress: "Chain end",
  agreedPricePence: 100000,
  currencyCode: "GBP",
  sellingAgencyName: "Agency",
  memberStatus: "in_progress",
}
describe.skipIf(!hasDatabase)("sales on PostgreSQL", () => {
  layer(ServicesTest, { excludeTestServices: true })("lifecycle", (it) => {
    it.effect("direct intake, revision, branch-scoped pages, conflict and atomic acceptance", () =>
      scenario((s) =>
        Effect.gen(function* () {
          const catalog = yield* salesCatalog(s.actor, {})
          assert.lengthOf(catalog.listings, 1)
          const first = yield* create(s)
          yield* reject(
            run(s, { _tag: "acceptOffer", offerId: first.id, overrideFinancialCheck: true }),
            "WRITTEN_RELAY_REQUIRED",
          )
          yield* qualify(s, first.id)
          const next = yield* run(s, {
            _tag: "counterOffer",
            offerId: first.id,
            proposedBy: "buyer",
            counterAmountPence: 26000000,
          })
          yield* reject(
            run(s, { _tag: "acceptOffer", offerId: first.id }),
            "INVALID_OFFER_TRANSITION",
          )
          yield* reject(run(s, { _tag: "acceptOffer", offerId: next.id }), "WRITTEN_RELAY_REQUIRED")
          yield* qualify(s, next.id)
          const page = yield* listOffers(s.actor, { limit: 1 })
          assert.isNotNull(page.nextCursor)
          assert.strictEqual(
            (yield* listOffers(s.actor, { limit: 1, cursor: page.nextCursor ?? "" })).items[0]?.id,
            first.id,
          )
          const actor = { ...s.actor, branchIds: [] }
          assert.lengthOf((yield* listOffers(actor, {})).items, 0)
          yield* Effect.flip(salesOfferDetail(actor, next.id))
          const requests = yield* Effect.all(
            [1, 2].map(() => Effect.result(run(s, { _tag: "acceptOffer", offerId: next.id }))),
            { concurrency: 2 },
          )
          assert.lengthOf(requests.filter(Result.isSuccess), 1)
          const progress = yield* listProgression(s.actor, {})
          assert.lengthOf(progress.items, 1)
          const item = progress.items[0]
          assert.isDefined(item)
          const detail = yield* salesDetail(s.actor, item.id)
          assert.strictEqual(detail.summary.listingStatus, "under_offer")
          assert.strictEqual(detail.chain[0]?.agreedPricePence, 26000000)
          assert.strictEqual(detail.saleSummary.completedCount, 1)
          assert.strictEqual(
            (yield* salesOfferDetail(s.actor, first.id)).thread[1]?.revisionNumber,
            2,
          )
          const backup = yield* create(s, 28000000)
          yield* qualify(s, backup.id)
          yield* reject(run(s, { _tag: "acceptOffer", offerId: backup.id }), "ACTIVE_SALE_EXISTS")
          yield* run(s, {
            _tag: "acceptOffer",
            offerId: backup.id,
            supersedeActiveSaleId: item.id,
            supersedeReason: "gazumped_higher_offer",
          })
          assert.strictEqual((yield* salesDetail(s.actor, item.id)).sale.status, "fallen_through")
          yield* reject(
            run(s, { _tag: "reopenSale", saleId: item.id, reopenReason: "Correct assignment" }),
            "ACTIVE_SALE_CONFLICT",
          )
        }),
      ),
    )
    it.effect("blocks anchor tampering, stale writes and broken links even with overrides", () =>
      scenario((s) =>
        Effect.gen(function* () {
          const { saleId, date } = yield* ready(s)
          const detail = yield* salesDetail(s.actor, saleId)
          const memberId = detail.chain[0]?.id ?? "missing"
          yield* reject(
            run(s, { _tag: "removeChainMember", saleId, memberId }),
            "CHAIN_ANCHOR_PROTECTED",
          )
          yield* reject(
            executeSales(s.actor, {
              command: { _tag: "updateMilestones", saleId, changes: { saleConditions: "New" } },
              expectedVersion: 1,
            }),
            "VERSION_CONFLICT",
          )
          for (const direction of ["upper", "lower", "lower"] as const)
            yield* run(s, { _tag: "upsertChainMember", saleId, direction, member: external })
          const chain = (yield* salesDetail(s.actor, saleId)).chain
          assert.deepEqual(
            chain.map((m) => m.position),
            [-2, -1, 0, 1],
          )
          const lowerChainIds = chain
            .filter((m) => m.position < 0)
            .map((m) => m.id)
            .toReversed()
          const upperChainIds = chain.filter((m) => m.position > 0).map((m) => m.id)
          yield* run(s, { _tag: "reorderChain", saleId, lowerChainIds, upperChainIds })
          yield* run(s, {
            _tag: "upsertChainMember",
            saleId,
            memberId: upperChainIds[0] ?? "unknown",
            member: { ...external, memberStatus: "fallen_through" },
          })
          yield* reject(
            run(
              s,
              {
                _tag: "exchangeContracts",
                saleId,
                contractsExchangedAt: date,
                targetCompletionDate: date,
                acknowledgeWarnings: true,
                overrideNote: "Reviewed dependencies",
              },
              "broken",
            ),
            "CHAIN_BROKEN",
          )
        }),
      ),
    )
    it.effect("retains all four amended packs, protects fees and requires cleared checks", () =>
      scenario((s) =>
        Effect.gen(function* () {
          const { id: offerId } = yield* create(s)
          yield* run(s, { _tag: "relayOfferToVendor", offerId, reference: "Email" })
          const { id: saleId } = yield* run(s, {
            _tag: "acceptOffer",
            offerId,
            overrideFinancialCheck: true,
          })
          const same = yield* firm(s, "Same LLP")
          const command = {
            _tag: "assignSolicitors",
            saleId,
            vendorSolicitorContactId: same.id,
            buyerSolicitorContactId: same.id,
          } as const
          yield* reject(run(s, command), "SAME_SOLICITOR_CONFLICT_WARNING")
          yield* run(s, { ...command, conflictWaiverReason: "Separate teams confirmed" })
          yield* reject(run(s, { _tag: "issueMemorandumOfSale", saleId }), "BUYER_AML_REQUIRED")
          const offer = yield* salesOfferDetail(s.actor, offerId)
          yield* run(s, {
            _tag: "recordBuyerCheck",
            offerId,
            verificationId: offer.checks[0]?.id ?? "",
            identity: "passed",
            sanctions: "clear",
            pepFlag: false,
            evidenceNote: "Passed check",
          })
          const v1 = yield* dispatch(s, saleId)
          yield* run(s, {
            _tag: "renegotiatePrice",
            saleId,
            newAgreedPricePence: 24000000,
            reason: "Survey",
            effectiveDate: v1.today,
          })
          const changed = yield* salesDetail(s.actor, saleId)
          assert.strictEqual(changed.offer.amountPence, 25000000)
          assert.strictEqual(changed.sale.progression.memorandumRevisionRequired, true)
          assert.strictEqual(changed.chain[0]?.agreedPricePence, 24000000)
          const v2 = yield* dispatch(s, saleId)
          assert.lengthOf(
            v2.documents.filter((d) => d.kind === "memorandum"),
            8,
          )
          yield* Effect.flip(
            salesDocument({ ...s.actor, branchIds: [] }, v1.documents[0]?.id ?? "missing"),
          )
        }),
      ),
    )
    it.effect("ledger failure rolls back exchange and simultaneous completion replays once", () =>
      scenario((s) =>
        withLedger(
          Effect.gen(function* () {
            const { saleId, date } = yield* ready(s)
            const command = {
              _tag: "completeSale",
              saleId,
              actualCompletionDate: date,
              simultaneousExchangeAndCompletion: true,
              fundsReference: "Conveyancer receipt",
            } as const
            yield* reject(run(s, command), "IDEMPOTENCY_KEY_REQUIRED")
            const error = yield* Effect.flip(
              executeSales(
                { ...s.actor, role: "negotiator" },
                { command, idempotencyKey: "denied" },
              ),
            )
            assert.instanceOf(error, Forbidden)
            assert.strictEqual(
              (yield* salesDetail(s.actor, saleId)).summary.listingStatus,
              "sold_stc",
            )
            const posting = run(s, command, "same")
            yield* posting
            yield* posting
            const db = yield* Database
            const bills = yield* db.query.lettingInvoices.findMany({ where: { linkedId: saleId } })
            assert.lengthOf(bills, 1)
            const bill = bills[0]
            assert.isDefined(bill)
            assert.strictEqual(bill.vatPence, 77750n)
            assert.strictEqual(bill.balancePence, 466500n)
            const lines = yield* db.query.journalLines.findMany({
              where: { journalEntryId: bill.journalEntryId },
            })
            assert.lengthOf(lines, 3)
            assert.strictEqual(
              lines.reduce((a, l) => a + l.debitPence - l.creditPence, 0n),
              0n,
            )
            const detail = yield* salesDetail(s.actor, saleId)
            assert.strictEqual(detail.saleSummary.completedCount, 6)
            assert.strictEqual(detail.offer.status, "contracts_exchanged")
            assert.strictEqual((yield* salesReports(s.actor, {}))[0]?.status, "completed")
            const owners = () =>
              db.query.propertyOwners.findMany({ where: { propertyId: s.input.propertyId } })
            assert.strictEqual((yield* owners())[0]?.partyId, s.input.applicantPartyId)
            const failure = {
              _tag: "markFallenThrough",
              saleId,
              fallenThroughDate: date,
              fallenThroughReason: "Breach",
              postFallThroughListingAction: "remarket_available",
            } as const
            yield* reject(run(s, failure), "INVALID_SALE_TRANSITION")
            const reopen = {
              _tag: "reopenSale",
              saleId,
              reopenReason: "Wrong completion date",
              preserveExchange: true,
            } as const
            yield* Effect.flip(
              executeSales({ ...s.actor, role: "negotiator" }, { command: reopen }),
            )
            yield* run(s, reopen)
            assert.strictEqual((yield* owners())[0]?.partyId, s.vendorId)
            assert.strictEqual((yield* salesReports(s.actor, {}))[0]?.status, "exchanged")
            yield* reject(run(s, failure, "pull"), "INVALID_INPUT")
            yield* run(
              s,
              {
                ...failure,
                invoiceDisposition: "issue_full_credit_note",
                postExchangeBreachConfirmation: true,
                breachParty: "buyer_default",
                solicitorNoticeRef: "Notice",
              },
              "pull",
            )
            assert.strictEqual(
              (yield* db.query.lettingInvoices.findFirst({ where: { id: bill.id } }))?.balancePence,
              0n,
            )
            assert.strictEqual(
              (yield* salesDetail(s.actor, saleId)).summary.listingStatus,
              "available",
            )
          }),
        ),
      ),
    )
  })
})
