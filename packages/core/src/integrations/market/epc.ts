import { EpcBand, EpcFacts } from "@proply/contracts/appraisal"
import { Array as Arr, Context, Effect, Layer, Option, Order, Redacted, Schema } from "effect"
import { HttpClientRequest } from "effect/http"
import type { HttpClient } from "effect/http"

import { STATUTORY } from "../../appraisal/config"
import { ATTRIBUTION, EPC, MARKET_ENDPOINTS } from "../config"
import { optionalSecret } from "../env"
import { notConfigured } from "../errors"
import { executeJsonOrNull, failure } from "../http"
import {
  addYearsToIsoDate,
  isoDatePrefix,
  marketClient,
  normaliseAddressLine,
  normalisePostcode,
  Numeric,
  sameAddressLine,
  uprnKey,
} from "./shared"
import type { MarketDataError, Sourced } from "./shared"

export const PROVIDER = "epc_register"

const OptionalText = Schema.optionalKey(Schema.NullOr(Schema.String))

export const EpcSearchItem = Schema.Struct({
  certificateNumber: Schema.String,
  addressLine1: OptionalText,
  addressLine2: OptionalText,
  addressLine3: OptionalText,
  addressLine4: OptionalText,
  postcode: OptionalText,
  currentEnergyEfficiencyBand: OptionalText,
  registrationDate: OptionalText,
  uprn: Schema.optionalKey(Schema.NullOr(Schema.Union([Schema.Number, Schema.String]))),
})
export type EpcSearchItem = typeof EpcSearchItem.Type

export const EpcSearchResponse = Schema.Struct({
  data: Schema.Array(EpcSearchItem),
})

export const EpcCertificateData = Schema.Struct({
  current_energy_efficiency_band: EpcBand,
  energy_rating_current: Numeric,
  energy_rating_potential: Schema.optionalKey(Schema.NullOr(Numeric)),
  registration_date: OptionalText,
  total_floor_area: Schema.optionalKey(Schema.NullOr(Numeric)),
})
export type EpcCertificateData = typeof EpcCertificateData.Type

export const EpcCertificateResponse = Schema.Struct({
  data: EpcCertificateData,
})

export interface EpcSubject {
  readonly postcode: string
  readonly uprn: string | null
  readonly addressLine1: string | null
}

const fullAddress = (item: EpcSearchItem): string =>
  [item.addressLine1, item.addressLine2, item.addressLine3, item.addressLine4]
    .filter((line): line is string => typeof line === "string" && line.length > 0)
    .join(" ")

const addressMatches = (item: EpcSearchItem, line: string | null): boolean =>
  sameAddressLine(item.addressLine1 ?? null, line) || sameAddressLine(fullAddress(item), line)

const newestFirst = Order.flip(
  Order.mapInput(Order.String, (item: EpcSearchItem) => item.registrationDate ?? ""),
)

const authorised =
  (token: Redacted.Redacted<string>) =>
  (request: HttpClientRequest.HttpClientRequest): HttpClientRequest.HttpClientRequest =>
    request.pipe(HttpClientRequest.bearerToken(Redacted.value(token)), HttpClientRequest.acceptJson)

export const pickCertificate = (
  items: ReadonlyArray<EpcSearchItem>,
  subject: EpcSubject,
): EpcSearchItem | null => {
  const subjectUprn = uprnKey(subject.uprn)
  const byUprn =
    subjectUprn === null ? [] : items.filter((item) => uprnKey(item.uprn) === subjectUprn)
  const byAddress =
    byUprn.length > 0 ? byUprn : items.filter((item) => addressMatches(item, subject.addressLine1))
  const singleAddress =
    new Set(items.map((item) => normaliseAddressLine(fullAddress(item)))).size === 1
  const candidates = byAddress.length > 0 ? byAddress : singleAddress ? items : []
  return Arr.sort(candidates, newestFirst)[0] ?? null
}

const decodeFacts = Schema.decodeUnknownOption(EpcFacts)

export const toEpcFacts = (
  certificateNumber: string,
  data: EpcCertificateData,
): EpcFacts | null => {
  const lodgedOn = isoDatePrefix(data.registration_date)
  return Option.getOrNull(
    decodeFacts({
      band: data.current_energy_efficiency_band,
      currentRating: Math.round(data.energy_rating_current),
      potentialRating:
        data.energy_rating_potential === undefined || data.energy_rating_potential === null
          ? null
          : Math.round(data.energy_rating_potential),
      certificateNumber,
      lodgedOn,
      expiresOn: lodgedOn === null ? null : addYearsToIsoDate(lodgedOn, STATUTORY.epcValidityYears),
      floorAreaSqM: data.total_floor_area ?? null,
    }),
  )
}

export class EpcRegister extends Context.Service<
  EpcRegister,
  {
    readonly provider: string
    readonly enabled: boolean
    readonly lookup: (
      subject: EpcSubject,
    ) => Effect.Effect<Sourced<EpcFacts> | null, MarketDataError>
  }
>()("@proply/core/integrations/EpcRegister") {
  static readonly disabled: EpcRegister["Service"] = {
    provider: PROVIDER,
    enabled: false,
    lookup: () => Effect.fail(notConfigured(PROVIDER)),
  }

  static readonly make = (
    token: Redacted.Redacted<string>,
    baseUrl: string = MARKET_ENDPOINTS.epc,
  ): Effect.Effect<EpcRegister["Service"], never, HttpClient.HttpClient> =>
    Effect.gen(function* () {
      const client = yield* marketClient
      const withToken = authorised(token)

      const lookup = Effect.fn("EpcRegister.lookup")(function* (subject: EpcSubject) {
        const search = yield* executeJsonOrNull(
          client,
          withToken(
            HttpClientRequest.get(`${baseUrl}/api/domestic/search`, {
              urlParams: {
                postcode: normalisePostcode(subject.postcode),
                page_size: EPC.searchPageSize,
              },
            }),
          ),
          EpcSearchResponse,
          { provider: PROVIDER, operation: "search" },
        )
        const chosen = search === null ? null : pickCertificate(search.data, subject)
        if (chosen === null) return null
        const certificate = yield* executeJsonOrNull(
          client,
          withToken(
            HttpClientRequest.get(`${baseUrl}/api/certificate`, {
              urlParams: { certificate_number: chosen.certificateNumber },
            }),
          ),
          EpcCertificateResponse,
          { provider: PROVIDER, operation: "certificate" },
        )
        if (certificate === null) return null
        const facts = toEpcFacts(chosen.certificateNumber, certificate.data)
        if (facts === null) {
          return yield* Effect.fail(
            failure(
              { provider: PROVIDER, operation: "certificate" },
              "Certificate data could not be read",
            ),
          )
        }
        return { value: facts, provider: PROVIDER, attribution: ATTRIBUTION.epc }
      })

      return EpcRegister.of({ provider: PROVIDER, enabled: true, lookup })
    })

  static readonly layer = Layer.effect(
    EpcRegister,
    Effect.gen(function* () {
      const token = yield* optionalSecret("EPC_API_TOKEN")
      return Option.isSome(token) ? yield* EpcRegister.make(token.value) : EpcRegister.disabled
    }),
  )
}
