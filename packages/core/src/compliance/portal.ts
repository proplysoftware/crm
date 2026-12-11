import { Effect, Schema } from "effect"
import { Forbidden, type StaffActor } from "@proply/contracts/appraisal"
import {
  GrantPurpose,
  type IssueLink,
  PortalAction,
  type PortalInfo,
} from "@proply/contracts/compliance"
import { complianceGrants, Database, eq } from "@proply/db"
import { now, Transaction } from "../platform"
import { issueGrant, serve, shareable } from "./delivery"
import { readFile } from "./documents"
import { openForUpload } from "./domain"
import { recipientsFor } from "./readiness"
import {
  authorisedCase,
  type Case,
  editAccess,
  getEvent,
  invalid,
  loadCase,
  programmeRow,
  readStored,
} from "./repository"
import { upload } from "./review"
import { activePlanned, decideApproval } from "./work"
import { digest, emit } from "./writes"

const denied = () =>
  new Forbidden({ reason: "This compliance link is invalid, expired or withdrawn." })
const validate = Effect.fn("Compliance.checkLink")(function* (c: Case, input: IssueLink) {
  if (c.asset.archived || c.p.paused || c.p.notApplicable) return yield* denied()
  const e = yield* getEvent(c.p.id, input.eventId)
  const { purpose, partyId, tenancyId, documentId } = input
  if (purpose === "tenant") {
    if (!documentId || !tenancyId || !shareable(e, documentId)) return yield* denied()
    const recipients = yield* recipientsFor(c.p, c.today)
    if (!recipients.some((r) => r.partyId === partyId && r.tenancyId === tenancyId))
      return yield* denied()
  } else {
    if (documentId || tenancyId || e.id !== c.current.id) return yield* denied()
    if (purpose === "contractor") {
      if (e.data.contractorId !== partyId || e.status !== "in_progress") return yield* denied()
      const order = yield* activePlanned(c).pipe(Effect.catch(() => Effect.fail(denied())))
      if (!order) return yield* denied()
    } else if (
      !c.ownerIds.includes(partyId) ||
      (purpose === "approval" && e.status !== "awaiting_approval")
    )
      return yield* denied()
  }
  return e
})
export const createLink = Effect.fn("Compliance.createLink")(function* (
  actor: StaffActor,
  input: IssueLink,
) {
  yield* editAccess(actor)
  const tx = yield* Transaction
  return yield* tx.run(
    Effect.gen(function* () {
      const c = yield* authorisedCase(actor, input.programmeId, true)
      yield* validate(c, input)
      const token = yield* issueGrant(
        input.eventId,
        input.purpose,
        input.partyId,
        c.at,
        input.tenancyId,
        input.documentId,
      )
      yield* emit(
        c.p,
        actor.userId,
        "compliance.link.issued",
        input.purpose + " — " + input.partyId,
      )
      return token
    }),
  )
})

const lookup = Effect.fn("Compliance.lookup")(function* (token: string, lock: boolean) {
  const db = yield* Database
  const tokenHash = digest(token)
  const row = yield* db.query.complianceGrants
    .findFirst({ where: { tokenHash } })
    .pipe(Effect.orDie)
  if (!row || row.revokedAt) return yield* denied()
  const event = yield* db.query.complianceEvents
    .findFirst({ where: { id: row.eventId }, columns: { programmeId: true } })
    .pipe(Effect.orDie)
  if (!event) return yield* denied()
  const p = yield* db.query.complianceProgrammes
    .findFirst({ where: { id: event.programmeId }, columns: { organisationId: true } })
    .pipe(Effect.orDie)
  if (!p) return yield* denied()
  const c = yield* loadCase(yield* programmeRow(event.programmeId, p.organisationId, lock))
  const grant = yield* db.query.complianceGrants
    .findFirst({ where: { tokenHash } })
    .pipe(Effect.orDie)
  if (!grant || grant.revokedAt || grant.expiresAt <= c.at) return yield* denied()
  const purpose = yield* readStored(GrantPurpose, "compliance_grants", row.eventId, grant.purpose)
  const e = yield* validate(c, { ...grant, programmeId: c.p.id, purpose })
  return { c, e, grant, purpose, by: "portal:" + grant.partyId }
})

export const portalInfo = Effect.fn("Compliance.portal")(function* (token: string) {
  const { c, e, grant, purpose } = yield* lookup(token, false)
  const db = yield* Database
  const file = grant.documentId
    ? yield* db.query.complianceDocuments
        .findFirst({ where: { eventId: e.id, id: grant.documentId }, columns: { name: true } })
        .pipe(Effect.orDie)
    : null
  const canUpload =
    purpose === "contractor" ||
    (purpose === "landlord" &&
      openForUpload(e) &&
      (e.status === "awaiting_approval" || !e.data.contractorId))
  return {
    purpose,
    address: c.asset.label,
    definition: c.def,
    dueDate: e.data.deadline ?? e.dueDate,
    reason: canUpload && e.data.review?.decision === "rejected" ? e.data.review.note : null,
    estimatePence: purpose === "approval" ? (e.data.approval?.estimatePence ?? null) : null,
    documentName: file?.name ?? null,
    canUpload,
  } satisfies PortalInfo
})

export const portalSubmit = Effect.fn("Compliance.submit")(function* (
  token: string,
  action: PortalAction,
) {
  if (!Schema.is(PortalAction)(action)) return yield* invalid("Check your submission.")
  const tx = yield* Transaction
  return yield* tx.run(
    Effect.gen(function* () {
      const { c, e, grant, purpose, by } = yield* lookup(token, true)
      if (action.kind === "approval") {
        if (purpose !== "approval") return yield* denied()
        yield* decideApproval(c, action, by)
      } else {
        if (purpose !== "landlord" && purpose !== "contractor") return yield* denied()
        if (purpose === "landlord" && e.status !== "awaiting_approval" && e.data.contractorId)
          return yield* invalid("An agency visit is pending. Contact the property manager first.")
        const inspection = {
          ...action.inspection,
          contractorId: purpose === "contractor" ? grant.partyId : null,
        }
        yield* upload(c, inspection, action.file, by, true)
      }
      yield* (yield* Database)
        .update(complianceGrants)
        .set({ revokedAt: yield* now })
        .where(eq(complianceGrants.tokenHash, grant.tokenHash))
        .pipe(Effect.orDie)
      return true
    }),
  )
})

export const portalFile = Effect.fn("Compliance.download")(function* (token: string) {
  const { e, grant, purpose } = yield* lookup(token, false)
  if (purpose !== "tenant" || !grant.documentId || !grant.tenancyId) return yield* denied()
  return yield* readFile(e.id, grant.documentId)
})

export const confirmDownload = Effect.fn("Compliance.confirmDownload")(function* (
  token: string,
  checksum: string,
) {
  const tx = yield* Transaction
  return yield* tx.run(
    Effect.gen(function* () {
      const { c, e, grant, purpose, by } = yield* lookup(token, true)
      if (purpose !== "tenant" || !grant.documentId || !grant.tenancyId) return yield* denied()
      const doc = yield* (yield* Database).query.complianceDocuments
        .findFirst({ where: { id: grant.documentId, eventId: e.id }, columns: { digest: true } })
        .pipe(Effect.orDie)
      if (!doc || checksum !== doc.digest)
        return yield* invalid("Document receipt does not match. Download the report again.")
      yield* serve(
        c,
        e,
        {
          tenancyId: grant.tenancyId,
          partyId: grant.partyId,
          documentId: grant.documentId,
          servedAt: c.at.toISOString(),
          channel: "resident_portal",
          proof: "Portal receipt " + grant.tokenHash.slice(0, 16) + " SHA-256 " + checksum,
        },
        by,
        true,
      )
      return true
    }),
  )
})
