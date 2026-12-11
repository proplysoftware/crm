import { Config, Effect } from "effect"
import type { ComplianceEvent, GrantPurpose, TenantService } from "@proply/contracts/compliance"
import { complianceDeliveries, complianceGrants, Database } from "@proply/db"
import { publicLinks, queueMessages } from "../appraisal/services/messages"
import { londonDate, londonDayStart } from "../appraisal/domain/dates"
import { getSupplier } from "../maintenance/registry"
import { Ids } from "../platform"
import { COMPLIANCE_CONFIG as C } from "./config"
import { deliveryDeadline, hasRemedials } from "./domain"
import { recipientsFor } from "./readiness"
import { type Case, invalid, stale } from "./repository"
import { closeTasks, digest, emit, task } from "./writes"

export const issueGrant = Effect.fn("Compliance.grant")(function* (
  eventId: string,
  purpose: GrantPurpose,
  partyId: string,
  at: Date,
  tenancyId: string | null = null,
  documentId: string | null = null,
) {
  const db = yield* Database
  const token = yield* (yield* Ids).token
  yield* db
    .insert(complianceGrants)
    .values({
      eventId,
      tokenHash: digest(token),
      purpose,
      partyId,
      tenancyId,
      documentId,
      expiresAt: new Date(at.getTime() + C.tokenMs),
    })
    .pipe(Effect.orDie)
  return token
})
export const shareable = (e: ComplianceEvent, documentId: string) =>
  Boolean(
    (e.status === "complete" || hasRemedials(e)) &&
    (e.data.certificate?.documentId === documentId || e.data.remedialProofId === documentId),
  )

const key = (documentId: string, partyId: string, tenancyId: string) =>
  `serve:${documentId}:${partyId}:${tenancyId}`

export const serve = Effect.fn("Compliance.serve")(function* (
  c: Case,
  e: ComplianceEvent,
  delivery: typeof TenantService.Type,
  by: string,
  receipt = false,
) {
  const db = yield* Database
  if (!shareable(e, delivery.documentId) || !e.data.certificate)
    return yield* invalid("A reviewed document is required.")
  const date = new Date(delivery.servedAt)
  const earliest =
    delivery.documentId === e.data.remedialProofId
      ? e.data.completionDate
      : e.data.certificate.inspectionDate
  if (!earliest || date > c.at || londonDate(date) < earliest)
    return yield* invalid("Check the delivery time against the inspection or repair.")
  const recipients = yield* recipientsFor(c.p, c.today)
  if (!recipients.some((r) => r.tenancyId === delivery.tenancyId && r.partyId === delivery.partyId))
    return yield* invalid("The recipient is not an adult occupier on this tenancy.")
  const result = yield* db
    .insert(complianceDeliveries)
    .values({ ...delivery, eventId: e.id, servedAt: date, actorId: by })
    .onConflictDoNothing()
    .returning()
    .pipe(Effect.orDie)
  if (!result.length) {
    if (receipt) return
    return yield* stale("This recipient already has a service record.")
  }
  yield* closeTasks(
    { ...c, current: e },
    key(delivery.documentId, delivery.partyId, delivery.tenancyId),
  )
  yield* emit(
    { ...c.p, mostRecentEventId: e.id },
    by,
    "compliance.certificate.served_to_tenant",
    delivery.documentId,
  )
})

export const queueCopies = Effect.fn("Compliance.queueCopies")(function* (
  c: Case,
  e: ComplianceEvent,
  documentId: string,
  from: string,
) {
  if (!c.def.isStatutory) return
  const recipients = yield* recipientsFor(c.p, c.today)
  const { residentUrl } = yield* publicLinks
  for (const r of recipients) {
    if (c.p.serviceLevel === "let_only" && r.status !== "open") continue
    const due = deliveryDeadline(from, r.party.movedInDate ?? r.startDate, r.status === "open")
    const dueAt = londonDayStart(due)
    yield* task(
      { ...c, current: e },
      key(documentId, r.partyId, r.tenancyId),
      "Confirm delivery to " + r.name,
      dueAt,
      due <= c.today,
    )
    if (!r.email) continue
    const token = yield* issueGrant(e.id, "tenant", r.partyId, c.at, r.tenancyId, documentId)
    yield* queueMessages([r], ["email"], {
      organisationId: c.p.organisationId,
      template: "compliance",
      subject: c.def.label + " document available",
      body: "Download your document at " + residentUrl + "/compliance#" + token,
      relatedEntity: "compliance",
      relatedId: c.p.id,
    })
  }
})

export const notifyContractor = Effect.fn("Compliance.notifyContractor")(function* (c: Case) {
  const { contractorId, review } = c.current.data
  if (!contractorId || c.current.status !== "in_progress") return
  const supplier = yield* getSupplier(c.p, contractorId).pipe(
    Effect.catchTag("RepairError", () => Effect.succeed(null)),
  )
  const base = yield* Config.String("CONTRACTOR_APP_URL").pipe(
    Config.withDefault(C.contractorUrl),
    Effect.orElseSucceed(() => C.contractorUrl),
  )
  let count = 0
  if (
    supplier?.email &&
    supplier.active &&
    URL.canParse(base) &&
    /^https?:$/.test(new URL(base).protocol)
  ) {
    const token = yield* issueGrant(c.current.id, "contractor", contractorId, c.at)
    const url = new URL("/compliance#" + token, base).toString()
    const correction = review?.decision === "rejected"
    count = yield* queueMessages([{ email: supplier.email, phone: null }], ["email"], {
      organisationId: c.p.organisationId,
      template: "compliance",
      subject: c.def.label + (correction ? " correction requested" : " report required"),
      body: [
        c.asset.label,
        correction ? review.note : "Submit your inspection report for review.",
        url,
      ].join("\n"),
      relatedEntity: "compliance",
      relatedId: c.p.id,
    })
  }
  if (!count)
    yield* task(c, "contractor-link:" + c.p.version, "Send the contractor a private report link")
})

export const notifyOwners = Effect.fn("Compliance.notifyOwners")(function* (
  c: Case,
  approval = false,
) {
  const { residentUrl } = yield* publicLinks
  let count = 0
  for (const owner of c.owners) {
    if (!owner.email) continue
    const token = yield* issueGrant(
      c.current.id,
      approval ? "approval" : "landlord",
      owner.id,
      c.at,
    )
    count += yield* queueMessages([owner], ["email"], {
      organisationId: c.p.organisationId,
      template: "compliance",
      subject: c.def.label + (approval ? " approval requested" : " renewal"),
      body: `${c.asset.label}\n${c.def.label}\nDue ${c.current.data.deadline ?? c.current.dueDate}\n${residentUrl}/compliance#${token}`,
      relatedEntity: "compliance",
      relatedId: c.p.id,
    })
  }
  if (!count && c.p.serviceLevel !== "let_only" && c.p.propertyId)
    yield* task(c, "contact-owner", "Contact landlord directly")
  return count
})
