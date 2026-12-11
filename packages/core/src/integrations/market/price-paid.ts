import type { PropertyType, Tenure } from "@proply/contracts/appraisal"
import type { marketTransactions } from "@proply/db/schema"
import { Context, Effect, Layer, Option, Predicate, Schema, Stream } from "effect"
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http"

import { MARKET_DATA } from "../../appraisal/config"
import { ATTRIBUTION, MARKET_ENDPOINTS, PRICE_PAID } from "../config"
import { optionalText } from "../env"
import { notConfigured } from "../errors"
import { describeCause, failure } from "../http"
import {
  addYearsToIsoDate,
  formatPostcode,
  isoDateOf,
  marketClient,
  normalisePostcode,
  outwardCodeOf,
  postcodeAreaOf,
} from "./shared"
import type { MarketDataError } from "./shared"

export const PROVIDER = "hmlr_ppd"

export type MarketTransactionInsert = typeof marketTransactions.$inferInsert

const Text = Schema.String
const TRANSACTION_ID = /^\{?[0-9A-Fa-f-]{36}\}?$/

export const PpdRecord = Schema.Struct({
  transactionId: Schema.String.check(Schema.isPattern(TRANSACTION_ID)),
  price: Schema.NumberFromString.check(Schema.isInt(), Schema.isGreaterThan(0)),
  transferDate: Schema.String.check(Schema.isPattern(/^\d{4}-\d{2}-\d{2}/)),
  postcode: Text,
  propertyType: Schema.Literals(["D", "S", "T", "F", "O"]),
  oldNew: Schema.Literals(["Y", "N"]),
  duration: Schema.Literals(["F", "L", "U", ""]),
  paon: Text,
  saon: Text,
  street: Text,
  locality: Text,
  town: Text,
  district: Text,
  county: Text,
  category: Schema.Literals(["A", "B"]),
  recordStatus: Schema.Literals(["A", "C", "D"]),
})
export type PpdRecord = typeof PpdRecord.Type

export type PpdOperation =
  | { readonly action: "upsert"; readonly row: MarketTransactionInsert }
  | { readonly action: "delete"; readonly sourceRecordId: string }

export interface PpdFilter {
  readonly areas: ReadonlyArray<string>
  readonly onOrAfter: string | null
  readonly attribution: string
}

export interface PpdFile {
  readonly kind: "yearly" | "monthly"
  readonly key: string
  readonly url: string
}

const splitQuoted = (line: string): ReadonlyArray<string> | null => {
  const fields: Array<string> = []
  let current = ""
  let quoted = false
  let fieldStart = true
  for (let index = 0; index < line.length; index++) {
    const char = line.charAt(index)
    if (quoted) {
      if (char !== '"') {
        current += char
      } else if (line.charAt(index + 1) === '"') {
        current += '"'
        index++
      } else {
        quoted = false
      }
    } else if (char === '"' && fieldStart) {
      quoted = true
      fieldStart = false
    } else if (char === ",") {
      fields.push(current)
      current = ""
      fieldStart = true
    } else {
      current += char
      fieldStart = false
    }
  }
  if (quoted) return null
  fields.push(current)
  return fields
}

const splitCsvLine = (line: string): ReadonlyArray<string> | null => {
  const trimmed = line.trim()
  if (trimmed === "") return null
  if (trimmed.startsWith('"') && trimmed.endsWith('"') && !trimmed.includes('""')) {
    return trimmed.slice(1, -1).split('","')
  }
  return splitQuoted(trimmed)
}

const decodeRecord = Schema.decodeUnknownOption(PpdRecord)

const FIELD_ORDER = [
  "transactionId",
  "price",
  "transferDate",
  "postcode",
  "propertyType",
  "oldNew",
  "duration",
  "paon",
  "saon",
  "street",
  "locality",
  "town",
  "district",
  "county",
  "category",
  "recordStatus",
] as const

const recordFromFields = (fields: ReadonlyArray<string>): PpdRecord | null => {
  if (fields.length < FIELD_ORDER.length - 1) return null
  const values = FIELD_ORDER.map((name, index) => {
    const value = (fields[index] ?? "").trim()
    return [name, name === "recordStatus" && value === "" ? "A" : value] as const
  })
  return Option.getOrNull(decodeRecord(Object.fromEntries(values)))
}

export const parsePpdLine = (line: string): PpdRecord | null => {
  const fields = splitCsvLine(line)
  return fields === null ? null : recordFromFields(fields)
}

export const parsePpdAreas = (raw: string): ReadonlyArray<string> =>
  raw
    .split(",")
    .map((area) => area.replace(/\s+/g, "").toUpperCase())
    .filter((area) => /^[A-Z]{1,2}(\d[A-Z\d]?)?$/.test(area))

export const inPpdAreas = (postcode: string, areas: ReadonlyArray<string>): boolean => {
  const outward = outwardCodeOf(postcode)
  const area = postcodeAreaOf(postcode)
  return areas.some((entry) => (/\d/.test(entry) ? entry === outward : entry === area))
}

const PROPERTY_TYPES: { readonly [K in PpdRecord["propertyType"]]: PropertyType } = {
  D: "detached",
  S: "semi_detached",
  T: "terraced",
  F: "flat",
  O: "other",
}

const TENURES: { readonly [K in PpdRecord["duration"]]: Tenure } = {
  F: "freehold",
  L: "leasehold",
  U: "unknown",
  "": "unknown",
}

const titleCase = (value: string): string =>
  value
    .toLowerCase()
    .replace(
      /(^|[\s\-(/])([a-z])/g,
      (_, lead: string, letter: string) => `${lead}${letter.toUpperCase()}`,
    )

const ppdAddress = (record: PpdRecord): string => {
  const paon = record.paon.trim()
  const street = record.street.trim()
  const building = /\d+[A-Z]?$/i.test(paon) && street !== "" ? `${paon} ${street}` : null
  const town = record.town.trim()
  const locality = record.locality.trim()
  const parts = [
    record.saon.trim(),
    building ?? paon,
    building === null ? street : "",
    locality.toUpperCase() === town.toUpperCase() ? "" : locality,
    town,
  ].filter((part) => part !== "")
  return titleCase(parts.join(", "))
}

const ppdSourceRecordId = (transactionId: string): string =>
  transactionId.replace(/[{}]/g, "").toUpperCase()

export const toMarketTransaction = (
  record: PpdRecord,
  attribution: string,
): MarketTransactionInsert => {
  const sourceRecordId = ppdSourceRecordId(record.transactionId)
  return {
    id: `${PRICE_PAID.idPrefix}${sourceRecordId.toLowerCase()}`,
    organisationId: null,
    source: "hmlr_ppd",
    providerName: null,
    sourceRecordId,
    kind: "sold",
    address: ppdAddress(record),
    postcode: formatPostcode(record.postcode),
    outwardCode: outwardCodeOf(record.postcode),
    latitude: null,
    longitude: null,
    propertyType: PROPERTY_TYPES[record.propertyType],
    tenure: TENURES[record.duration],
    newBuild: record.oldNew === "Y",
    bedrooms: null,
    floorAreaSqFt: null,
    amountPence: record.price * 100,
    rentFrequency: null,
    transactedOn: record.transferDate.slice(0, 10),
    attribution,
  }
}

const qualifies = (record: PpdRecord, filter: PpdFilter): boolean =>
  normalisePostcode(record.postcode) !== "" &&
  (PRICE_PAID.includeAdditionalCategory || record.category === "A") &&
  inPpdAreas(record.postcode, filter.areas) &&
  (filter.onOrAfter === null || record.transferDate.slice(0, 10) >= filter.onOrAfter)

export const ppdOperation = (record: PpdRecord, filter: PpdFilter): PpdOperation | null => {
  const sourceRecordId = ppdSourceRecordId(record.transactionId)
  if (record.recordStatus === "D") return { action: "delete", sourceRecordId }
  if (qualifies(record, filter)) {
    return { action: "upsert", row: toMarketTransaction(record, filter.attribution) }
  }
  return record.recordStatus === "C" ? { action: "delete", sourceRecordId } : null
}

export const ppdLineOperation = (line: string, filter: PpdFilter): PpdOperation | null => {
  const fields = splitCsvLine(line)
  if (fields === null) return null
  const transactionId = (fields[0] ?? "").trim()
  const status = (fields[FIELD_ORDER.length - 1] ?? "").trim()
  if (status === "D" && TRANSACTION_ID.test(transactionId)) {
    return { action: "delete", sourceRecordId: ppdSourceRecordId(transactionId) }
  }
  const record = recordFromFields(fields)
  return record === null ? null : ppdOperation(record, filter)
}

export const ppdOperations = <E, R>(
  lines: Stream.Stream<string, E, R>,
  filter: PpdFilter,
): Stream.Stream<PpdOperation, E, R> =>
  lines.pipe(
    Stream.map((line) => ppdLineOperation(line, filter)),
    Stream.filter(Predicate.isNotNull),
  )

export const ppdImportYears = (now: Date, lookbackYears: number): ReadonlyArray<number> => {
  const year = now.getUTCFullYear()
  return Array.from({ length: lookbackYears + 1 }, (_, offset) => year - lookbackYears + offset)
}

export const ppdCutoffDate = (now: Date, lookbackYears: number): string | null =>
  addYearsToIsoDate(isoDateOf(now), -lookbackYears)

export const ppdFilter = (
  now: Date,
  areas: ReadonlyArray<string>,
  lookbackYears: number,
): PpdFilter => ({
  areas,
  onOrAfter: ppdCutoffDate(now, lookbackYears),
  attribution: ATTRIBUTION.pricePaid(now.getUTCFullYear()),
})

export const yearlyFiles = (
  baseUrl: string,
  now: Date,
  lookbackYears: number,
): ReadonlyArray<PpdFile> =>
  ppdImportYears(now, lookbackYears).map((year) => ({
    kind: "yearly",
    key: `${PROVIDER}:yearly:${year}`,
    url: `${baseUrl}/${PRICE_PAID.yearlyFilePrefix}${year}.csv`,
  }))

export class PricePaidImporter extends Context.Service<
  PricePaidImporter,
  {
    readonly provider: string
    readonly enabled: boolean
    readonly areas: ReadonlyArray<string>
    readonly initialFiles: (now: Date) => ReadonlyArray<PpdFile>
    readonly monthlyFile: Effect.Effect<PpdFile, MarketDataError>
    readonly operations: (file: PpdFile, now: Date) => Stream.Stream<PpdOperation, MarketDataError>
  }
>()("@proply/core/integrations/PricePaidImporter") {
  static readonly disabled: PricePaidImporter["Service"] = {
    provider: PROVIDER,
    enabled: false,
    areas: [],
    initialFiles: () => [],
    monthlyFile: Effect.fail(notConfigured(PROVIDER)),
    operations: () => Stream.fail(notConfigured(PROVIDER)),
  }

  static readonly make = (
    areas: ReadonlyArray<string>,
    baseUrl: string = MARKET_ENDPOINTS.pricePaid,
    lookbackYears: number = MARKET_DATA.ppdLookbackYears,
  ): Effect.Effect<PricePaidImporter["Service"], never, HttpClient.HttpClient> =>
    Effect.gen(function* () {
      const client = (yield* marketClient).pipe(HttpClient.filterStatusOk)
      const monthlyUrl = `${baseUrl}/${PRICE_PAID.monthlyChangeFile}`

      const monthlyFile = client.execute(HttpClientRequest.head(monthlyUrl)).pipe(
        Effect.map((response): PpdFile => {
          const version =
            response.headers["etag"]?.replace(/"/g, "") ??
            response.headers["last-modified"] ??
            "unversioned"
          return { kind: "monthly", key: `${PROVIDER}:monthly:${version}`, url: monthlyUrl }
        }),
        Effect.mapError((cause) =>
          failure({ provider: PROVIDER, operation: "monthlyFile" }, describeCause(cause)),
        ),
      )

      const operations = (file: PpdFile, now: Date) =>
        ppdOperations(
          HttpClientResponse.stream(client.execute(HttpClientRequest.get(file.url))).pipe(
            Stream.decodeText,
            Stream.splitLines,
            Stream.mapError((cause) =>
              failure({ provider: PROVIDER, operation: file.kind }, describeCause(cause)),
            ),
          ),
          ppdFilter(now, areas, lookbackYears),
        )

      return PricePaidImporter.of({
        provider: PROVIDER,
        enabled: true,
        areas,
        initialFiles: (now) => yearlyFiles(baseUrl, now, lookbackYears),
        monthlyFile,
        operations,
      })
    })

  static readonly layer = Layer.effect(
    PricePaidImporter,
    Effect.gen(function* () {
      const raw = yield* optionalText("MARKET_DATA_PPD_POSTCODE_AREAS")
      const areas = parsePpdAreas(Option.getOrElse(raw, () => ""))
      return areas.length > 0 ? yield* PricePaidImporter.make(areas) : PricePaidImporter.disabled
    }),
  )
}
