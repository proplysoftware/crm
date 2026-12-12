import { Effect } from "effect"

import { MaterialInfoPartA, NotFound, type StaffActor } from "@proply/contracts/appraisal"
import {
  and,
  asc,
  Database,
  eq,
  gt,
  inArray,
  instructions,
  isNull,
  listings,
  properties,
  propertyIntelligence,
  propertyChangeLog,
} from "@proply/db"

import { reprice } from "../../viewing/pricing"
import { Audit } from "../../platform/audit"
import { Ids } from "../../platform/ids"
import { encodeStored } from "../../platform/stored"
import { now } from "../../platform/time"
import { Transaction } from "../../platform/transaction"
import { JOBS } from "../config"
import { londonDate } from "../domain"
import { preconditionFailed } from "../domain/failures"
import {
  decodeMaterialInfo,
  emitEvent,
  evaluateGatesFor,
  findListingForInstruction,
  type InstructionRow,
  launchGatesFailed,
  listingOf,
  type ListingRow,
  requireInstructionRow,
  requireNoHold,
  requireOpenInstruction,
  writeListingState,
} from "./instruction-state"

export type MarketTarget = "discreet" | "public" | "suspended" | "withdrawn"

const ALLOWED_FROM: { readonly [T in MarketTarget]: ReadonlySet<string> } = {
  discreet: new Set(["instructed", "available", "suspended"]),
  public: new Set(["instructed", "available", "suspended"]),
  suspended: new Set(["available", "instructed"]),
  withdrawn: new Set(["available", "instructed", "suspended"]),
}

const NEXT_STATUS: { readonly [T in MarketTarget]: string } = {
  discreet: "instructed",
  public: "available",
  suspended: "suspended",
  withdrawn: "withdrawn",
}

const MATERIAL_FIELDS: ReadonlyArray<keyof MaterialInfoPartA> = [
  "priceOrRentPence",
  "priceQualifier",
  "councilTaxBand",
  "tenure",
  "leaseYearsRemaining",
  "groundRentPence",
  "serviceChargePence",
  "depositPence",
  "rentFrequency",
]

const findListingRow = Effect.fn("Listings.findRow")(function* (
  organisationId: string,
  listingId: string,
) {
  const db = yield* Database
  const [row] = yield* db
    .select({
      listing: listings,
      hold: properties.decantHold,
    })
    .from(listings)
    .innerJoin(properties, eq(properties.id, listings.propertyId))
    .where(
      and(
        eq(listings.organisationId, organisationId),
        eq(properties.organisationId, organisationId),
        eq(listings.id, listingId),
      ),
    )
    .for("update")
    .pipe(Effect.orDie)
  if (row === undefined) return yield* new NotFound({ entity: "listing", id: listingId })
  return row
})

const requireListing = Effect.fn("Listings.requireListing")(function* (
  actor: StaffActor,
  listingId: string,
) {
  const { listing, hold } = yield* findListingRow(actor.organisationId, listingId)
  const instruction = yield* requireInstructionRow(actor, listing.instructionId)
  return { listing, instruction, hold }
})

export const listingGet = Effect.fn("Listings.get")(function* (
  actor: StaffActor,
  instructionId: string,
) {
  const instruction = yield* requireInstructionRow(actor, instructionId)
  const listing = yield* findListingForInstruction(actor.organisationId, instruction.id)
  return yield* listingOf(listing)
})

export const listingUpdateMaterialInfo = Effect.fn("Listings.updateMaterialInfo")(function* (
  actor: StaffActor,
  input: {
    readonly listingId: string
    readonly materialInfo: MaterialInfoPartA
    readonly primaryPhotoMediaId?: string | null
  },
) {
  const db = yield* Database
  const ids = yield* Ids
  const audit = yield* Audit
  const transaction = yield* Transaction
  const updated = yield* transaction.run(
    Effect.gen(function* () {
      const { listing, instruction, hold } = yield* requireListing(actor, input.listingId)
      if (hold)
        return yield* preconditionFailed(
          "INVALID_TRANSITION",
          "Marketing is blocked during a decant.",
        )
      yield* requireOpenInstruction(instruction)
      yield* requireNoHold(instruction)
      if (input.primaryPhotoMediaId !== undefined && input.primaryPhotoMediaId !== null) {
        const media = yield* db.query.propertyMedia
          .findFirst({
            where: {
              id: input.primaryPhotoMediaId,
              organisationId: actor.organisationId,
              propertyId: listing.propertyId,
            },
          })
          .pipe(Effect.orDie)
        if (media === undefined) {
          return yield* new NotFound({ entity: "media", id: input.primaryPhotoMediaId })
        }
      }
      if (
        listing.kind === "sale" &&
        listing.pricePence !== input.materialInfo.priceOrRentPence &&
        [
          "under_offer",
          "reserved",
          "exchanged",
          "under_offer_marketing",
          "sold_stc",
          "completed",
        ].includes(listing.status)
      )
        return yield* preconditionFailed(
          "INVALID_TRANSITION",
          "Change the agreed price in sales progression. The accepted marketing price is fixed.",
        )
      const before = yield* decodeMaterialInfo(listing)
      const encoded = yield* encodeStored(MaterialInfoPartA, {
        table: "listings",
        column: "material_info",
        rowId: listing.id,
      })(input.materialInfo).pipe(Effect.orDie)
      const primaryPhotoMediaId =
        input.primaryPhotoMediaId === undefined
          ? listing.primaryPhotoMediaId
          : input.primaryPhotoMediaId
      const [saved] = yield* db
        .update(listings)
        .set({
          materialInfo: encoded,
          pricePence: input.materialInfo.priceOrRentPence,
          primaryPhotoMediaId,
        })
        .where(eq(listings.id, listing.id))
        .returning()
        .pipe(Effect.orDie)
      if (saved === undefined) return yield* new NotFound({ entity: "listing", id: listing.id })
      const changes = [
        ...MATERIAL_FIELDS.filter((field) => before[field] !== input.materialInfo[field]).map(
          (field) => ({
            field: `material_info.${field}`,
            oldValue: before[field] === null ? null : String(before[field]),
            newValue: input.materialInfo[field] === null ? null : String(input.materialInfo[field]),
          }),
        ),
        ...(listing.primaryPhotoMediaId === primaryPhotoMediaId
          ? []
          : [
              {
                field: "primary_photo_media_id",
                oldValue: listing.primaryPhotoMediaId,
                newValue: primaryPhotoMediaId,
              },
            ]),
      ]
      if (changes.length > 0) {
        const rows = yield* Effect.forEach(changes, (change) =>
          Effect.map(ids.make("changeLog"), (id) => ({
            id,
            organisationId: listing.organisationId,
            propertyId: listing.propertyId,
            listingId: listing.id,
            userId: actor.userId,
            ...change,
          })),
        )
        yield* db.insert(propertyChangeLog).values(rows).pipe(Effect.orDie)
      }
      yield* audit.record({
        organisationId: listing.organisationId,
        actorUserId: actor.userId,
        entityType: "listing",
        entityId: listing.id,
        action: "listing.material_info_updated",
      })
      yield* reprice(actor, instruction.branchId, saved, before, input.materialInfo)
      const topic =
        listing.pricePence === saved.pricePence ? "listing.updated" : "listing.price_changed"
      yield* emitEvent(listing.organisationId, instruction.branchId, "listing", listing.id, topic)
      return saved
    }),
  )
  return yield* listingOf(updated)
})

const requireReason = (reason: string | null) =>
  reason === null || reason.trim().length === 0
    ? preconditionFailed("INVALID_TRANSITION", "Give a reason for this change.", ["reason"])
    : Effect.void

const transitionListing = Effect.fn("Listings.transition")(function* (input: {
  readonly listing: ListingRow
  readonly instruction: InstructionRow
  readonly target: MarketTarget
  readonly marketFrom: string | null
  readonly marketTo: string | null
  readonly reason: string | null
  readonly actorUserId: string | null
}) {
  const db = yield* Database
  const audit = yield* Audit
  const { listing, instruction, target } = input
  yield* requireOpenInstruction(instruction)
  const allowed =
    ALLOWED_FROM[target].has(listing.status) &&
    (target === "discreet" ||
      target === "public" ||
      listing.status !== "instructed" ||
      instruction.status === "active")
  if (!allowed) {
    return yield* preconditionFailed(
      "INVALID_TRANSITION",
      "The listing cannot move to that state from its current state.",
      [listing.status, target],
    )
  }
  const at = yield* now
  const today = londonDate(at)
  if (target === "discreet" || target === "public") {
    const result = yield* evaluateGatesFor(instruction, listing, target)
    if (!result.passed) return yield* launchGatesFailed(result)
  } else {
    yield* requireNoHold(instruction)
    yield* requireReason(input.reason)
  }
  const marketFrom = target === "public" ? (input.marketFrom ?? today) : listing.marketFrom
  const marketTo = target === "public" ? input.marketTo : listing.marketTo
  if (target === "public" && marketTo !== null && marketFrom !== null && marketTo <= marketFrom) {
    return yield* preconditionFailed(
      "INVALID_TRANSITION",
      "The end date must be after the start date.",
      ["marketTo"],
    )
  }
  const updated = yield* writeListingState(
    listing,
    { status: NEXT_STATUS[target], onMarket: target === "public", marketFrom, marketTo },
    input.actorUserId,
    instruction.branchId,
  )
  const instructionStatus =
    target === "withdrawn" ? "withdrawn" : target === "suspended" ? instruction.status : "active"
  if (instructionStatus !== instruction.status) {
    yield* db
      .update(instructions)
      .set({ status: instructionStatus })
      .where(eq(instructions.id, instruction.id))
      .pipe(Effect.orDie)
    yield* emitEvent(
      instruction.organisationId,
      instruction.branchId,
      "instruction",
      instruction.id,
      "instruction.updated",
    )
  }
  yield* audit.record({
    organisationId: listing.organisationId,
    actorUserId: input.actorUserId,
    entityType: "listing",
    entityId: listing.id,
    action: `listing.${target}`,
    detail: input.reason,
  })
  return updated
})

export const listingSetMarketState = Effect.fn("Listings.setMarketState")(function* (
  actor: StaffActor,
  input: {
    readonly listingId: string
    readonly target: MarketTarget
    readonly marketFrom: string | null
    readonly marketTo: string | null
    readonly reason: string | null
  },
) {
  const transaction = yield* Transaction
  const updated = yield* transaction.run(
    Effect.gen(function* () {
      const { listing, instruction, hold } = yield* requireListing(actor, input.listingId)
      if (hold && (input.target === "public" || input.target === "discreet"))
        return yield* preconditionFailed(
          "INVALID_TRANSITION",
          "Marketing is blocked during a decant.",
        )
      return yield* transitionListing({
        listing,
        instruction,
        target: input.target,
        marketFrom: input.marketFrom,
        marketTo: input.marketTo,
        reason: input.reason,
        actorUserId: actor.userId,
      })
    }),
  )
  return yield* listingOf(updated)
})

const expiredGate = (gate: { code: string }) =>
  ["EPC_MISSING_OR_EXPIRED", "MEES_BELOW_MINIMUM_BAND_E", "LICENCE_REQUIRED_MISSING"].includes(
    gate.code,
  )
export const runComplianceExpiry = Effect.fn("Listings.runComplianceExpiry")(function* (
  propertyId?: string,
) {
  const db = yield* Database
  const audit = yield* Audit
  const transaction = yield* Transaction
  const marketed = and(
    propertyId ? eq(listings.propertyId, propertyId) : undefined,
    eq(listings.kind, "letting"),
    inArray(listings.status, ["available", "let_marketing"]),
    eq(listings.onMarket, true),
    isNull(listings.archivedAt),
  )
  let suspended = 0
  let cursor = ""
  for (;;) {
    const rows = yield* db
      .select({ id: listings.id })
      .from(listings)
      .where(and(marketed, gt(listings.id, cursor)))
      .orderBy(asc(listings.id))
      .limit(JOBS.batchSize)
      .pipe(Effect.orDie)
    if (!rows.length) break
    for (const row of rows) {
      cursor = row.id
      suspended += yield* transaction.run(
        Effect.gen(function* () {
          const [active] = yield* db
            .select({ listing: listings, instruction: instructions })
            .from(listings)
            .innerJoin(
              instructions,
              and(
                eq(instructions.id, listings.instructionId),
                eq(instructions.organisationId, listings.organisationId),
                eq(instructions.propertyId, listings.propertyId),
              ),
            )
            .innerJoin(
              properties,
              and(
                eq(properties.id, listings.propertyId),
                eq(properties.organisationId, listings.organisationId),
              ),
            )
            .where(and(eq(listings.id, row.id), marketed, isNull(instructions.revokedAt)))
            .for("update")
            .pipe(Effect.orDie)
          if (!active) return 0
          const { listing, instruction } = active
          yield* db
            .select({ id: propertyIntelligence.propertyId })
            .from(propertyIntelligence)
            .where(
              and(
                eq(propertyIntelligence.propertyId, listing.propertyId),
                inArray(propertyIntelligence.capability, ["epc", "epc:manual"]),
              ),
            )
            .for("update")
            .pipe(Effect.orDie)
          const lapsed = (yield* evaluateGatesFor(instruction, listing, "public")).failed.find(
            expiredGate,
          )
          if (!lapsed) return 0
          yield* writeListingState(
            listing,
            {
              status: "suspended",
              onMarket: false,
              marketFrom: listing.marketFrom,
              marketTo: listing.marketTo,
            },
            null,
            instruction.branchId,
          )
          yield* emitEvent(
            listing.organisationId,
            instruction.branchId,
            "listing",
            listing.id,
            "compliance.expired",
          )
          yield* audit.record({
            organisationId: listing.organisationId,
            actorUserId: null,
            entityType: "listing",
            entityId: listing.id,
            action: "compliance.expired",
            detail: lapsed.detail,
          })
          return 1
        }),
      )
    }
    if (rows.length < JOBS.batchSize) break
  }
  return suspended
})
