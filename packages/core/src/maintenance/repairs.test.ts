import { assert, describe, it, layer } from "@effect/vitest"
import { randomUUID } from "node:crypto"
import { Effect, Layer, Result } from "effect"
import { Storage } from "@proply/storage"
import { OutboundMessaging } from "../integrations"
import { processEnvelope } from "../accounting/signing-jobs"
import { OrganisationId, type StaffActor } from "@proply/contracts/appraisal"
import type {
  Allocation,
  PortalCommand,
  RepairAction,
  StaffCommand,
  SupplierData,
  Upload,
} from "@proply/contracts/maintenance"
import {
  Database,
  eq,
  keyCheckouts,
  parties,
  user,
  keySets,
  tenancies,
  tenancyParties,
  complianceEvents,
  complianceDefinitions,
  complianceBlocks,
  complianceUnits,
  complianceProgrammes,
  viewings,
  diaryEvents,
  viewingSiteVisits,
} from "@proply/db"
import { reportPdf } from "../accounting/pdf"
import {
  disputeMaintenanceRecharge,
  complaintCommand,
  envelopeCommand,
  decideSigning,
  openSigning,
} from "../accounting"
import { intakeMaintenance } from "./intake"
import { withBooks } from "../accounting/fixtures"
import { hasDatabase, type TestOrganisation } from "../appraisal/services/test-fixtures"
import { ScenarioServices, pricedValuation, instruct } from "../appraisal/services/test-scenarios"
import { now } from "../platform"
import { DAY_MS, HOUR_MS, MINUTE_MS } from "../units"
import { changeCustody, keySetAvailable } from "../viewing/keys"
import { price, workingDays, deadlines } from "./domain"
import { withRepairs } from "./fixtures"
import {
  portalCommand,
  portalView,
  repairLink,
  portalDocument,
  saveRepairLink,
  myRepairLinks,
} from "./portal"
import { defaultTerms, getContractorRegistration } from "./registry"
import { renewalLink, openRenewal, submitRenewal, renewalDocument } from "./renewals"
import { addLondonDays, londonDate } from "../appraisal/domain/dates"
import { changeIssue, getDesk, maintenanceCommand } from "./service"
import { atomic, staffPrincipal, staffIssue } from "./store"
import { checkRepair, credentialReminders } from "./jobs"

const invoice: Upload = {
  name: "supplier.pdf",
  mediaType: "application/pdf",
  content: Buffer.from(
    await Effect.runPromise(reportPdf("Supplier invoice", ["Professional services"])),
  ).toString("base64"),
}
const allocation: Allocation = { kind: "landlord", tenantBps: 0, evidence: null, costCodeId: null }
const lines = [{ kind: "labour", description: "Repair", netPence: 10000, vat: 20 }] as const
const credentials: typeof SupplierData.Type = {
  name: "North Repairs",
  active: true,
  billingVerified: true,
  hasEmployees: false,
  trades: ["general", "gas"],
  email: "north@example.test",
  certificates: [
    {
      kind: "pli",
      reference: "PLI-1",
      expiryDate: "2099-01-01",
      coverPence: 200000000,
      verified: true,
    },
  ],
}
const setup = Effect.fn(function* (
  actor: StaffActor,
  branchId: string,
  propertyId: string,
  landlordId: string,
  limit = 20000,
) {
  const command = (request: StaffCommand, key = randomUUID()) =>
    maintenanceCommand(actor, { branchId, key, command: request })
  yield* command({ _tag: "limit", userId: actor.userId, pence: limit })
  const supplier = yield* command({
    _tag: "supplier",
    version: 0,
    existingId: null,
    supplier: credentials,
  })
  const target = yield* command({
    _tag: "target",
    version: 0,
    existingId: null,
    propertyId,
    blockId: null,
    terms: {
      ...defaultTerms,
      service: "void",
      agencyWal: limit,
      landlordId,
      evidence: "Written instruction",
    },
  })
  const create = () =>
    command({
      _tag: "create",
      targetId: target.id,
      title: "Loose door",
      description: "Door closer damaged",
      priority: "urgent",
      hazard: "none",
      allowKeys: false,
      accessNotes: "Use rear entrance",
      file: null,
    })
  const change = (issueId: string, version: number, action: RepairAction) =>
    command({ _tag: "change", issueId, version, action })
  const direct: Extract<RepairAction, { _tag: "instruct" }> = {
    _tag: "instruct",
    trade: "general",
    contractorId: supplier.id,
    authorisedLimitPence: 12000,
    allocation,
    dependsOn: null,
    estimate: null,
    override: null,
    emergencyReason: null,
  }
  const view = (id: string) => staffIssue(actor, id)
  const link = (
    kind: Parameters<typeof repairLink>[1]["kind"],
    partyId: string,
    issueId: string | null,
    subjectId: string | null = null,
  ) =>
    Effect.map(
      repairLink(actor, { branchId, targetId: target.id, kind, partyId, issueId, subjectId }),
      (r) => ({ token: r.token }),
    )
  return { command, create, change, direct, view, link, contractorId: supplier.id }
})
const portal = (g: { token: string }, command: PortalCommand, key = randomUUID()) =>
  portalCommand(g, { key, command })
const viewingBooking = Effect.fn(function* (org: TestOrganisation) {
  const { actor, branchId, organisationId } = org
  const priced = yield* pricedValuation(org)
  const { propertyId, ownerPartyId } = priced
  const { sales } = yield* instruct(org, priced, ["sales"])
  const db = yield* Database
  const { create, change, direct, view } = yield* setup(actor, branchId, propertyId, ownerPartyId)
  const { id } = yield* create()
  const orderId = (yield* change(id, 1, direct)).workOrderId ?? ""
  const keySetId = "ks_" + id
  yield* db
    .insert(keySets)
    .values({ id: keySetId, tag: "Office", branchId, organisationId, propertyId })
  const at = (yield* now).getTime()
  const scope = { branchId, keySetId, propertyId, blockId: null }
  const source = {
    viewingId: "v_" + id,
    diaryEventId: "d_" + id,
    holderUserId: actor.userId,
  }
  const listing = yield* db.query.listings.findFirst({
    where: { instructionId: sales ?? "" },
  })
  if (!listing) return yield* Effect.die("Expected sales listing")
  const slot = {
    branchId,
    organisationId,
    propertyId,
    startAt: new Date(at + HOUR_MS),
    endAt: new Date(at + 2 * HOUR_MS),
    status: "confirmed",
  }
  yield* db.insert(diaryEvents).values({
    ...slot,
    id: source.diaryEventId,
    assignedUserId: actor.userId,
    keySetId,
    kind: "viewing",
    busy: true,
  })
  yield* db.insert(viewingSiteVisits).values({
    id: source.diaryEventId,
    listingId: listing.id,
    viewingMode: "accompanied",
    access: {},
  })
  yield* db.insert(viewings).values({
    ...slot,
    id: source.viewingId,
    diaryEventId: source.diaryEventId,
    listingId: listing.id,
    listingKind: "sales",
    applicantPartyId: ownerPartyId,
    source: "manual",
    listingStatusAtBooking: "available",
    provisional: false,
    notifyApplicant: false,
    notifyPropertyOwner: false,
  })
  return { actor, id, change, keySetId, at, scope, source, orderId, db, direct, view }
})
it("counts London working days through Easter, Christmas and UK daylight saving", () => {
  assert.equal(workingDays(new Date("2026-04-02T09:00:00Z"), 1), "2026-04-07T09:00:00.000Z")
  assert.equal(workingDays(new Date("2026-12-24T09:00:00Z"), 1), "2026-12-29T09:00:00.000Z")
  assert.equal(workingDays(new Date("2026-03-27T09:00:00Z"), 1), "2026-03-30T08:00:00.000Z")
  assert.equal(deadlines(new Date(), "urgent", "none", true).priority, "emergency")
})
it("balances split pennies without tenant markup", () => {
  const amounts = price(
    [{ ...lines[0], netPence: 10001 }],
    { ...allocation, kind: "split", tenantBps: 5000 },
    1000,
  )
  assert.deepEqual(amounts, {
    netPence: 10001,
    vatPence: 2000,
    landlordPence: 6600,
    tenantPence: 6001,
    markupNetPence: 500,
    markupVatPence: 100,
    agencyPence: 0,
    blockPence: 0,
  })
})
describe.skipIf(!hasDatabase)("repair journeys", () => {
  const files = new Map<string, Uint8Array>()
  const signing = Layer.mergeAll(
    ScenarioServices(),
    Layer.succeed(
      Storage,
      Storage.of({
        enabled: true,
        put: (key, bytes) =>
          Effect.sync(() => {
            files.set(key, bytes)
            return true
          }),
        read: (key) => Effect.succeed(files.get(key) ?? null),
      }),
    ),
    Layer.succeed(OutboundMessaging, { ...OutboundMessaging.logging, mode: "smtp" }),
  )
  layer(signing, { excludeTestServices: true })("accounting requests", (test) => {
    test.effect(
      "links a complaint to one scoped agency repair without sharing complaint evidence",
      () =>
        withBooks(({ actor, branchId, propertyId, owner, tenancyId }) =>
          Effect.gen(function* () {
            const db = yield* Database
            yield* db
              .update(tenancies)
              .set({ managementAuthority: "agency_managed" })
              .where(eq(tenancies.id, tenancyId))
            const { command, change, view, direct } = yield* setup(
              actor,
              branchId,
              propertyId,
              owner,
            )
            const { id: complaintId } = yield* complaintCommand(actor, {
              branchId,
              action: "log",
              category: "maintenance",
              contact: "Private contact",
              summary: "Private complaint",
              receivedAt: "2026-01-02T12:00:00.000Z",
              channel: "email",
              parentComplaintId: null,
              linkedEntityId: propertyId,
              idempotencyKey: "log",
            })
            yield* complaintCommand(actor, {
              branchId,
              complaintId,
              action: "remedial_work",
              detail: "Manager-only scope",
              idempotencyKey: "remedy",
            })
            const query = { branchId, issueId: null, cursor: null }
            const staff = { ...actor, role: "negotiator" } as const
            assert.isEmpty((yield* getDesk(staff, query)).requests)
            const work = (yield* getDesk(actor, query)).requests[0]
            if (!work) return yield* Effect.die("Expected request")
            assert.equal(work.propertyId, propertyId)
            const remedy = {
              _tag: "agencyRemedy",
              requestId: work.id,
              title: "Door repair",
              description: "Repair hinge",
              priority: "urgent",
            } as const
            yield* Effect.flip(
              maintenanceCommand(staff, { branchId, key: randomUUID(), command: remedy }),
            )
            yield* Effect.flip(
              maintenanceCommand(
                { ...actor, organisationId: OrganisationId.make("other") },
                { branchId, key: randomUUID(), command: remedy },
              ),
            )
            const key = randomUUID()
            const made = yield* command(remedy, key)
            assert.deepEqual(yield* command(remedy, key), made)
            assert.deepEqual(yield* command(remedy), made)
            yield* Effect.flip(command({ ...remedy, title: "Changed" }))
            const issue = yield* view(made.id)
            assert.equal(issue.sourceId, work.sourceId)
            assert.notInclude(JSON.stringify(issue), "Private contact")
            assert.notInclude(JSON.stringify(issue), "Manager-only scope")
            assert.isEmpty(issue.orders)
            assert.isEmpty((yield* getDesk(actor, query)).requests)
            const handled = yield* db.query.workflowRequests.findFirst({ where: { id: work.id } })
            assert.equal(handled?.resultId, made.id)
            assert.isNotNull(handled?.acknowledgedAt)
            yield* Effect.flip(change(made.id, 1, direct))
            yield* change(made.id, 1, { ...direct, allocation: { ...allocation, kind: "agency" } })
            assert.equal((yield* view(made.id)).orders[0]?.allocation.kind, "agency")
          }),
        ),
    )
    test.effect(
      "checks sealed landlord signatures and restricts a signed quote to that quote",
      () =>
        withBooks(({ actor, branchId, propertyId, owner, organisationId }) =>
          Effect.gen(function* () {
            const db = yield* Database
            const { command, create, change, view, direct, contractorId } = yield* setup(
              actor,
              branchId,
              propertyId,
              owner,
            )
            const { id } = yield* create()
            const second = yield* create()
            const email = "owner@example.test"
            yield* db
              .insert(user)
              .values({ id: actor.userId, email: actor.userId + "@example.test", name: "Staff" })
            const query = { branchId, issueId: null, cursor: null }
            const seal = Effect.fn(function* (linkedEntityId: string) {
              const evidence = { ip: "127.0.0.1", agent: "Test" }
              const { id: envelopeId } = yield* envelopeCommand(actor, {
                action: "create",
                branchId,
                idempotencyKey: randomUUID(),
                draft: {
                  title: "Repair authority",
                  category: "landlord_works_authority",
                  linkedEntityId,
                  pdf: Buffer.from(yield* reportPdf("Authority", [linkedEntityId])).toString(
                    "base64",
                  ),
                  routingMode: "parallel",
                  signers: [{ role: "landlord", email, name: "Owner", signOrder: 1 }],
                },
              })
              yield* envelopeCommand(actor, {
                action: "send",
                branchId,
                envelopeId,
                idempotencyKey: randomUUID(),
              })
              const messages = yield* db.query.outboundMessages.findMany({
                where: { organisationId, template: "signing_invite" },
                orderBy: { createdAt: "desc" },
              })
              const signer = yield* db.query.esignSigners.findFirst({ where: { envelopeId } })
              const token =
                messages
                  .find((m) => m.relatedId === signer?.id)
                  ?.body.split("/")
                  .at(-1) ?? ""
              const page = yield* openSigning(token, evidence)
              yield* decideSigning(
                token,
                randomUUID(),
                { action: "sign", signature: page.name, documentHash: page.sha256, consent: true },
                evidence,
              )
              assert.equal(yield* processEnvelope({ branchId, organisationId, id: envelopeId }), 1)
              const pending = (yield* getDesk(actor, query)).requests.find(
                (w) => w.sourceId === envelopeId,
              )
              if (!pending) return yield* Effect.die("Missing authority")
              assert.equal(pending.issueId, id)
              return pending
            })
            const authority = yield* seal(id)
            const grant = {
              _tag: "signedAuthority",
              requestId: authority.id,
              issueId: id,
              version: 1,
              wal: 5000,
            } as const
            yield* Effect.flip(command(grant))
            assert.lengthOf((yield* getDesk(actor, query)).requests, 1)
            yield* db.update(parties).set({ email }).where(eq(parties.id, owner))
            yield* Effect.flip(command({ ...grant, issueId: second.id }))
            const accepted = yield* command(grant)
            assert.deepEqual(yield* command(grant), accepted)
            yield* Effect.flip(command({ ...grant, wal: 12000 }))
            assert.equal((yield* view(id)).overrideWal, 5000)
            yield* Effect.flip(change(id, 2, direct))
            yield* change(id, 2, {
              _tag: "requestQuotes",
              trade: "general",
              contractorIds: [contractorId],
              allocation,
              deadline: new Date((yield* now).getTime() + DAY_MS).toISOString(),
              override: null,
            })
            const quoteId = (yield* view(id)).quotes[0]?.id ?? ""
            yield* change(id, 3, { _tag: "submitQuote", quoteId, lines })
            const quoteRequest = yield* seal(quoteId)
            assert.equal(quoteRequest.quoteId, quoteId)
            const approve = { ...grant, requestId: quoteRequest.id, version: 4, wal: 12000 }
            yield* Effect.flip(command({ ...approve, wal: 11999 }))
            assert.lengthOf((yield* getDesk(actor, query)).requests, 1)
            yield* command(approve)
            assert.isEmpty((yield* view(id)).orders)
            yield* Effect.flip(change(id, 5, direct))
            yield* change(id, 5, { _tag: "decide", quoteId, decision: "approve" })
            const current = yield* view(id)
            assert.equal(current.overrideWal, 5000)
            assert.equal(current.orders[0]?.quoteId, quoteId)
            assert.isEmpty((yield* getDesk(actor, query)).requests)
          }),
        ),
    )
  })
  layer(ScenarioServices(), { excludeTestServices: true })("production schema", (test) => {
    test.effect(
      "routes a self-managed repair through scoped, one-use authority, tender and approval",
      () =>
        withBooks((b) =>
          Effect.gen(function* () {
            const { branchId, propertyId, actor, owner, lead } = b
            const { link, change, direct, view, contractorId } = yield* setup(
              actor,
              branchId,
              propertyId,
              owner,
            )
            const token = yield* link("report", lead, null)
            const draft = yield* portal(token, {
              _tag: "draft",
              draft: {
                description: "Hinge loose",
                vulnerable: false,
                allowKeys: false,
                fault: "other",
                emergency: false,
                accessNotes: "Side gate",
              },
              file: invoice,
            })
            const key = randomUUID()
            const commit = { _tag: "commit", draftId: draft.id, acknowledged: false } as const
            const { id } = yield* portal(token, commit, key)
            assert.equal((yield* portal(token, commit, key)).id, id)
            yield* Effect.flip(portal(token, commit))
            assert.equal((yield* view(id)).authority, "landlord_self_managed")
            yield* Effect.flip(change(id, 1, direct))
            yield* Effect.flip(link("confirm-limits", lead, id))
            const consent = yield* link("confirm-limits", owner, id)
            yield* portal(consent, {
              _tag: "change",
              issueId: id,
              version: 1,
              action: { _tag: "authority", wal: 1000, evidence: null },
            })
            yield* Effect.flip(portalView(consent))
            yield* Effect.flip(change(id, 2, direct))
            const deadline = new Date((yield* now).getTime() + DAY_MS).toISOString()
            yield* change(id, 2, {
              _tag: "requestQuotes",
              contractorIds: [contractorId],
              trade: "general",
              deadline,
              allocation,
              override: null,
            })
            const quoteId = (yield* view(id)).quotes[0]?.id ?? ""
            const db = yield* Database
            const delivered = yield* db.query.maintenanceGrants.findMany({
              where: { issueId: id, kind: "quote", subjectId: quoteId },
            })
            assert.lengthOf(delivered, 1)
            const invite = yield* db.query.outboundMessages.findFirst({
              where: { relatedId: delivered[0]?.id ?? "" },
            })
            assert.include(invite?.body ?? "", "/quote/")
            assert.notInclude(invite?.body ?? "", "Side gate")
            const quote = yield* link("quote", contractorId, id, quoteId)
            const submitted = {
              _tag: "change",
              issueId: id,
              version: 3,
              action: { _tag: "submitQuote", quoteId, lines },
            } as const
            yield* Effect.flip(portal(token, submitted))
            yield* portal(quote, submitted)
            yield* change(id, 4, { _tag: "requestApproval", quoteId })
            const approval = yield* link("approve", owner, id, quoteId)
            assert.equal((yield* portalView(approval)).issue?.quotes[0]?.price, 12000)
            const approved = yield* portal(approval, {
              _tag: "change",
              issueId: id,
              version: 5,
              action: { _tag: "decide", decision: "approve", quoteId },
            })
            yield* Effect.flip(portalView(approval))
            const job = yield* link("jobs", contractorId, id, approved.workOrderId)
            yield* change(id, 6, {
              _tag: "message",
              audience: "internal",
              body: "Confidential margin",
              contractorId: null,
            })
            const tenant = JSON.stringify(yield* portalView(token))
            assert.notInclude(tenant, "Confidential")
            assert.notInclude(tenant, "12000")
            const supplier = JSON.stringify(yield* portalView(job))
            assert.include(supplier, "12000")
            assert.notInclude(supplier, "landlordId")
            assert.notInclude(supplier, "Confidential")
            assert.include(supplier, "Side gate")
            const messages = yield* db.query.maintenanceGrants.findMany({
              where: { issueId: id, kind: "jobs", subjectId: approved.workOrderId ?? "" },
            })
            assert.lengthOf(messages, 2)
            const access = yield* portalView(token)
            assert.equal(access.issue?.files.length, 1)
            assert.equal(
              (yield* getDesk(actor, { branchId, issueId: id, cursor: null })).issue?.orders.length,
              1,
            )
          }),
        ),
    )
    test.effect("enforces certificate, WAL, access, hold and atomic replayed invoice posting", () =>
      withBooks((b) =>
        Effect.gen(function* () {
          const { actor, branchId, propertyId, owner, lead, tenancyId } = b
          const db = yield* Database
          yield* db
            .update(tenancies)
            .set({ managementAuthority: "agency_managed" })
            .where(eq(tenancies.id, tenancyId))
          const { create, direct, change, link, command, view } = yield* setup(
            actor,
            branchId,
            propertyId,
            owner,
          )
          const { id } = yield* create()
          assert.equal(
            (yield* Effect.flip(change(id, 1, { ...direct, trade: "gas" }))).code,
            "CONTRACTOR_COMPLIANCE_BLOCKED",
          )
          const orderId =
            (yield* change(id, 1, {
              ...direct,
              allocation: {
                ...allocation,
                kind: "split",
                tenantBps: 5000,
                evidence: "Recorded tenant damage",
              },
            })).workOrderId ?? ""
          yield* Effect.flip(change(id, 2, direct))
          const tenant = yield* link("track", lead, id)
          const p = yield* staffPrincipal(actor, branchId)
          const at = yield* now
          const later = (n: number) => new Date(at.getTime() + n)
          const book = {
            _tag: "book",
            orderId,
            startsAt: later(MINUTE_MS).toISOString(),
            endsAt: later(HOUR_MS).toISOString(),
            access: "tenant",
            reason: null,
            override: null,
            dependencyReason: null,
            keySetId: null,
          } as const
          yield* Effect.flip(change(id, 2, { ...book, access: "notice", reason: "Recorded" }))
          yield* Effect.flip(change(id, 2, { ...book, access: "lockbox", reason: "Code" }))
          yield* change(id, 2, book)
          yield* Effect.flip(change(id, 3, { _tag: "attend", orderId }))
          const visitId = (yield* portalView(tenant)).issue?.orders[0]?.visitId ?? ""
          yield* portal(tenant, {
            _tag: "change",
            issueId: id,
            version: 3,
            action: { _tag: "confirmVisit", orderId, visitId },
          })
          yield* changeIssue(p, id, 4, { _tag: "attend", orderId }, later(MINUTE_MS), actor)
          yield* changeIssue(
            p,
            id,
            5,
            { _tag: "complete", orderId, notes: "Fixed", file: invoice },
            later(MINUTE_MS),
            actor,
          )
          const bill = { _tag: "invoice", orderId, number: "BILL-1", file: invoice, lines } as const
          yield* Effect.flip(change(id, 6, bill))
          yield* portal(tenant, {
            _tag: "change",
            issueId: id,
            version: 6,
            action: { _tag: "signOff", orderId, result: "still_unresolved", rating: 1 },
          })
          yield* checkRepair(p, id, later(12 * DAY_MS))
          yield* Effect.flip(change(id, (yield* view(id)).version, bill))
          const v = (yield* view(id)).version
          yield* change(id, v, {
            _tag: "review",
            orderId,
            decision: "verify",
            reason: "Follow-up inspection",
          })
          yield* change(id, v + 1, bill)
          const key = randomUUID()
          const approve = {
            _tag: "change",
            issueId: id,
            version: v + 2,
            action: { _tag: "approveInvoice", orderId },
          } as const
          const r = yield* command(approve, key)
          assert.deepEqual(yield* command(approve, key), r)
          yield* Effect.flip(command(approve))
          yield* Effect.flip(command({ ...approve, version: v + 3 }, key))
          assert.equal((yield* view(id)).orders[0]?.status, "invoiced")
          assert.lengthOf(
            yield* db.query.lettingInvoices.findMany({
              where: { contractorId: direct.contractorId, kind: "contractor_invoice" },
            }),
            1,
          )
          yield* change(id, v + 3, { _tag: "close", reason: "Verified", disengagement: null })
          const posted = (yield* view(id)).orders[0]?.invoice
          const tenantInvoiceId = posted?.tenantInvoiceId ?? ""
          assert.isNotEmpty(tenantInvoiceId)
          const dispute = {
            _tag: "change",
            issueId: id,
            version: v + 4,
            action: { _tag: "dispute", orderId, reason: "Fault pre-dates tenancy" },
          } as const
          const disputeKey = randomUUID()
          yield* Effect.flip(
            disputeMaintenanceRecharge({
              organisationId: actor.organisationId,
              branchId,
              partyId: lead,
              tenancyId,
              tenantInvoiceId: posted?.postingId ?? "",
              idempotencyKey: randomUUID(),
              reason: "Wrong invoice",
            }),
          )
          const move = (movedOutDate: string | null) =>
            db
              .update(tenancyParties)
              .set({ movedOutDate })
              .where(eq(tenancyParties.tenancyId, tenancyId))
          const account = actor.userId
          yield* saveRepairLink(account, tenant.token)
          assert.equal((yield* myRepairLinks(account))[0]?.reference, (yield* view(id)).reference)
          yield* move("2026-01-02")
          assert.isEmpty(yield* myRepairLinks(account))
          yield* Effect.flip(portal(tenant, dispute, disputeKey))
          yield* move(null)
          const response = yield* portal(tenant, dispute, disputeKey)
          assert.deepEqual(yield* portal(tenant, dispute, disputeKey), response)
          const charge = () =>
            db.query.lettingInvoices.findFirst({ where: { id: tenantInvoiceId } })
          assert.isTrue((yield* charge())?.excludeFromArrears)
          const resolution = {
            _tag: "change",
            issueId: id,
            version: v + 5,
            action: {
              _tag: "resolve",
              orderId,
              action: "waived",
              creditPence: 6000,
              reason: "Pre-existing damage confirmed",
            },
          } as const
          yield* Effect.flip(portal(tenant, resolution))
          const creditKey = randomUUID()
          const credit = yield* command(resolution, creditKey)
          assert.deepEqual(yield* command(resolution, creditKey), credit)
          yield* Effect.flip(command(resolution))
          assert.equal((yield* charge())?.balancePence, 0n)
          assert.isFalse((yield* charge())?.excludeFromArrears)
          assert.equal((yield* portalView(tenant)).issue?.orders[0]?.tenantPence, 0)
        }),
      ),
    )
    test.effect(
      "limits communal views to progress and keeps warranty repairs out of the ledger",
      () =>
        withBooks(({ actor, organisationId, branchId, propertyId, owner, lead }) =>
          Effect.gen(function* () {
            const db = yield* Database
            const { contractorId, change, direct, command, view } = yield* setup(
              actor,
              branchId,
              propertyId,
              owner,
            )
            const blockId = "block_" + organisationId
            const costCode = "common_area"
            yield* db
              .insert(complianceBlocks)
              .values({ id: blockId, branchId, organisationId, label: "Tower", costCode })
            yield* db.insert(complianceUnits).values({ blockId, propertyId })
            const terms = {
              ...defaultTerms,
              service: "block",
              blockWal: 20000,
              asset: "Entry panel",
              warranty: { contractorId, expires: "2099-01-01" },
            } as const
            const target = yield* command({
              _tag: "target",
              existingId: null,
              version: 0,
              propertyId: null,
              blockId,
              terms,
            })
            const { id } = yield* command({
              _tag: "create",
              targetId: target.id,
              title: "Broken panel",
              description: "Private caretaker information",
              file: invoice,
              priority: "routine_normal",
              hazard: "none",
              allowKeys: false,
              accessNotes: "Staff only",
            })
            const at = (yield* now).getTime()
            const visit = new Date(at + HOUR_MS)
            const estimate = new Date(at + DAY_MS).toISOString()
            const instruction = {
              ...direct,
              estimate,
              allocation: { ...allocation, kind: "block_cost_code", costCodeId: costCode },
            } as const
            yield* Effect.flip(change(id, 1, instruction))
            yield* Effect.flip(change(id, 1, { ...direct, authorisedLimitPence: 0 }))
            yield* Effect.flip(
              change(id, 1, {
                ...instruction,
                authorisedLimitPence: 0,
                allocation: { ...instruction.allocation, costCodeId: "unknown" },
              }),
            )
            const orderId =
              (yield* change(id, 1, { ...instruction, authorisedLimitPence: 0 })).workOrderId ?? ""
            const invite = {
              kind: "track",
              branchId,
              issueId: id,
              partyId: lead,
              targetId: target.id,
              subjectId: null,
            } as const
            yield* Effect.flip(repairLink(actor, { ...invite, partyId: owner }))
            const resident = yield* repairLink(actor, invite)
            const shared = yield* portalView(resident)
            assert.equal(shared.issue?.orders[0]?.estimatedCompletion, estimate)
            assert.equal(shared.issue?.title, "Communal repair")
            assert.isNull(shared.issue?.description)
            assert.isEmpty(shared.issue?.files)
            assert.isEmpty(shared.issue?.messages)
            assert.notInclude(JSON.stringify(shared), "authorisedLimitPence")
            yield* Effect.flip(
              portal(resident, {
                _tag: "change",
                issueId: id,
                version: 2,
                action: {
                  _tag: "message",
                  audience: "tenant_visible",
                  contractorId: null,
                  body: "Reply",
                },
              }),
            )
            yield* change(id, 2, {
              _tag: "book",
              orderId,
              startsAt: visit.toISOString(),
              endsAt: new Date(at + 2 * HOUR_MS).toISOString(),
              access: "concierge",
              reason: "Caretaker present",
              keySetId: null,
              override: null,
              dependencyReason: null,
            })
            const p = yield* staffPrincipal(actor, branchId)
            yield* changeIssue(p, id, 3, { _tag: "attend", orderId }, visit, actor)
            yield* changeIssue(
              p,
              id,
              4,
              { _tag: "complete", orderId, file: invoice, notes: "Private report" },
              visit,
              actor,
            )
            assert.equal((yield* view(id)).orders[0]?.status, "agency_review")
            assert.isNull((yield* portalView(resident)).issue?.orders[0]?.completionNotes)
            yield* change(id, 5, {
              _tag: "review",
              orderId,
              decision: "verify",
              reason: "Caretaker signed",
            })
            yield* Effect.flip(
              change(id, 6, { _tag: "invoice", orderId, file: invoice, number: "INVALID", lines }),
            )
            yield* change(id, 6, {
              _tag: "close",
              reason: "Warranty repair confirmed",
              disengagement: null,
            })
            assert.equal((yield* portalView(resident)).issue?.status, "closed")
            assert.isEmpty(
              yield* db.query.maintenancePostings.findMany({ where: { workOrderId: orderId } }),
            )
          }),
        ),
    )
    test.effect(
      "keeps credential evidence private and unverified until scoped manager review",
      () =>
        withBooks(({ actor, branchId, propertyId, owner }) =>
          Effect.gen(function* () {
            const { command, contractorId } = yield* setup(actor, branchId, propertyId, owner)
            const desk = { branchId, issueId: null, cursor: null }
            const other = { ...actor, role: "negotiator" } as const
            const request = { branchId, contractorId, kind: "gas_safe" } as const
            yield* Effect.flip(renewalLink(other, request))
            yield* Effect.flip(renewalLink(actor, { ...request, branchId: "other" }))
            yield* Effect.flip(renewalLink(actor, { ...request, contractorId: "missing" }))
            const { token } = yield* renewalLink(actor, request)
            yield* Effect.flip(openRenewal(token + "wrong"))
            assert.deepEqual(yield* openRenewal(token), {
              name: credentials.name,
              kind: "gas_safe",
            })
            const extra = yield* renewalLink(actor, request)
            const submission = {
              reference: "REG-1",
              expiryDate: "2099-02-01",
              coverPence: 0,
              file: invoice,
            }
            yield* Effect.flip(submitRenewal(token, { ...submission, expiryDate: "2002-01-01" }))
            yield* Effect.flip(
              submitRenewal(token, { ...submission, file: { ...invoice, content: "not-pdf" } }),
            )
            const submitted = yield* submitRenewal(token, submission)
            const id = submitted.id
            assert.deepEqual(yield* submitRenewal(token, submission), submitted)
            yield* Effect.flip(submitRenewal(token, { ...submission, reference: "REG-2" }))
            yield* Effect.flip(submitRenewal(extra.token, submission))
            yield* Effect.flip(openRenewal(token))
            const registration = () =>
              getContractorRegistration(actor, { ...request, asOf: "2098-01-01" })
            assert.isNull(yield* registration())
            const view = yield* getDesk(actor, desk)
            assert.isFalse(JSON.stringify(view).includes(invoice.content))
            assert.equal(view.renewals.find((r) => r.id === id)?.details?.reference, "REG-1")
            assert.isEmpty((yield* getDesk(other, desk)).renewals)
            yield* Effect.flip(renewalDocument(other, branchId, id))
            yield* Effect.flip(renewalDocument(actor, "other", id))
            assert.deepEqual(yield* renewalDocument(actor, branchId, id), invoice)
            const verify = {
              _tag: "reviewRenewal",
              id,
              decision: "verify",
              reason: "Checked register",
            } as const
            yield* Effect.flip(
              maintenanceCommand(other, { branchId, key: randomUUID(), command: verify }),
            )
            const key = randomUUID()
            const verified = yield* command(verify, key)
            assert.deepEqual(yield* command(verify, key), verified)
            yield* Effect.flip(command(verify))
            yield* Effect.flip(openRenewal(extra.token))
            assert.isTrue((yield* registration())?.verified)
            const newer = yield* renewalLink(actor, request)
            const newerId = (yield* submitRenewal(newer.token, {
              ...submission,
              reference: "Replacement",
            })).id
            const { suppliers } = yield* getDesk(actor, desk)
            const current = suppliers.find((s) => s.id === contractorId)
            if (!current) return yield* Effect.die("Missing supplier")
            yield* command({
              _tag: "supplier",
              existingId: current.id,
              version: current.version,
              supplier: { ...current, email: "changed@example.test" },
            })
            yield* Effect.flip(command({ ...verify, id: newerId }))
            yield* command({ ...verify, id: newerId, decision: "reject" })
            assert.equal((yield* registration())?.reference, "REG-1")
          }),
        ),
    )
    test.effect(
      "sends a single private renewal link at the reminder threshold and supports revocation",
      () =>
        withBooks(({ actor, branchId, propertyId, owner }) =>
          Effect.gen(function* () {
            const { command, contractorId } = yield* setup(actor, branchId, propertyId, owner)
            const expiryDate = addLondonDays(londonDate(yield* now), 7)
            yield* command({
              _tag: "supplier",
              existingId: contractorId,
              version: 1,
              supplier: {
                ...credentials,
                certificates: credentials.certificates.map((c) => ({ ...c, expiryDate })),
              },
            })
            yield* credentialReminders()
            yield* credentialReminders()
            const db = yield* Database
            const rows = yield* db.query.maintenanceRenewals.findMany({ where: { contractorId } })
            assert.lengthOf(rows, 1)
            const id = rows[0]?.id ?? ""
            const sent = yield* db.query.outboundMessages.findMany({ where: { relatedId: id } })
            assert.lengthOf(sent, 1)
            assert.equal(sent[0]?.toAddress, credentials.email)
            const token = sent[0]?.body.split("/company/")[1] ?? ""
            assert.equal((yield* openRenewal(token)).kind, "pli")
            yield* command({ _tag: "reviewRenewal", id, decision: "revoke", reason: "New contact" })
            yield* Effect.flip(openRenewal(token))
          }),
        ),
    )
    test.effect(
      "refreshes matching instructions without reassigning live work or changing its cost",
      () =>
        withBooks(({ actor, branchId, tenancyId, owner, propertyId }) =>
          Effect.gen(function* () {
            const db = yield* Database
            yield* db
              .update(tenancies)
              .set({ managementAuthority: "agency_managed" })
              .where(eq(tenancies.id, tenancyId))
            const { command, create, change, view, link, direct, contractorId } = yield* setup(
              actor,
              branchId,
              propertyId,
              owner,
            )
            const { id } = yield* create()
            const orderId = (yield* change(id, 1, direct)).workOrderId ?? ""
            const first = yield* view(id)
            const old = yield* link("jobs", contractorId, id, orderId)
            const update = (version: number, markupBps: number) =>
              command({
                _tag: "target",
                version,
                existingId: first.target.id,
                propertyId,
                blockId: null,
                terms: { ...first.target.terms, markupBps, evidence: "Renewed agreement" },
              })
            yield* update(first.target.version, 1000)
            yield* Effect.flip(portalView(old))
            const refresh = { _tag: "refreshAuthority" } as const
            yield* Effect.flip(change(id, 2, refresh))
            yield* update(first.target.version + 1, 0)
            yield* Effect.flip(
              maintenanceCommand(
                { ...actor, role: "negotiator" },
                {
                  branchId,
                  key: randomUUID(),
                  command: { _tag: "change", issueId: id, version: 2, action: refresh },
                },
              ),
            )
            yield* change(id, 2, refresh)
            const current = yield* view(id)
            assert.equal(current.target.terms.evidence, "Renewed agreement")
            assert.deepEqual(current.orders, first.orders)
            yield* Effect.flip(portalView(old))
            const renewed = yield* link("jobs", contractorId, id, orderId)
            assert.equal((yield* portalView(renewed)).issue?.orders[0]?.id, orderId)
            yield* Effect.flip(change(id, 3, refresh))
          }),
        ),
    )
    test.effect("blocks planned invoice posting until the linked compliance review succeeds", () =>
      withBooks((b) =>
        Effect.gen(function* () {
          const { actor, branchId, propertyId, organisationId, owner, tenancyId } = b
          const db = yield* Database
          yield* db
            .update(tenancies)
            .set({ managementAuthority: "agency_managed" })
            .where(eq(tenancies.id, tenancyId))
          const { contractorId, change, view, command } = yield* setup(
            actor,
            branchId,
            propertyId,
            owner,
          )
          const event = "occ_" + organisationId,
            programme = "prg_" + organisationId
          yield* db
            .insert(complianceDefinitions)
            .values({ organisationId, id: programme, code: "eicr", settings: {} })
          yield* db.insert(complianceProgrammes).values({
            id: programme,
            organisationId,
            branchId,
            programmeDefId: programme,
            propertyId,
            serviceLevel: "fully_managed",
            mostRecentEventId: event,
          })
          yield* db.insert(complianceEvents).values({
            id: event,
            programmeId: programme,
            cycleNumber: 1,
            status: "pending",
            dueDate: "2027-01-01",
            instructionDate: "2026-12-01",
            data: {},
          })
          const intake = yield* intakeMaintenance(actor, {
            branchId,
            source: "compliance",
            sourceId: "compliance:" + event + ":planned",
            propertyId,
            blockId: null,
            title: "Inspection",
            description: "Inspection due",
            priority: "routine_normal",
            hazard: "none",
            instruction: { contractorId, trade: "general", authorisedLimitPence: 12000 },
          })
          const id = intake.issueId,
            orderId = intake.workOrderId ?? ""
          const p = yield* staffPrincipal(actor, branchId)
          const time = (yield* now).getTime()
          const visit = new Date(time + 2 * DAY_MS)
          const notice = {
            _tag: "book",
            orderId,
            access: "notice",
            startsAt: visit.toISOString(),
            endsAt: new Date(visit.getTime() + HOUR_MS).toISOString(),
            keySetId: null,
            reason: "Notice issued",
            override: null,
            dependencyReason: null,
          } as const
          yield* Effect.flip(change(id, 1, notice))
          yield* change(id, 1, { ...notice, noticeProof: invoice })
          yield* changeIssue(p, id, 2, { _tag: "attend", orderId }, visit, actor)
          yield* changeIssue(
            p,
            id,
            3,
            { _tag: "complete", orderId, file: invoice, notes: "Inspection completed" },
            visit,
            actor,
          )
          const due = new Date((yield* view(id)).orders[0]?.signOffDueAt ?? "")
          yield* checkRepair(p, id, due)
          assert.equal((yield* view(id)).orders[0]?.status, "confirmed")
          assert.equal(yield* checkRepair(p, id, due), 0)
          yield* change(id, 5, {
            _tag: "invoice",
            orderId,
            number: "INV-PLAN",
            file: invoice,
            lines,
          })
          const approve = () => change(id, 6, { _tag: "approveInvoice", orderId })
          yield* Effect.flip(approve())
          assert.lengthOf(yield* db.query.lettingInvoices.findMany({ where: { contractorId } }), 0)
          yield* db
            .update(complianceEvents)
            .set({ status: "completed_remedials_raised" })
            .where(eq(complianceEvents.id, event))
          yield* approve()
          const original = (yield* view(id)).orders[0]
          assert.equal(original?.status, "invoiced")
          const reversal = {
            _tag: "change",
            issueId: id,
            version: 7,
            action: { _tag: "reverseInvoice", orderId, reason: "Incorrect supplier reference" },
          } as const
          yield* Effect.flip(
            maintenanceCommand(
              { ...actor, role: "accounts" },
              {
                key: randomUUID(),
                branchId,
                command: reversal,
              },
            ),
          )
          yield* Effect.flip(change(id, 7, { ...reversal.action, reason: " " }))
          const retry = randomUUID()
          const corrected = yield* command(reversal, retry)
          assert.deepEqual(yield* command(reversal, retry), corrected)
          yield* Effect.flip(command(reversal))
          const reopened = (yield* view(id)).orders[0]
          assert.equal(reopened?.status, "confirmed")
          assert.isNull(reopened?.invoice)
          assert.deepEqual(reopened?.reversed?.[0]?.invoice, original?.invoice)
          const submit = (number: string) =>
            change(id, 8, {
              _tag: "invoice",
              orderId,
              file: invoice,
              lines,
              number,
            })
          yield* Effect.flip(submit(" inv-plan "))
          yield* submit("INV-PLAN-2")
          const repost = {
            _tag: "change",
            issueId: id,
            version: 9,
            action: { _tag: "approveInvoice", orderId },
          } as const
          const key = randomUUID()
          const posted = yield* command(repost, key)
          assert.deepEqual(yield* command(repost, key), posted)
          const bills = yield* db.query.lettingInvoices.findMany({ where: { contractorId } })
          assert.deepEqual(bills.map((r) => r.status).toSorted(), ["cancelled", "unpaid"])
          assert.equal(
            bills.find((r) => r.status === "cancelled")?.id,
            original?.invoice?.postingId,
          )
          const receipts = yield* db.query.maintenancePostings.findMany({
            where: { workOrderId: orderId },
          })
          assert.lengthOf(receipts, 3)
          assert.lengthOf(
            receipts.filter((r) => r.invoiceNumber && !r.reversedBy),
            1,
          )
        }),
      ),
    )
    test.effect("enforces hazard evidence, manager-only notices and private document access", () =>
      withBooks((b) =>
        Effect.gen(function* () {
          const { actor, branchId, propertyId, owner, lead } = b
          const { command, change, link, view } = yield* setup(actor, branchId, propertyId, owner)
          const report = yield* link("report", lead, null)
          const draft = {
            fault: "damp",
            description: "Damp patch",
            emergency: false,
            vulnerable: false,
            accessNotes: null,
            allowKeys: false,
          } as const
          yield* Effect.flip(
            portal(report, {
              _tag: "draft",
              draft,
              file: { ...invoice, content: Buffer.from("%PDF-1.7\n%%EOF").toString("base64") },
            }),
          )
          const saved = yield* portal(report, { _tag: "draft", draft, file: null })
          const { id } = yield* portal(report, {
            _tag: "commit",
            draftId: saved.id,
            acknowledged: false,
          })
          const close = { _tag: "close", reason: "Verified", disengagement: null } as const
          assert.equal(
            (yield* Effect.flip(change(id, 1, close))).code,
            "STATUTORY_HAZARD_CLOSE_BLOCKED",
          )
          const overdue = new Date((yield* view(id)).investigationDueAt)
          const p = yield* staffPrincipal(actor, branchId)
          assert.equal(yield* checkRepair(p, id, overdue), 1)
          assert.equal(yield* checkRepair(p, id, overdue), 0)
          assert.isTrue((yield* view(id)).escalated)
          const action = { _tag: "landlordNotice", body: "Agency approved warning text." } as const
          const request = { _tag: "change", issueId: id, version: 2, action } as const
          yield* Effect.flip(
            maintenanceCommand(
              { ...actor, role: "negotiator" },
              { branchId, key: randomUUID(), command: request },
            ),
          )
          const key = randomUUID()
          const result = yield* command(request, key)
          assert.deepEqual(yield* command(request, key), result)
          const doc = (yield* view(id)).landlordNotices?.[0]
          if (!doc) return yield* Effect.die("Expected landlord letter")
          yield* Effect.flip(portalDocument(report, doc.id))
          const ownerLink = yield* link("notice", owner, id, doc.id)
          const pdf = yield* portalDocument(ownerLink, doc.id)
          assert.equal(pdf.mediaType, "application/pdf")
          assert.notInclude(JSON.stringify(yield* portalView(report)), "Agency approved")
          yield* Effect.flip(
            change(id, 3, { _tag: "hazardEvidence", step: "remediation", file: invoice }),
          )
          yield* change(id, 3, { _tag: "hazardEvidence", step: "inspection", file: invoice })
          yield* change(id, 4, { _tag: "hazardEvidence", step: "findings", file: invoice })
          yield* change(id, 5, { _tag: "hazardEvidence", step: "remediation", file: invoice })
          yield* change(id, 6, close)
          assert.equal((yield* view(id)).closedReason, close.reason)
        }),
      ),
    )
    test.effect(
      "binds agency-only locksmith work to a real lost viewing checkout without spending",
      () =>
        withRepairs((org) =>
          Effect.gen(function* () {
            const { actor, change, keySetId, scope, source, db, direct, view, id } =
              yield* viewingBooking(org)
            const request = {
              branchId: scope.branchId,
              propertyId: scope.propertyId,
              blockId: null,
              source: "viewing",
              sourceId: "lost-key:" + keySetId,
              priority: "emergency",
              hazard: "structural_security",
              title: "Replace locks after lost viewing keys",
              description: "Arrange an emergency locksmith to replace the affected locks.",
            } as const
            const submit = () => intakeMaintenance(actor, request)
            yield* Effect.flip(submit())
            yield* atomic(changeCustody(actor, scope, source, {}))
            yield* Effect.flip(submit())
            yield* atomic(
              changeCustody(actor, scope, source, {
                lost: true,
                reason: "Private holder incident report",
              }),
            )
            yield* Effect.flip(intakeMaintenance({ ...actor, branchIds: [] }, request))
            yield* Effect.flip(
              intakeMaintenance(
                { ...actor, organisationId: OrganisationId.make("other") },
                request,
              ),
            )
            for (const invalid of [
              { propertyId: "unrelated" },
              { blockId: "a", propertyId: null },
              { sourceId: "lost-key:missing" },
              { source: "inspection" },
              { priority: "urgent" },
              { hazard: "none" },
              { description: "Private notes" },
              {
                instruction: {
                  trade: "general",
                  contractorId: direct.contractorId,
                  authorisedLimitPence: 1,
                },
              },
            ] as const)
              yield* Effect.flip(intakeMaintenance(actor, { ...request, ...invalid }))
            const spare = keySetId + "_spare"
            yield* db.insert(keySets).values({
              id: spare,
              tag: "Spare",
              organisationId: actor.organisationId,
              branchId: scope.branchId,
              propertyId: scope.propertyId,
            })
            yield* db
              .update(diaryEvents)
              .set({ keySetId: spare })
              .where(eq(diaryEvents.id, source.diaryEventId))
            const [first, second] = yield* Effect.all([submit(), submit()], {
              concurrency: "unbounded",
            })
            assert.deepEqual(first, second)
            assert.isNull(first.workOrderId)
            const issue = yield* view(first.issueId)
            assert.isEmpty(issue.orders)
            assert.notInclude(JSON.stringify(issue), "Private holder")
            yield* Effect.flip(change(issue.id, 1, direct))
            yield* Effect.flip(
              change(issue.id, 1, {
                _tag: "merge",
                duplicateId: id,
                duplicateVersion: 2,
                title: "Reassigned",
              }),
            )
            yield* change(issue.id, 1, { ...direct, allocation: { ...allocation, kind: "agency" } })
            assert.equal((yield* view(issue.id)).orders[0]?.allocation.kind, "agency")
            assert.deepEqual(yield* submit(), first)
            const maintenanceSet = keySetId + "_maintenance"
            yield* db.insert(keySets).values({
              id: maintenanceSet,
              tag: "Maintenance",
              organisationId: actor.organisationId,
              branchId: scope.branchId,
              propertyId: scope.propertyId,
            })
            const maintenanceScope = { ...scope, keySetId: maintenanceSet }
            const custody = {
              workOrderId: (yield* view(id)).orders[0]?.id ?? "",
              contractorId: direct.contractorId,
            }
            yield* atomic(changeCustody(actor, maintenanceScope, custody, {}))
            yield* atomic(
              changeCustody(actor, maintenanceScope, custody, {
                lost: true,
                reason: "Not a viewing",
              }),
            )
            yield* Effect.flip(
              intakeMaintenance(actor, { ...request, sourceId: "lost-key:" + maintenanceSet }),
            )
            const fakeKey = keySetId + "_other"
            yield* db.insert(keySets).values({
              id: fakeKey,
              tag: "Other",
              organisationId: actor.organisationId,
              branchId: scope.branchId,
              propertyId: scope.propertyId,
              status: "lost",
              incidentViewingId: source.viewingId,
              lostAt: yield* now,
              reportedByUserId: actor.userId,
            })
            yield* Effect.flip(
              intakeMaintenance(actor, { ...request, sourceId: "lost-key:" + fakeKey }),
            )
            assert.isFalse(yield* keySetAvailable(actor, scope))
          }),
        ),
    )
    test.effect(
      "serializes the same key across viewing and maintenance, and refuses lost keys",
      () =>
        withRepairs((org) =>
          Effect.gen(function* () {
            const { actor, id, change, keySetId, at, scope, source, orderId, db } =
              yield* viewingBooking(org)
            const book = () =>
              change(id, 2, {
                _tag: "book",
                orderId,
                access: "keys",
                keySetId,
                startsAt: new Date(at + HOUR_MS).toISOString(),
                endsAt: new Date(at + 2 * HOUR_MS).toISOString(),
                reason: null,
                override: null,
                dependencyReason: null,
              })
            const viewing = () => atomic(changeCustody(actor, scope, source, {}))
            const r = yield* Effect.all([Effect.result(book()), Effect.result(viewing())], {
              concurrency: "unbounded",
            })
            assert.notEqual(Result.isSuccess(r[0]), Result.isSuccess(r[1]))
            if (Result.isSuccess(r[0])) {
              yield* Effect.flip(
                change(id, 3, { _tag: "handBack", orderId, reason: "Unavailable" }),
              )
              yield* change(id, 3, { _tag: "keys", orderId, outcome: "lost", reason: "Missing" })
            } else
              yield* atomic(changeCustody(actor, scope, source, { lost: true, reason: "Missing" }))
            assert.isFalse(yield* keySetAvailable(actor, scope))
            yield* Effect.flip(
              change(id, (yield* staffIssue(actor, id)).version, {
                _tag: "book",
                orderId,
                access: "keys",
                keySetId,
                startsAt: new Date(at + HOUR_MS).toISOString(),
                endsAt: new Date(at + 2 * HOUR_MS).toISOString(),
                reason: null,
                override: null,
                dependencyReason: null,
              }),
            )
            yield* Effect.flip(viewing())
            assert.lengthOf(
              yield* db.select().from(keyCheckouts).where(eq(keyCheckouts.keySetId, keySetId)),
              1,
            )
          }),
        ),
    )
  })
})
