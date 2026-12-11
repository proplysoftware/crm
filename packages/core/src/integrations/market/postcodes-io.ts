import type { Coordinates } from "@proply/contracts/appraisal"
import { Array as Arr, Context, Effect, Layer, Schema } from "effect"
import { HttpClientRequest } from "effect/http"
import type { HttpClient } from "effect/http"

import { ATTRIBUTION, GEOCODE, MARKET_ENDPOINTS } from "../config"
import { urlOr } from "../env"
import type { IntegrationFailure } from "../errors"
import { executeJson, executeJsonOrNull } from "../http"
import { currentYear, marketClient, normalisePostcode } from "./shared"
import type { Sourced } from "./shared"

export const PROVIDER = "postcodes.io"

export const PostcodesIoPostcode = Schema.Struct({
  postcode: Schema.String,
  outcode: Schema.String,
  latitude: Schema.NullOr(Schema.Finite),
  longitude: Schema.NullOr(Schema.Finite),
  country: Schema.optionalKey(Schema.NullOr(Schema.String)),
})
export type PostcodesIoPostcode = typeof PostcodesIoPostcode.Type

export const PostcodesIoLookupResponse = Schema.Struct({
  status: Schema.Number,
  result: PostcodesIoPostcode,
})

export const PostcodesIoBulkResponse = Schema.Struct({
  status: Schema.Number,
  result: Schema.Array(
    Schema.Struct({
      query: Schema.String,
      result: Schema.NullOr(PostcodesIoPostcode),
    }),
  ),
})
export type PostcodesIoBulkResponse = typeof PostcodesIoBulkResponse.Type

export interface GeocodedPostcode {
  readonly postcode: string
  readonly outwardCode: string
  readonly coordinates: Coordinates | null
}

export const toGeocodedPostcode = (raw: PostcodesIoPostcode): GeocodedPostcode => ({
  postcode: raw.postcode,
  outwardCode: raw.outcode,
  coordinates:
    raw.latitude === null || raw.longitude === null
      ? null
      : { latitude: raw.latitude, longitude: raw.longitude },
})

export const bulkResultMap = (
  response: PostcodesIoBulkResponse,
): ReadonlyMap<string, GeocodedPostcode> =>
  new Map(
    response.result.flatMap((entry) =>
      entry.result === null
        ? []
        : [[normalisePostcode(entry.query), toGeocodedPostcode(entry.result)] as const],
    ),
  )

export class Geocoder extends Context.Service<
  Geocoder,
  {
    readonly provider: string
    readonly enabled: boolean
    readonly lookup: (
      postcode: string,
    ) => Effect.Effect<Sourced<GeocodedPostcode> | null, IntegrationFailure>
    readonly lookupMany: (
      postcodes: ReadonlyArray<string>,
    ) => Effect.Effect<ReadonlyMap<string, GeocodedPostcode>, IntegrationFailure>
  }
>()("@proply/core/integrations/Geocoder") {
  static readonly make = (
    baseUrl: string,
  ): Effect.Effect<Geocoder["Service"], never, HttpClient.HttpClient> =>
    Effect.gen(function* () {
      const client = yield* marketClient

      const lookup = Effect.fn("Geocoder.lookup")(function* (postcode: string) {
        const response = yield* executeJsonOrNull(
          client,
          HttpClientRequest.get(
            `${baseUrl}/postcodes/${encodeURIComponent(normalisePostcode(postcode))}`,
          ).pipe(HttpClientRequest.acceptJson),
          PostcodesIoLookupResponse,
          { provider: PROVIDER, operation: "lookup" },
        )
        if (response === null) return null
        const year = yield* currentYear
        return {
          value: toGeocodedPostcode(response.result),
          provider: PROVIDER,
          attribution: ATTRIBUTION.postcodesIo(year),
        }
      })

      const lookupMany = Effect.fn("Geocoder.lookupMany")(function* (
        postcodes: ReadonlyArray<string>,
      ) {
        const unique = Arr.dedupe(postcodes.map(normalisePostcode).filter((code) => code !== ""))
        const batches = yield* Effect.forEach(Arr.chunksOf(unique, GEOCODE.bulkLimit), (batch) =>
          executeJson(
            client,
            HttpClientRequest.post(`${baseUrl}/postcodes`).pipe(
              HttpClientRequest.acceptJson,
              HttpClientRequest.bodyJsonUnsafe({ postcodes: batch }),
            ),
            PostcodesIoBulkResponse,
            { provider: PROVIDER, operation: "lookupMany" },
          ).pipe(Effect.map(bulkResultMap)),
        )
        return new Map(batches.flatMap((batch) => [...batch]))
      })

      return Geocoder.of({ provider: PROVIDER, enabled: true, lookup, lookupMany })
    })

  static readonly layer = Layer.effect(
    Geocoder,
    Effect.flatMap(urlOr("POSTCODES_IO_BASE_URL", MARKET_ENDPOINTS.postcodesIo), Geocoder.make),
  )
}
