import { makeAuthClient } from "@proply/auth/client"
import { makeRpcRunners } from "@proply/client/rpc"

export const apiOrigin = import.meta.env.VITE_API_URL ?? "http://localhost:4000"

export const rpc = makeRpcRunners(apiOrigin)

export const residentAuth = makeAuthClient(apiOrigin)
