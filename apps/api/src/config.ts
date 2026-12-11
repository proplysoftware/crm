import { Config, Effect } from "effect"

export const API = {
  defaultPort: 4000,
  rpcPaths: {
    payouts: "/rpc/payouts",
    ownerPayouts: "/rpc/owner-payouts",
    agency: "/rpc/agency",
    compliance: "/rpc/compliance",
    compliancePortal: "/rpc/compliance-portal",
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

export const privatePath = (path: string) =>
  path.startsWith("/public/v1/viewings/") ||
  path.startsWith("/public/v1/decants/") ||
  path.startsWith("/public/v1/sign/") ||
  path.startsWith("/public/v1/doc/") ||
  path.startsWith("/public/v1/rent-increases/")
