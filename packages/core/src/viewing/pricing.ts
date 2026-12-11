import { Effect } from "effect"
import type { MaterialInfoPartA, StaffActor } from "@proply/contracts/appraisal"
import { Qualification } from "@proply/contracts/viewing"
import {
  and,
  asc,
  Database,
  eq,
  gt,
  inArray,
  parties,
  propertyMatches,
  requirements,
  type listings,
} from "@proply/db"
import { effectivelyOnMarket, londonDate } from "../appraisal/domain"
import { Ids, Tasks, decodeStored, now } from "../platform"
import { VIEWING_CONFIG as C } from "./viewing.config"

export const reprice = Effect.fn("Viewing.reprice")(function* (
  actor: StaffActor,
  branchId: string,
  listing: typeof listings.$inferSelect,
  previous: MaterialInfoPartA,
  next: MaterialInfoPartA,
) {
  const db = yield* Database,
    ids = yield* Ids,
    tasks = yield* Tasks,
    at = yield* now
  const { organisationId, id: listingId } = listing
  const sale = listing.kind === "sale",
    old = previous.priceOrRentPence,
    price = next.priceOrRentPence
  const intervalChanged = !sale && previous.rentFrequency !== next.rentFrequency
  if (old === price && !intervalChanged) return
  if (
    !effectivelyOnMarket({ ...listing, today: londonDate(at) }) ||
    !["available", "under_offer_marketing", "let_marketing"].includes(listing.status)
  )
    return
  yield* tasks.create({
    organisationId,
    branchId,
    kind: "marketing_review",
    title: "Check the updated listing price on property portals",
    detail: listingId,
    dueAt: at,
    urgent: false,
    assigneeUserId: actor.userId,
    valuationId: null,
    instructionId: listing.instructionId,
    legKind: sale ? "sales" : "lettings",
    dedupeKey: "listing-price:" + listingId + ":" + listing.updatedAt.toISOString(),
  })
  let cursor = ""
  for (;;) {
    const rows = yield* db
      .select({ r: requirements, match: propertyMatches })
      .from(requirements)
      .innerJoin(
        parties,
        and(
          eq(parties.id, requirements.applicantPartyId),
          eq(parties.organisationId, organisationId),
        ),
      )
      .leftJoin(
        propertyMatches,
        and(
          eq(propertyMatches.requirementId, requirements.id),
          eq(propertyMatches.listingId, listingId),
          eq(propertyMatches.organisationId, organisationId),
        ),
      )
      .where(
        and(
          eq(requirements.organisationId, organisationId),
          eq(requirements.branchId, branchId),
          eq(requirements.active, true),
          eq(requirements.kind, sale ? "buying" : "renting"),
          gt(requirements.id, cursor),
        ),
      )
      .orderBy(asc(requirements.id))
      .limit(C.batch)
      .pipe(Effect.orDie)
    const remove: string[] = [],
      restore: string[] = [],
      add: (typeof propertyMatches.$inferInsert)[] = []
    for (const { r, match } of rows) {
      cursor = r.id
      if (match && match.status !== "suggested" && match.status !== "out_of_budget") continue
      const profile = yield* decodeStored(Qualification, { table: "requirements", rowId: r.id })(
        r.qualification,
      ).pipe(Effect.orDie)
      const limit =
        profile.kind === "buying"
          ? profile.maxPricePence
          : profile.rentFrequency === next.rentFrequency
            ? profile.maxRentPence
            : undefined
      if (price === null || limit === undefined || limit < price) {
        if (match?.status === "suggested") remove.push(match.id)
      } else if (match?.status === "out_of_budget") restore.push(match.id)
      else if (!match && (old === null || old > limit || intervalChanged)) {
        add.push({
          id: yield* ids.make("propertyMatch"),
          organisationId,
          listingId,
          requirementId: r.id,
          status: "suggested",
        })
      }
    }
    if (remove.length)
      yield* db
        .update(propertyMatches)
        .set({ status: "out_of_budget" })
        .where(inArray(propertyMatches.id, remove))
        .pipe(Effect.orDie)
    if (restore.length)
      yield* db
        .update(propertyMatches)
        .set({ status: "suggested" })
        .where(inArray(propertyMatches.id, restore))
        .pipe(Effect.orDie)
    if (add.length)
      yield* db.insert(propertyMatches).values(add).onConflictDoNothing().pipe(Effect.orDie)
    if (rows.length < C.batch) break
  }
})
