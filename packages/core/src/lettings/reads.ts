import { Effect, Schema } from "effect"
import { NotFound, type StaffActor } from "@proply/contracts/appraisal"
import type { Listed } from "@proply/contracts/lettings"
import {
  Inspection,
  LettingDetail,
  Summary,
  type LettingFilter,
  type Link,
  type Member,
} from "@proply/contracts/lettings"
import {
  and,
  asc,
  Database,
  desc,
  eq,
  ilike,
  inArray,
  instructions,
  isNull,
  lettingsOffers,
  listings,
  or,
  parties,
  properties,
  sql,
  tenancies,
  tenancyApplications,
} from "@proply/db"
import { decodeLettingsTerms, decodeMaterialInfo } from "../appraisal/services/instruction-state"
import { decodeStored, requireBranchAccess } from "../platform"
import { listPropertyKeys } from "../viewing"
import { LETTINGS } from "./config"
import { getHolding } from "./holding"
import { activationReadiness } from "./lifecycle"
import { moveInRecord, openingBills } from "./move-in"
import { applicationMembers, checksFor, memberFigures, readiness } from "./people"
import { blocked, corporate, currentTerms, link, market, rosterData, today } from "./shared"
import { agreements } from "./signing"
import { depositCaps, getTenancy, requireLettingsAccess } from "./tenancy"

const address = sql<string>`concat_ws(', ',${properties.line1},${properties.line2},${properties.town},${properties.postcode})`
const pattern = (query: string) => "%" + query.trim().replaceAll(/[\\%_]/g, "\\$&") + "%"
export const lettingsListings = Effect.fn("Lettings.listings")(function* (
  actor: StaffActor,
  query: string,
) {
  yield* requireLettingsAccess(actor)
  const db = yield* Database
  const { organisationId, branchIds } = actor
  const day = yield* today
  const rows = yield* db
    .select({
      listing: listings,
      instruction: instructions,
      address,
      bedrooms: properties.bedrooms,
    })
    .from(listings)
    .innerJoin(properties, eq(properties.id, listings.propertyId))
    .innerJoin(instructions, eq(instructions.id, listings.instructionId))
    .where(
      and(
        eq(listings.organisationId, organisationId),
        eq(properties.organisationId, organisationId),
        eq(instructions.organisationId, organisationId),
        eq(instructions.propertyId, properties.id),
        inArray(instructions.branchId, [...branchIds]),
        inArray(properties.branchId, [...branchIds]),
        isNull(properties.archivedAt),
        eq(instructions.status, "active"),
        eq(listings.kind, "letting"),
        eq(instructions.kind, "lettings"),
        eq(listings.onMarket, true),
        inArray(listings.status, ["available", "under_offer", "let_marketing"]),
        sql`(${listings.marketFrom} is null or ${listings.marketFrom} <= ${day}) and (${listings.marketTo} is null or ${listings.marketTo} >= ${day})`,
        ilike(address, pattern(query)),
      ),
    )
    .orderBy(asc(properties.line1), asc(listings.id))
    .limit(LETTINGS.pageSize)
    .pipe(Effect.orDie)
  const result: Listed[] = []
  for (const { listing, instruction, address: label, bedrooms } of rows) {
    const fees = yield* decodeLettingsTerms(instruction)
    const info = yield* decodeMaterialInfo(listing)
    if (
      !fees.proposedServiceLevel ||
      (listing.pricePence !== null && !Number.isSafeInteger(listing.pricePence))
    )
      continue
    result.push({
      id: listing.id,
      branchId: instruction.branchId,
      address: label,
      bedrooms,
      pricePence: listing.pricePence === null ? null : BigInt(listing.pricePence),
      frequency: info.rentFrequency ?? fees.rentFrequency,
      companyLet: instruction.companyLet,
      hmoLicensed: instruction.hmoLicensed,
      serviceLevel: fees.proposedServiceLevel,
    })
  }
  return result
})

export const lettingsList = Effect.fn("Lettings.list")(function* (
  actor: StaffActor,
  filter: LettingFilter,
) {
  yield* requireLettingsAccess(actor)
  const { kind, query, branchId, status, offset } = filter
  if (branchId) yield* requireBranchAccess(actor, branchId)
  const db = yield* Database
  const table =
    kind === "offer" ? lettingsOffers : kind === "application" ? tenancyApplications : tenancies
  const lead =
    kind === "offer"
      ? lettingsOffers.applicantPartyId
      : kind === "application"
        ? tenancyApplications.leadTenantId
        : tenancies.leadTenantId
  const search = pattern(query)
  const rows = yield* db
    .select({
      id: table.id,
      reference: table.reference,
      status: table.status,
      branchId: table.branchId,
      leadName: parties.displayName,
      address,
      rentPence: table.rentPence,
      rentFrequencyCount: table.rentFrequencyCount,
      rentFrequencyUnit: table.rentFrequencyUnit,
      startDate: table.startDate,
      version: table.version,
    })
    .from(table)
    .innerJoin(parties, eq(lead, parties.id))
    .innerJoin(properties, eq(properties.id, table.propertyId))
    .where(
      and(
        eq(table.organisationId, actor.organisationId),
        eq(parties.organisationId, actor.organisationId),
        eq(properties.organisationId, actor.organisationId),
        inArray(table.branchId, branchId ? [branchId] : [...actor.branchIds]),
        inArray(properties.branchId, [...actor.branchIds]),
        kind === "tenancy" ? isNull(tenancies.archivedAt) : undefined,
        status ? eq(table.status, status) : undefined,
        query.trim()
          ? or(
              ilike(parties.displayName, search),
              ilike(table.reference, search),
              ilike(address, search),
            )
          : undefined,
      ),
    )
    .orderBy(desc(table.updatedAt), asc(table.id))
    .offset(offset)
    .limit(LETTINGS.pageSize + 1)
    .pipe(Effect.orDie)
  const page = rows.slice(0, LETTINGS.pageSize).map((row) => ({ ...row, kind }))
  const items = yield* Schema.decodeUnknownEffect(Schema.Array(Schema.toType(Summary)))(page).pipe(
    Effect.mapError(() => blocked("Check the saved letting terms.")),
  )
  return { items, more: rows.length > LETTINGS.pageSize }
})

export const lettingsGet = Effect.fn("Lettings.get")(function* (actor: StaffActor, target: Link) {
  yield* requireLettingsAccess(actor)
  const db = yield* Database
  const { id, kind } = target
  const { organisationId } = actor
  const where = { organisationId, id }
  const offer =
    kind === "offer" ? yield* db.query.lettingsOffers.findFirst({ where }).pipe(Effect.orDie) : null
  const application =
    kind === "application"
      ? yield* db.query.tenancyApplications.findFirst({ where }).pipe(Effect.orDie)
      : null
  const tenancy = kind === "tenancy" ? yield* getTenancy(actor, id) : null
  const row = offer ?? application ?? tenancy
  if (!row) return yield* new NotFound({ entity: kind, id })
  yield* requireBranchAccess(actor, row.branchId)
  const source = yield* market(actor, row.listingId, false, true)
  if (
    source.branchId !== row.branchId ||
    row.propertyId !== source.property.id ||
    source.instruction.id !== row.instructionId
  )
    return yield* blocked("Review the listing, branch and property links.")
  const p = source.property
  const terms = yield* currentTerms(row)
  const roster: readonly Member[] = offer
    ? [{ partyId: offer.applicantPartyId, role: "lead_tenant", dateOfBirth: null }]
    : (tenancy?.parties ?? (yield* applicationMembers(id)))
  const members = memberFigures(yield* rosterData(actor, roster), terms)
  const checks = offer ? [] : yield* checksFor(actor, id)
  const blockers =
    tenancy?.status === "open"
      ? (yield* activationReadiness(actor, tenancy)).issues
      : application && ["pending", "in_progress"].includes(application.status)
        ? readiness(members, checks, terms)
        : []
  const appId = application?.id ?? tenancy?.applicationId
  const holding = appId ? yield* getHolding(appId) : null
  const converted = offer
    ? yield* db.query.tenancyApplications
        .findFirst({
          where: { organisationId, branchId: row.branchId, offerId: id },
          columns: { id: true },
        })
        .pipe(Effect.orDie)
    : null
  const next = converted
    ? link("application", converted.id)
    : application?.convertedTenancyId
      ? link("tenancy", application.convertedTenancyId)
      : null
  const previous = application?.offerId
    ? link("offer", application.offerId)
    : tenancy?.applicationId
      ? link("application", tenancy.applicationId)
      : null
  const history = yield* db.query.auditEvents
    .findMany({
      where: { organisationId, entityType: kind, entityId: id, restricted: false },
      orderBy: { createdAt: "desc" },
      limit: LETTINGS.pageSize,
    })
    .pipe(Effect.orDie)
  const reminders = yield* db.query.lettingReminders
    .findMany({
      where: {
        organisationId,
        branchId: row.branchId,
        subjectId: { in: appId ? [id, appId] : [id] },
        closedAt: { isNull: true },
      },
      orderBy: { dueOn: "asc" },
    })
    .pipe(Effect.orDie)
  const move = tenancy ? yield* moveInRecord(id) : null
  const inspection = move?.inspection
    ? yield* decodeStored(Inspection, { table: "letting_move_ins", rowId: id })(
        move.inspection,
      ).pipe(Effect.orDie)
    : null
  const keys =
    tenancy?.status === "active" && !inspection ? yield* listPropertyKeys(actor, tenancy) : []
  const envelopes = tenancy
    ? (yield* agreements(tenancy)).map(({ envelope: e, document: d }) => ({
        id: e.id,
        title: d.title,
        category: d.category,
        status: e.status,
        sealed: e.status === "completed" && Boolean(e.signedKey && e.auditKey),
      }))
    : []
  const charges = tenancy && move ? yield* openingBills(tenancy, move) : []
  const caps = corporate(terms) ? null : depositCaps(terms)
  const accounts = actor.role === "accounts"
  const result = {
    ...terms,
    id,
    kind,
    reference: row.reference,
    branchId: row.branchId,
    status: row.status,
    version: row.version,
    leadName: members.find((m) => m.role === "lead_tenant")?.name ?? "",
    address: [p.line1, p.line2, p.town, p.postcode].filter(Boolean).join(", "),
    listingId: row.listingId,
    propertyId: row.propertyId,
    instructionId: row.instructionId,
    depositPence: application?.depositPence ?? tenancy?.depositPence ?? 0n,
    serviceLevel: tenancy?.serviceLevel ?? source.serviceLevel,
    holdingCap: caps?.holdingPence ?? null,
    depositCap: caps?.depositPence ?? null,
    today: yield* today,
    reason: offer?.reason ?? application?.reason ?? null,
    offer: offer ?? null,
    members: accounts ? members.map((m) => ({ ...m, dateOfBirth: null })) : members,
    checks: accounts ? checks.map((c) => ({ ...c, annualIncomePence: null })) : checks,
    blockers,
    holding: holding ?? null,
    next,
    previous,
    tenancy:
      accounts && tenancy
        ? {
            ...tenancy,
            parties: tenancy.parties.map((member) => ({ ...member, dateOfBirth: null })),
          }
        : tenancy,
    writtenTermsProof: accounts ? null : (move?.writtenTermsProof ?? null),
    representativeId: move?.representativeId ?? null,
    inspection,
    keys,
    envelopes,
    charges,
    reminders,
    history: history.map((h) => ({
      at: h.createdAt.toISOString(),
      actor: h.actorUserId,
      action: h.action,
    })),
  }
  return yield* Schema.decodeUnknownEffect(Schema.toType(LettingDetail))(result).pipe(
    Effect.mapError(() => blocked("The stored letting record needs review.")),
  )
})
