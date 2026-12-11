import { Config, Effect } from "effect"
import { limits } from "@proply/contracts/accounting"
import { attachmentBase64Limit } from "@proply/contracts/decants"

export const API = {
  defaultPort: 4000,
  rpcPaths: {
    agency: "/rpc/agency",
    setup: "/rpc/setup",
    public: "/rpc/public",
  },
} as const

export const privatePath = (path: string) =>
  path.startsWith("/public/v1/sign/") ||
  path.startsWith("/public/v1/doc/") ||
  path.startsWith("/public/v1/decants/")

export const requestBodyLimit = (path: string) => {
  const matches = (prefix: string) => path === prefix || path.startsWith(prefix + "/")
  if (privatePath(path) || matches("/api/v1/decants") || matches("/api/v1/resident-portal/decants"))
    return limits.body
  if (matches("/rpc/decants")) return attachmentBase64Limit + limits.body
  if (matches("/rpc/accounting")) return limits.pdf + limits.body
  return Infinity
}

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
