import type { Coordinates, PlanningFacts } from "@proply/contracts/appraisal"
import { Context, DateTime, Effect, Layer, Schema } from "effect"
import { HttpClientRequest } from "effect/http"
import type { HttpClient } from "effect/http"

import { ATTRIBUTION, MARKET_ENDPOINTS, PLANNING } from "../config"
import { flag } from "../env"
import { notConfigured } from "../errors"
import { executeJson } from "../http"
import { marketClient } from "./shared"
import type { MarketDataError, Sourced } from "./shared"

export const PROVIDER = "planning.data.gov.uk"

export const PlanningEntity = Schema.Struct({
  dataset: Schema.String,
  reference: Schema.optionalKey(Schema.NullOr(Schema.String)),
  name: Schema.optionalKey(Schema.NullOr(Schema.String)),
  "end-date": Schema.optionalKey(Schema.NullOr(Schema.String)),
})
export type PlanningEntity = typeof PlanningEntity.Type

export const PlanningEntityPage = Schema.Struct({
  entities: Schema.Array(PlanningEntity),
})

const isActive =
  (today: string) =>
  (entity: PlanningEntity): boolean => {
    const ended = entity["end-date"]
    return ended === undefined || ended === null || ended === "" || ended > today
  }

const datasetsOf = (entities: ReadonlyArray<PlanningEntity>, today: string): ReadonlySet<string> =>
  new Set(entities.filter(isActive(today)).map((entity) => entity.dataset))

const PARTIAL: ReadonlySet<string> = new Set(PLANNING.partialCoverageDatasets)

const flagFor = (found: ReadonlySet<string>, dataset: string): boolean | null =>
  found.has(dataset) ? true : PARTIAL.has(dataset) ? null : false

export const toPlanningFacts = (
  areaEntities: ReadonlyArray<PlanningEntity>,
  nearbyEntities: ReadonlyArray<PlanningEntity>,
  today: string,
): PlanningFacts => {
  const area = datasetsOf(areaEntities, today)
  const nearby = datasetsOf(nearbyEntities, today)
  return {
    conservationArea: flagFor(area, "conservation-area"),
    listedBuildingNearby: PLANNING.listedBuildingDatasets.some(
      (dataset) => nearby.has(dataset) || area.has(dataset),
    ),
    article4: flagFor(area, "article-4-direction-area"),
    treePreservationZone: flagFor(area, "tree-preservation-zone"),
    floodRiskZone: flagFor(area, "flood-risk-zone"),
    greenBelt: flagFor(area, "green-belt"),
  }
}

const round = (value: number): string => value.toFixed(6)

export const searchSquare = (point: Coordinates, halfSideMetres: number): string => {
  const dLat = halfSideMetres / PLANNING.metresPerDegreeLatitude
  const dLng =
    halfSideMetres / (PLANNING.metresPerDegreeLatitude * Math.cos((point.latitude * Math.PI) / 180))
  const south = round(point.latitude - dLat)
  const north = round(point.latitude + dLat)
  const west = round(point.longitude - dLng)
  const east = round(point.longitude + dLng)
  return `POLYGON((${west} ${south},${east} ${south},${east} ${north},${west} ${north},${west} ${south}))`
}

export class PlanningConstraints extends Context.Service<
  PlanningConstraints,
  {
    readonly provider: string
    readonly enabled: boolean
    readonly lookup: (point: Coordinates) => Effect.Effect<Sourced<PlanningFacts>, MarketDataError>
  }
>()("@proply/core/integrations/PlanningConstraints") {
  static readonly disabled: PlanningConstraints["Service"] = {
    provider: PROVIDER,
    enabled: false,
    lookup: () => Effect.fail(notConfigured(PROVIDER)),
  }

  static readonly make = (
    baseUrl: string,
  ): Effect.Effect<PlanningConstraints["Service"], never, HttpClient.HttpClient> =>
    Effect.gen(function* () {
      const client = yield* marketClient
      const context = { provider: PROVIDER, operation: "lookup" }

      const query = (params: HttpClientRequest.Options.NoUrl["urlParams"]) =>
        executeJson(
          client,
          HttpClientRequest.get(`${baseUrl}/entity.json`, { urlParams: params }).pipe(
            HttpClientRequest.acceptJson,
          ),
          PlanningEntityPage,
          context,
        ).pipe(Effect.map((page) => page.entities))

      const lookup = Effect.fn("PlanningConstraints.lookup")(function* (point: Coordinates) {
        const [areaEntities, nearbyEntities] = yield* Effect.all(
          [
            query({
              latitude: String(point.latitude),
              longitude: String(point.longitude),
              dataset: [...PLANNING.areaDatasets],
              limit: String(PLANNING.maxEntities),
              exclude_field: "geometry,point",
            }),
            query({
              geometry: searchSquare(point, PLANNING.listedBuildingSearchMetres),
              geometry_relation: "intersects",
              dataset: [...PLANNING.listedBuildingDatasets],
              limit: String(PLANNING.maxEntities),
              exclude_field: "geometry,point",
            }),
          ],
          { concurrency: 2 },
        )
        const today = DateTime.formatIsoDateUtc(yield* DateTime.now)
        return {
          value: toPlanningFacts(areaEntities, nearbyEntities, today),
          provider: PROVIDER,
          attribution: ATTRIBUTION.planning,
        }
      })

      return PlanningConstraints.of({ provider: PROVIDER, enabled: true, lookup })
    })

  static readonly layer = Layer.effect(
    PlanningConstraints,
    Effect.gen(function* () {
      const enabled = yield* flag("MARKET_DATA_PLANNING_ENABLED", true)
      return enabled
        ? yield* PlanningConstraints.make(MARKET_ENDPOINTS.planningData)
        : PlanningConstraints.disabled
    }),
  )
}
