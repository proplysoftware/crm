import { Context, Effect, Layer, ManagedRuntime, Schema } from "effect"
import { RpcClient } from "effect/rpc"
import { rpcProtocol } from "./rpc"
import type { RpcClientError } from "effect/rpc/RpcClientError"
import {
  AccountingRpcs,
  Booking,
  SignedFile,
  SigningPage,
  type SigningDecision,
} from "@proply/contracts/accounting"
export type AccountingClient = RpcClient.FromGroup<typeof AccountingRpcs, RpcClientError>
class Accounting extends Context.Service<Accounting, AccountingClient>()(
  "@proply/client/Accounting",
) {}
export const accountingClient = (origin: string) => {
  const runtime = ManagedRuntime.make(
    Layer.effect(Accounting, RpcClient.make(AccountingRpcs)).pipe(
      Layer.provide(rpcProtocol(origin + "/rpc/accounting")),
    ),
  )
  return <A, E>(call: (client: AccountingClient) => Effect.Effect<A, E>, key?: string) =>
    runtime.runPromise(
      Effect.flatMap(Accounting, call).pipe(
        RpcClient.withHeaders(key ? { "idempotency-key": key } : {}),
      ),
    )
}
const Failure = Schema.Struct({ message: Schema.String })
const load = async <A>(url: string, schema: Schema.Decoder<A>, options?: RequestInit) => {
  const res = await fetch(url, {
    ...options,
    cache: "no-store",
    referrerPolicy: "no-referrer",
    credentials: "omit",
  })
  const data: unknown = await res.json()
  if (!res.ok)
    throw new Error(Schema.is(Failure)(data) ? data.message : "Unable to open the document.")
  return Schema.decodeUnknownSync(schema)(data)
}
export const signingClient = (origin: string, token: string) => {
  const path = origin + "/public/v1/"
  const link = path + "sign/" + encodeURIComponent(token)
  return {
    read: () => load(link, SigningPage),
    invoice: () => load(path + "doc/invoice/" + encodeURIComponent(token), SignedFile),
    copy: () => load(path + "doc/" + encodeURIComponent(token), SignedFile),
    submit: (decision: SigningDecision, key: string) =>
      load(link, Booking, {
        method: "POST",
        headers: { "content-type": "application/json", "idempotency-key": key },
        body: JSON.stringify(decision),
      }),
  }
}
