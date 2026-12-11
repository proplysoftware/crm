import { assert, describe, layer } from "@effect/vitest"
import { Effect, Result } from "effect"
import { PDFDocument, PDFRawStream } from "pdf-lib"
import { inflateSync } from "node:zlib"
import { dispatchSalesDelivery } from "./delivery"
import { OutboundMessaging, type OutboundEmail } from "../integrations/messaging"
import { Database, tenancies, parties, instructions, listings, complianceHolds } from "@proply/db"
import { SalesError, type SalesCommand, type ChainDetails } from "@proply/contracts/sales"
import { ScenarioServices } from "../appraisal/services/test-scenarios"
import { hasDatabase } from "../appraisal/services/test-fixtures"
import { scenario, type Scenario } from "./fixtures"
import {
  createSalesOfferFromViewing,
  executeSales,
  listOffers,
  listProgression,
  salesCatalog,
  salesOfferDetail,
  salesDetail,
  salesDocument,
  salesReports,
} from "./index"
import { reconcileStatement, reverseJournal } from "../accounting"
import { Tasks, Transaction } from "../platform"
import { instructionRecordSigned } from "../appraisal/services/instructions"
import { listingGet, listingUpdateMaterialInfo } from "../appraisal/services/listings"
import { Forbidden, PreconditionFailed, Pence } from "@proply/contracts/appraisal"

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
      const text = pdf.context
        .enumerateIndirectObjects()
        .flatMap(([, object]) => {
          if (!(object instanceof PDFRawStream)) return []
          const decoded = inflateSync(object.getContents()).toString("latin1")
          return Array.from(decoded.matchAll(/<([A-F0-9]+)> Tj/g), (m) =>
            Buffer.from(m[1] ?? "", "hex").toString("latin1"),
          )
        })
        .join(" ")
      assert.include(text, "10 High Street")
      assert.strictEqual(text.includes("Agency commission"), d.recipient.startsWith("vendor"))
      assert.strictEqual(text.includes("Buyer check references"), d.recipient === "buyer_solicitor")
      assert.notInclude(text, "Bank letter")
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
  layer(ScenarioServices(), { excludeTestServices: true })("lifecycle", (it) => {
    it.effect("protects the marketing price when an offer owns a sale", () =>
      scenario((s) =>
        Effect.gen(function* () {
          const listing = yield* listingGet(s.actor, s.instructionId)
          yield* accepted(s)
          const failure = yield* Effect.flip(
            listingUpdateMaterialInfo(s.actor, {
              listingId: s.input.listingId,
              materialInfo: { ...listing.materialInfo, priceOrRentPence: Pence.make(123) },
            }),
          )
          assert.instanceOf(failure, PreconditionFailed)
          assert.strictEqual(
            (yield* listingGet(s.actor, s.instructionId)).materialInfo.priceOrRentPence,
            27000000,
          )
        }),
      ),
    )
    it.effect(
      "blocks completion until amended packs have dispatch evidence and credits a deed once",
      () =>
        scenario((s) =>
          withLedger(
            Effect.gen(function* () {
              const { saleId, date } = yield* ready(s)
              yield* run(
                s,
                {
                  _tag: "exchangeContracts",
                  saleId,
                  contractsExchangedAt: date,
                  targetCompletionDate: date,
                },
                "exchange",
              )
              const price = {
                _tag: "renegotiatePrice",
                saleId,
                newAgreedPricePence: 24000000,
                reason: "Survey",
                effectiveDate: date,
              } as const
              yield* reject(run(s, price), "INVALID_INPUT")
              const deed = run(s, { ...price, deedOfVariationRef: "Deed 1" }, "deed")
              yield* deed
              yield* deed
              const db = yield* Database
              assert.strictEqual(
                (yield* db.query.lettingInvoices.findFirst({ where: { linkedId: saleId } }))
                  ?.balancePence,
                447840n,
              )
              yield* run(s, { _tag: "issueMemorandumOfSale", saleId })
              const complete = run(
                s,
                { _tag: "completeSale", saleId, actualCompletionDate: date },
                "complete",
              )
              yield* reject(complete, "AMENDED_MEMORANDUM_REQUIRED")
              const pending = yield* salesDetail(s.actor, saleId)
              for (const doc of pending.documents.filter(
                (d) => d.kind === "memorandum" && d.version === 2,
              ))
                for (const receipt of doc.deliveries)
                  yield* run(s, {
                    _tag: "confirmDelivery",
                    saleId,
                    deliveryId: receipt.id,
                    reference: "Register",
                  })
              yield* complete
              assert.strictEqual((yield* salesDetail(s.actor, saleId)).sale.status, "completed")
            }),
          ),
        ),
    )
    it.effect(
      "allows an accepted cash offer to complete deferred funds verification without undoing acceptance",
      () =>
        scenario((s) =>
          Effect.gen(function* () {
            const { id: offerId } = yield* create(s)
            yield* run(s, { _tag: "relayOfferToVendor", offerId, reference: "Letter" })
            const { id: saleId } = yield* run(s, {
              _tag: "acceptOffer",
              offerId,
              overrideFinancialCheck: true,
            })
            yield* run(s, {
              _tag: "verifyOfferFinances",
              offerId,
              proofOfFundsVerifiedPence: s.input.amountPence,
              evidenceRef: "Bank statement",
            })
            const detail = yield* salesDetail(s.actor, saleId)
            assert.strictEqual(detail.offer.status, "accepted")
            assert.strictEqual(detail.saleSummary.completedCount, 1)
          }),
        ),
    )
    it.effect("checks live tenancy notices, protected deposits and rent before exchange", () =>
      scenario((s) =>
        withLedger(
          Effect.gen(function* () {
            const db = yield* Database
            const { saleId, date } = yield* ready(s)
            const id = "tenancy_" + s.organisationId
            yield* db.insert(tenancies).values({
              id,
              organisationId: s.organisationId,
              branchId: s.branchId,
              listingId: s.input.listingId,
              instructionId: s.instructionId,
              propertyId: s.input.propertyId,
              landlordPartyId: s.vendorId,
              leadTenantId: s.input.applicantPartyId,
              reference: "T-001",
              status: "active",
              tenancyType: "assured",
              serviceLevel: "managed",
              startDate: date,
              originalTermStartDate: date,
              rentPence: 120050n,
              rentFrequencyUnit: "monthly",
              firstRentDueDate: date,
              depositPence: 100000n,
              depositHeldBy: "scheme",
              tdpReference: "TDP123",
            })
            const exchange = run(
              s,
              {
                _tag: "exchangeContracts",
                saleId,
                contractsExchangedAt: date,
                targetCompletionDate: date,
              },
              "occupation",
            )
            yield* reject(exchange, "VACANT_POSSESSION_AT_RISK")
            yield* run(s, {
              _tag: "updateMilestones",
              saleId,
              changes: { vacantPossessionRequired: false },
            })
            yield* reject(
              run(s, { _tag: "issueMemorandumOfSale", saleId }),
              "TENANCY_COMPLIANCE_REQUIRED",
            )
            yield* run(s, {
              _tag: "updateMilestones",
              saleId,
              changes: { cp12Status: "Current", eicrStatus: "Current", epcStatus: "C" },
            })
            const packs = yield* dispatch(s, saleId)
            assert.strictEqual(packs.sale.progression.tenancies?.[0]?.rentPence, 120050)
            yield* db.$client`update tenancies set rent_pence=135000 where id=${id}`
            yield* reject(exchange, "TENANCY_CHANGED")
            yield* dispatch(s, saleId)
            yield* exchange
          }),
        ),
      ),
    )
    it.effect(
      "dispatches only the current recipient pack once and requires review for uncertain delivery",
      () =>
        scenario((s) =>
          Effect.gen(function* () {
            const { saleId } = yield* accepted(s)
            yield* instruct(s, saleId)
            yield* run(s, { _tag: "issueMemorandumOfSale", saleId })
            const prepared = yield* salesDetail(s.actor, saleId)
            const docs = prepared.documents.filter((d) => d.kind === "memorandum")
            const sends: OutboundEmail[] = []
            const smtp = OutboundMessaging.of({
              ...OutboundMessaging.logging,
              mode: "smtp",
              sendEmail: (message) =>
                Effect.sync(() => {
                  sends.push(message)
                  return { provider: "smtp", messageId: "smtp-receipt" + sends.length }
                }),
            })
            const fake = Effect.provideService(OutboundMessaging, smtp)
            for (const [i, doc] of docs.entries()) {
              const receipt = doc.deliveries[0]
              assert.isDefined(receipt)
              const queue = {
                _tag: "queueDelivery",
                saleId,
                deliveryId: receipt.id,
                email: receipt.email ?? "",
                permissionConfirmed: true,
              } as const
              yield* reject(run(s, queue), "EMAIL_UNAVAILABLE")
              yield* reject(
                fake(run(s, { ...queue, email: "other@example.test" })),
                "INVALID_INPUT",
              )
              yield* fake(run(s, queue, "authorize-" + i))
              yield* fake(run(s, queue, "authorize-" + i))
              yield* reject(
                run(s, {
                  _tag: "confirmDelivery",
                  saleId,
                  deliveryId: receipt.id,
                  reference: "Manual",
                }),
                "INVALID_INPUT",
              )
              assert.isNull((yield* salesDetail(s.actor, saleId)).sale.progression.memorandumSentAt)
              if (!i) {
                const noReceipt = OutboundMessaging.of({
                  ...smtp,
                  sendEmail: () => Effect.succeed({ provider: "smtp", messageId: null }),
                })
                assert.isFalse(
                  yield* dispatchSalesDelivery(receipt.id).pipe(
                    Effect.provideService(OutboundMessaging, noReceipt),
                  ),
                )
                const pendingReview = yield* salesDetail(s.actor, saleId)
                assert.isTrue(
                  pendingReview.activity.some(
                    (e) => e.action === "sales.memorandum.dispatch_review",
                  ),
                )
                yield* reject(fake(run(s, queue)), "DELIVERY_NOT_PENDING")
                yield* fake(run(s, { ...queue, retryConfirmed: true }))
              }
              const send = fake(dispatchSalesDelivery(receipt.id))
              assert.lengthOf(
                (yield* Effect.all([send, send], { concurrency: 2 })).filter(Boolean),
                1,
              )
              assert.strictEqual(sends.at(-1)?.to, receipt.email)
              assert.strictEqual(sends.at(-1)?.pdf?.name, doc.name)
              assert.strictEqual(
                sends.at(-1)?.pdf?.base64,
                (yield* salesDocument(s.actor, doc.id)).pdf,
              )
            }
            assert.lengthOf(sends, 4)
            assert.strictEqual(
              (yield* salesDetail(s.actor, saleId)).summary.listingStatus,
              "sold_stc",
            )
            yield* run(s, { _tag: "issueMemorandumOfSale", saleId })
            const next = (yield* salesDetail(s.actor, saleId)).documents.find(
              (d) => d.kind === "memorandum" && d.version === 2,
            )?.deliveries[0]
            assert.isDefined(next)
            yield* fake(
              run(s, {
                _tag: "queueDelivery",
                saleId,
                deliveryId: next.id,
                email: next.email ?? "",
                permissionConfirmed: true,
              }),
            )
            yield* run(s, { _tag: "updateMilestones", saleId, changes: { inclusions: "Curtains" } })
            assert.isFalse(yield* fake(dispatchSalesDelivery(next.id)))
            assert.lengthOf(sends, 4)
          }),
        ),
    )
    it.effect("separates authorisation to release keys from an acknowledged handover", () =>
      scenario((s) =>
        withLedger(
          Effect.gen(function* () {
            const { saleId, date } = yield* ready(s)
            yield* run(
              s,
              {
                _tag: "completeSale",
                saleId,
                actualCompletionDate: date,
                simultaneousExchangeAndCompletion: true,
                fundsReference: "Conveyancer BACS 2",
              },
              "funds",
            )
            const authorised = yield* salesDetail(s.actor, saleId)
            assert.isNull(authorised.sale.progression.keysReleasedAt)
            assert.isDefined(authorised.sale.progression.keyReleaseAuthorisedAt)
            const handover = {
              _tag: "confirmKeyHandover",
              saleId,
              receipt: "Key register record 7",
              recipientPartyId: s.input.applicantPartyId,
            } as const
            yield* reject(run(s, { ...handover, recipientPartyId: s.vendorId }), "INVALID_INPUT")
            yield* run(s, handover, "handover")
            yield* run(s, handover, "handover")
            assert.isNotNull((yield* salesDetail(s.actor, saleId)).sale.progression.keysReleasedAt)
            yield* reject(run(s, handover), "INVALID_SALE_TRANSITION")
          }),
        ),
      ),
    )
    it.effect("enforces a signed vendor instruction for both direct and viewing offers", () =>
      scenario((s) =>
        Effect.gen(function* () {
          const { saleId } = yield* accepted(s)
          const command = {
            _tag: "setFurtherOffers",
            saleId,
            acceptFurtherOffers: false,
            signedInstructionRef: "Signed instruction 28",
          } as const
          yield* run(s, command)
          yield* reject(create(s, 29000000), "VENDOR_DECLINED_FURTHER_OFFERS")
          yield* reject(
            createSalesOfferFromViewing(s.actor, s.input),
            "VENDOR_DECLINED_FURTHER_OFFERS",
          )
          yield* run(s, {
            ...command,
            acceptFurtherOffers: true,
            signedInstructionRef: "Signed change 30",
          })
          yield* createSalesOfferFromViewing(s.actor, s.input)
        }),
      ),
    )
    it.effect(
      "checks incoming joint buyers and renewed evidence, preserves the original PDF and four packs",
      () =>
        scenario((s) =>
          Effect.gen(function* () {
            const { saleId, offerId } = yield* ready(s)
            const db = yield* Database
            const partyId = "joint_" + s.organisationId
            yield* db.insert(parties).values({
              id: partyId,
              organisationId: s.organisationId,
              email: "joint@example.test",
              kind: "person",
              displayName: "Joint buyer",
            })
            const change = {
              _tag: "changeBuyerGroup",
              operation: "add",
              capacity: "joint",
              saleId,
              partyId,
              reason: "Approved in writing",
            } as const
            yield* reject(run(s, { ...change, partyId: s.vendorId }), "INVALID_INPUT")
            yield* run(s, change)
            const detail = yield* salesDetail(s.actor, saleId)
            assert.isTrue(detail.sale.progression.memorandumRevisionRequired)
            assert.lengthOf(detail.buyers, 2)
            const check = detail.checks.find((v) => v.partyId === partyId)
            assert.isDefined(check)
            const verify = {
              _tag: "recordBuyerCheck",
              offerId,
              verificationId: check.id,
              evidenceNote: "Verified source",
              identity: "passed",
              sanctions: "clear",
              pepFlag: true,
            } as const
            yield* run(s, verify)
            yield* reject(run(s, { _tag: "issueMemorandumOfSale", saleId }), "BUYER_AML_REQUIRED")
            const review = {
              _tag: "resolveBuyerCheck",
              verificationId: check.id,
              offerId,
              action: "approve_edd",
              note: "Reviewed documents",
            } as const
            assert.instanceOf(
              yield* Effect.flip(
                executeSales({ ...s.actor, role: "negotiator" }, { command: review }),
              ),
              Forbidden,
            )
            yield* run(s, review)
            yield* db.$client`update verifications set expires_on='2020-02-12' where id=${check.id}`
            yield* reject(run(s, { _tag: "issueMemorandumOfSale", saleId }), "BUYER_AML_REQUIRED")
            yield* run(s, { ...verify, pepFlag: false })
            const sent = yield* dispatch(s, saleId)
            const buyerPacks = sent.documents.filter(
              (d) => d.kind === "memorandum" && d.recipient === "buyer",
            )
            assert.strictEqual(buyerPacks.find((d) => d.version === 1)?.deliveries.length, 1)
            assert.strictEqual(buyerPacks.find((d) => d.version === 2)?.deliveries.length, 2)
          }),
        ),
    )
    it.effect("protects the listing method and matches exact contact email addresses", () =>
      scenario((s) =>
        Effect.gen(function* () {
          const input = {
            _tag: "createOffer",
            listingId: s.input.listingId,
            buyer: { partyId: s.input.applicantPartyId },
            amountPence: s.input.amountPence,
            currencyCode: "GBP",
            fundingType: "cash",
          } as const
          yield* reject(run(s, { ...input, saleMethod: "unconditional_auction" }), "INVALID_INPUT")
          const email = "buy_r@example.test"
          const cmd = { ...input, buyer: { displayName: "New person", email } }
          yield* run(s, cmd)
          yield* reject(run(s, cmd), "BUYER_EXISTS")
          assert.lengthOf((yield* salesCatalog(s.actor, { search: email })).parties, 1)
        }),
      ),
    )
    for (const saleMethod of ["unconditional_auction", "modern_method_auction"] as const)
      it.effect("posts only the applicable charge for " + saleMethod, () =>
        scenario((s) =>
          withLedger(
            Effect.gen(function* () {
              const db = yield* Database
              yield* db.$client`update instructions set terms=jsonb_set(terms,'{agencyType}','"auction"') where id=${s.instructionId}`
              const { id: offerId } = yield* run(s, {
                _tag: "createOffer",
                listingId: s.input.listingId,
                buyer: { partyId: s.input.applicantPartyId },
                amountPence: s.input.amountPence,
                currencyCode: "GBP",
                fundingType: "cash",
                saleMethod,
              })
              yield* qualify(s, offerId)
              const modern = saleMethod === "modern_method_auction"
              const command = {
                _tag: "acceptOffer",
                offerId,
                auctionLegalPackRef: "LP-002",
                depositReference: "D-007",
                ...(modern ? { reservationFeePence: 600000 } : {}),
              } as const
              yield* reject(run(s, command), "IDEMPOTENCY_KEY_REQUIRED")
              const acceptedOffer = run(s, command, "auction")
              const { id: saleId } = yield* acceptedOffer
              yield* acceptedOffer
              const detail = yield* salesDetail(s.actor, saleId)
              assert.strictEqual(detail.summary.listingStatus, modern ? "reserved" : "exchanged")
              assert.strictEqual(detail.sale.status, modern ? "in_progress" : "exchanged")
              const bills = yield* db.query.lettingInvoices.findMany({
                where: { linkedId: saleId },
              })
              assert.lengthOf(bills, 1)
              assert.strictEqual(
                bills[0]?.kind,
                modern ? "auction_reservation_fee" : "sales_commission",
              )
              assert.strictEqual(bills[0]?.partyId, modern ? s.input.applicantPartyId : s.vendorId)
            }),
          ),
        ),
      )
    it.effect(
      "partitions sales and fees by currency and refuses an unsupported exchange without posting",
      () =>
        scenario((s) =>
          Effect.gen(function* () {
            const { saleId } = yield* accepted(s)
            const detail = yield* salesDetail(s.actor, saleId)
            yield* run(s, {
              _tag: "markFallenThrough",
              saleId,
              fallenThroughDate: detail.today,
              fallenThroughReason: "Chain",
              postFallThroughListingAction: "remarket_available",
            })
            const { id: offerId } = yield* run(s, {
              _tag: "createOffer",
              listingId: s.input.listingId,
              buyer: { partyId: s.input.applicantPartyId },
              amountPence: s.input.amountPence,
              currencyCode: "EUR",
              fundingType: "cash",
            })
            yield* qualify(s, offerId)
            const { id: foreign } = yield* run(s, { _tag: "acceptOffer", offerId })
            yield* instruct(s, foreign)
            yield* dispatch(s, foreign)
            const report = yield* salesReports(s.actor, {})
            assert.deepEqual(report.map((r) => r.currencyCode).toSorted(), ["EUR", "GBP"])
            yield* reject(
              run(
                s,
                {
                  _tag: "exchangeContracts",
                  saleId: foreign,
                  contractsExchangedAt: detail.today,
                  targetCompletionDate: detail.today,
                  acknowledgeWarnings: true,
                  overrideNote: "Timing",
                },
                "fx",
              ),
              "LEDGER_CURRENCY_UNSUPPORTED",
            )
            assert.strictEqual((yield* salesDetail(s.actor, foreign)).sale.status, "in_progress")
            const db = yield* Database
            assert.lengthOf(
              yield* db.query.lettingInvoices.findMany({ where: { linkedId: foreign } }),
              0,
            )
          }),
        ),
    )
    it.effect(
      "charges the vendor upfront on signing through accounts and rolls back denied signing",
      () =>
        scenario((s) =>
          withLedger(
            Effect.gen(function* () {
              const db = yield* Database
              yield* db.$client`update instructions set status='draft',terms=jsonb_set(terms,'{upfrontFeePence}','12000') where id=${s.instructionId}`
              const sign = {
                instructionId: s.instructionId,
                signingChannel: "on_premises",
                ownerIsConsumer: true,
                signedAt: new Date().toISOString(),
                earlyStartWaiver: false,
                evidenceNote: "Signed terms",
              } as const
              yield* Effect.flip(instructionRecordSigned({ ...s.actor, role: "negotiator" }, sign))
              assert.strictEqual(
                (yield* db.query.instructions.findFirst({ where: { id: s.instructionId } }))
                  ?.status,
                "draft",
              )
              yield* instructionRecordSigned(s.actor, sign)
              yield* Effect.flip(instructionRecordSigned(s.actor, sign))
              const bills = yield* db.query.lettingInvoices.findMany({
                where: { linkedId: s.instructionId },
              })
              assert.lengthOf(bills, 1)
              assert.strictEqual(bills[0]?.kind, "sales_upfront_fee")
              assert.strictEqual(bills[0]?.partyId, s.vendorId)
              assert.strictEqual(bills[0]?.vatPence, 2400n)
              assert.strictEqual(bills[0]?.balancePence, 14400n)
            }),
          ),
        ),
    )
    it.effect(
      "clears an office receipt once, reconciles via accounts, and restores the balance on reversal",
      () =>
        scenario((s) =>
          withLedger(
            Effect.gen(function* () {
              const { saleId, date } = yield* ready(s)
              yield* run(
                s,
                {
                  _tag: "completeSale",
                  saleId,
                  actualCompletionDate: date,
                  simultaneousExchangeAndCompletion: true,
                },
                "sale",
              )
              const sale = yield* salesDetail(s.actor, saleId)
              const chargeId = sale.sale.progression.chargeId ?? "missing"
              const paid = {
                _tag: "recordSalesReceipt",
                saleId,
                chargeId,
                amountPence: 466500,
                bankTransactionId: "BACS-111",
                paymentDate: date,
                reference: "Solicitor settlement",
              } as const
              yield* reject(run(s, paid), "IDEMPOTENCY_KEY_REQUIRED")
              assert.instanceOf(
                yield* Effect.flip(
                  executeSales(
                    { ...s.actor, role: "negotiator" },
                    { command: paid, idempotencyKey: "denied" },
                  ),
                ),
                Forbidden,
              )
              yield* Effect.flip(run(s, { ...paid, amountPence: 466501 }, "over"))
              const receipt = yield* run(s, paid, "settled")
              assert.strictEqual((yield* run(s, paid, "settled")).id, receipt.id)
              assert.strictEqual((yield* run(s, paid, "another")).id, receipt.id)
              const db = yield* Database
              const row = yield* db.query.bankPayments.findFirst({ where: { id: receipt.id } })
              assert.isDefined(row)
              assert.strictEqual(row.direction, "in")
              const bank = yield* db.query.bankAccounts.findFirst({
                where: { id: row.bankAccountId },
              })
              assert.strictEqual(bank?.accountType, "office_account")
              yield* Effect.flip(
                reverseJournal(s.actor, {
                  entryId: row.journalEntryId,
                  reason: "Wrong case",
                  branchId: s.branchId,
                  idempotencyKey: "wrong-type",
                }),
              )
              const state = () =>
                salesDetail(s.actor, saleId).pipe(Effect.map((d) => d.invoices[0]))
              const before = yield* state()
              assert.strictEqual(before?.balancePence, 0)
              assert.strictEqual(before?.receipts[0]?.reconciled, false)
              yield* reconcileStatement(s.actor, {
                branchId: s.branchId,
                bank: "office_account",
                statementDate: date,
                closingPence: 466500n,
                paymentIds: [receipt.id],
                zeroMovement: false,
                idempotencyKey: "statement",
              })
              assert.strictEqual((yield* state())?.receipts[0]?.reconciled, true)
              const reverse = {
                _tag: "reverseSalesReceipt",
                saleId,
                paymentId: receipt.id,
                reason: "Wrong payment reference",
              } as const
              yield* run(s, reverse, "undo")
              yield* run(s, reverse, "undo")
              yield* Effect.flip(run(s, reverse, "undo2"))
              const after = yield* state()
              assert.strictEqual(after?.balancePence, 466500)
              assert.strictEqual(after?.receipts[0]?.reversed, true)
            }),
          ),
        ),
    )
    it.effect("shows sales follow-ups only in authorised branch queues", () =>
      scenario((s) =>
        Effect.gen(function* () {
          const { id: offerId } = yield* create(s)
          const title = "Check the written relay"
          yield* run(s, { _tag: "createTask", offerId, title, dueDate: "2026-12-16" })
          const tasks = yield* Tasks
          for (const queue of ["all_open", "follow_ups"] as const) {
            const query = {
              organisationId: s.organisationId,
              queue,
              assigneeUserId: s.actor.userId,
            }
            const found = yield* tasks.listQueue({ ...query, branchIds: [s.branchId] })
            assert.isTrue(
              found.some(({ task }) => task.kind === "sales_follow_up" && task.title === title),
            )
            const hidden = yield* tasks.listQueue({ ...query, branchIds: [] })
            assert.isFalse(hidden.some(({ task }) => task.title === title))
          }
        }),
      ),
    )
    it.effect("requires a decision on a sibling letting and preserves an active hold", () =>
      scenario((s) =>
        Effect.gen(function* () {
          const db = yield* Database
          const id = "let_" + s.organisationId
          const instructionId = "let_ins_" + s.organisationId
          yield* db.insert(instructions).values({
            id: instructionId,
            organisationId: s.organisationId,
            branchId: s.branchId,
            brandId: s.brandId,
            propertyId: s.input.propertyId,
            reference: "L-01",
            kind: "lettings",
            ownerPartyIds: [s.vendorId],
            terms: {},
            status: "active",
          })
          yield* db.insert(listings).values({
            id,
            organisationId: s.organisationId,
            propertyId: s.input.propertyId,
            instructionId,
            kind: "letting",
            status: "available",
            onMarket: true,
            materialInfo: {},
          })
          const { id: offerId } = yield* create(s)
          yield* qualify(s, offerId)
          yield* reject(run(s, { _tag: "acceptOffer", offerId }), "LETTING_DECISION_REQUIRED")
          yield* db.insert(complianceHolds).values({
            id,
            organisationId: s.organisationId,
            instructionId,
            reportedByUserId: s.actor.userId,
            reportText: "Check instruction",
          })
          const accept = run(
            s,
            { _tag: "acceptOffer", offerId, siblingLettingAction: "suspend" },
            "dual",
          )
          const denied = yield* Effect.flip(accept)
          assert.instanceOf(denied, PreconditionFailed)
          assert.strictEqual(
            (yield* db.query.listings.findFirst({ where: { id } }))?.status,
            "available",
          )
          yield* db.$client`update compliance_holds set status='released' where id=${id}`
          yield* accept
          assert.strictEqual(
            (yield* db.query.listings.findFirst({ where: { id } }))?.status,
            "suspended",
          )
        }),
      ),
    )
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
