import { assert, describe, it } from "@effect/vitest"
import { Effect, Layer, Option, Predicate, Redacted, Schema, Stream } from "effect"

import { envLayer, scriptedHttpClient } from "../testing"
import type { RecordedCall } from "../testing"
import { capabilityStates, capabilityStatesFor } from "./capabilities"
import {
  EpcCertificateResponse,
  EpcRegister,
  EpcSearchResponse,
  pickCertificate,
  toEpcFacts,
} from "./epc"
import {
  epcCertificate,
  epcSearch,
  ofcomBroadband,
  ofcomMobile,
  planningAreaEntities,
  planningNearbyEntities,
  postcodesIoBulk,
  postcodesIoLookup,
  pricePaidLines,
  propertyDataError,
  propertyDataPrices,
  propertyDataRents,
} from "./fixtures"
import { MarketData } from "./index"
import {
  Connectivity,
  mobileIndoorCoverage,
  OfcomBroadbandResponse,
  OfcomMobileResponse,
  toBroadbandFacts,
} from "./ofcom"
import { PlanningConstraints, PlanningEntityPage, searchSquare, toPlanningFacts } from "./planning"
import {
  bulkResultMap,
  Geocoder,
  PostcodesIoBulkResponse,
  PostcodesIoLookupResponse,
  toGeocodedPostcode,
} from "./postcodes-io"
import {
  inPpdAreas,
  parsePpdAreas,
  parsePpdLine,
  ppdCutoffDate,
  ppdFilter,
  ppdImportYears,
  ppdLineOperation,
  ppdOperations,
  PricePaidImporter,
  yearlyFiles,
} from "./price-paid"
import {
  AskingMarket,
  PropertyDataPricesResponse,
  PropertyDataRentsResponse,
  propertyTypeFromLabel,
  toAskingSnapshot,
} from "./property-data"

const decode = <A>(schema: Schema.Decoder<A>, input: unknown) =>
  Schema.decodeUnknownEffect(schema)(input)

describe("postcodes.io", () => {
  it.effect("decodes a lookup and maps coordinates", () =>
    Effect.gen(function* () {
      const response = yield* decode(PostcodesIoLookupResponse, postcodesIoLookup)
      assert.deepStrictEqual(toGeocodedPostcode(response.result), {
        postcode: "BR8 7RE",
        outwardCode: "BR8",
        coordinates: { latitude: 51.411831, longitude: 0.178897 },
      })
    }),
  )

  it.effect("keys bulk results by normalised query and drops misses", () =>
    Effect.gen(function* () {
      const response = yield* decode(PostcodesIoBulkResponse, postcodesIoBulk)
      const map = bulkResultMap(response)
      assert.strictEqual(map.size, 2)
      assert.deepStrictEqual(map.get("BR87RE")?.coordinates, {
        latitude: 51.411831,
        longitude: 0.178897,
      })
      assert.isNull(map.get("GY11AA")?.coordinates ?? null)
      assert.isUndefined(map.get("ZZ999ZZ"))
    }),
  )

  it.effect("returns null on 404 and attribution on success", () => {
    const calls: Array<RecordedCall> = []
    const client = scriptedHttpClient(
      (call) =>
        call.url.pathname.endsWith("ZZ999ZZ")
          ? { status: 404, json: { status: 404, error: "Postcode not found" } }
          : { status: 200, json: postcodesIoLookup },
      calls,
    )
    return Effect.gen(function* () {
      const geocoder = yield* Geocoder.make("https://postcodes.example")
      const missing = yield* geocoder.lookup("ZZ99 9ZZ")
      const found = yield* geocoder.lookup("br8 7re")
      assert.isNull(missing)
      assert.strictEqual(found?.value.outwardCode, "BR8")
      assert.include(found?.attribution ?? "", "Royal Mail")
      assert.strictEqual(calls[1]?.url.pathname, "/postcodes/BR87RE")
    }).pipe(Effect.provide(client))
  })
})

describe("planning.data.gov.uk", () => {
  it.effect("decodes entities and maps flags", () =>
    Effect.gen(function* () {
      const area = yield* decode(PlanningEntityPage, planningAreaEntities)
      const nearby = yield* decode(PlanningEntityPage, planningNearbyEntities)
      assert.deepStrictEqual(toPlanningFacts(area.entities, nearby.entities, "2026-12-11"), {
        conservationArea: true,
        listedBuildingNearby: true,
        article4: true,
        treePreservationZone: null,
        floodRiskZone: false,
        greenBelt: false,
      })
    }),
  )

  it("reports unknown for partial-coverage datasets when nothing is found", () => {
    assert.deepStrictEqual(toPlanningFacts([], [], "2026-12-11"), {
      conservationArea: false,
      listedBuildingNearby: false,
      article4: null,
      treePreservationZone: null,
      floodRiskZone: false,
      greenBelt: false,
    })
  })

  it("builds a closed WKT square around the point", () => {
    const square = searchSquare({ latitude: 51.5, longitude: -0.14 }, 50)
    assert.match(square, /^POLYGON\(\(-0\.14\d+ 51\.49\d+,/)
    const points = square.slice("POLYGON((".length, -2).split(",")
    assert.strictEqual(points.length, 5)
    assert.strictEqual(points[0], points[4])
  })

  it.effect("queries both endpoints and fails cleanly when disabled", () => {
    const calls: Array<RecordedCall> = []
    const client = scriptedHttpClient(
      (call) => ({
        status: 200,
        json: call.url.searchParams.has("geometry") ? planningNearbyEntities : planningAreaEntities,
      }),
      calls,
    )
    return Effect.gen(function* () {
      const planning = yield* PlanningConstraints.make("https://planning.example")
      const result = yield* planning.lookup({ latitude: 51.5014, longitude: -0.1419 })
      assert.isTrue(result.value.conservationArea)
      assert.strictEqual(calls.length, 2)
      const areaCall = calls.find((call) => !call.url.searchParams.has("geometry"))
      assert.deepStrictEqual(areaCall?.url.searchParams.getAll("dataset"), [
        "conservation-area",
        "article-4-direction-area",
        "tree-preservation-zone",
        "flood-risk-zone",
        "green-belt",
      ])
      const disabled = yield* Effect.flip(
        PlanningConstraints.disabled.lookup({ latitude: 0, longitude: 0 }),
      )
      assert.isTrue(Predicate.isTagged(disabled, "ProviderUnavailable"))
    }).pipe(Effect.provide(client))
  })
})

describe("EPC register", () => {
  it.effect("picks the newest certificate for the matching UPRN", () =>
    Effect.gen(function* () {
      const search = yield* decode(EpcSearchResponse, epcSearch)
      const byUprn = pickCertificate(search.data, {
        postcode: "A0 0AA",
        uprn: "000000012457",
        addressLine1: null,
      })
      assert.strictEqual(byUprn?.certificateNumber, "9999-8888-7777-6666-5555")
      const byAddress = pickCertificate(search.data, {
        postcode: "A0 0AA",
        uprn: null,
        addressLine1: "Flat 3, 12 Some Street",
      })
      assert.strictEqual(byAddress?.certificateNumber, "1234-1234-1234-1234-1234")
      const ambiguous = pickCertificate(search.data, {
        postcode: "A0 0AA",
        uprn: null,
        addressLine1: "Flat 9",
      })
      assert.isNull(ambiguous)
    }),
  )

  it.effect("maps certificate data to EpcFacts with a ten-year expiry", () =>
    Effect.gen(function* () {
      const certificate = yield* decode(EpcCertificateResponse, epcCertificate)
      assert.deepStrictEqual<unknown>(toEpcFacts("9999-8888-7777-6666-5555", certificate.data), {
        band: "E",
        currentRating: 50,
        potentialRating: 72,
        certificateNumber: "9999-8888-7777-6666-5555",
        lodgedOn: "2025-04-04",
        expiresOn: "2035-04-04",
        floorAreaSqM: 55,
      })
    }),
  )

  it.effect("rejects an unknown band", () =>
    Effect.gen(function* () {
      const result = yield* Effect.flip(
        decode(EpcCertificateResponse, {
          data: { ...epcCertificate.data, current_energy_efficiency_band: "H" },
        }),
      )
      assert.isTrue(Predicate.isTagged(result, "SchemaError"))
    }),
  )

  it.effect("searches then fetches with a bearer token", () => {
    const calls: Array<RecordedCall> = []
    const client = scriptedHttpClient(
      (call) => ({
        status: 200,
        json: call.url.pathname === "/api/domestic/search" ? epcSearch : epcCertificate,
      }),
      calls,
    )
    return Effect.gen(function* () {
      const epc = yield* EpcRegister.make(Redacted.make("token-123"), "https://epc.example")
      const result = yield* epc.lookup({ postcode: "a0 0aa", uprn: "12457", addressLine1: null })
      assert.strictEqual(result?.value.band, "E")
      assert.strictEqual(calls[0]?.url.searchParams.get("postcode"), "A00AA")
      assert.strictEqual(calls[0]?.headers["authorization"], "Bearer token-123")
      assert.strictEqual(
        calls[1]?.url.searchParams.get("certificate_number"),
        "9999-8888-7777-6666-5555",
      )
    }).pipe(Effect.provide(client))
  })
})

describe("Ofcom Connected Nations", () => {
  it.effect("maps broadband and mobile coverage for the matching UPRN", () =>
    Effect.gen(function* () {
      const broadband = yield* decode(OfcomBroadbandResponse, ofcomBroadband)
      const mobile = yield* decode(OfcomMobileResponse, ofcomMobile)
      assert.deepStrictEqual(
        toBroadbandFacts(broadband, mobile, {
          postcode: "BR1 2WJ",
          uprn: "100020416746",
          addressLine1: null,
        }),
        { maxDownloadMbps: 1000, gigabitAvailable: true, mobileIndoorCoverage: "good" },
      )
    }),
  )

  it.effect("uses the worst address in the postcode when the property is unknown", () =>
    Effect.gen(function* () {
      const broadband = yield* decode(OfcomBroadbandResponse, ofcomBroadband)
      assert.deepStrictEqual(
        toBroadbandFacts(broadband, null, { postcode: "BR1 2WJ", uprn: null, addressLine1: null }),
        { maxDownloadMbps: 80, gigabitAvailable: false, mobileIndoorCoverage: "unknown" },
      )
    }),
  )

  it("grades mobile coverage", () => {
    assert.strictEqual(mobileIndoorCoverage([]), "unknown")
    assert.strictEqual(
      mobileIndoorCoverage([{ EEVoiceIndoor: 2, H3DataIndoor: 1, TFVoiceIndoor: 0 }]),
      "variable",
    )
    assert.strictEqual(mobileIndoorCoverage([{ EEVoiceIndoor: 1, H3DataIndoor: 0 }]), "none")
  })

  it.effect("sends the subscription key per product", () => {
    const calls: Array<RecordedCall> = []
    const client = scriptedHttpClient(
      (call) => ({
        status: 200,
        json: call.url.pathname.startsWith("/broadband") ? ofcomBroadband : ofcomMobile,
      }),
      calls,
    )
    return Effect.gen(function* () {
      const connectivity = yield* Connectivity.make(
        { broadband: Option.some(Redacted.make("bb-key")), mobile: Option.none() },
        "https://ofcom.example",
      )
      const result = yield* connectivity.lookup({
        postcode: "BR1 2WJ",
        uprn: null,
        addressLine1: "1, Tangleberry Close",
      })
      assert.strictEqual(calls.length, 1)
      assert.strictEqual(calls[0]?.url.pathname, "/broadband/coverage/BR12WJ")
      assert.strictEqual(calls[0]?.headers["ocp-apim-subscription-key"], "bb-key")
      assert.strictEqual(result?.value.maxDownloadMbps, 1000)
      assert.isFalse(connectivity.mobileEnabled)
    }).pipe(Effect.provide(client))
  })
})

describe("PropertyData", () => {
  it.effect("decodes asking prices into pence", () =>
    Effect.gen(function* () {
      const response = yield* decode(PropertyDataPricesResponse, propertyDataPrices)
      assert.strictEqual(response.status, "success")
      if (response.status !== "success") return
      const snapshot = toAskingSnapshot("sale", response.postcode, 2, response.data, null)
      assert.strictEqual(snapshot.averagePence, 60_234_500)
      assert.strictEqual(snapshot.rangeLowPence, 53_500_000)
      assert.strictEqual(snapshot.rangeHighPence, 72_500_000)
      assert.strictEqual(snapshot.radiusMiles, 0.14)
      assert.deepStrictEqual(snapshot.listings[0], {
        address: "Flat 4, 12 Gwendwr Road, W14 9BG",
        amountPence: 55_000_000,
        latitude: 51.4912,
        longitude: -0.2134,
        bedrooms: 2,
        propertyType: "flat",
        distanceMiles: 0.05,
        portal: "Rightmove",
      })
    }),
  )

  it.effect("decodes rents with weekly frequency", () => {
    const client = scriptedHttpClient((call) => ({
      status: 200,
      json: call.url.pathname === "/rents" ? propertyDataRents : propertyDataError,
    }))
    return Effect.gen(function* () {
      const market = yield* AskingMarket.make(Redacted.make("pd-key"), "https://pd.example")
      const rents = yield* market.rents({ postcode: "W14 9JH", bedrooms: 2 })
      assert.strictEqual(rents.value.rentFrequency, "weekly")
      assert.strictEqual(rents.value.averagePence, 43_800)
      assert.strictEqual(rents.value.listings[0]?.propertyType, "semi_detached")
      const failure = yield* Effect.flip(market.prices({ postcode: "W14 9JH", bedrooms: null }))
      assert.isTrue(Predicate.isTagged(failure, "IntegrationFailure"))
    }).pipe(Effect.provide(client))
  })

  it.effect("rejects malformed rent units", () =>
    Effect.gen(function* () {
      const bad = {
        ...propertyDataRents,
        data: { long_let: { ...propertyDataRents.data.long_let, unit: "gbp_per_year" } },
      }
      const error = yield* Effect.flip(decode(PropertyDataRentsResponse, bad))
      assert.isTrue(Predicate.isTagged(error, "SchemaError"))
    }),
  )

  it("maps portal labels to property types", () => {
    assert.strictEqual(propertyTypeFromLabel("End of Terrace"), "end_terrace")
    assert.strictEqual(propertyTypeFromLabel("terraced_house"), "terraced")
    assert.strictEqual(propertyTypeFromLabel("detached_house"), "detached")
    assert.strictEqual(propertyTypeFromLabel("houseboat"), "other")
    assert.isNull(propertyTypeFromLabel(null))
  })
})

describe("HM Land Registry Price Paid Data", () => {
  const now = new Date("2025-06-01T12:00:00Z")
  const filter = ppdFilter(now, parsePpdAreas("cm, nw7, bad area"), 5)

  it("parses areas and outward codes", () => {
    assert.deepStrictEqual(parsePpdAreas("SW, w1a ,NW7,, 12"), ["SW", "W1A", "NW7"])
    assert.isTrue(inPpdAreas("CM15 9SR", ["CM"]))
    assert.isFalse(inPpdAreas("CO9 1PH", ["CM"]))
    assert.isTrue(inPpdAreas("NW7 1SP", ["NW7"]))
    assert.isFalse(inPpdAreas("NW71 1SP", ["NW7"]))
  })

  it("parses a recorded row", () => {
    const record = parsePpdLine(pricePaidLines[2])
    assert.strictEqual(record?.price, 434_995)
    assert.strictEqual(record?.saon, "FLAT 27")
    assert.strictEqual(record?.paon, "FELLOW HOUSE, 12")
    assert.isNull(parsePpdLine(pricePaidLines[7]))
    assert.isNull(parsePpdLine(pricePaidLines[8]))
  })

  it("maps rows to market transactions inside the configured areas", () => {
    const operation = ppdLineOperation(pricePaidLines[2], filter)
    assert.deepStrictEqual(operation, {
      action: "upsert",
      row: {
        id: "mt_hmlr_5f5a685f-304f-6453-e063-4804a8c065f1",
        organisationId: null,
        source: "hmlr_ppd",
        providerName: null,
        sourceRecordId: "5F5A685F-304F-6453-E063-4804A8C065F1",
        kind: "sold",
        address: "Flat 27, Fellow House, 12 Maurice Browne Avenue, London",
        postcode: "NW7 1SP",
        outwardCode: "NW7",
        latitude: null,
        longitude: null,
        propertyType: "flat",
        tenure: "leasehold",
        newBuild: true,
        bedrooms: null,
        floorAreaSqFt: null,
        amountPence: 43_499_500,
        rentFrequency: null,
        transactedOn: "2021-06-30",
        attribution:
          "Contains HM Land Registry data © Crown copyright and database right 2025, licensed under the Open Government Licence v3.0.",
      },
    })
    const house = ppdLineOperation(pricePaidLines[0], filter)
    assert.strictEqual(
      house?.action === "upsert" ? house.row.address : "",
      "3, Ashwells Court, Ashwells Road, Pilgrims Hatch, Brentwood",
    )
  })

  it("applies area, category, lookback and change-file rules", () => {
    assert.isNull(ppdLineOperation(pricePaidLines[1], filter))
    assert.isNull(ppdLineOperation(pricePaidLines[3], { ...filter, onOrAfter: null }))
    assert.strictEqual(ppdLineOperation(pricePaidLines[4], filter)?.action, "upsert")
    assert.deepStrictEqual(ppdLineOperation(pricePaidLines[5], filter), {
      action: "delete",
      sourceRecordId: "6A1B2C3D-0000-3333-E063-4804A8C065F1",
    })
    const later = ppdFilter(new Date("2027-12-11T00:00:00Z"), ["CM"], 5)
    assert.isNull(ppdLineOperation(pricePaidLines[0], later))
    assert.deepStrictEqual(ppdLineOperation(pricePaidLines[6], later), {
      action: "delete",
      sourceRecordId: "6A1B2C3D-0000-4444-E063-4804A8C065F1",
    })
  })

  it.effect("streams operations from lines", () =>
    Effect.gen(function* () {
      const operations = yield* Stream.runCollect(
        ppdOperations(Stream.fromIterable(pricePaidLines), filter),
      )
      assert.deepStrictEqual(
        operations.map((operation) => operation.action),
        ["upsert", "upsert", "upsert", "delete", "upsert"],
      )
    }),
  )

  it("lists yearly files for the lookback window", () => {
    assert.deepStrictEqual(ppdImportYears(now, 2), [2023, 2024, 2025])
    assert.strictEqual(ppdCutoffDate(now, 5), "2020-06-01")
    assert.deepStrictEqual(yearlyFiles("https://ppd.example", now, 1), [
      { kind: "yearly", key: "hmlr_ppd:yearly:2024", url: "https://ppd.example/pp-2024.csv" },
      { kind: "yearly", key: "hmlr_ppd:yearly:2025", url: "https://ppd.example/pp-2025.csv" },
    ])
  })

  it.effect("is disabled without areas", () =>
    Effect.gen(function* () {
      const importer = yield* PricePaidImporter
      assert.isFalse(importer.enabled)
      assert.deepStrictEqual(importer.initialFiles(now), [])
    }).pipe(
      Effect.provide(
        PricePaidImporter.layer.pipe(
          Layer.provide(
            Layer.merge(
              envLayer({}),
              scriptedHttpClient(() => ({ status: 500, json: {} })),
            ),
          ),
        ),
      ),
    ),
  )
})

describe("capabilities", () => {
  it("derives states from env presence", () => {
    const states = capabilityStatesFor({
      ppdAreas: ["SW"],
      planningEnabled: false,
      epcConfigured: true,
      ofcomBroadbandConfigured: false,
      ofcomMobileConfigured: true,
      propertyDataConfigured: false,
    })
    const enabled = states.filter((state) => state.enabled).map((state) => state.capability)
    assert.deepStrictEqual(enabled, [
      "own_market_history",
      "geocode",
      "sold_prices",
      "epc",
      "broadband_mobile",
    ])
    assert.strictEqual(states.length, 11)
    assert.isNull(states.find((state) => state.capability === "asking_market")?.provider ?? null)
  })

  it.effect("reads env and builds every adapter without throwing", () =>
    Effect.gen(function* () {
      const states = yield* capabilityStates
      const market = yield* MarketData
      assert.isTrue(states.find((state) => state.capability === "planning_constraints")?.enabled)
      assert.isFalse(states.find((state) => state.capability === "epc")?.enabled)
      assert.isTrue(market.askingMarket.enabled)
      assert.isFalse(market.epc.enabled)
      assert.deepStrictEqual(market.pricePaid.areas, ["SW", "W"])
      const epcError = yield* Effect.flip(
        market.epc.lookup({ postcode: "SW1A 1AA", uprn: null, addressLine1: null }),
      )
      assert.isTrue(Predicate.isTagged(epcError, "ProviderUnavailable"))
    }).pipe(
      Effect.provide(
        MarketData.layer.pipe(
          Layer.provideMerge(
            Layer.merge(
              envLayer({
                EPC_API_TOKEN: "   ",
                PROPERTYDATA_API_KEY: "key",
                MARKET_DATA_PPD_POSTCODE_AREAS: "SW,W",
                MARKET_DATA_PLANNING_ENABLED: "not-a-flag",
              }),
              scriptedHttpClient(() => ({ status: 500, json: {} })),
            ),
          ),
        ),
      ),
    ),
  )
})
