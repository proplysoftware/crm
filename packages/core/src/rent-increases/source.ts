import { Effect, Schema } from "effect"
import type { StaffActor } from "@proply/contracts/appraisal"
import {
  RentReviewSetup,
  RentReviewSource,
  TenancyId,
  type ReviewPreview,
} from "@proply/contracts/rent-increases"
import {
  and,
  Database,
  eq,
  inArray,
  instructions,
  isNull,
  notInArray,
  parties,
  properties,
  rentIncreaseCases as cases,
  rentIncreaseSettings as settings,
  type tenancies,
  tenancyParties,
} from "@proply/db"
import { Audit, now } from "../platform"
import { addLondonDays, londonDate } from "../appraisal/domain/dates"
import { REVIEW } from "./config"
import { anniversary, covered, previewDates } from "./dates"
import { calendarError, duplicate, forbidden, invalid, missing, problem } from "./errors"
import { encode, isManager, lockTenancy, once, staffAccess, staffScope, stored } from "./store"
import { methodError } from "./transition"

export const noOtherReview = Effect.fn("RentIncrease.noOtherReview")(function* (tenancyId: string) {
  const db = yield* Database
  const rows = yield* db
    .select({ id: cases.id })
    .from(cases)
    .where(
      and(
        eq(cases.tenancyId, tenancyId),
        notInArray(cases.status, [
          "EffectiveAndApplied",
          "LandlordDeclined",
          "WithdrawnByLandlord",
          "Invalidated",
        ]),
      ),
    )
    .limit(1)
    .pipe(Effect.orDie)
  if (rows.length) return yield* duplicate()
})

export const occupiedOn = (
  party: Pick<typeof tenancyParties.$inferSelect, "movedInDate" | "movedOutDate">,
  date: string,
) =>
  (!party.movedInDate || party.movedInDate <= date) &&
  (!party.movedOutDate || party.movedOutDate >= date)

export const sourceFor = Effect.fn("RentIncrease.sourceFor")(function* (
  t: typeof tenancies.$inferSelect,
  { setup, occupiedAt }: { setup?: RentReviewSetup; occupiedAt?: string | undefined } = {},
) {
  const db = yield* Database
  const today = londonDate(yield* now)
  const row = yield* db.query.rentIncreaseSettings
    .findFirst({
      where: { organisationId: t.organisationId, branchId: t.branchId, tenancyId: t.id },
    })
    .pipe(Effect.orDie)
  if (!row && !setup) return yield* invalid("Complete the tenancy's notice settings first.")
  const options = setup ?? (yield* stored(RentReviewSetup, row?.settings))
  if (
    t.jurisdiction !== "england" ||
    !["assured_periodic", "assured_shorthold"].includes(t.tenancyType) ||
    !["active", "ending"].includes(t.status) ||
    t.archivedAt ||
    t.terminatedAt ||
    t.cancelledAt ||
    (t.rentFrequencyCount !== 1 &&
      !(t.rentFrequencyUnit === "weekly" && t.rentFrequencyCount === 4))
  )
    return yield* problem(
      "UNSUPPORTED_TENANCY",
      "Select a current English assured periodic tenancy with a supported period.",
    )
  if (
    t.originalTermStartDate > today ||
    options.periodAnchor < t.originalTermStartDate ||
    options.periodAnchor > today
  )
    return yield* invalid("Check the start of the rent period.")
  if (t.roomId && !options.roomLabel)
    return yield* invalid("Add the room as it appears in the tenancy agreement.")
  if (!options.allowedServiceMethods.length)
    return yield* invalid("Confirm the authorised delivery methods.")
  const last = t.lastRentIncreaseEffectiveDate
  if (
    (last && last > REVIEW.formHistoryStart && !options.firstIncrease) ||
    (options.firstIncrease &&
      (!last ||
        options.firstIncrease > last ||
        options.firstIncrease <= REVIEW.formHistoryStart ||
        options.firstIncrease < t.originalTermStartDate)) ||
    (last && (last > today || last < t.originalTermStartDate))
  )
    return yield* invalid("Check the first and most recent increase dates.")
  if (Object.values(options.charges).reduce((a, b) => a + b, 0n) > t.rentPence)
    return yield* invalid("Included charges exceed the current rent.")
  const [property] = yield* db
    .select()
    .from(properties)
    .where(
      and(
        eq(properties.id, t.propertyId),
        eq(properties.organisationId, t.organisationId),
        eq(properties.branchId, t.branchId),
        isNull(properties.archivedAt),
      ),
    )
    .pipe(Effect.orDie)
  if (!property) return yield* missing()
  const [instruction] = yield* db
    .select()
    .from(instructions)
    .where(
      and(
        eq(instructions.id, t.instructionId),
        eq(instructions.organisationId, t.organisationId),
        eq(instructions.branchId, t.branchId),
        eq(instructions.propertyId, t.propertyId),
        eq(instructions.kind, "lettings"),
      ),
    )
    .pipe(Effect.orDie)
  if (
    !instruction ||
    !instruction.ownershipVerifiedAt ||
    !instruction.signedAt ||
    instruction.revokedAt ||
    instruction.companyLet ||
    !instruction.ownerPartyIds.includes(t.landlordPartyId) ||
    ["revoked", "withdrawn"].includes(instruction.status)
  )
    return yield* problem(
      "MISSING_AUTHORITY",
      "Check the signed lettings instruction and verified owners.",
    )
  const links = yield* db
    .select()
    .from(tenancyParties)
    .where(
      and(
        eq(tenancyParties.tenancyId, t.id),
        inArray(tenancyParties.role, ["lead_tenant", "tenant"]),
      ),
    )
    .pipe(Effect.orDie)
  const tenantIds = links
    .filter((l) => occupiedOn(l, occupiedAt && occupiedAt < today ? occupiedAt : today))
    .map((l) => l.partyId)
    .toSorted()
  const ids = [...tenantIds, ...instruction.ownerPartyIds]
  const contacts = yield* db
    .select()
    .from(parties)
    .where(and(inArray(parties.id, ids), eq(parties.organisationId, t.organisationId)))
    .pipe(Effect.orDie)
  if (!tenantIds.includes(t.leadTenantId) || contacts.length !== ids.length)
    return yield* invalid("Check the active tenants and owners.")
  const recipient = (id: string) => {
    const c = contacts.find((p) => p.id === id)
    return {
      id,
      name: c?.displayName,
      email: c?.email,
      serviceByEmailConsent: options.emailConsents.includes(id),
      doNotEmail: options.doNotEmail.includes(id),
    }
  }
  const fee = t.managementFeeValue ?? 0n
  const input = {
    ...options,
    organisationId: t.organisationId,
    branchId: t.branchId,
    tenancyId: t.id,
    version: t.version,
    propertyId: t.propertyId,
    address: {
      ...property,
      line1: t.roomId ? options.roomLabel + ", " + property.line1 : property.line1,
    },
    reference: t.reference,
    tenancyType: t.tenancyType,
    jurisdiction: t.jurisdiction,
    status: t.status === "active" && t.noticeServedDate ? "notice_served" : t.status,
    vacateDate: t.vacateDate,
    serviceLevel: t.serviceLevel,
    instructionId: t.instructionId,
    ownersVerified: true,
    owners: instruction.ownerPartyIds.map(recipient),
    tenants: tenantIds.map(recipient),
    rentPence: t.rentPence,
    depositPence: t.depositPence,
    originalTermStartDate: t.originalTermStartDate,
    lastIncrease: last,
    frequency: t.rentFrequencyCount === 4 ? "four_weekly" : t.rentFrequencyUnit,
    paymentReference: t.tenantBankReference ?? t.reference,
    feeBps: t.managementFeeType === "percentage" ? Number(fee) : 0,
    fixedFeePence: t.managementFeeType === "fixed" ? fee : null,
    vatInclusive: t.vatType === "inc_vat",
  }
  return yield* Schema.decodeUnknownEffect(Schema.toType(RentReviewSource))(input).pipe(
    Effect.mapError(() =>
      invalid("Check tenancy details, contacts, payment terms and service addresses."),
    ),
  )
})

export const configureReview = (actor: StaffActor, input: RentReviewSetup) =>
  once(
    staffScope(actor),
    input.idempotencyKey,
    { configure: input },
    Effect.gen(function* () {
      if (!isManager(actor)) return yield* forbidden()
      const t = yield* lockTenancy(actor.organisationId, actor.branchIds, input.tenancyId)
      yield* noOtherReview(t.id)
      const source = yield* sourceFor(t, { setup: input })
      const db = yield* Database
      const nextReview = addLondonDays(anniversary(source), -REVIEW.triggerDays)
      const values = {
        settings: yield* encode(RentReviewSetup, input),
        nextReview,
        updatedBy: actor.userId,
        updatedAt: yield* now,
        branchId: t.branchId,
      }
      yield* db
        .insert(settings)
        .values({ ...values, tenancyId: t.id, organisationId: t.organisationId })
        .onConflictDoUpdate({ target: [settings.organisationId, settings.tenancyId], set: values })
        .pipe(Effect.orDie)
      const audit = yield* Audit
      yield* audit.record({
        organisationId: t.organisationId,
        actorUserId: actor.userId,
        entityType: "tenancy",
        entityId: t.id,
        action: "tenancy.rent_increase.configured",
        detail: input.authorityReference,
      })
      return { caseId: t.id, version: t.version }
    }),
  ).pipe(Effect.map((r) => ({ tenancyId: TenancyId.make(r.caseId) })))

export const previewReview = Effect.fn("RentIncrease.preview")(function* (
  actor: StaffActor,
  input: ReviewPreview,
) {
  yield* staffAccess(actor)
  const t = yield* lockTenancy(actor.organisationId, actor.branchIds, input.tenancyId)
  const source = yield* sourceFor(t)
  const error = methodError(source, input.method)
  if (error) return yield* error
  const result = previewDates(source, input.method, new Date(input.dispatchedAt))
  if (!covered(result.deemedServiceDate) || !covered(result.earliestValidEffectiveDate))
    return yield* calendarError()
  return result
})
