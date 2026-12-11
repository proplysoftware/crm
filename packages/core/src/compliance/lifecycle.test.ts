import { assert, describe, layer } from "@effect/vitest"
import { Effect, Schema } from "effect"
import { PDFDocument } from "pdf-lib"
import {
  Conflict,
  Forbidden,
  NotFound,
  OrganisationId,
  PreconditionFailed,
  type StaffActor,
} from "@proply/contracts/appraisal"
import {
  type BindProgramme,
  type FileUpload,
  type Inspection,
  type ProgrammeAction,
  ProgrammeDetail,
  Register,
} from "@proply/contracts/compliance"
import {
  Database,
  eq,
  listings,
  maintenanceIssues,
  properties,
  complianceGrants,
  staffMemberships,
  propertyIntelligence,
  propertyOwners,
  maintenanceSuppliers,
  parties,
  tenancies,
  tenancyParties,
} from "@proply/db"
import { addLondonDays, addLondonMonths, londonDate } from "../appraisal/domain/dates"
import { hasDatabase, type TestOrganisation } from "../appraisal/services/test-fixtures"
import { ScenarioServices, pricedValuation, instruct } from "../appraisal/services/test-scenarios"
import { runComplianceExpiry } from "../appraisal/services/listings"
import { findInstructionRow, gateInputFor } from "../appraisal/services/instruction-state"
import { defaultTerms, setup } from "../maintenance/registry"
import { attach, readIssue, staffPrincipal } from "../maintenance/store"
import { withRepairs } from "../maintenance/fixtures"
import { sweepProgramme } from "./jobs"
import { changeProgramme } from "./commands"
import { getEvidencePack, getFile } from "./documents"
import { confirmDownload, createLink, portalFile, portalInfo, portalSubmit } from "./portal"
import { getComplianceReadiness, getProgramme } from "./readiness"
import { listRegister, programmeRow } from "./repository"
import { setDefinition, digest, bindProgramme, createBlock } from "./writes"

const fixture = <A, E, R>(use: (org: TestOrganisation) => Effect.Effect<A, E, R>) =>
  withRepairs((org) =>
    use(org).pipe(
      Effect.ensuring(
        Effect.gen(function* () {
          const sql = (yield* Database).$client
          const programmes = sql`SELECT id FROM compliance_programmes WHERE organisation_id=${org.organisationId}`
          const events = sql`SELECT id FROM compliance_events WHERE programme_id IN (${programmes})`
          for (const table of [
            "compliance_access_attempts",
            "compliance_tenant_service",
            "compliance_grants",
            "compliance_work_requests",
            "compliance_documents",
          ])
            yield* sql`DELETE FROM ${sql(table)} WHERE event_id IN (${events})`
          yield* sql`DELETE FROM compliance_receipts WHERE programme_id IN (${programmes})`
          yield* sql`DELETE FROM compliance_block_units WHERE block_id IN (SELECT id FROM compliance_blocks WHERE organisation_id=${org.organisationId})`
          yield* sql`DELETE FROM tenancy_parties WHERE tenancy_id IN (SELECT id FROM tenancies WHERE organisation_id=${org.organisationId})`
        }).pipe(Effect.orDie),
      ),
    ),
  )

const today = londonDate(new Date())
const pdf = () =>
  Effect.promise(async (): Promise<FileUpload> => {
    const doc = await PDFDocument.create()
    doc.addPage().drawText(crypto.randomUUID())
    return { name: "check.pdf", mediaType: "application/pdf", base64: await doc.saveAsBase64() }
  })
const baseline: Inspection = {
  inspectionDate: today,
  recommendedDate: null,
  remedialBy: null,
  contractorId: null,
  registration: null,
  registrationNumber: null,
  engineerId: null,
  defects: [],
  energy: null,
  licence: null,
  notes: "",
}
const binding = (propertyId: string, code: string): BindProgramme => ({
  requestId: crypto.randomUUID(),
  propertyId,
  blockId: null,
  code,
  serviceLevel: "fully_managed",
  walOverridePence: null,
  preferredContractorId: null,
})
const change = (actor: StaffActor, id: string, action: ProgrammeAction, eventId?: string) =>
  Effect.gen(function* () {
    const p = yield* programmeRow(id, actor.organisationId, false)
    return yield* changeProgramme(actor, {
      programmeId: id,
      version: p.version,
      eventId: eventId ?? p.mostRecentEventId,
      action,
      requestId: crypto.randomUUID(),
    })
  })
const approve = {
  kind: "review",
  decision: "approve",
  note: "Matched property, date and registration",
} as const
const supplier = (org: TestOrganisation) =>
  Effect.gen(function* () {
    const id = "sup_" + org.organisationId
    const db = yield* Database
    yield* db.insert(maintenanceSuppliers).values({
      id,
      organisationId: org.organisationId,
      branchId: org.branchId,
      state: {
        id,
        version: 1,
        name: "Registered Engineer",
        email: null,
        active: true,
        billingVerified: true,
        hasEmployees: false,
        trades: ["gas", "electrical"],
        certificates: ["pli", "gas_safe", "niceic"].map((kind) => ({
          kind,
          verified: true,
          reference: "1234",
          expiryDate: addLondonMonths(today, 1),
          coverPence: 1000000000,
        })),
      },
    })
    return id
  })
const gas = (contractorId: string): Inspection => ({
  ...baseline,
  contractorId,
  registration: "gas_safe",
  registrationNumber: "1234",
  engineerId: "7392",
})

describe.skipIf(!hasDatabase)("Compliance transactions", () => {
  layer(ScenarioServices(), { excludeTestServices: true })("register", (test) => {
    test.effect(
      "keeps settings and contractor selection scoped and allows only optional internal auto-review",
      () =>
        fixture((org) =>
          Effect.gen(function* () {
            const { actor } = org
            const { propertyId } = yield* pricedValuation(org)
            const manager = { ...actor, role: "property_manager" as const }
            yield* Effect.flip(
              bindProgramme(manager, {
                ...binding(propertyId, "smoke_alarm"),
                walOverridePence: 500000,
              }),
            )
            yield* Effect.flip(
              bindProgramme(actor, {
                ...binding(propertyId, "smoke_alarm"),
                preferredContractorId: "foreign",
              }),
            )
            yield* Effect.flip(
              setDefinition(actor, {
                code: "smoke_alarm",
                requiresReview: false,
                instructionDays: 20,
              }),
            )
            yield* Effect.flip(
              setDefinition(manager, {
                code: "building_insurance",
                requiresReview: false,
                instructionDays: 20,
              }),
            )
            yield* setDefinition(actor, {
              code: "building_insurance",
              requiresReview: false,
              instructionDays: 20,
            })
            const id = yield* bindProgramme(manager, binding(propertyId, "building_insurance"))
            yield* change(manager, id, { kind: "upload", inspection: baseline, file: yield* pdf() })
            const verified = yield* getProgramme(actor, id)
            assert.isTrue(verified.summary.verified)
            assert.equal(
              verified.summary.instructionDate,
              addLondonDays(verified.summary.dueDate, -20),
            )
          }),
        ),
    )
    test.effect("invalidates self-service approvals on replacement and rejects expired links", () =>
      fixture((org) =>
        Effect.gen(function* () {
          const { actor } = org
          const { propertyId, ownerPartyId } = yield* pricedValuation(org)
          const id = yield* bindProgramme(actor, {
            ...binding(propertyId, "gas_safety_cp12"),
            serviceLevel: "rent_collection",
          })
          const contractorId = yield* supplier(org)
          const arrange = {
            kind: "instruct",
            contractorId,
            estimatePence: 12000,
            appointmentDate: today,
          } as const
          yield* change(actor, id, arrange)
          const info = yield* getProgramme(actor, id)
          assert.equal(info.summary.stage, "awaiting_approval")
          const grant = {
            partyId: ownerPartyId,
            programmeId: id,
            eventId: info.summary.programme.mostRecentEventId,
            tenancyId: null,
            documentId: null,
          }
          const approval = yield* createLink(actor, { ...grant, purpose: "approval" })
          const old = yield* createLink(actor, { ...grant, purpose: "landlord" })
          yield* (yield* Database)
            .update(complianceGrants)
            .set({ expiresAt: new Date(0) })
            .where(eq(complianceGrants.tokenHash, digest(old)))
          yield* Effect.flip(portalInfo(old))
          const owner = yield* createLink(actor, { ...grant, purpose: "landlord" })
          assert.isTrue((yield* portalInfo(owner)).canUpload)
          yield* portalSubmit(owner, {
            kind: "upload",
            file: yield* pdf(),
            inspection: gas("untrusted"),
          })
          yield* Effect.flip(
            portalSubmit(approval, { kind: "approval", approve: true, evidence: "Late approval" }),
          )
          const waiting = yield* getProgramme(actor, id)
          assert.equal(waiting.summary.stage, "awaiting_review")
          assert.isNull(waiting.events[0]?.data.certificate?.contractorId)
          assert.isNull(waiting.events[0]?.data.approval)
          yield* change(actor, id, { ...approve, contractorId })
          assert.isTrue((yield* getProgramme(actor, id)).summary.verified)
        }),
      ),
    )
    test.effect(
      "archives a pending programme and resumes it without replacing verified evidence",
      () =>
        fixture((org) =>
          Effect.gen(function* () {
            const { actor, organisationId } = org
            const { propertyId } = yield* pricedValuation(org)
            const id = yield* bindProgramme(actor, binding(propertyId, "smoke_alarm"))
            yield* change(actor, id, { kind: "upload", inspection: baseline, file: yield* pdf() })
            yield* change(actor, id, approve)
            const approved = (yield* getProgramme(actor, id)).summary.programme
              .mostRecentCompliantEventId
            const db = yield* Database
            yield* db
              .update(properties)
              .set({ archivedAt: new Date() })
              .where(eq(properties.id, propertyId))
            yield* sweepProgramme(id, organisationId, new Date())
            const paused = yield* getProgramme(actor, id)
            assert.isTrue(paused.summary.programme.paused)
            assert.equal(paused.summary.stage, "cancelled")
            yield* Effect.flip(change(actor, id, { kind: "request" }))
            yield* db
              .update(properties)
              .set({ archivedAt: null })
              .where(eq(properties.id, propertyId))
            yield* sweepProgramme(id, organisationId, new Date())
            const live = yield* getProgramme(actor, id)
            assert.equal(live.summary.stage, "pending")
            assert.equal(live.summary.programme.mostRecentCompliantEventId, approved)
            assert.lengthOf(live.events, 3)
          }),
        ),
    )
    test.effect("retries a failed handoff only after live staff authority is restored", () =>
      fixture((org) =>
        Effect.gen(function* () {
          const { actor, organisationId, branchId } = org
          const { propertyId } = yield* pricedValuation(org)
          const id = yield* bindProgramme(actor, binding(propertyId, "smoke_alarm"))
          yield* change(actor, id, {
            kind: "upload",
            inspection: { ...baseline, defects: ["FAULTY"] },
            file: yield* pdf(),
          })
          const db = yield* Database
          const scope = (ids: string[]) =>
            db
              .update(staffMemberships)
              .set({ branchIds: ids })
              .where(eq(staffMemberships.userId, actor.userId))
          yield* scope([])
          yield* change(actor, id, approve)
          const pending = yield* getProgramme(actor, id)
          assert.equal(pending.work[0]?.status, "queued")
          assert.isFalse(pending.summary.verified)
          const later = new Date(Date.now() + 3600000)
          yield* sweepProgramme(id, organisationId, later)
          assert.equal((yield* getProgramme(actor, id)).work[0]?.status, "queued")
          yield* scope([branchId])
          const retry = new Date(later.getTime() + 3600000)
          yield* sweepProgramme(id, organisationId, retry)
          yield* sweepProgramme(id, organisationId, retry)
          const result = yield* getProgramme(actor, id)
          assert.lengthOf(result.work, 1)
          assert.equal(result.work[0]?.status, "accepted")
          assert.isFalse(result.summary.verified)
        }),
      ),
    )
    test.effect(
      "keeps paid planned inspections locked, replays authorised requests and denies a different branch",
      () =>
        fixture((org) =>
          Effect.gen(function* () {
            const { actor, organisationId, branchId } = org
            const { propertyId, ownerPartyId } = yield* pricedValuation(org)
            const db = yield* Database
            const contractorId = yield* supplier(org)
            const principal = yield* staffPrincipal(actor, branchId)
            yield* setup(actor, principal, { _tag: "limit", userId: actor.userId, pence: 25000 })
            yield* setup(actor, principal, {
              _tag: "target",
              version: 0,
              existingId: null,
              propertyId,
              blockId: null,
              terms: {
                ...defaultTerms,
                service: "void",
                landlordId: ownerPartyId,
                agencyWal: 25000,
                evidence: "Written consent",
              },
            })
            const id = yield* bindProgramme(actor, {
              ...binding(propertyId, "gas_safety_cp12"),
              walOverridePence: 20000,
            })
            const initial = yield* programmeRow(id, organisationId, false)
            const eventId = initial.mostRecentEventId
            const cmd = {
              programmeId: id,
              eventId,
              version: initial.version,
              requestId: crypto.randomUUID(),
              action: {
                kind: "instruct",
                contractorId,
                appointmentDate: today,
                estimatePence: 9000,
              } as const,
            }
            assert.instanceOf(
              yield* Effect.flip(changeProgramme({ ...actor, branchIds: [] }, cmd)),
              Forbidden,
            )
            yield* Effect.all([changeProgramme(actor, cmd), changeProgramme(actor, cmd)], {
              concurrency: "unbounded",
            })
            assert.instanceOf(
              yield* Effect.flip(changeProgramme({ ...actor, branchIds: [] }, cmd)),
              Forbidden,
            )
            const detail = yield* getProgramme(actor, id)
            assert.isTrue(detail.summary.booked)
            assert.isFalse(detail.summary.verified)
            assert.lengthOf(detail.work, 1)
            const issueId = detail.work[0]?.issueId ?? ""
            const issue = yield* readIssue(org, issueId)
            assert.equal(issue.sourceId, "compliance:" + eventId + ":planned")
            assert.lengthOf(issue.orders, 1)
            const link = yield* createLink(actor, {
              programmeId: id,
              eventId,
              purpose: "contractor",
              partyId: contractorId,
              tenancyId: null,
              documentId: null,
            })
            const report = {
              kind: "upload",
              file: yield* pdf(),
              inspection: gas(contractorId),
            } as const
            yield* portalSubmit(link, report)
            yield* Effect.flip(portalSubmit(link, report))
            yield* change(actor, id, approve)
            yield* db
              .update(maintenanceIssues)
              .set({
                state: {
                  ...issue,
                  orders: issue.orders.map((o) => ({ ...o, status: "invoiced" })),
                },
              })
              .where(eq(maintenanceIssues.id, issueId))
            assert.instanceOf(
              yield* Effect.flip(
                change(actor, id, { kind: "reopen", reason: "Paid visit" }, eventId),
              ),
              PreconditionFailed,
            )
            assert.isTrue((yield* getProgramme(actor, id)).summary.verified)
          }),
        ),
    )
    test.effect(
      "prevents landlord registration alone from satisfying a mandatory HMO licence",
      () =>
        fixture((org) =>
          Effect.gen(function* () {
            const { actor, organisationId } = org
            const priced = yield* pricedValuation(org, { valuationType: "lettings" })
            const created = yield* instruct(org, priced, ["lettings"])
            const instruction = yield* findInstructionRow(organisationId, created.lettings ?? "")
            const gate = () => gateInputFor({ ...instruction, hmoLicensed: true }, null, "public")
            const inspection: Inspection = {
              ...baseline,
              recommendedDate: addLondonMonths(today, 12),
              licence: {
                authority: "Council",
                licenceNumber: "AB123",
                maxOccupiers: 4,
                maxHouseholds: 2,
                conditions: "",
              },
            }
            const verify = (code: string) =>
              Effect.gen(function* () {
                const id = yield* bindProgramme(actor, binding(priced.propertyId, code))
                yield* change(actor, id, { kind: "upload", file: yield* pdf(), inspection })
                yield* change(actor, id, approve)
              })
            yield* verify("landlord_registration")
            assert.isFalse((yield* gate()).licenceHeld)
            yield* verify("hmo_licence")
            assert.isTrue((yield* gate()).licenceHeld)
          }),
        ),
    )
    test.effect(
      "makes the bound EPC authoritative over manual edits and withdraws exemptions on transfer",
      () =>
        fixture((org) =>
          Effect.gen(function* () {
            const { actor, organisationId } = org
            const priced = yield* pricedValuation(org, { valuationType: "lettings" })
            const { propertyId, ownerPartyId } = priced
            const ref = yield* instruct(org, priced, ["lettings"])
            const instruction = yield* findInstructionRow(organisationId, ref.lettings ?? "")
            const db = yield* Database
            const id = yield* bindProgramme(actor, binding(propertyId, "epc"))
            const gate = () => gateInputFor(instruction, null, "public")
            const fake = {
              band: "A",
              currentRating: 99,
              potentialRating: 100,
              certificateNumber: "12345678901234567890",
              lodgedOn: today,
              expiresOn: addLondonMonths(today, 120),
              floorAreaSqM: null,
            }
            const manual = () =>
              db
                .insert(propertyIntelligence)
                .values({
                  propertyId,
                  capability: "epc:manual",
                  provider: "manual",
                  value: fake,
                  manual: true,
                  fetchedAt: new Date(),
                })
                .onConflictDoUpdate({
                  target: [propertyIntelligence.propertyId, propertyIntelligence.capability],
                  set: { value: fake },
                })
            yield* manual()
            assert.isNull((yield* gate()).epc)
            const expiresOn = addLondonMonths(today, 3)
            const inspection: Inspection = {
              ...baseline,
              registration: "assessor",
              registrationNumber: "ABC",
              energy: {
                band: "F",
                currentRating: 30,
                potentialRating: 65,
                certificateNumber: fake.certificateNumber,
                exemption: {
                  ownerPartyId,
                  registeredOn: today,
                  registerRef: "PRS47",
                  exemptionType: "high_cost",
                  expiresOn,
                },
              },
            }
            yield* change(actor, id, { kind: "upload", file: yield* pdf(), inspection })
            yield* change(actor, id, approve)
            yield* manual()
            assert.equal((yield* gate()).epc?.band, "F")
            assert.equal((yield* gate()).meesExemptionExpiresOn, expiresOn)
            yield* db
              .update(listings)
              .set({ status: "let_marketing", onMarket: true })
              .where(eq(listings.instructionId, instruction.id))
            yield* db.delete(propertyOwners).where(eq(propertyOwners.propertyId, propertyId))
            assert.isNull((yield* gate()).meesExemptionExpiresOn)
            yield* runComplianceExpiry(propertyId)
            assert.equal(
              (yield* db.query.listings.findFirst({ where: { instructionId: instruction.id } }))
                ?.status,
              "suspended",
            )
            yield* sweepProgramme(id, organisationId, new Date())
            assert.isFalse((yield* getProgramme(actor, id)).summary.verified)
          }),
        ),
    )
    test.effect(
      "books automatic instructions only once and refuses an unassigned replacement",
      () =>
        fixture((org) =>
          Effect.gen(function* () {
            const { actor, branchId, organisationId } = org
            const { propertyId, ownerPartyId } = yield* pricedValuation(org)
            const contractorId = yield* supplier(org)
            const staff = yield* staffPrincipal(actor, branchId)
            yield* setup(actor, staff, { _tag: "limit", userId: actor.userId, pence: 20000 })
            yield* setup(actor, staff, {
              _tag: "target",
              version: 0,
              existingId: null,
              propertyId,
              blockId: null,
              terms: {
                ...defaultTerms,
                service: "void",
                agencyWal: 20000,
                landlordId: ownerPartyId,
                evidence: "Authority for a gas check",
              },
            })
            const id = yield* bindProgramme(actor, {
              ...binding(propertyId, "gas_safety_cp12"),
              walOverridePence: 10000,
              preferredContractorId: contractorId,
            })
            yield* sweepProgramme(id, organisationId, new Date())
            yield* sweepProgramme(id, organisationId, new Date())
            const detail = yield* getProgramme(actor, id)
            assert.lengthOf(detail.work, 1)
            assert.isTrue(detail.summary.booked)
            yield* Effect.flip(
              change(actor, id, { kind: "upload", file: yield* pdf(), inspection: gas("other") }),
            )
            assert.isFalse((yield* getProgramme(actor, id)).summary.verified)
            const eventId = detail.summary.programme.mostRecentEventId
            const link = yield* createLink(actor, {
              purpose: "contractor",
              eventId,
              programmeId: id,
              partyId: contractorId,
              tenancyId: null,
              documentId: null,
            })
            const db = yield* Database
            const issueId = detail.work[0]?.issueId ?? ""
            const issue = yield* readIssue(org, issueId)
            const evidence = yield* pdf()
            const proof = yield* attach(
              org,
              { issueId },
              { name: evidence.name, mediaType: evidence.mediaType, content: evidence.base64 },
            )
            const at = new Date().toISOString()
            const visit = {
              id: "appointment",
              startsAt: at,
              endsAt: at,
              access: "tenant",
              keySetId: null,
              custody: null,
              status: "no_access",
              reason: "No response",
              confirmedAt: at,
              noticeAt: null,
              arrivedAt: at,
              proof,
            }
            yield* db
              .update(maintenanceIssues)
              .set({
                state: {
                  ...issue,
                  orders: issue.orders.map((o) => ({
                    ...o,
                    status: "handed_back",
                    visits: [visit],
                  })),
                },
              })
              .where(eq(maintenanceIssues.id, issueId))
            yield* Effect.flip(portalInfo(link))
            yield* sweepProgramme(id, organisationId, new Date())
            yield* sweepProgramme(id, organisationId, new Date())
            const handed = yield* getProgramme(actor, id)
            assert.equal(handed.summary.stage, "instruction_requested")
            assert.isFalse(handed.summary.booked)
            assert.lengthOf(handed.attempts, 1)
            assert.deepEqual(
              yield* getFile(actor, {
                programmeId: id,
                documentId: handed.attempts[0]?.evidenceId ?? "",
              }),
              evidence,
            )
          }),
        ),
    )
    test.effect("replays sweeps once per alert band and never auto-instructs rent collection", () =>
      fixture((org) =>
        Effect.gen(function* () {
          const { actor, organisationId } = org
          const { propertyId } = yield* pricedValuation(org)
          const id = yield* bindProgramme(actor, {
            ...binding(propertyId, "electrical_eicr"),
            serviceLevel: "rent_collection",
          })
          const contractorId = yield* supplier(org)
          yield* change(actor, id, {
            kind: "upload",
            inspection: {
              ...baseline,
              contractorId,
              registration: "niceic",
              registrationNumber: "1234",
              recommendedDate: addLondonDays(today, 60),
            },
            file: yield* pdf(),
          })
          yield* change(actor, id, approve)
          for (const day of [0, 0, 30, 30, 46, 60, 61, 61])
            yield* sweepProgramme(
              id,
              organisationId,
              new Date(addLondonDays(today, day) + "T12:00:00Z"),
            )
          const db = yield* Database
          const events = yield* db.query.outboxEvents.findMany({
            where: { entityId: id, organisationId },
          })
          assert.equal(events.filter((e) => e.topic === "compliance.expiring_soon").length, 3)
          assert.equal(events.filter((e) => e.topic === "compliance.expired").length, 1)
          const p = yield* programmeRow(id, organisationId, false)
          assert.equal(p.complianceState, "expired")
          assert.equal((yield* getProgramme(actor, id)).summary.stage, "pending")
          assert.isEmpty(yield* db.query.maintenanceIssues.findMany({ where: { organisationId } }))
        }),
      ),
    )
    test.effect(
      "deduplicates concurrent commands, denies forged branch and role, and rolls back a bad write",
      () =>
        fixture((org) =>
          Effect.gen(function* () {
            const { actor } = org
            const { propertyId } = yield* pricedValuation(org)
            const input = binding(propertyId, "gas_safety_cp12")
            const [id, again] = yield* Effect.all(
              [bindProgramme(actor, input), bindProgramme(actor, input)],
              { concurrency: "unbounded" },
            )
            assert.equal(id, again)
            assert.instanceOf(
              yield* Effect.flip(bindProgramme(actor, binding(propertyId, input.code))),
              Conflict,
            )
            assert.instanceOf(
              yield* Effect.flip(bindProgramme({ ...actor, role: "valuer" }, input)),
              Forbidden,
            )
            assert.instanceOf(
              yield* Effect.flip(bindProgramme({ ...actor, branchIds: [] }, input)),
              Forbidden,
            )
            assert.instanceOf(
              yield* Effect.flip(
                getProgramme({ ...actor, organisationId: OrganisationId.make("wrong") }, id),
              ),
              NotFound,
            )
            const view = yield* listRegister(actor)
            assert.isTrue(Schema.is(Register)(view))
            assert.lengthOf(view.programmes, 1)
            const file = yield* pdf()
            const contractorId = yield* supplier(org)
            assert.instanceOf(
              yield* Effect.flip(
                change(actor, id, {
                  kind: "upload",
                  file: { ...file, base64: "YWJj" },
                  inspection: gas(contractorId),
                }),
              ),
              PreconditionFailed,
            )
            yield* Effect.flip(
              change(actor, id, {
                kind: "upload",
                inspection: gas(contractorId),
                file: { ...file, base64: Buffer.from("%PDF-1.7\n%%EOF").toString("base64") },
              }),
            )
            assert.equal((yield* getProgramme(actor, id)).summary.programme.version, 1)
            yield* change(actor, id, {
              kind: "not_applicable",
              reason: "no_gas_supply",
              note: "Supply survey",
            })
            assert.equal(
              (yield* getProgramme(actor, id)).summary.programme.complianceState,
              "not_applicable",
            )
            yield* change(actor, id, { kind: "reactivate", reason: "Gas reconnected" })
            assert.equal(
              (yield* getProgramme(actor, id)).summary.programme.complianceState,
              "missing",
            )
          }),
        ),
    )
    test.effect(
      "preserves a verified expiry through review, rejects bad credentials and reverses only an untouched cycle",
      () =>
        fixture((org) =>
          Effect.gen(function* () {
            const { actor } = org
            const { propertyId } = yield* pricedValuation(org)
            const id = yield* bindProgramme(actor, binding(propertyId, "gas_safety_cp12"))
            const inspection = gas(yield* supplier(org))
            yield* change(actor, id, {
              kind: "upload",
              file: yield* pdf(),
              inspection: { ...inspection, registrationNumber: "wrong" },
            })
            yield* Effect.flip(change(actor, id, approve))
            yield* change(actor, id, {
              kind: "review",
              decision: "reject",
              note: "Incorrect registration number",
            })
            const firstDate = addLondonMonths(today, -11)
            yield* change(actor, id, {
              kind: "upload",
              file: yield* pdf(),
              inspection: { ...inspection, inspectionDate: firstDate },
            })
            const p = yield* programmeRow(id, org.organisationId, false)
            const command = {
              requestId: crypto.randomUUID(),
              programmeId: id,
              version: p.version,
              eventId: p.mostRecentEventId,
              action: approve,
            }
            yield* Effect.all([changeProgramme(actor, command), changeProgramme(actor, command)], {
              concurrency: "unbounded",
            })
            yield* Effect.flip(
              changeProgramme(actor, { ...command, requestId: crypto.randomUUID() }),
            )
            const first = yield* getProgramme(actor, id)
            assert.isTrue(Schema.is(ProgrammeDetail)(first))
            assert.lengthOf(first.events, 2)
            assert.isTrue(first.summary.verified)
            const expiry = addLondonMonths(firstDate, 12)
            const secondFile = yield* pdf()
            yield* change(actor, id, { kind: "upload", file: secondFile, inspection })
            assert.equal(
              (yield* getProgramme(actor, id)).summary.programme.currentExpiryDate,
              expiry,
            )
            yield* change(actor, id, approve)
            const second = yield* getProgramme(actor, id)
            assert.lengthOf(second.events, 3)
            assert.equal(second.summary.programme.currentExpiryDate, addLondonMonths(expiry, 12))
            const eventId = second.summary.programme.mostRecentCompliantEventId ?? ""
            const documentId =
              second.events.find((e) => e.id === eventId)?.data.certificate?.documentId ?? ""
            assert.deepEqual(yield* getFile(actor, { programmeId: id, documentId }), secondFile)
            yield* Effect.flip(
              getFile({ ...actor, branchIds: [] }, { programmeId: id, documentId }),
            )
            yield* change(actor, id, { kind: "reopen", reason: "Review wrong document" }, eventId)
            const rollback = yield* getProgramme(actor, id)
            assert.equal(rollback.summary.stage, "awaiting_review")
            assert.equal(rollback.summary.programme.currentExpiryDate, expiry)
            yield* change(actor, id, approve)
            yield* change(actor, id, { kind: "request" })
            assert.instanceOf(
              yield* Effect.flip(
                change(actor, id, { kind: "reopen", reason: "Stale decision" }, eventId),
              ),
              Conflict,
            )
          }),
        ),
    )
    test.effect(
      "blocks a new dangerous report even with another electrical certificate on file",
      () =>
        fixture((org) =>
          Effect.gen(function* () {
            const { actor } = org
            const { propertyId } = yield* pricedValuation(org)
            const contractorId = yield* supplier(org)
            const check = {
              ...baseline,
              contractorId,
              registration: "niceic",
              registrationNumber: "1234",
            } as const
            const eic = yield* bindProgramme(actor, binding(propertyId, "electrical_eic"))
            yield* change(actor, eic, { kind: "upload", file: yield* pdf(), inspection: check })
            yield* change(actor, eic, approve)
            const eicr = yield* bindProgramme(actor, binding(propertyId, "electrical_eicr"))
            yield* change(actor, eicr, {
              kind: "upload",
              file: yield* pdf(),
              inspection: { ...check, defects: ["C1"] },
            })
            const readiness = yield* getComplianceReadiness(actor, { propertyId })
            assert.isTrue(readiness.moveInBlockers.some((b) => b.includes("EICR")))
          }),
        ),
    )
    test.effect("raises one real WF06 issue and blocks closure before work and proof", () =>
      fixture((org) =>
        Effect.gen(function* () {
          const { actor } = org
          const { propertyId } = yield* pricedValuation(org)
          const id = yield* bindProgramme(actor, binding(propertyId, "electrical_eicr"))
          const contractorId = yield* supplier(org)
          const inspection: Inspection = {
            ...baseline,
            contractorId,
            registration: "niceic",
            registrationNumber: "1234",
            defects: ["C2", "C3", "FI"],
            remedialBy: addLondonDays(today, 3),
          }
          yield* change(actor, id, { kind: "upload", inspection, file: yield* pdf() })
          const p = yield* programmeRow(id, org.organisationId, false)
          const cmd = {
            programmeId: id,
            version: p.version,
            eventId: p.mostRecentEventId,
            action: approve,
            requestId: crypto.randomUUID(),
          }
          yield* Effect.all([changeProgramme(actor, cmd), changeProgramme(actor, cmd)], {
            concurrency: "unbounded",
          })
          const detail = yield* getProgramme(actor, id)
          assert.equal(detail.summary.programme.complianceState, "remedial_required")
          assert.equal(detail.summary.deadline, inspection.remedialBy)
          assert.lengthOf(detail.work, 1)
          assert.isNotNull(detail.work[0]?.issueId)
          const db = yield* Database
          const issues = yield* db.query.maintenanceIssues.findMany({
            where: { organisationId: org.organisationId },
          })
          assert.equal(issues[0]?.sourceId, "compliance:" + detail.events[0]?.id + ":remedial")
          yield* Effect.flip(
            change(actor, id, { kind: "resolve", note: "Not ready", file: yield* pdf() }),
          )
          yield* Effect.flip(change(actor, id, { kind: "cancel", reason: "Not permitted" }))
          assert.lengthOf((yield* getProgramme(actor, id)).events, 1)
        }),
      ),
    )
    test.effect("limits tenant downloads to current adults and revokes the file on rollback", () =>
      fixture((org) =>
        Effect.gen(function* () {
          const { actor, branchId, organisationId } = org
          const priced = yield* pricedValuation(org, { valuationType: "lettings" })
          const result = yield* instruct(org, priced, ["lettings"])
          const db = yield* Database
          const listing = yield* db.query.listings.findFirst({
            where: { instructionId: result.lettings ?? "" },
          })
          if (!listing) return yield* Effect.die("No listing")
          const propertyId = priced.propertyId
          const partyId = "pty_" + organisationId
          const tenancyId = "ten_" + organisationId
          yield* db
            .insert(parties)
            .values({ id: partyId, kind: "person", displayName: "Tenant", organisationId })
          yield* db.insert(tenancies).values({
            id: tenancyId,
            propertyId,
            branchId,
            organisationId,
            reference: tenancyId,
            instructionId: listing.instructionId,
            listingId: listing.id,
            landlordPartyId: priced.ownerPartyId,
            leadTenantId: partyId,
            tenancyType: "assured_periodic",
            status: "active",
            startDate: today,
            firstRentDueDate: today,
            originalTermStartDate: today,
            rentPence: 120000n,
            rentFrequencyCount: 1,
            rentFrequencyUnit: "monthly",
            depositPence: 0n,
            depositHeldBy: "agent",
            serviceLevel: "fully_managed",
            managementAuthority: "agency_managed",
          })
          yield* db
            .insert(tenancyParties)
            .values({ tenancyId, partyId, role: "lead_tenant", dateOfBirth: "1990-01-01" })
          const id = yield* bindProgramme(actor, binding(propertyId, "epc"))
          const p = yield* programmeRow(id, organisationId, false)
          const eventId = p.mostRecentEventId
          const file = yield* pdf()
          const token = yield* createLink(actor, {
            programmeId: id,
            eventId,
            purpose: "landlord",
            partyId: priced.ownerPartyId,
            documentId: null,
            tenancyId: null,
          })
          const upload = {
            kind: "upload",
            inspection: {
              ...baseline,
              inspectionDate: addLondonDays(today, -60),
              registration: "assessor",
              registrationNumber: "DEA",
              energy: {
                band: "C",
                currentRating: 78,
                potentialRating: 85,
                certificateNumber: "12345678901234567890",
                exemption: null,
              },
            },
            file,
          } as const
          yield* portalSubmit(token, upload)
          yield* Effect.flip(portalSubmit(token, upload))
          assert.isFalse((yield* getProgramme(actor, id)).summary.verified)
          yield* change(actor, id, approve)
          const check = () => getComplianceReadiness(actor, { propertyId, tenancyId })
          const readiness = yield* check()
          assert.isTrue(readiness.moveInBlockers.some((b) => b.includes("delivery")))
          const documentId = readiness.certificates[0]?.documentId ?? ""
          const request = {
            programmeId: id,
            eventId,
            documentId,
            tenancyId,
            partyId,
            purpose: "tenant",
          } as const
          yield* Effect.flip(createLink(actor, { ...request, partyId: priced.ownerPartyId }))
          const link = yield* createLink(actor, request)
          assert.equal((yield* portalInfo(link)).purpose, "tenant")
          assert.deepEqual(yield* portalFile(link), file)
          yield* portalFile(link)
          assert.lengthOf((yield* getProgramme(actor, id)).deliveries, 0)
          yield* Effect.flip(confirmDownload(link, "bad"))
          const checksum = digest(Buffer.from(file.base64, "base64"))
          yield* confirmDownload(link, checksum)
          yield* confirmDownload(link, checksum)
          assert.isFalse((yield* check()).moveInBlockers.some((b) => b.includes("delivery")))
          assert.lengthOf((yield* getProgramme(actor, id)).deliveries, 1)
          assert.isFalse((yield* check()).warnings.some((w) => w.includes("late")))
          yield* db
            .update(tenancies)
            .set({ startDate: addLondonDays(today, -5) })
            .where(eq(tenancies.id, tenancyId))
          assert.isTrue((yield* check()).warnings.some((w) => w.includes("late")))
          yield* change(actor, id, { kind: "reopen", reason: "Erroneous upload" }, eventId)
          yield* Effect.flip(portalFile(link))
        }),
      ),
    )
    test.effect(
      "inherits a block warning and exports dated gas access evidence without clearing the gate",
      () =>
        fixture((org) =>
          Effect.gen(function* () {
            const { actor } = org
            const { propertyId } = yield* pricedValuation(org)
            const blockId = yield* createBlock(actor, {
              label: "North",
              costCode: "N",
              propertyIds: [propertyId],
            })
            yield* bindProgramme(actor, {
              ...binding(propertyId, "fire_risk_assessment"),
              propertyId: null,
              blockId,
            })
            assert.lengthOf((yield* getComplianceReadiness(actor, { propertyId })).warnings, 1)
            const id = yield* bindProgramme(actor, binding(propertyId, "gas_safety_cp12"))
            for (const [index, channel] of (
              ["email", "contractor_site_visit", "tracked_letter"] as const
            ).entries()) {
              yield* change(actor, id, {
                kind: "access",
                attempt: {
                  attemptedAt: new Date(addLondonDays(today, index - 3)).toISOString(),
                  noticeHoursGiven: 24,
                  outcome: "no_response",
                  channel,
                  formalNotice: channel === "tracked_letter",
                },
                file: yield* pdf(),
              })
            }
            const p = yield* programmeRow(id, org.organisationId, false)
            assert.equal(p.hseDefenceStatus, "reasonable_steps_evidenced")
            assert.equal(p.complianceState, "missing")
            const pack = yield* getEvidencePack(actor, {
              programmeId: id,
              eventId: p.mostRecentEventId,
            })
            const doc = yield* Effect.promise(() => PDFDocument.load(pack.base64))
            assert.equal(doc.getPageCount(), 3)
            const readiness = yield* getComplianceReadiness(actor, {
              propertyId,
              asOf: addLondonDays(today, 1),
            })
            assert.equal(readiness.certificates.find((c) => c.programmeId === id)?.state, "expired")
          }),
        ),
    )
  })
})
