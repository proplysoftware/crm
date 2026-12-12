import { createHash } from "node:crypto"
import { Effect, Schema } from "effect"
import { NotFound, type StaffActor } from "@proply/contracts/appraisal"
import { LettingRequest, Link, type LettingAction, type Action } from "@proply/contracts/lettings"
import {
  and,
  applicationApplicants,
  Database,
  eq,
  lettingRequests,
  tenancies,
  tenancyApplications,
} from "@proply/db"
import { requireBranchAccess, requireRole, Transaction } from "../platform"
import { decideHolding, getHolding, manageHolding } from "./holding"
import { invite } from "./signing"
import { activate, cancel, activationReadiness } from "./lifecycle"
import { postMoveIn } from "./move-in"
import { createApplication, decideOffer, offerCreate } from "./offers"
import { acceptApplication, saveOpen } from "./open"
import {
  applicationMembers,
  invalidateChanged,
  recordCheck,
  validateRoster,
  type CheckAction,
} from "./people"
import { followUp } from "./reminders"
import {
  blocked,
  changeListing,
  checkTerms,
  conflict,
  corporate,
  currentTerms,
  ensureAvailable,
  invalid,
  link,
  market,
  record,
  stringValue,
  versionCheck,
} from "./shared"
import { depositCaps, getTenancy, requireLettingsAccess } from "./tenancy"

type ApplicationAction =
  | CheckAction
  | Action<
      | "updateApplication"
      | "acceptApplication"
      | "closeApplication"
      | "extendDeadline"
      | "recordHoldingDeposit"
      | "refundHolding"
      | "serveRetentionNotice"
    >
type TenancyAction =
  | CheckAction
  | Action<
      | "inviteSignatures"
      | "voidInvitation"
      | "updateTenancy"
      | "activate"
      | "cancel"
      | "recordFunds"
      | "protectDeposit"
      | "servePI"
      | "checkIn"
    >

const editApplication = Effect.fn("Lettings.editApplication")(function* (
  actor: StaffActor,
  action: ApplicationAction,
) {
  const db = yield* Database
  const [row] = yield* db
    .select()
    .from(tenancyApplications)
    .where(
      and(
        eq(tenancyApplications.organisationId, actor.organisationId),
        eq(tenancyApplications.id, action.id),
      ),
    )
    .for("update")
    .pipe(Effect.orDie)
  if (!row) return yield* new NotFound({ entity: "application", id: action.id })
  yield* requireBranchAccess(actor, row.branchId)
  const settle = action["_tag"] === "refundHolding" || action["_tag"] === "serveRetentionNotice"
  if (!settle && (row.convertedTenancyId || !["pending", "in_progress"].includes(row.status)))
    return yield* conflict("This application is closed.", row.convertedTenancyId)
  yield* versionCheck(row.version, action.version)
  const source = yield* market(
    actor,
    row.listingId,
    true,
    settle || action["_tag"] === "closeApplication",
  )
  const target = link("application", row.id)
  const version = row.version + 1
  let status = settle ? row.status : "in_progress"
  let topic: string
  let detail: string | null = null
  const terms = yield* currentTerms(row)
  switch (action["_tag"]) {
    case "acceptApplication":
      return yield* acceptApplication(actor, source, row)
    case "updateApplication": {
      if (action.roomId !== row.roomId)
        return yield* invalid("Start a new application to change rooms.")
      yield* checkTerms(source, action, action.depositPence)
      yield* ensureAvailable(source, action, row.id)
      const lead = yield* validateRoster(actor, action, action.members)
      if (action.members.some((m) => source.instruction.ownerPartyIds.includes(m.partyId)))
        return yield* invalid("An owner cannot be an applicant.")
      const hd = yield* getHolding(row.id)
      if (
        hd &&
        !hd.disposedAt &&
        (lead.partyId !== row.leadTenantId ||
          (!corporate(action) && hd.amountPence > depositCaps(action).holdingPence))
      )
        return yield* blocked(
          "Refund the holding deposit before changing lead tenant or reducing rent below the cap.",
        )
      const before = yield* applicationMembers(row.id)
      yield* invalidateChanged(row.id, before, action.members)
      yield* db
        .delete(applicationApplicants)
        .where(eq(applicationApplicants.applicationId, row.id))
        .pipe(Effect.orDie)
      yield* db
        .insert(applicationApplicants)
        .values(action.members.map((p) => ({ ...p, applicationId: row.id })))
        .pipe(Effect.orDie)
      const after = yield* currentTerms(action)
      yield* db
        .update(tenancyApplications)
        .set({ ...after, leadTenantId: lead.partyId, depositPence: action.depositPence })
        .where(eq(tenancyApplications.id, row.id))
        .pipe(Effect.orDie)
      topic = "lettings.application.updated"
      detail = stringValue({
        before: terms,
        after,
        previous: before.map((m) => m.partyId),
        current: action.members.map((m) => m.partyId),
      })
      break
    }
    case "startReferencing":
    case "recordReference":
    case "rightToRent": {
      const result = yield* recordCheck(
        actor,
        row.branchId,
        terms,
        yield* applicationMembers(row.id),
        action,
        false,
      )
      topic =
        action["_tag"] === "rightToRent"
          ? "verification.completed"
          : action["_tag"] === "recordReference"
            ? "referencing.completed"
            : "referencing.started"
      detail = stringValue({ partyId: action.partyId, result: result.result })
      break
    }
    case "closeApplication": {
      yield* decideHolding(actor, row, action)
      status =
        action.cause === "applicant_withdrew" || action.cause === "landlord_term_change"
          ? "withdrawn"
          : "declined"
      yield* db
        .update(tenancyApplications)
        .set({ reason: action.reason })
        .where(eq(tenancyApplications.id, row.id))
        .pipe(Effect.orDie)
      yield* changeListing(
        actor,
        source,
        row.roomId,
        action.reopenListing ? "available" : "withdrawn",
      )
      topic = "lettings.application." + status
      detail = stringValue(action)
      break
    }
    default: {
      if (!settle) yield* ensureAvailable(source, terms, row.id)
      topic = "holding_deposit." + (yield* manageHolding(actor, row, action))
      detail = stringValue(action)
    }
  }
  yield* db
    .update(tenancyApplications)
    .set({ status, version })
    .where(eq(tenancyApplications.id, row.id))
    .pipe(Effect.orDie)
  return yield* record(actor, row.branchId, target, topic, detail)
})

const editTenancy = Effect.fn("Lettings.editTenancy")(function* (
  actor: StaffActor,
  action: TenancyAction,
  requestId: string,
) {
  const db = yield* Database
  const [t] = yield* db
    .select()
    .from(tenancies)
    .where(and(eq(tenancies.organisationId, actor.organisationId), eq(tenancies.id, action.id)))
    .for("update")
    .pipe(Effect.orDie)
  if (!t || t.archivedAt) return yield* new NotFound({ entity: "tenancy", id: action.id })
  yield* requireBranchAccess(actor, t.branchId)
  yield* versionCheck(t.version, action.version)
  const snapshot = yield* getTenancy(actor, t.id)
  const target = link("tenancy", t.id)
  if (t.status !== "open" && t.status !== "active")
    return yield* blocked("This tenancy is not open or active.")
  switch (action["_tag"]) {
    case "startReferencing":
    case "recordReference":
    case "rightToRent": {
      const active = t.status === "active"
      if (active && action["_tag"] !== "rightToRent")
        return yield* blocked("Referencing is closed.")
      const result = yield* recordCheck(
        actor,
        t.branchId,
        snapshot,
        snapshot.parties,
        action,
        active,
      )
      if (active) yield* followUp(t, action.partyId, result.followUpOn, result.result === "failed")
      yield* db
        .update(tenancies)
        .set({ version: t.version + 1 })
        .where(eq(tenancies.id, t.id))
        .pipe(Effect.orDie)
      return yield* record(
        actor,
        t.branchId,
        target,
        action["_tag"] === "rightToRent"
          ? "verification.completed"
          : action["_tag"] === "recordReference"
            ? "referencing.completed"
            : "referencing.started",
        stringValue({ partyId: action.partyId, result: result.result }),
      )
    }
    case "inviteSignatures":
    case "voidInvitation":
    case "activate":
    case "cancel":
    case "updateTenancy": {
      if (t.status !== "open") return yield* conflict("Only an open tenancy can be changed.")
      if (t.applicationId && action["_tag"] === "activate") {
        yield* db
          .select({ id: tenancyApplications.id })
          .from(tenancyApplications)
          .where(eq(tenancyApplications.id, t.applicationId))
          .for("update")
          .pipe(Effect.orDie)
      }
      const source = yield* market(
        actor,
        t.listingId,
        true,
        action["_tag"] === "cancel" || action["_tag"] === "voidInvitation",
      )
      if (action["_tag"] === "inviteSignatures" || action["_tag"] === "voidInvitation") {
        if (action["_tag"] === "inviteSignatures") {
          yield* checkTerms(source, snapshot, t.depositPence)
          yield* ensureAvailable(source, snapshot, t.applicationId, t.id)
          const { issues } = yield* activationReadiness(actor, snapshot)
          if (issues.length)
            return yield* blocked("Complete these checks before sending the agreement.", issues)
        }
        return yield* invite(actor, snapshot, source, action, requestId)
      }
      if (action["_tag"] === "cancel") return yield* cancel(actor, snapshot, source, action)
      if (action["_tag"] === "activate") return yield* activate(actor, snapshot, source, action)
      return yield* saveOpen(actor, source, action, action, t.applicationId, t.id)
    }
    default:
      if (t.status !== "active") return yield* blocked("Activate the tenancy first.")
      return yield* postMoveIn(actor, snapshot, action, requestId)
  }
})
const execute = Effect.fn("Lettings.execute")(function* (
  actor: StaffActor,
  action: LettingAction,
  key: string,
) {
  switch (action["_tag"]) {
    case "createOffer":
      return yield* offerCreate(actor, yield* market(actor, action.listingId, true), action, null)
    case "relayOffer":
    case "counterOffer":
    case "acceptOffer":
    case "closeOffer":
      return yield* decideOffer(actor, action)
    case "createApplication":
      return yield* createApplication(
        actor,
        yield* market(actor, action.listingId, true),
        yield* currentTerms(action),
        action.depositPence,
        action.members,
        null,
      )
    case "createTenancy":
      return yield* saveOpen(
        actor,
        yield* market(actor, action.listingId, true),
        action,
        action,
        null,
        null,
      )
    case "inviteSignatures":
    case "voidInvitation":
    case "activate":
    case "cancel":
    case "updateTenancy":
    case "recordFunds":
    case "protectDeposit":
    case "servePI":
    case "checkIn":
      return yield* editTenancy(actor, action, key)
    case "startReferencing":
    case "recordReference":
    case "rightToRent":
      return action.kind === "application"
        ? yield* editApplication(actor, action)
        : yield* editTenancy(actor, action, key)
    default:
      return yield* editApplication(actor, action)
  }
})

const roles = (action: LettingAction): readonly StaffActor["role"][] => {
  switch (action["_tag"]) {
    case "inviteSignatures":
    case "voidInvitation":
    case "activate":
    case "cancel":
    case "serveRetentionNotice":
    case "createTenancy":
    case "updateTenancy":
      return ["admin", "manager"]
    case "recordFunds":
    case "protectDeposit":
    case "servePI":
    case "refundHolding":
    case "recordHoldingDeposit":
      return ["admin", "manager", "accounts"]
    case "closeApplication":
      return action.retain ? ["admin", "manager"] : ["admin", "manager", "negotiator"]
    default:
      return ["admin", "manager", "negotiator"]
  }
}

export const lettingsAct = Effect.fn("Lettings.act")(function* (
  actor: StaffActor,
  input: LettingRequest,
) {
  yield* requireLettingsAccess(actor)
  if (!Schema.is(LettingRequest)(input)) return yield* invalid("Check the request fields.")
  const { requestId, action } = input
  yield* requireRole(actor, roles(action))
  const tx = yield* Transaction
  const db = yield* Database
  const { organisationId, userId: actorId } = actor
  const digest = createHash("sha256")
    .update(JSON.stringify(Schema.encodeSync(LettingRequest)(input)))
    .digest("hex")
  return yield* tx.run(
    Effect.gen(function* () {
      const q = db.$client
      yield* q`SELECT pg_advisory_xact_lock(hashtextextended(${organisationId + ":" + requestId},0))`.pipe(
        Effect.orDie,
      )
      const prior = yield* db.query.lettingRequests
        .findFirst({ where: { organisationId, requestId } })
        .pipe(Effect.orDie)
      if (prior) {
        yield* requireBranchAccess(actor, prior.branchId)
        if (prior.digest !== digest || prior.actorId !== actorId)
          return yield* conflict("This request key was used for another change.")
        return yield* Schema.decodeUnknownEffect(Link)({
          kind: prior.entityType,
          id: prior.entityId,
        }).pipe(Effect.orDie)
      }
      const result = yield* execute(actor, action, requestId).pipe(
        Effect.catchTag("AccountingError", (e) => Effect.fail(blocked(e.message))),
        Effect.catchTag("ViewingError", (e) => Effect.fail(blocked(e.message, e.details))),
      )
      const row = yield* (
        result.kind === "offer"
          ? db.query.lettingsOffers.findFirst({
              where: { organisationId, id: result.id },
              columns: { branchId: true },
            })
          : result.kind === "application"
            ? db.query.tenancyApplications.findFirst({
                where: { organisationId, id: result.id },
                columns: { branchId: true },
              })
            : db.query.tenancies.findFirst({
                where: { organisationId, id: result.id },
                columns: { branchId: true },
              })
      ).pipe(Effect.orDie)
      if (!row) return yield* conflict("Could not save the result.")
      yield* db
        .insert(lettingRequests)
        .values({
          organisationId,
          requestId,
          actorId,
          digest,
          branchId: row.branchId,
          entityType: result.kind,
          entityId: result.id,
        })
        .pipe(Effect.orDie)
      return result
    }),
  )
})
