import type { BroadbandFacts } from "@proply/contracts/appraisal"
import { Context, Effect, Layer, Option, Redacted, Schema } from "effect"
import { HttpClientRequest } from "effect/http"
import type { HttpClient } from "effect/http"

import { ATTRIBUTION, CONNECTIVITY, MARKET_ENDPOINTS } from "../config"
import { optionalSecret } from "../env"
import { notConfigured } from "../errors"
import { executeJsonOrNull } from "../http"
import { marketClient, normalisePostcode, sameAddressLine, uprnKey } from "./shared"
import type { MarketDataError, Sourced } from "./shared"

export const PROVIDER = "ofcom"

const Uprn = Schema.optionalKey(Schema.NullOr(Schema.Union([Schema.Number, Schema.String])))
const Label = Schema.optionalKey(Schema.NullOr(Schema.String))
const Speed = Schema.optionalKey(Schema.NullOr(Schema.Finite))
const Rating = Schema.optionalKey(Schema.NullOr(Schema.Int))

const OfcomFixedAvailability = Schema.Struct({
  UPRN: Uprn,
  AddressShortDescription: Label,
  MaxBbPredictedDown: Speed,
  MaxSfbbPredictedDown: Speed,
  MaxUfbbPredictedDown: Speed,
  MaxPredictedDown: Speed,
})
type OfcomFixedAvailability = typeof OfcomFixedAvailability.Type

export const OfcomBroadbandResponse = Schema.Struct({
  PostCode: Schema.String,
  Availability: Schema.Array(OfcomFixedAvailability),
})
export type OfcomBroadbandResponse = typeof OfcomBroadbandResponse.Type

export const OfcomMobileProvision = Schema.Struct({
  UPRN: Uprn,
  AddressShortDescription: Label,
  EEVoiceIndoor: Rating,
  EEDataIndoor: Rating,
  H3VoiceIndoor: Rating,
  H3DataIndoor: Rating,
  TFVoiceIndoor: Rating,
  TFDataIndoor: Rating,
  VOVoiceIndoor: Rating,
  VODataIndoor: Rating,
})
export type OfcomMobileProvision = typeof OfcomMobileProvision.Type

export const OfcomMobileResponse = Schema.Struct({
  PostCode: Schema.String,
  Availability: Schema.Array(OfcomMobileProvision),
})
export type OfcomMobileResponse = typeof OfcomMobileResponse.Type

export interface ConnectivitySubject {
  readonly postcode: string
  readonly uprn: string | null
  readonly addressLine1: string | null
}

interface AddressedRow {
  readonly UPRN?: string | number | null | undefined
  readonly AddressShortDescription?: string | null | undefined
}

const rowsForSubject = <Row extends AddressedRow>(
  rows: ReadonlyArray<Row>,
  subject: ConnectivitySubject,
): ReadonlyArray<Row> => {
  const subjectUprn = uprnKey(subject.uprn)
  const byUprn = subjectUprn === null ? [] : rows.filter((row) => uprnKey(row.UPRN) === subjectUprn)
  if (byUprn.length > 0) return byUprn
  const byAddress = rows.filter((row) =>
    sameAddressLine(row.AddressShortDescription ?? null, subject.addressLine1),
  )
  return byAddress.length > 0 ? byAddress : rows
}

const fixedDown = (row: OfcomFixedAvailability): number | null => {
  const speeds = [
    row.MaxPredictedDown,
    row.MaxUfbbPredictedDown,
    row.MaxSfbbPredictedDown,
    row.MaxBbPredictedDown,
  ].filter((speed): speed is number => typeof speed === "number" && speed > 0)
  return speeds.length > 0 ? Math.max(...speeds) : null
}

const maxDownloadMbps = (rows: ReadonlyArray<OfcomFixedAvailability>): number | null => {
  const speeds = rows.map(fixedDown).filter((speed): speed is number => speed !== null)
  return speeds.length > 0 ? Math.min(...speeds) : null
}

const OPERATORS = [
  ["EEVoiceIndoor", "EEDataIndoor"],
  ["H3VoiceIndoor", "H3DataIndoor"],
  ["TFVoiceIndoor", "TFDataIndoor"],
  ["VOVoiceIndoor", "VODataIndoor"],
] as const

const operatorRatings = (row: OfcomMobileProvision): ReadonlyArray<number | null> =>
  OPERATORS.map(([voice, data]) => {
    const ratings = [row[voice], row[data]].filter(
      (rating): rating is number => typeof rating === "number",
    )
    return ratings.length > 0 ? Math.max(...ratings) : null
  })

export const mobileIndoorCoverage = (
  rows: ReadonlyArray<OfcomMobileProvision>,
): BroadbandFacts["mobileIndoorCoverage"] => {
  const perOperator = OPERATORS.map((_, index) => {
    const ratings = rows
      .map((row) => operatorRatings(row)[index])
      .filter((rating): rating is number => typeof rating === "number")
    return ratings.length > 0 ? Math.min(...ratings) : null
  }).filter((rating): rating is number => rating !== null)
  if (perOperator.length === 0) return "unknown"
  const good = perOperator.filter((rating) => rating >= CONNECTIVITY.mobileGoodRating).length
  if (good >= CONNECTIVITY.mobileGoodOperatorsMin) return "good"
  return perOperator.some((rating) => rating >= CONNECTIVITY.mobileVariableRating)
    ? "variable"
    : "none"
}

export const toBroadbandFacts = (
  broadband: OfcomBroadbandResponse | null,
  mobile: OfcomMobileResponse | null,
  subject: ConnectivitySubject,
): BroadbandFacts => {
  const fixedRows = broadband === null ? [] : rowsForSubject(broadband.Availability, subject)
  const download = maxDownloadMbps(fixedRows)
  return {
    maxDownloadMbps: download,
    gigabitAvailable: download === null ? null : download >= CONNECTIVITY.gigabitMbps,
    mobileIndoorCoverage:
      mobile === null
        ? "unknown"
        : mobileIndoorCoverage(rowsForSubject(mobile.Availability, subject)),
  }
}

export class Connectivity extends Context.Service<
  Connectivity,
  {
    readonly provider: string
    readonly enabled: boolean
    readonly broadbandEnabled: boolean
    readonly mobileEnabled: boolean
    readonly lookup: (
      subject: ConnectivitySubject,
    ) => Effect.Effect<Sourced<BroadbandFacts> | null, MarketDataError>
  }
>()("@proply/core/integrations/Connectivity") {
  static readonly disabled: Connectivity["Service"] = {
    provider: PROVIDER,
    enabled: false,
    broadbandEnabled: false,
    mobileEnabled: false,
    lookup: () => Effect.fail(notConfigured(PROVIDER)),
  }

  static readonly make = (
    keys: {
      readonly broadband: Option.Option<Redacted.Redacted<string>>
      readonly mobile: Option.Option<Redacted.Redacted<string>>
    },
    baseUrl: string = MARKET_ENDPOINTS.ofcom,
  ): Effect.Effect<Connectivity["Service"], never, HttpClient.HttpClient> =>
    Effect.gen(function* () {
      const client = yield* marketClient

      const fetchCoverage = <A>(
        product: "broadband" | "mobile",
        key: Option.Option<Redacted.Redacted<string>>,
        schema: Schema.Decoder<A>,
        postcode: string,
      ): Effect.Effect<A | null, MarketDataError> =>
        Option.match(key, {
          onNone: () => Effect.succeed(null),
          onSome: (secret) =>
            executeJsonOrNull(
              client,
              HttpClientRequest.get(
                `${baseUrl}/${product}/coverage/${encodeURIComponent(normalisePostcode(postcode))}`,
              ).pipe(
                HttpClientRequest.acceptJson,
                HttpClientRequest.setHeader("Ocp-Apim-Subscription-Key", Redacted.value(secret)),
              ),
              schema,
              { provider: PROVIDER, operation: product },
            ),
        })

      const lookup = Effect.fn("Connectivity.lookup")(function* (subject: ConnectivitySubject) {
        const [broadband, mobile] = yield* Effect.all(
          [
            fetchCoverage("broadband", keys.broadband, OfcomBroadbandResponse, subject.postcode),
            fetchCoverage("mobile", keys.mobile, OfcomMobileResponse, subject.postcode),
          ],
          { concurrency: 2 },
        )
        if (broadband === null && mobile === null) return null
        return {
          value: toBroadbandFacts(broadband, mobile, subject),
          provider: PROVIDER,
          attribution: ATTRIBUTION.ofcom,
        }
      })

      return Connectivity.of({
        provider: PROVIDER,
        enabled: true,
        broadbandEnabled: Option.isSome(keys.broadband),
        mobileEnabled: Option.isSome(keys.mobile),
        lookup,
      })
    })

  static readonly layer = Layer.effect(
    Connectivity,
    Effect.gen(function* () {
      const broadband = yield* optionalSecret("OFCOM_BROADBAND_API_KEY")
      const mobile = yield* optionalSecret("OFCOM_MOBILE_API_KEY")
      return Option.isNone(broadband) && Option.isNone(mobile)
        ? Connectivity.disabled
        : yield* Connectivity.make({ broadband, mobile })
    }),
  )
}
