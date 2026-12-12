import { Effect, Layer, Result } from "effect"
import type { CycleData } from "@proply/contracts/compliance"
import type { LettingAction } from "@proply/contracts/lettings"
import {
  Database,
  eq,
  listings,
  instructions,
  complianceDefinitions,
  complianceEvents,
  complianceDocuments,
  complianceProgrammes,
  complianceDeliveries,
} from "@proply/db"
import { Storage } from "@proply/storage"
import { decideSigning, openSigning } from "../accounting"
import { reportPdf } from "../accounting/pdf"
import { processEnvelope } from "../accounting/signing-jobs"
import { addLondonMonths } from "../appraisal/domain/dates"
import { ScenarioServices, setEpc, epcValidFor } from "../appraisal/services/test-scenarios"
import { templates } from "../compliance/config"
import { OutboundMessaging } from "../integrations"
import { now, Transaction } from "../platform"
import { withViewings, type Fixture } from "../viewing/fixtures"
import { lettingsAct } from "./commands"
import { getTenancy } from "./tenancy"
import { today } from "./shared"

const vault = Layer.sync(Storage, () => {
  const files = new Map<string, Uint8Array>()
  return Storage.of({
    enabled: true,
    put: (key, data) =>
      Effect.sync(() => {
        files.set(key, data)
        return true
      }),
    read: (key) => Effect.succeed(files.get(key) ?? null),
  })
})
export const services = Layer.mergeAll(
  ScenarioServices(),
  vault,
  Layer.succeed(OutboundMessaging, { ...OutboundMessaging.logging, mode: "smtp" }),
)
export const prepare = Effect.fn(function* (f: Fixture) {
  const db = yield* Database
  yield* setEpc(f.propertyId, { band: "C", currentRating: 74, expiresOn: epcValidFor(3) })
  yield* db
    .update(listings)
    .set({ status: "available", onMarket: true, pricePence: 200000 })
    .where(eq(listings.id, f.letting.id))
  yield* db
    .update(instructions)
    .set({
      financeSetup: {
        bankAccountVerified: true,
        nrlStatus: "uk_resident",
        landlordWalPence: 20000,
        minimumBalancePence: 0,
      },
    })
    .where(eq(instructions.id, f.letting.instructionId))
  const date = yield* today
  const members = [
    { partyId: f.applicantPartyId, role: "lead_tenant", dateOfBirth: "1990-01-01" },
  ] as const
  const terms = {
    rentPence: 100001n,
    rentFrequencyCount: 4,
    rentFrequencyUnit: "weekly",
    tenancyType: "assured_periodic",
    termMonths: null,
    roomId: null,
    isHmo: false,
    startDate: date,
  } as const
  const proposal = { ...terms, members, depositPence: 100000n }
  const options = {
    serviceLevel: "fully_managed",
    landlordStatementFrequency: "monthly",
    tdpScheme: "dps_custodial",
    tenantBankReference: null,
  } as const
  const act = (action: LettingAction, requestId = crypto.randomUUID()) =>
    lettingsAct(f.actor, { requestId, action })
  return {
    ...f,
    act,
    proposal,
    options,
    terms,
    date,
    listingId: f.letting.id,
    partyId: f.applicantPartyId,
  }
})
type Scenario = Effect.Success<ReturnType<typeof prepare>>
class Rollback {
  readonly _tag = "Rollback"
}
export const withLetting = <E, R>(run: (s: Scenario) => Effect.Effect<void, E, R>) =>
  withViewings((f) =>
    Effect.gen(function* () {
      const db = yield* Database
      const tx = yield* Transaction
      const result = yield* Effect.result(
        tx.run(
          Effect.gen(function* () {
            yield* run(yield* prepare(f))
            yield* db.$client`SET CONSTRAINTS ALL IMMEDIATE`
            return yield* Effect.fail(new Rollback())
          }),
        ),
      )
      if (Result.isFailure(result) && !(result.failure instanceof Rollback))
        return yield* Effect.fail(result.failure)
    }),
  )
export const verifyApplicant = Effect.fn(function* (
  f: Scenario,
  kind: "application" | "tenancy",
  id: string,
  version: number,
) {
  const { partyId, act, date: checkedOn } = f
  yield* act({
    _tag: "startReferencing",
    id,
    kind,
    partyId,
    version,
    contactProof: "invitation",
    rerun: false,
  })
  yield* act({
    _tag: "recordReference",
    id,
    kind,
    partyId,
    version: version + 1,
    checkedOn,
    evidence: "reference report",
    outcome: "passed",
    annualIncomePence: 7000000n,
  })
  yield* act({
    _tag: "rightToRent",
    id,
    kind,
    partyId,
    version: version + 2,
    checkedOn,
    evidence: "passport",
    method: "uk_irish_passport",
    outcome: "unlimited",
    expiresOn: null,
  })
})
export const certificates = Effect.fn(function* (f: Scenario, tenancyId: string) {
  const { organisationId, branchId, propertyId, partyId, actor, date } = f
  const db = yield* Database
  const at = yield* now
  for (const def of templates.filter((d) =>
    ["gas_safety_cp12", "electrical_eicr", "epc"].includes(d.certificateType),
  )) {
    const programmeDefId = organisationId + ":" + def.code
    const programmeId = "prg_" + programmeDefId,
      eventId = "evt_" + programmeDefId,
      documentId = "doc_" + programmeDefId
    yield* db
      .insert(complianceDefinitions)
      .values({ id: programmeDefId, organisationId, code: def.code, settings: def })
    yield* db.insert(complianceProgrammes).values({
      id: programmeId,
      organisationId,
      branchId,
      propertyId,
      programmeDefId,
      serviceLevel: "fully_managed",
      mostRecentEventId: eventId,
      mostRecentCompliantEventId: eventId,
    })
    const data: CycleData = {
      certificate: {
        documentId,
        inspectionDate: date,
        expiry: addLondonMonths(date, 12),
        anniversaryPreserved: false,
        uploadedBy: actor.userId,
        uploadedAt: at.toISOString(),
        recommendedDate: null,
        remedialBy: null,
        contractorId: null,
        registration: null,
        registrationNumber: null,
        engineerId: null,
        energy:
          def.certificateType === "epc"
            ? {
                band: "C",
                currentRating: 72,
                potentialRating: null,
                certificateNumber: "12345678901234567890",
                exemption: null,
              }
            : null,
        licence: null,
        defects: [],
        notes: "",
      },
      review: { by: actor.userId, at: at.toISOString(), decision: "approved", note: "Verified" },
      previousVerifiedId: null,
      deadline: null,
      remedialProofId: null,
      completionDate: date,
      authorityProof: null,
      cancellationReason: null,
      exemptionInvalidatedAt: null,
      instructionReminderAt: null,
      appointmentDate: null,
      contractorId: null,
      supplierWarning: false,
      approval: null,
      licenceApplication: null,
    }
    yield* db.insert(complianceEvents).values({
      id: eventId,
      programmeId,
      cycleNumber: 1,
      status: "complete",
      dueDate: date,
      instructionDate: date,
      data,
    })
    yield* db.insert(complianceDocuments).values({
      id: documentId,
      eventId,
      name: def.label,
      mediaType: "application/pdf",
      digest: documentId,
      contents: Buffer.from(yield* reportPdf(def.label, [date])),
    })
    yield* db.insert(complianceDeliveries).values({
      eventId,
      documentId,
      tenancyId,
      partyId,
      actorId: actor.userId,
      servedAt: at,
      channel: "signed_hand_delivery",
      proof: "receipt",
    })
  }
})
export const executeAgreement = Effect.fn(function* (
  f: Scenario,
  tenancyId: string,
  category: "tenancy_agreement_ast" | "guarantor_deed" = "tenancy_agreement_ast",
) {
  const { actor, branchId, organisationId } = f
  const db = yield* Database
  const deed = category === "guarantor_deed"
  const pdf = yield* reportPdf(deed ? "Guarantor deed" : "Tenancy agreement", [
    tenancyId,
    "Rent GBP 1000.01 every four weeks",
  ])
  const t = yield* getTenancy(actor, tenancyId)
  const action = {
    _tag: "inviteSignatures",
    id: tenancyId,
    version: t.version,
    pdf: Buffer.from(pdf).toString("base64"),
    category,
    representativeId: null,
    writtenTermsProof: "delivered",
  } as const
  const key = crypto.randomUUID()
  if (!deed) yield* Effect.flip(f.act({ ...action, writtenTermsProof: null }))
  yield* f.act(action, key)
  yield* f.act(action, key)
  const doc = yield* db.query.documents.findFirst({
    where: { organisationId, branchId, linkedEntityId: tenancyId, category },
  })
  const env = yield* db.query.esignEnvelopes.findFirst({ where: { documentId: doc?.id ?? "" } })
  if (!env) return yield* Effect.die("Missing envelope")
  const { id } = env
  const signers = yield* db.query.esignSigners.findMany({
    where: { envelopeId: id },
    columns: { id: true },
  })
  const invites = yield* db.query.outboundMessages.findMany({
    where: {
      organisationId,
      template: "signing_invite",
      relatedId: { in: signers.map((s) => s.id) },
    },
  })
  const evidence = { ip: "127.0.0.1", agent: "Lettings integration" }
  for (const invitation of invites) {
    const token = invitation.body.split("/").at(-1) ?? ""
    const page = yield* openSigning(token, evidence)
    yield* decideSigning(
      token,
      "sign",
      { action: "sign", signature: page.name, documentHash: page.sha256, consent: true },
      evidence,
    )
  }
  yield* processEnvelope({ id, organisationId, branchId })
  return id
})
