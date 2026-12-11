import type { CapabilityState, MarketCapability } from "@proply/contracts/appraisal"
import { Effect, Option } from "effect"

import { flag, optionalText } from "../env"
import { PROVIDER as EPC_PROVIDER } from "./epc"
import { PROVIDER as OFCOM_PROVIDER } from "./ofcom"
import { PROVIDER as PLANNING_PROVIDER } from "./planning"
import { PROVIDER as GEOCODE_PROVIDER } from "./postcodes-io"
import { parsePpdAreas, PROVIDER as PPD_PROVIDER } from "./price-paid"
import { PROVIDER as PROPERTY_DATA_PROVIDER } from "./property-data"

export interface MarketCapabilityEnv {
  readonly ppdAreas: ReadonlyArray<string>
  readonly planningEnabled: boolean
  readonly epcConfigured: boolean
  readonly ofcomBroadbandConfigured: boolean
  readonly ofcomMobileConfigured: boolean
  readonly propertyDataConfigured: boolean
}

const state = (
  capability: MarketCapability,
  enabled: boolean,
  provider: string | null,
): CapabilityState => ({
  capability,
  enabled,
  provider: enabled ? provider : null,
  lastError: null,
  lastSuccessAt: null,
})

export const capabilityStatesFor = (env: MarketCapabilityEnv): ReadonlyArray<CapabilityState> => [
  state("own_market_history", true, "proply"),
  state("geocode", true, GEOCODE_PROVIDER),
  state("address_lookup", false, null),
  state("sold_prices", env.ppdAreas.length > 0, PPD_PROVIDER),
  state("house_price_index", false, null),
  state("epc", env.epcConfigured, EPC_PROVIDER),
  state("planning_constraints", env.planningEnabled, PLANNING_PROVIDER),
  state(
    "broadband_mobile",
    env.ofcomBroadbandConfigured || env.ofcomMobileConfigured,
    OFCOM_PROVIDER,
  ),
  state("asking_market", env.propertyDataConfigured, PROPERTY_DATA_PROVIDER),
  state("competitor_listings", false, null),
  state("council_tax_band", false, null),
]

const present = (name: string): Effect.Effect<boolean> =>
  Effect.map(optionalText(name), Option.isSome)

export const readMarketCapabilityEnv: Effect.Effect<MarketCapabilityEnv> = Effect.all({
  ppdAreas: Effect.map(optionalText("MARKET_DATA_PPD_POSTCODE_AREAS"), (raw) =>
    parsePpdAreas(Option.getOrElse(raw, () => "")),
  ),
  planningEnabled: flag("MARKET_DATA_PLANNING_ENABLED", true),
  epcConfigured: present("EPC_API_TOKEN"),
  ofcomBroadbandConfigured: present("OFCOM_BROADBAND_API_KEY"),
  ofcomMobileConfigured: present("OFCOM_MOBILE_API_KEY"),
  propertyDataConfigured: present("PROPERTYDATA_API_KEY"),
})

export const capabilityStates: Effect.Effect<ReadonlyArray<CapabilityState>> = Effect.map(
  readMarketCapabilityEnv,
  capabilityStatesFor,
)
