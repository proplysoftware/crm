import { Config, Effect } from "effect"
import { limits } from "@proply/contracts/accounting"
import { COMPLIANCE_BODY_LIMIT } from "@proply/contracts/compliance"
import { attachmentBase64Limit } from "@proply/contracts/decants"
import { RENT_LIMITS } from "@proply/contracts/rent-increases"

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

export const requestBodyLimit = (path: string) => {
  const matches = (prefix: string) => path === prefix || path.startsWith(prefix + "/")
  if (matches(API.rpcPaths.compliance) || matches(API.rpcPaths.compliancePortal))
    return COMPLIANCE_BODY_LIMIT
  if (matches("/rpc/rent-increases") || matches("/api/v1/rent-increases"))
    return Math.ceil(RENT_LIMITS.evidenceBytes / 3) * 4 + limits.body
  if (
    privatePath(path) ||
    matches("/rpc/public/rent-increases") ||
    matches("/api/v1/decants") ||
    matches("/api/v1/resident-portal/decants")
  )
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

export const privatePath = (path: string) =>
  path.startsWith("/public/v1/viewings/") ||
  path.startsWith("/public/v1/decants/") ||
  path.startsWith("/public/v1/sign/") ||
  path.startsWith("/public/v1/doc/") ||
  path.startsWith("/public/v1/rent-increases/")
