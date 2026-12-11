import { assert, describe, layer } from "@effect/vitest"
import { Effect, Layer } from "effect"
import { PDFDocument } from "pdf-lib"
import { Database, eq, parties, user } from "@proply/db"
import { Storage } from "@proply/storage"
import type { EnvelopeDraft } from "@proply/contracts/accounting"
import { OutboundMessaging } from "../integrations"
import { ScenarioServices } from "../appraisal/services/test-scenarios"
import { hasDatabase } from "../appraisal/services/test-fixtures"
import { generateDemands, collectBalances } from "./batch"
import { invoiceFile, emailInvoice, publicInvoice } from "./invoice-delivery"
import { recordReceipt } from "./receipts"
import { accountsView } from "./bank"
import { withBooks } from "./fixtures"
import { reportPdf } from "./pdf"
import { decideSigning, envelopeCommand, envelopeFile, openSigning, publicCopy } from "./signing"
import { dispatchQueuedMessages } from "../appraisal/services/messages"
import { anonymiseParty, purgeSignatures } from "./privacy"
import { processEnvelope } from "./signing-jobs"
const files = new Map<string, Uint8Array>()
const vault = Layer.succeed(
  Storage,
  Storage.of({
    enabled: true,
    put: (k, data) =>
      Effect.sync(() => {
        files.set(k, data)
        return true
      }),
    remove: (k) => Effect.sync(() => files.delete(k)),
    read: (k) => Effect.succeed(files.get(k) ?? null),
  }),
)
const evidence = { ip: "127.0.0.1", agent: "Integration test" }
const invited = Effect.fn(function* (organisationId: string, template = "signing_invite") {
  const db = yield* Database
  const messages = yield* db.query.outboundMessages
    .findMany({ where: { organisationId, template } })
    .pipe(Effect.orDie)
  return messages.map((m) => ({ to: m.toAddress, token: m.body.split("/").at(-1) ?? "" }))
})
const draft = Effect.fn(function* () {
  const pdf = yield* reportPdf("Terms", ["Agreement to sign"])
  return {
    title: "Agreement",
    category: "general",
    linkedEntityId: "file",
    pdf: Buffer.from(pdf).toString("base64"),
    routingMode: "sequential",
    signers: [
      { name: "Sam", email: "sam@example.test", signOrder: 1, role: "tenant" },
      { name: "Lee", email: "lee@example.test", signOrder: 2, role: "landlord" },
    ],
  } satisfies EnvelopeDraft
})
describe.skipIf(!hasDatabase)("signing", () =>
  layer(
    Layer.mergeAll(
      ScenarioServices(),
      vault,
      Layer.succeed(OutboundMessaging, { ...OutboundMessaging.logging, mode: "smtp" }),
    ),
    { excludeTestServices: true },
  )("envelopes", (test) => {
    test.effect(
      "blocks active or unauthorised erasure, retries the signature purge and keeps the sealed record",
      () =>
        withBooks(({ actor, organisationId, branchId, lead }) =>
          Effect.gen(function* () {
            const db = yield* Database
            const partyId = "former_" + organisationId
            const input = {
              idempotencyKey: "erase",
              partyId,
              branchId,
              basis: "retention_expired" as const,
              confirmName: "Sam",
              reviewed: true as const,
            }
            assert.equal(
              (yield* Effect.flip(anonymiseParty({ ...actor, role: "manager" }, input))).status,
              403,
            )
            assert.equal(
              (yield* Effect.flip(
                anonymiseParty(actor, { ...input, partyId: lead, confirmName: "Tenant" }),
              )).status,
              412,
            )
            yield* db
              .insert(parties)
              .values({
                id: partyId,
                organisationId,
                kind: "person",
                displayName: "Sam",
                email: "sam@example.test",
                phone: "123",
              })
              .pipe(Effect.orDie)
            const data = yield* draft()
            const { id } = yield* envelopeCommand(actor, {
              branchId,
              idempotencyKey: "create",
              action: "create",
              draft: { ...data, signers: data.signers.slice(0, 1) },
            })
            yield* envelopeCommand(actor, {
              branchId,
              envelopeId: id,
              idempotencyKey: "send",
              action: "send",
            })
            const token = (yield* invited(organisationId))[0]?.token ?? ""
            yield* dispatchQueuedMessages()
            assert.equal((yield* Effect.flip(anonymiseParty(actor, input))).status, 412)
            const page = yield* openSigning(token, evidence)
            yield* decideSigning(
              token,
              "sign",
              { action: "sign", documentHash: page.sha256, consent: true, signature: "Sam" },
              evidence,
            )
            yield* processEnvelope({ id, branchId, organisationId })
            yield* dispatchQueuedMessages()
            const file = yield* envelopeFile(actor, branchId, id, "signed")
            const before = yield* accountsView(actor, branchId)
            const applied = yield* anonymiseParty(actor, input)
            assert.deepEqual(yield* anonymiseParty(actor, input), applied)
            assert.equal((yield* accountsView(actor, branchId)).pendingPurges, 1)
            assert.equal(
              yield* purgeSignatures().pipe(
                Effect.provideService(
                  Storage,
                  Storage.of({
                    enabled: true,
                    put: () => Effect.succeed(false),
                    remove: () => Effect.succeed(false),
                  }),
                ),
              ),
              0,
            )
            assert.equal((yield* accountsView(actor, branchId)).pendingPurges, 1)
            assert.equal(yield* purgeSignatures(), 1)
            assert.equal(yield* purgeSignatures(), 0)
            const after = yield* accountsView(actor, branchId)
            assert.equal(after.pendingPurges, 0)
            assert.deepEqual(after.trial, before.trial)
            assert.equal((yield* envelopeFile(actor, branchId, id, "signed")).sha256, file.sha256)
            const party = yield* db.query.parties
              .findFirst({ where: { id: partyId } })
              .pipe(Effect.orDie)
            assert.equal(party?.email, null)
            assert.equal(party?.phone, null)
            const signer = yield* db.query.esignSigners
              .findFirst({ where: { envelopeId: id } })
              .pipe(Effect.orDie)
            assert.equal(signer?.signatureKey, null)
            assert.equal(signer?.signedIp, null)
            const audit = yield* db.query.auditEvents
              .findMany({
                where: { organisationId, entityId: partyId, action: "person.anonymised" },
              })
              .pipe(Effect.orDie)
            assert.lengthOf(audit, 1)
            assert.equal(audit[0]?.detail, input.basis)
          }),
        ),
    )
    test.effect(
      "applies an advance once, revokes stale private copies and rolls back stale collections",
      () =>
        withBooks(({ actor, branchId, organisationId, tenancyId, lead }) =>
          Effect.gen(function* () {
            const db = yield* Database
            const email = "lee@example.test"
            yield* db.update(parties).set({ email }).where(eq(parties.id, lead)).pipe(Effect.orDie)
            const paymentDate = "2026-01-01"
            yield* recordReceipt(actor, {
              branchId,
              tenancyId,
              kind: "rent_receipt",
              amountPence: 2000n,
              paymentDate,
              reference: "advance",
              allocations: [],
              idempotencyKey: "advance",
            })
            const version = (yield* accountsView(actor, branchId)).tenancies[0]?.version ?? 0
            const demands = {
              branchId,
              idempotencyKey: "issue",
              periods: [{ tenancyId, dueDate: paymentDate, version }],
            }
            const issued = yield* generateDemands(actor, demands)
            assert.deepEqual(yield* generateDemands(actor, demands), issued)
            assert.equal(
              (yield* Effect.flip(generateDemands(actor, { ...demands, idempotencyKey: "stale" })))
                .status,
              409,
            )
            const current = () =>
              accountsView(actor, branchId).pipe(
                Effect.map((v) => v.invoices.find((b) => b.kind === "rent_demand")),
              )
            const bill = yield* current()
            assert.equal(bill?.balancePence, 98001n)
            assert.equal(bill?.email, email)
            const invoiceId = bill?.id ?? ""
            const file = yield* invoiceFile(actor, branchId, invoiceId)
            assert.equal(file.title, bill?.invoiceNumber)
            const request = { branchId, invoiceId, idempotencyKey: "mail", email }
            assert.equal(
              (yield* Effect.flip(emailInvoice(actor, { ...request, email: "wrong@example.test" })))
                .status,
              404,
            )
            const mailed = yield* emailInvoice(actor, request)
            assert.deepEqual(yield* emailInvoice(actor, request), mailed)
            const links = yield* invited(organisationId, "invoice_link")
            assert.equal(links.length, 1)
            const token = links[0]?.token ?? ""
            const sent = yield* publicInvoice(token)
            assert.equal((yield* publicInvoice(token)).sha256, sent.sha256)
            assert.equal(
              (yield* Effect.promise(() => PDFDocument.load(sent.pdf))).getPageCount(),
              1,
            )
            yield* emailInvoice(actor, { ...request, idempotencyKey: "resend" })
            assert.equal((yield* Effect.flip(publicInvoice(token))).status, 410)
            const split = { invoiceId, amountPence: 98001n }
            const collection = {
              branchId,
              paymentDate,
              reference: "cleared",
              idempotencyKey: "collect",
              balances: [split],
            }
            yield* Effect.flip(collectBalances(actor, { ...collection, balances: [split, split] }))
            assert.equal((yield* current())?.balancePence, 98001n)
            const collected = yield* collectBalances(actor, collection)
            assert.deepEqual(yield* collectBalances(actor, collection), collected)
            assert.equal((yield* current())?.balancePence, 0n)
          }),
        ),
    )
    test.effect(
      "gates each group, checks the frozen hash and issues a single signed copy per recipient",
      () =>
        withBooks(({ actor, branchId, organisationId }) =>
          Effect.gen(function* () {
            yield* (yield* Database)
              .insert(user)
              .values({ id: actor.userId, name: "Agent", email: actor.userId + "@example.test" })
              .pipe(Effect.orDie)
            const { id } = yield* envelopeCommand(actor, {
              action: "create",
              draft: yield* draft(),
              branchId,
              idempotencyKey: "make",
            })
            yield* envelopeCommand(actor, {
              branchId,
              action: "send",
              envelopeId: id,
              idempotencyKey: "send",
            })
            assert.equal((yield* invited(organisationId)).length, 1)
            for (const recipient of ["sam", "lee"]) {
              const token =
                (yield* invited(organisationId)).find((r) => r.to.startsWith(recipient))?.token ??
                ""
              const page = yield* openSigning(token, evidence)
              const sign = {
                action: "sign",
                signature: page.name,
                documentHash: page.sha256,
                consent: true,
              } as const
              assert.equal(
                (yield* Effect.flip(
                  decideSigning(token, "decision", { ...sign, documentHash: "invalid" }, evidence),
                )).status,
                422,
              )
              const result = yield* decideSigning(token, "decision", sign, evidence)
              assert.deepEqual(yield* decideSigning(token, "decision", sign, evidence), result)
              assert.equal((yield* Effect.flip(openSigning(token, evidence))).status, 410)
            }
            const job = { id, organisationId, branchId }
            assert.equal(yield* processEnvelope(job), 1)
            assert.equal(yield* processEnvelope(job), 0)
            assert.lengthOf(yield* invited(organisationId, "accounts_notice"), 1)
            const copies = yield* invited(organisationId, "signed_copy")
            assert.equal(copies.length, 2)
            const signed = yield* publicCopy(copies[0]?.token ?? "")
            yield* dispatchQueuedMessages()
            assert.isFalse(
              (yield* invited(organisationId, "signed_copy")).some((m) => m.token.includes("tok_")),
            )
            const pdf = yield* Effect.promise(() => PDFDocument.load(signed.pdf))
            assert.equal(pdf.getPageCount(), 3)
            assert.equal((yield* envelopeFile(actor, branchId, id, "signed")).sha256, signed.sha256)
            assert.notEqual(
              (yield* envelopeFile(actor, branchId, id, "certificate")).sha256,
              signed.sha256,
            )
          }),
        ),
    )
    test.effect("revokes every parallel invitation on decline", () =>
      withBooks(({ actor, branchId, organisationId }) =>
        Effect.gen(function* () {
          const { id } = yield* envelopeCommand(actor, {
            action: "create",
            draft: { ...(yield* draft()), routingMode: "parallel" },
            branchId,
            idempotencyKey: "make",
          })
          yield* envelopeCommand(actor, {
            branchId,
            action: "send",
            envelopeId: id,
            idempotencyKey: "send",
          })
          const people = yield* invited(organisationId)
          assert.equal(people.length, 2)
          const token = people[0]?.token ?? ""
          yield* openSigning(token, evidence)
          yield* decideSigning(
            token,
            "decline",
            { action: "decline", reason: "Wrong address" },
            evidence,
          )
          assert.equal(
            (yield* Effect.flip(openSigning(people[1]?.token ?? "", evidence))).status,
            410,
          )
        }),
      ),
    )
  }),
)
