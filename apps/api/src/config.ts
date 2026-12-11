import { Config, Effect } from "effect"

export const API = {
  defaultPort: 4000,
  rpcPaths: {
    payouts: "/rpc/payouts",
    ownerPayouts: "/rpc/owner-payouts",
    agency: "/rpc/agency",
    setup: "/rpc/setup",
    public: "/rpc/public",
  },
} as const

export const apiPort = Config.Port("API_PORT").pipe(Config.withDefault(API.defaultPort))

export const trustedOrigins: Effect.Effect<ReadonlyArray<string>> = Config.String(
  "PROPLY_TRUSTED_ORIGINS",
).pipe(
  Config.withDefault(""),
  Effect.map((value) =>
    value
      .split(",")
      .map((origin) => origin.trim())
      .filter((origin) => origin.length > 0),
  ),
  Effect.orElseSucceed(() => []),
)
