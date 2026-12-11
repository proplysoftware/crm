---
title: Market data integrations
description: Turn on optional property data sources for appraisals, packs and comparables.
---

Every market data source is optional. Set its variables in the root `.env` and restart the API and worker. A missing or empty value turns that source off; screens then use the agency's own records and manual entry. Nothing fails because a source is off.

The admin integrations screen and `GET /api/v1/system/capabilities` show which sources are on.

Provider facts were checked in December 2026. Re-check terms before you rely on them.

## Sources

| Capability                    | Provider                       | Cost                   | Variables                                         | When off                               |
| ----------------------------- | ------------------------------ | ---------------------- | ------------------------------------------------- | -------------------------------------- |
| Own market history            | Proply records                 | Free                   | None                                              | Always on                              |
| Postcode coordinates          | postcodes.io                   | Free, no key           | `POSTCODES_IO_BASE_URL` (optional)                | Always on                              |
| Sold prices                   | HM Land Registry Price Paid    | Free, OGL              | `MARKET_DATA_PPD_POSTCODE_AREAS`                  | Own completions and manual comparables |
| EPC                           | GOV.UK energy performance data | Free, sign-in needed   | `EPC_API_TOKEN`                                   | EPC entered by hand                    |
| Planning constraints          | planning.data.gov.uk           | Free, England only     | `MARKET_DATA_PLANNING_ENABLED` (default `true`)   | Flags entered by hand                  |
| Broadband and mobile coverage | Ofcom Connected Nations        | Free tier, key per API | `OFCOM_BROADBAND_API_KEY`, `OFCOM_MOBILE_API_KEY` | Material information entered by hand   |
| Asking prices and rents       | PropertyData                   | Paid                   | `PROPERTYDATA_API_KEY`                            | Rent evidence from own lets and manual |

Address lookup, the UK House Price Index, competitor listings and council tax bands have no adapter yet. Enter those by hand.

## postcodes.io

Works with no setup. To use your own server, run the open source postcodes.io image and set:

```bash
POSTCODES_IO_BASE_URL=https://postcodes.internal.example
```

Coordinates are postcode level, not building level.

## HM Land Registry Price Paid Data

Covers England and Wales sales. It has no bedroom count or floor area.

1. Pick the postcode areas (`SW`) or outward codes (`NW7`) you work in.
2. Set them as a comma list:

   ```bash
   MARKET_DATA_PPD_POSTCODE_AREAS=SW,W,NW7
   ```

3. Restart the worker. On first start it downloads the yearly files for the lookback period (5 years by default) and keeps only rows in your areas.
4. After that it checks daily and applies each monthly change file once. Additions and changes are upserted and deletions removed, keyed on the Price Paid transaction ID.

Only standard price paid entries (category A) are imported. Packs and proposals that use this data print: "Contains HM Land Registry data © Crown copyright and database right [year], licensed under the Open Government Licence v3.0."

## EPC register

1. Go to the GOV.UK "Get energy performance of buildings data" service.
2. Sign in or create an account with GOV.UK One Login.
3. Copy the bearer token from your account page.
4. Set it:

   ```bash
   EPC_API_TOKEN=your-token
   ```

Proply searches by postcode, matches the property by UPRN or address, and reads the newest certificate. Address fields are not covered by the Open Government Licence: Proply uses them to match and never republishes them.

## Planning constraints

On by default. Proply checks conservation areas, Article 4 directions, tree preservation zones, flood risk zones and green belt at the property's coordinates, plus listed buildings within 50 metres.

Coverage varies by council. When a council has not published Article 4 or tree preservation data, those flags show as unknown rather than "no". To turn the lookups off:

```bash
MARKET_DATA_PLANNING_ENABLED=false
```

## Ofcom broadband and mobile

1. Sign up at [api.ofcom.org.uk](https://api.ofcom.org.uk).
2. Subscribe to the Connected Nations Broadband product and, if you want mobile coverage, the Mobile product. Each product has its own key. The basic tier allows 50,000 requests a month.
3. Set the keys you have:

   ```bash
   OFCOM_BROADBAND_API_KEY=your-broadband-key
   OFCOM_MOBILE_API_KEY=your-mobile-key
   ```

Either key alone works. Proply reports the fastest predicted download speed, whether gigabit is available, and indoor mobile coverage across the four networks.

## PropertyData

Paid, with a 14-day trial. Gives live asking prices, asking rents and the listings behind them.

1. Create an account at propertydata.co.uk and choose an API plan.
2. Copy the API key.
3. Set it:

   ```bash
   PROPERTYDATA_API_KEY=your-key
   ```

Each lookup uses provider credits. Results are cached for 7 days per property.
