import { Effect, Schema } from "effect"
import { NotFound, type StaffActor } from "@proply/contracts/appraisal"
import { LettingAction, type Action, type Member, type Terms } from "@proply/contracts/lettings"
import {
  and,
  Database,
  eq,
  lettingsOffers,
  tenancyApplications,
  applicationApplicants,
} from "@proply/db"
import { Ids, References, requireBranchAccess, requirePermission, requireRole } from "../platform"
import { queueMessages } from "../appraisal/services/messages"
import { validateRoster } from "./people"
import {
  blocked,
  changeListing,
  checkTerms,
  conflict,
  currentTerms,
  ensureAvailable,
  interval,
  invalid,
  link,
  market,
  people,
  record,
  stringValue,
  versionCheck,
  type PropertyScope,
} from "./shared"

export const provision = (source: PropertyScope) => ({
  organisationId: source.listing.organisationId,
  branchId: source.branchId,
  listingId: source.listing.id,
  instructionId: source.instruction.id,
  propertyId: source.property.id,
})
export const requireOfferAccess = (actor: StaffActor) =>
  actor.role === "negotiator" && actor.permissions.some((p) => p.includes(":"))
    ? requirePermission(actor, "write:lettings_offers")
    : requireRole(actor, ["admin", "manager", "negotiator"])
export const offerCreate = Effect.fn("Lettings.offerCreate")(function* (
  actor: StaffActor,
  source: PropertyScope,
  input: Action<"createOffer">,
  viewingId: string | null,
) {
  if (viewingId && actor.role === "valuer") yield* requirePermission(actor, "write:lettings_offers")
  else yield* requireOfferAccess(actor)
  const db = yield* Database
  const ids = yield* Ids
  const references = yield* References
  const { applicantPartyId, pets, smokers, conditions } = input
  const terms = yield* Schema.decodeUnknownEffect(Schema.toType(LettingAction))(input).pipe(
    Effect.mapError(() => invalid("Invalid offer terms.")),
  )
  if (terms["_tag"] !== "createOffer") return yield* invalid("Expected an offer.")
  yield* checkTerms(source, input, 0n, true)
  yield* validateRoster(actor, input, [
    { partyId: applicantPartyId, role: "lead_tenant", dateOfBirth: null },
  ])
  if (source.instruction.ownerPartyIds.includes(applicantPartyId))
    return yield* invalid("The owner cannot offer on their own listing.")
  if (viewingId) {
    const prior = yield* db.query.lettingsOffers
      .findFirst({ where: { organisationId: actor.organisationId, viewingId } })
      .pipe(Effect.orDie)
    if (prior) {
      if (
        prior.listingId !== source.listing.id ||
        prior.applicantPartyId !== applicantPartyId ||
        prior.rentPence !== input.rentPence ||
        prior.startDate !== input.startDate ||
        prior.roomId !== input.roomId ||
        prior.termMonths !== input.termMonths ||
        prior.conditions !== conditions ||
        prior.pets !== pets ||
        prior.smokers !== smokers
      )
        return yield* conflict("This viewing already has a different offer.")
      return link("offer", prior.id)
    }
  }
  const id = yield* ids.make("lettingsOffer")
  const [created] = yield* db
    .insert(lettingsOffers)
    .values({
      ...provision(source),
      id,
      viewingId,
      applicantPartyId,
      pets,
      smokers,
      conditions,
      tenancyType: input.tenancyType,
      isHmo: input.isHmo,
      roomId: input.roomId,
      startDate: input.startDate,
      termMonths: input.termMonths,
      rentPence: input.rentPence,
      rentFrequencyCount: input.rentFrequencyCount,
      rentFrequencyUnit: input.rentFrequencyUnit,
      reference: yield* references.next(actor.organisationId, "LOF"),
    })
    .onConflictDoNothing()
    .returning()
    .pipe(Effect.orDie)
  if (!created) return yield* conflict("This viewing already has an offer.")
  return yield* record(
    actor,
    source.branchId,
    link("offer", id),
    "lettings.offer.created",
    stringValue(input),
  )
})

export interface ViewedLetting {
  readonly organisationId: string
  readonly branchId: string
  readonly propertyId: string
  readonly listingId: string
  readonly applicantPartyId: string
  readonly viewingId: string
  readonly listingKind: "letting"
  readonly rentAmountPence: bigint
  readonly desiredMoveInDate: string
  readonly termMonths: number | null
  readonly roomId: string | null
  readonly conditions: string | null
  readonly pets: boolean
  readonly smokers: boolean
}
export const createLettingsOfferFromViewing = Effect.fn("Lettings.fromViewing")(function* (
  actor: StaffActor,
  input: ViewedLetting,
) {
  const source = yield* market(actor, input.listingId, true)
  if (
    input.organisationId !== actor.organisationId ||
    input.branchId !== source.branchId ||
    input.propertyId !== source.property.id ||
    input.listingKind !== "letting" ||
    !input.viewingId
  )
    return yield* invalid("The viewing does not belong to this listing.")
  const { id } = yield* offerCreate(
    actor,
    source,
    {
      _tag: "createOffer",
      listingId: input.listingId,
      applicantPartyId: input.applicantPartyId,
      rentPence: input.rentAmountPence,
      ...interval(source.frequency),
      tenancyType: source.instruction.companyLet ? "company_let" : "assured_periodic",
      isHmo: source.instruction.hmoLicensed,
      roomId: input.roomId,
      startDate: input.desiredMoveInDate,
      termMonths: input.termMonths,
      pets: input.pets,
      smokers: input.smokers,
      conditions: input.conditions,
    },
    input.viewingId,
  )
  return { offerId: id }
})

export const createApplication = Effect.fn("Lettings.createApplication")(function* (
  actor: StaffActor,
  source: PropertyScope,
  terms: Terms,
  depositPence: bigint,
  members: readonly Member[],
  offerId: string | null,
) {
  const db = yield* Database
  const id = yield* (yield* Ids).make("application")
  yield* checkTerms(source, terms, depositPence, true)
  yield* ensureAvailable(source, terms)
  const lead = yield* validateRoster(actor, terms, members)
  if (members.some((m) => source.instruction.ownerPartyIds.includes(m.partyId)))
    return yield* invalid("An owner cannot join the applicant roster.")
  const reference = yield* (yield* References).next(actor.organisationId, "APP")
  yield* db
    .insert(tenancyApplications)
    .values({
      ...provision(source),
      ...terms,
      id,
      leadTenantId: lead.partyId,
      depositPence,
      offerId,
      reference,
    })
    .pipe(Effect.orDie)
  yield* db
    .insert(applicationApplicants)
    .values(members.map((m) => ({ ...m, applicationId: id })))
    .pipe(Effect.orDie)
  yield* changeListing(actor, source, terms.roomId, "under_offer")
  return yield* record(
    actor,
    source.branchId,
    link("application", id),
    "lettings.application.created",
    offerId,
  )
})

export const decideOffer = Effect.fn("Lettings.decideOffer")(function* (
  actor: StaffActor,
  action: Action<"relayOffer" | "counterOffer" | "closeOffer" | "acceptOffer">,
) {
  const db = yield* Database
  yield* requireOfferAccess(actor)
  const [row] = yield* db
    .select()
    .from(lettingsOffers)
    .where(
      and(
        eq(lettingsOffers.organisationId, actor.organisationId),
        eq(lettingsOffers.id, action.id),
      ),
    )
    .for("update")
    .pipe(Effect.orDie)
  if (!row) return yield* new NotFound({ entity: "offer", id: action.id })
  yield* requireBranchAccess(actor, row.branchId)
  yield* versionCheck(row.version, action.version)
  if (!["pending", "relayed_to_owner", "countered"].includes(row.status))
    return yield* conflict("This offer is closed.")
  const source = yield* market(actor, row.listingId, true, action["_tag"] === "closeOffer")
  const target = link("offer", row.id)
  const before = yield* currentTerms(row)
  let next = target
  let status: string
  let reason: string | null = null
  let patch: Partial<typeof lettingsOffers.$inferInsert> = {}
  const ownerIds = source.instruction.ownerPartyIds
  const recipients = yield* people(
    actor,
    action["_tag"] === "relayOffer" ? ownerIds : [row.applicantPartyId],
  )
  const message = (subject: string, body: string) =>
    queueMessages(recipients, ["email"], {
      organisationId: actor.organisationId,
      template: "lettings",
      subject,
      body,
      relatedEntity: "offer",
      relatedId: row.id,
    })
  switch (action["_tag"]) {
    case "relayOffer": {
      if (row.status === "relayed_to_owner" || !ownerIds.length)
        return yield* blocked("An unrelayed offer and an active owner are required.")
      const sent = yield* message(
        "Lettings offer " + row.reference,
        `${source.property.line1}\n£${row.rentPence / 100n}.${String(row.rentPence % 100n).padStart(2, "0")} per ${row.rentFrequencyCount} ${row.rentFrequencyUnit} interval\nMove-in ${row.startDate}\nPets ${row.pets ? "Yes" : "No"}\nSmoking ${row.smokers ? "Yes" : "No"}\n${row.conditions ?? ""}`,
      )
      if (sent !== ownerIds.length && !action.deliveryProof)
        return yield* blocked(
          "Email delivery is unavailable for some owners. Record manual delivery evidence.",
        )
      status = "relayed_to_owner"
      break
    }
    case "counterOffer": {
      if (row.status !== "relayed_to_owner" || action.roomId !== row.roomId)
        return yield* blocked(
          "Relay this offer before recording a counter for the same property or room.",
        )
      yield* checkTerms(source, action, 0n, true)
      patch = {
        ...(yield* currentTerms(action)),
        conditions: action.conditions,
        pets: action.pets,
        smokers: action.smokers,
      }
      status = "countered"
      yield* message(
        "Counter-offer " + row.reference,
        "The landlord has proposed new terms. Please contact your agent to review the counter-offer.",
      )
      break
    }
    case "closeOffer":
      status = action.decision === "withdraw" ? "withdrawn" : "rejected"
      reason = action.reason
      yield* message(
        "Offer " + row.reference,
        "The offer has been " + status + ". Please contact your agent with any questions.",
      )
      break
    case "acceptOffer":
      status = "accepted"
      next = yield* createApplication(
        actor,
        source,
        before,
        action.depositPence,
        [{ partyId: row.applicantPartyId, role: "lead_tenant", dateOfBirth: null }],
        row.id,
      )
      break
  }
  yield* db
    .update(lettingsOffers)
    .set({ ...patch, reason, status, version: row.version + 1 })
    .where(eq(lettingsOffers.id, row.id))
    .pipe(Effect.orDie)
  yield* record(
    actor,
    row.branchId,
    target,
    "lettings.offer." + status,
    stringValue({ previous: row.status, previousTerms: before, action }),
  )
  return next
})
