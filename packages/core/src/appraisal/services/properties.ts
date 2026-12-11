import { Effect, Option, Schema } from "effect"

import {
  type Coordinates,
  type EpcFacts,
  LastSale,
  MeesExemption,
  type PlanningFacts,
  type StaffActor,
} from "@proply/contracts/appraisal"
import {
  and,
  asc,
  Database,
  desc,
  eq,
  ilike,
  inArray,
  marketTransactions,
  or,
  parties,
  properties,
  propertyIntelligence,
  sql,
} from "@proply/db"

import { MarketData } from "../../integrations"
import { Audit } from "../../platform/audit"
import { Outbox } from "../../platform/outbox"
import { requireBranchAccess } from "../../platform/policy"
import { encodeStored } from "../../platform/stored"
import { now } from "../../platform/time"
import { Transaction } from "../../platform/transaction"
import { CONTACT_MATCHING, LISTS, MARKET_DATA } from "../config"
import { addMs, londonDate } from "../domain"
import { preconditionFailed } from "../domain/failures"
import {
  INTELLIGENCE_VALUE_SCHEMAS,
  type IntelligenceKey,
  intelligenceOf,
  loadPropertyRow,
  partySummaryOf,
  pickIntelligenceRows,
  type PropertyRow,
  propertySummaryOf,
} from "./read-models"

export const normaliseEmail = (raw: string | null): string | null => {
  const trimmed = raw?.trim().toLowerCase() ?? ""
  return trimmed.length === 0 ? null : trimmed
}

export const phoneKey = (raw: string | null): string | null => {
  const trimmed = raw?.trim() ?? ""
  const digits = trimmed.replace(/\D/g, "")
  if (digits.length === 0) return null
  const country = CONTACT_MATCHING.defaultCountryCode
  const key = trimmed.startsWith("+")
    ? digits
    : digits.startsWith("00")
      ? digits.slice(2)
      : digits.startsWith("0")
        ? `${country}${digits.slice(1)}`
        : digits.length <= CONTACT_MATCHING.nationalNumberMaxDigits
          ? `${country}${digits}`
          : digits
  return key.length >= CONTACT_MATCHING.e164MinDigits &&
    key.length <= CONTACT_MATCHING.e164MaxDigits
    ? key
    : null
}

export const normalisePhone = (raw: string | null): string | null => {
  const key = phoneKey(raw)
  if (key !== null) return `+${key}`
  const trimmed = raw?.trim() ?? ""
  return trimmed.length === 0 ? null : trimmed
}

export const postcodeKey = (postcode: string): string => postcode.replace(/\s+/g, "").toUpperCase()

export const formatPostcode = (postcode: string): string => {
  const compact = postcodeKey(postcode)
  const inwardLength = 3
  return compact.length > inwardLength
    ? `${compact.slice(0, -inwardLength)} ${compact.slice(-inwardLength)}`
    : compact
}

export const addressLineKey = (line: string): string =>
  line
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, " ")
    .trim()

const phoneKeySql = (column: typeof parties.phone) => {
  const digits = sql`regexp_replace(${column}, '\\D', '', 'g')`
  const country = CONTACT_MATCHING.defaultCountryCode
  return sql`(CASE
    WHEN btrim(${column}) LIKE '+%' THEN ${digits}
    WHEN ${digits} LIKE '00%' THEN substr(${digits}, 3)
    WHEN ${digits} LIKE '0%' THEN ${country} || substr(${digits}, 2)
    WHEN length(${digits}) <= ${CONTACT_MATCHING.nationalNumberMaxDigits} THEN ${country} || ${digits}
    ELSE ${digits}
  END)`
}

const postcodeKeySql = (column: typeof properties.postcode) =>
  sql`upper(replace(${column}, ' ', ''))`

const addressLineKeySql = (column: typeof properties.line1) =>
  sql`btrim(regexp_replace(upper(${column}), '[^A-Z0-9]+', ' ', 'g'))`

const escapeLike = (value: string): string => value.replace(/[\\%_]/g, (match) => `\\${match}`)

const searchLimit = (limit: number | undefined): number =>
  Math.min(Math.max(1, limit ?? LISTS.searchDefaultLimit), LISTS.searchMaxLimit)

export const findDuplicateParty = Effect.fn("Properties.findDuplicateParty")(function* (
  organisationId: string,
  contact: { readonly email: string | null; readonly phone: string | null },
) {
  const db = yield* Database
  const email = normaliseEmail(contact.email)
  const key = phoneKey(contact.phone)
  const matches = [
    ...(email === null ? [] : [sql`lower(btrim(${parties.email})) = ${email}`]),
    ...(key === null ? [] : [sql`${phoneKeySql(parties.phone)} = ${key}`]),
  ]
  if (matches.length === 0) return undefined
  const [row] = yield* db
    .select()
    .from(parties)
    .where(and(eq(parties.organisationId, organisationId), or(...matches)))
    .orderBy(asc(parties.createdAt))
    .limit(1)
    .pipe(Effect.orDie)
  return row
})

export const findDuplicateProperty = Effect.fn("Properties.findDuplicateProperty")(function* (
  organisationId: string,
  address: { readonly line1: string; readonly postcode: string; readonly uprn: string | null },
) {
  const db = yield* Database
  const sameAddress = and(
    sql`${postcodeKeySql(properties.postcode)} = ${postcodeKey(address.postcode)}`,
    sql`${addressLineKeySql(properties.line1)} = ${addressLineKey(address.line1)}`,
  )
  const uprn = address.uprn?.trim() ?? ""
  const [row] = yield* db
    .select()
    .from(properties)
    .where(
      and(
        eq(properties.organisationId, organisationId),
        uprn.length === 0 ? sameAddress : or(sameAddress, eq(properties.uprn, uprn)),
      ),
    )
    .orderBy(asc(properties.createdAt))
    .limit(1)
    .pipe(Effect.orDie)
  return row
})

export const propertySearch = Effect.fn("Properties.search")(function* (
  actor: StaffActor,
  query: string,
  limit?: number,
) {
  const text = query.trim()
  if (text.length < LISTS.minSearchLength || actor.branchIds.length === 0) return []
  const db = yield* Database
  const pattern = `%${escapeLike(text)}%`
  const compact = `%${escapeLike(postcodeKey(text))}%`
  const rows = yield* db
    .select()
    .from(properties)
    .where(
      and(
        eq(properties.organisationId, actor.organisationId),
        inArray(properties.branchId, [...actor.branchIds]),
        or(
          ilike(properties.line1, pattern),
          ilike(properties.line2, pattern),
          ilike(properties.town, pattern),
          sql`${postcodeKeySql(properties.postcode)} LIKE ${compact}`,
          eq(properties.uprn, text),
        ),
      ),
    )
    .orderBy(asc(properties.postcode), asc(properties.line1))
    .limit(searchLimit(limit))
    .pipe(Effect.orDie)
  return yield* Effect.forEach(rows, propertySummaryOf)
})

export const partySearch = Effect.fn("Properties.partySearch")(function* (
  actor: StaffActor,
  query: string,
  limit?: number,
) {
  const text = query.trim()
  if (text.length < LISTS.minSearchLength) return []
  const db = yield* Database
  const pattern = `%${escapeLike(text)}%`
  const digits = text.replace(/\D/g, "")
  const key = phoneKey(text)
  const phoneMatches =
    digits.length < CONTACT_MATCHING.e164MinDigits
      ? []
      : [sql`${phoneKeySql(parties.phone)} LIKE ${`%${key ?? digits}%`}`]
  const rows = yield* db
    .select()
    .from(parties)
    .where(
      and(
        eq(parties.organisationId, actor.organisationId),
        or(ilike(parties.displayName, pattern), ilike(parties.email, pattern), ...phoneMatches),
      ),
    )
    .orderBy(asc(parties.displayName))
    .limit(searchLimit(limit))
    .pipe(Effect.orDie)
  return yield* Effect.forEach(rows, partySummaryOf)
})

const manualKey = (key: IntelligenceKey): string => `${key}:manual`

interface IntelligenceWrite {
  readonly capability: string
  readonly value: unknown
  readonly provider: string
  readonly attribution: string | null
  readonly expiresAt: Date | null
  readonly manual: boolean
}

const encodeIntelligenceValue = <K extends IntelligenceKey>(
  propertyId: string,
  key: K,
  value: Schema.Schema.Type<(typeof INTELLIGENCE_VALUE_SCHEMAS)[K]> | null,
) =>
  encodeStored(Schema.NullOr(INTELLIGENCE_VALUE_SCHEMAS[key]), {
    table: "property_intelligence",
    column: "value",
    rowId: `${propertyId}:${key}`,
  })(value).pipe(Effect.orDie)

const writeIntelligence = Effect.fn("Properties.writeIntelligence")(function* (
  propertyId: string,
  fetchedAt: Date,
  writes: ReadonlyArray<IntelligenceWrite>,
) {
  if (writes.length === 0) return
  const db = yield* Database
  yield* Effect.forEach(writes, (write) => {
    const values = {
      value: write.value,
      provider: write.provider,
      fetchedAt,
      expiresAt: write.expiresAt,
      attribution: write.attribution,
      manual: write.manual,
    }
    return db
      .insert(propertyIntelligence)
      .values({ propertyId, capability: write.capability, ...values })
      .onConflictDoUpdate({
        target: [propertyIntelligence.propertyId, propertyIntelligence.capability],
        set: values,
      })
      .pipe(Effect.orDie)
  })
})

const loadIntelligenceRows = Effect.fn("Properties.loadIntelligenceRows")(function* (
  propertyId: string,
) {
  const db = yield* Database
  return yield* db.query.propertyIntelligence.findMany({ where: { propertyId } }).pipe(Effect.orDie)
})

const ownLastSale = Effect.fn("Properties.ownLastSale")(function* (
  organisationId: string,
  property: PropertyRow,
) {
  const db = yield* Database
  const [row] = yield* db
    .select()
    .from(marketTransactions)
    .where(
      and(
        or(
          sql`${marketTransactions.organisationId} IS NULL`,
          eq(marketTransactions.organisationId, organisationId),
        ),
        eq(marketTransactions.kind, "sold"),
        sql`upper(replace(${marketTransactions.postcode}, ' ', '')) = ${postcodeKey(property.postcode)}`,
        sql`btrim(regexp_replace(upper(${marketTransactions.address}), '[^A-Z0-9]+', ' ', 'g')) LIKE ${`${escapeLike(addressLineKey(property.line1))}%`}`,
      ),
    )
    .orderBy(desc(marketTransactions.transactedOn))
    .limit(1)
    .pipe(Effect.orDie)
  return row
})

export const refreshPropertyIntelligence = Effect.fn("Properties.refreshIntelligence")(function* (
  organisationId: string,
  propertyId: string,
) {
  const property = yield* loadPropertyRow(organisationId, propertyId)
  const market = yield* MarketData
  const db = yield* Database
  const transaction = yield* Transaction
  const outbox = yield* Outbox
  const fetchedAt = yield* now
  const existing = pickIntelligenceRows(yield* loadIntelligenceRows(propertyId))
  const stale = (key: IntelligenceKey) => {
    const row = existing.get(key)
    if (row === undefined) return true
    if (row.manual) return false
    return row.expiresAt === null || row.expiresAt.getTime() <= fetchedAt.getTime()
  }
  const expires = (ttlMs: number) => addMs(fetchedAt, ttlMs)
  const subject = { postcode: property.postcode, uprn: property.uprn, addressLine1: property.line1 }
  const writes: Array<IntelligenceWrite> = []

  let fetchedCoordinates: Coordinates | null = null
  if (stale("coordinates") && market.geocoder.enabled) {
    const result = yield* Effect.option(market.geocoder.lookup(property.postcode))
    if (Option.isSome(result)) {
      fetchedCoordinates = result.value?.value.coordinates ?? null
      writes.push({
        capability: "coordinates",
        value: yield* encodeIntelligenceValue(propertyId, "coordinates", fetchedCoordinates),
        provider: result.value?.provider ?? market.geocoder.provider,
        attribution: result.value?.attribution ?? null,
        expiresAt: expires(MARKET_DATA.ttlMs.coordinates),
        manual: false,
      })
    }
  }

  const coordinates: Coordinates | null =
    property.latitude !== null && property.longitude !== null
      ? { latitude: property.latitude, longitude: property.longitude }
      : fetchedCoordinates

  if (stale("epc") && market.epc.enabled) {
    const result = yield* Effect.option(market.epc.lookup(subject))
    if (Option.isSome(result)) {
      const value: EpcFacts | null = result.value?.value ?? null
      writes.push({
        capability: "epc",
        value: yield* encodeIntelligenceValue(propertyId, "epc", value),
        provider: result.value?.provider ?? market.epc.provider,
        attribution: result.value?.attribution ?? null,
        expiresAt: expires(MARKET_DATA.ttlMs.epc),
        manual: false,
      })
    }
  }

  if (stale("planning") && market.planning.enabled && coordinates !== null) {
    const result = yield* Effect.option(market.planning.lookup(coordinates))
    if (Option.isSome(result)) {
      const value: PlanningFacts = result.value.value
      writes.push({
        capability: "planning",
        value: yield* encodeIntelligenceValue(propertyId, "planning", value),
        provider: result.value.provider,
        attribution: result.value.attribution,
        expiresAt: expires(MARKET_DATA.ttlMs.planning),
        manual: false,
      })
    }
  }

  if (stale("broadband") && market.connectivity.enabled) {
    const result = yield* Effect.option(market.connectivity.lookup(subject))
    if (Option.isSome(result)) {
      writes.push({
        capability: "broadband",
        value: yield* encodeIntelligenceValue(propertyId, "broadband", result.value?.value ?? null),
        provider: result.value?.provider ?? market.connectivity.provider,
        attribution: result.value?.attribution ?? null,
        expiresAt: expires(MARKET_DATA.ttlMs.broadband),
        manual: false,
      })
    }
  }

  if (stale("lastSale")) {
    const sale = yield* ownLastSale(organisationId, property)
    const lastSale =
      sale === undefined
        ? Option.none()
        : Schema.decodeUnknownOption(LastSale)({
            amountPence: sale.amountPence,
            transactedOn: sale.transactedOn,
          })
    if (sale !== undefined && Option.isSome(lastSale)) {
      writes.push({
        capability: "lastSale",
        value: yield* encodeIntelligenceValue(propertyId, "lastSale", lastSale.value),
        provider: sale.providerName ?? sale.source,
        attribution: sale.attribution,
        expiresAt: expires(MARKET_DATA.ttlMs.lastSale),
        manual: false,
      })
    }
  }

  yield* transaction.run(
    Effect.gen(function* () {
      yield* writeIntelligence(propertyId, fetchedAt, writes)
      if (
        fetchedCoordinates !== null &&
        (property.latitude === null || property.longitude === null)
      ) {
        yield* db
          .update(properties)
          .set({ latitude: fetchedCoordinates.latitude, longitude: fetchedCoordinates.longitude })
          .where(eq(properties.id, propertyId))
          .pipe(Effect.orDie)
      }
      if (writes.length > 0) {
        yield* outbox.enqueue({
          organisationId,
          branchId: property.branchId,
          topic: "property.intelligence.refreshed",
          entity: "property",
          entityId: propertyId,
        })
      }
    }),
  )

  return yield* intelligenceOf(propertyId, yield* loadIntelligenceRows(propertyId))
})

export const propertyRefreshIntelligence = Effect.fn("Properties.refreshIntelligenceForActor")(
  function* (actor: StaffActor, propertyId: string) {
    const property = yield* loadPropertyRow(actor.organisationId, propertyId)
    yield* requireBranchAccess(actor, property.branchId)
    return yield* refreshPropertyIntelligence(actor.organisationId, propertyId)
  },
)

const manual = (key: IntelligenceKey, value: unknown): IntelligenceWrite => ({
  capability: manualKey(key),
  value,
  provider: "manual",
  attribution: null,
  expiresAt: null,
  manual: true,
})

export interface IntelligenceCorrection {
  readonly propertyId: string
  readonly councilTaxBand?: string | null
  readonly epc?: EpcFacts | null
  readonly planning?: PlanningFacts | null
  readonly coordinates?: Coordinates | null
}

export const propertyCorrectIntelligence = Effect.fn("Properties.correctIntelligence")(function* (
  actor: StaffActor,
  correction: IntelligenceCorrection,
) {
  const { propertyId } = correction
  const property = yield* loadPropertyRow(actor.organisationId, propertyId)
  yield* requireBranchAccess(actor, property.branchId)
  const db = yield* Database
  const transaction = yield* Transaction
  const outbox = yield* Outbox
  const audit = yield* Audit
  const at = yield* now

  const cleared: Array<IntelligenceKey> = []
  const writes: Array<IntelligenceWrite> = []
  if (correction.councilTaxBand !== undefined) {
    if (correction.councilTaxBand === null) cleared.push("councilTaxBand")
    else
      writes.push(
        manual(
          "councilTaxBand",
          yield* encodeIntelligenceValue(propertyId, "councilTaxBand", correction.councilTaxBand),
        ),
      )
  }
  if (correction.epc !== undefined) {
    if (correction.epc === null) cleared.push("epc")
    else
      writes.push(manual("epc", yield* encodeIntelligenceValue(propertyId, "epc", correction.epc)))
  }
  if (correction.planning !== undefined) {
    if (correction.planning === null) cleared.push("planning")
    else
      writes.push(
        manual(
          "planning",
          yield* encodeIntelligenceValue(propertyId, "planning", correction.planning),
        ),
      )
  }
  if (correction.coordinates !== undefined) {
    if (correction.coordinates === null) cleared.push("coordinates")
    else
      writes.push(
        manual(
          "coordinates",
          yield* encodeIntelligenceValue(propertyId, "coordinates", correction.coordinates),
        ),
      )
  }

  yield* transaction.run(
    Effect.gen(function* () {
      if (cleared.length > 0) {
        yield* db
          .delete(propertyIntelligence)
          .where(
            and(
              eq(propertyIntelligence.propertyId, propertyId),
              inArray(propertyIntelligence.capability, cleared.map(manualKey)),
            ),
          )
          .pipe(Effect.orDie)
      }
      yield* writeIntelligence(propertyId, at, writes)
      if (correction.coordinates !== undefined && correction.coordinates !== null) {
        yield* db
          .update(properties)
          .set({
            latitude: correction.coordinates.latitude,
            longitude: correction.coordinates.longitude,
          })
          .where(eq(properties.id, propertyId))
          .pipe(Effect.orDie)
      }
      yield* audit.record({
        organisationId: actor.organisationId,
        actorUserId: actor.userId,
        entityType: "property",
        entityId: propertyId,
        action: "property.intelligence_corrected",
        detail: [
          ...writes.map((write) => write.capability),
          ...cleared.map((key) => `cleared:${key}`),
        ].join(","),
      })
      yield* outbox.enqueue({
        organisationId: actor.organisationId,
        branchId: property.branchId,
        topic: "property.intelligence.corrected",
        entity: "property",
        entityId: propertyId,
      })
    }),
  )

  return yield* intelligenceOf(propertyId, yield* loadIntelligenceRows(propertyId))
})

export interface EpcStatusInput {
  readonly propertyId: string
  readonly epcCommissionedAt: string | null
  readonly meesExemption: MeesExemption | null
}

export const propertyRecordEpcStatus = Effect.fn("Properties.recordEpcStatus")(function* (
  actor: StaffActor,
  input: EpcStatusInput,
) {
  const property = yield* loadPropertyRow(actor.organisationId, input.propertyId)
  yield* requireBranchAccess(actor, property.branchId)
  const db = yield* Database
  const transaction = yield* Transaction
  const outbox = yield* Outbox
  const audit = yield* Audit
  const at = yield* now
  const today = londonDate(at)
  const commissionedAt = input.epcCommissionedAt === null ? null : new Date(input.epcCommissionedAt)
  if (commissionedAt !== null && commissionedAt.getTime() > at.getTime()) {
    return yield* preconditionFailed(
      "INVALID_TRANSITION",
      "The EPC order date cannot be in the future.",
    )
  }
  const exemption = input.meesExemption
  if (exemption !== null && exemption.registeredOn > today) {
    return yield* preconditionFailed(
      "INVALID_TRANSITION",
      "The exemption registration date cannot be in the future.",
    )
  }
  if (exemption !== null && exemption.expiresOn <= exemption.registeredOn) {
    return yield* preconditionFailed(
      "INVALID_TRANSITION",
      "The exemption must expire after it was registered.",
    )
  }
  const meesExemption = yield* encodeStored(Schema.NullOr(MeesExemption), {
    table: "properties",
    column: "mees_exemption",
    rowId: property.id,
  })(exemption).pipe(Effect.orDie)

  yield* transaction.run(
    Effect.gen(function* () {
      yield* db
        .update(properties)
        .set({ epcCommissionedAt: commissionedAt, meesExemption })
        .where(eq(properties.id, property.id))
        .pipe(Effect.orDie)
      yield* audit.record({
        organisationId: actor.organisationId,
        actorUserId: actor.userId,
        entityType: "property",
        entityId: property.id,
        action: "property.epc_status_recorded",
        detail: [
          commissionedAt === null ? "epc_commissioned:cleared" : "epc_commissioned:set",
          exemption === null
            ? "mees_exemption:cleared"
            : `mees_exemption:${exemption.exemptionType}`,
        ].join(","),
      })
      yield* outbox.enqueue({
        organisationId: actor.organisationId,
        branchId: property.branchId,
        topic: "property.epc_status.recorded",
        entity: "property",
        entityId: property.id,
      })
    }),
  )

  return yield* intelligenceOf(property.id, yield* loadIntelligenceRows(property.id))
})
