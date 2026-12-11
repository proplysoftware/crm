import type { CapabilityState } from "@proply/contracts/appraisal"
import { Context, Effect, Layer } from "effect"

import { capabilityStates } from "./capabilities"
import { EpcRegister } from "./epc"
import { Connectivity } from "./ofcom"
import { PlanningConstraints } from "./planning"
import { Geocoder } from "./postcodes-io"
import { PricePaidImporter } from "./price-paid"
import { AskingMarket } from "./property-data"

export * from "./capabilities"
export {
  EpcCertificateResponse,
  EpcRegister,
  EpcSearchResponse,
  pickCertificate,
  toEpcFacts,
  type EpcSubject,
} from "./epc"
export {
  Connectivity,
  OfcomBroadbandResponse,
  OfcomMobileResponse,
  toBroadbandFacts,
  type ConnectivitySubject,
} from "./ofcom"
export { PlanningConstraints, PlanningEntityPage, toPlanningFacts } from "./planning"
export {
  Geocoder,
  PostcodesIoBulkResponse,
  PostcodesIoLookupResponse,
  type GeocodedPostcode,
} from "./postcodes-io"
export {
  parsePpdAreas,
  parsePpdLine,
  ppdCutoffDate,
  ppdFilter,
  ppdImportYears,
  ppdLineOperation,
  ppdOperation,
  ppdOperations,
  PpdRecord,
  PricePaidImporter,
  toMarketTransaction,
  type MarketTransactionInsert,
  type PpdFile,
  type PpdFilter,
  type PpdOperation,
} from "./price-paid"
export {
  AskingMarket,
  AskingMarketSnapshot,
  PropertyDataPricesResponse,
  PropertyDataRentsResponse,
  type AskingMarketQuery,
} from "./property-data"
export type { MarketDataError, Sourced } from "./shared"

export class MarketData extends Context.Service<
  MarketData,
  {
    readonly capabilities: ReadonlyArray<CapabilityState>
    readonly geocoder: Geocoder["Service"]
    readonly planning: PlanningConstraints["Service"]
    readonly epc: EpcRegister["Service"]
    readonly connectivity: Connectivity["Service"]
    readonly askingMarket: AskingMarket["Service"]
    readonly pricePaid: PricePaidImporter["Service"]
  }
>()("@proply/core/integrations/MarketData") {
  static readonly layerFromAdapters = Layer.effect(
    MarketData,
    Effect.gen(function* () {
      return MarketData.of({
        capabilities: yield* capabilityStates,
        geocoder: yield* Geocoder,
        planning: yield* PlanningConstraints,
        epc: yield* EpcRegister,
        connectivity: yield* Connectivity,
        askingMarket: yield* AskingMarket,
        pricePaid: yield* PricePaidImporter,
      })
    }),
  )

  static readonly adapters = Layer.mergeAll(
    Geocoder.layer,
    PlanningConstraints.layer,
    EpcRegister.layer,
    Connectivity.layer,
    AskingMarket.layer,
    PricePaidImporter.layer,
  )

  static readonly layer = MarketData.layerFromAdapters.pipe(Layer.provideMerge(MarketData.adapters))
}
