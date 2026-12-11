import { PropertyType, RentFrequency } from "@proply/contracts/appraisal"
import { Context, Effect, Layer, Option, Redacted, Schema } from "effect"
import { HttpClientRequest } from "effect/http"
import type { HttpClient } from "effect/http"

import { ATTRIBUTION, MARKET_ENDPOINTS } from "../config"
import { optionalSecret } from "../env"
import { notConfigured } from "../errors"
import { executeJson, failure } from "../http"
import { marketClient, normalisePostcode, Numeric } from "./shared"
import type { MarketDataError, Sourced } from "./shared"

export const PROVIDER = "propertydata"

const OptionalNumber = Schema.optionalKey(Schema.NullOr(Numeric))
const OptionalText = Schema.optionalKey(Schema.NullOr(Schema.String))

export const PropertyDataListing = Schema.Struct({
  address: OptionalText,
  price: Numeric,
  lat: OptionalNumber,
  lng: OptionalNumber,
  bedrooms: OptionalNumber,
  type: OptionalText,
  distance: OptionalNumber,
  portal: OptionalText,
})
export type PropertyDataListing = typeof PropertyDataListing.Type

const statsFields = {
  points_analysed: Numeric,
  radius: OptionalNumber,
  average: Numeric,
  "80pc_range": Schema.Tuple([Numeric, Numeric]),
  raw_data: Schema.optionalKey(Schema.NullOr(Schema.Array(PropertyDataListing))),
}

export const PropertyDataStats = Schema.Struct(statsFields)
export type PropertyDataStats = typeof PropertyDataStats.Type

const PropertyDataRentStats = Schema.Struct({
  ...statsFields,
  unit: Schema.Literals(["gbp_per_week", "gbp_per_month"]),
})
type PropertyDataRentStats = typeof PropertyDataRentStats.Type

const PropertyDataError = Schema.Struct({
  status: Schema.Literal("error"),
  code: Schema.optionalKey(Schema.NullOr(Schema.Union([Schema.String, Schema.Number]))),
  message: OptionalText,
})

export const PropertyDataPricesResponse = Schema.Union([
  Schema.Struct({
    status: Schema.Literal("success"),
    postcode: Schema.String,
    data: PropertyDataStats,
  }),
  PropertyDataError,
])

export const PropertyDataRentsResponse = Schema.Union([
  Schema.Struct({
    status: Schema.Literal("success"),
    postcode: Schema.String,
    data: Schema.Struct({ long_let: PropertyDataRentStats }),
  }),
  PropertyDataError,
])

export const AskingListing = Schema.Struct({
  address: Schema.String,
  amountPence: Schema.Int,
  latitude: Schema.NullOr(Schema.Finite),
  longitude: Schema.NullOr(Schema.Finite),
  bedrooms: Schema.NullOr(Schema.Int),
  propertyType: Schema.NullOr(PropertyType),
  distanceMiles: Schema.NullOr(Schema.Finite),
  portal: Schema.NullOr(Schema.String),
})
export type AskingListing = typeof AskingListing.Type

export const AskingMarketSnapshot = Schema.Struct({
  kind: Schema.Literals(["sale", "let"]),
  postcode: Schema.String,
  bedrooms: Schema.NullOr(Schema.Int),
  pointsAnalysed: Schema.Int,
  radiusMiles: Schema.NullOr(Schema.Finite),
  averagePence: Schema.Int,
  rangeLowPence: Schema.Int,
  rangeHighPence: Schema.Int,
  rentFrequency: Schema.NullOr(RentFrequency),
  listings: Schema.Array(AskingListing),
})
export type AskingMarketSnapshot = typeof AskingMarketSnapshot.Type

export interface AskingMarketQuery {
  readonly postcode: string
  readonly bedrooms: number | null
}

const toPence = (pounds: number): number => Math.round(pounds * 100)

const TYPE_RULES: ReadonlyArray<readonly [RegExp, PropertyType]> = [
  [/semi/, "semi_detached"],
  [/end[\s_-]*of[\s_-]*terrace|end[\s_-]*terrace/, "end_terrace"],
  [/terrace/, "terraced"],
  [/detached/, "detached"],
  [/maisonette/, "maisonette"],
  [/flat|apartment/, "flat"],
  [/bungalow/, "bungalow"],
  [/cottage/, "cottage"],
  [/land|plot/, "land"],
]

export const propertyTypeFromLabel = (label: string | null | undefined): PropertyType | null => {
  if (label === null || label === undefined || label.trim() === "") return null
  const lower = label.toLowerCase()
  const rule = TYPE_RULES.find(([pattern]) => pattern.test(lower))
  return rule === undefined ? "other" : rule[1]
}

const toListing = (listing: PropertyDataListing): AskingListing => ({
  address: listing.address ?? "",
  amountPence: toPence(listing.price),
  latitude: listing.lat ?? null,
  longitude: listing.lng ?? null,
  bedrooms:
    listing.bedrooms === undefined || listing.bedrooms === null
      ? null
      : Math.round(listing.bedrooms),
  propertyType: propertyTypeFromLabel(listing.type),
  distanceMiles: listing.distance ?? null,
  portal: listing.portal ?? null,
})

export const toAskingSnapshot = (
  kind: "sale" | "let",
  postcode: string,
  bedrooms: number | null,
  stats: PropertyDataStats,
  rentFrequency: RentFrequency | null,
): AskingMarketSnapshot => ({
  kind,
  postcode,
  bedrooms,
  pointsAnalysed: Math.round(stats.points_analysed),
  radiusMiles: stats.radius ?? null,
  averagePence: toPence(stats.average),
  rangeLowPence: toPence(stats["80pc_range"][0]),
  rangeHighPence: toPence(stats["80pc_range"][1]),
  rentFrequency,
  listings: (stats.raw_data ?? []).map(toListing),
})

const rentFrequencyOf = (unit: PropertyDataRentStats["unit"]): RentFrequency =>
  unit === "gbp_per_week" ? "weekly" : "monthly"

const askingRequest =
  (baseUrl: string, apiKey: Redacted.Redacted<string>) =>
  (path: "prices" | "rents", query: AskingMarketQuery): HttpClientRequest.HttpClientRequest =>
    HttpClientRequest.get(`${baseUrl}/${path}`, {
      urlParams: {
        postcode: normalisePostcode(query.postcode),
        bedrooms: query.bedrooms ?? undefined,
      },
    }).pipe(
      HttpClientRequest.acceptJson,
      HttpClientRequest.setHeader("X-API-Key", Redacted.value(apiKey)),
    )

export class AskingMarket extends Context.Service<
  AskingMarket,
  {
    readonly provider: string
    readonly enabled: boolean
    readonly prices: (
      query: AskingMarketQuery,
    ) => Effect.Effect<Sourced<AskingMarketSnapshot>, MarketDataError>
    readonly rents: (
      query: AskingMarketQuery,
    ) => Effect.Effect<Sourced<AskingMarketSnapshot>, MarketDataError>
  }
>()("@proply/core/integrations/AskingMarket") {
  static readonly disabled: AskingMarket["Service"] = {
    provider: PROVIDER,
    enabled: false,
    prices: () => Effect.fail(notConfigured(PROVIDER)),
    rents: () => Effect.fail(notConfigured(PROVIDER)),
  }

  static readonly make = (
    apiKey: Redacted.Redacted<string>,
    baseUrl: string = MARKET_ENDPOINTS.propertyData,
  ): Effect.Effect<AskingMarket["Service"], never, HttpClient.HttpClient> =>
    Effect.gen(function* () {
      const client = yield* marketClient

      const request = askingRequest(baseUrl, apiKey)

      const rejected = (operation: string, message: string | null | undefined) =>
        Effect.fail(
          failure({ provider: PROVIDER, operation }, message ?? "Provider returned an error"),
        )

      const prices = Effect.fn("AskingMarket.prices")(function* (query: AskingMarketQuery) {
        const context = { provider: PROVIDER, operation: "prices" }
        const response = yield* executeJson(
          client,
          request("prices", query),
          PropertyDataPricesResponse,
          context,
        )
        if (response.status === "error") return yield* rejected("prices", response.message)
        return {
          value: toAskingSnapshot("sale", response.postcode, query.bedrooms, response.data, null),
          provider: PROVIDER,
          attribution: ATTRIBUTION.propertyData,
        }
      })

      const rents = Effect.fn("AskingMarket.rents")(function* (query: AskingMarketQuery) {
        const context = { provider: PROVIDER, operation: "rents" }
        const response = yield* executeJson(
          client,
          request("rents", query),
          PropertyDataRentsResponse,
          context,
        )
        if (response.status === "error") return yield* rejected("rents", response.message)
        const stats = response.data.long_let
        return {
          value: toAskingSnapshot(
            "let",
            response.postcode,
            query.bedrooms,
            stats,
            rentFrequencyOf(stats.unit),
          ),
          provider: PROVIDER,
          attribution: ATTRIBUTION.propertyData,
        }
      })

      return AskingMarket.of({ provider: PROVIDER, enabled: true, prices, rents })
    })

  static readonly layer = Layer.effect(
    AskingMarket,
    Effect.gen(function* () {
      const key = yield* optionalSecret("PROPERTYDATA_API_KEY")
      return Option.isSome(key) ? yield* AskingMarket.make(key.value) : AskingMarket.disabled
    }),
  )
}
