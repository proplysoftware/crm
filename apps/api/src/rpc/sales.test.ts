import { strict as assert } from "node:assert"
import { Effect, Layer, Option } from "effect"
import { HttpRouter, FetchHttpClient } from "effect/http"
import { RpcClient, RpcSerialization } from "effect/rpc"
import { Sessions } from "@proply/core/platform"
import { SalesLive } from "./sales"
import { scenario } from "@proply/core/sales/fixtures"
import { ServicesTest } from "@proply/core/appraisal/services/test-fixtures"
import { ScenarioServices } from "@proply/core/appraisal/services/test-scenarios"
import { SalesRpcs, SalesResult, OfferDetail, type Command } from "@proply/contracts/sales"
import { Schema } from "effect"
import { test } from "node:test"

test(
  "sales routes share authentication, idempotency, validation and live case state",
  { skip: !process.env["DATABASE_URL"] },
  () =>
    Effect.runPromise(
      scenario((s) =>
        Effect.promise(async () => {
          const session = Layer.succeed(
            Sessions,
            Sessions.of({
              current: (headers) =>
                Effect.succeed(
                  headers.get("authorization") === "test"
                    ? Option.some({
                        userId: s.actor.userId,
                        name: "Test",
                        email: "test@example.test",
                      })
                    : Option.none(),
                ),
            }),
          )
          const app = HttpRouter.toWebHandler(
            SalesLive.pipe(
              Layer.provide(RpcSerialization.layerJson),
              Layer.provide(session),
              Layer.provide(ScenarioServices()),
            ),
            { disableLogger: true },
          )

          const url = "http://localhost"
          const endpoint = url + "/api/v1/sales/offers"
          const call = (
            method: string,
            payload?: Omit<Command<"createOffer">, "_tag">,
            path = endpoint,
          ) =>
            app.handler(
              new Request(path, {
                method,
                headers: {
                  authorization: "test",
                  "content-type": "application/json",
                  "idempotency-key": "rest_create",
                },
                ...(payload ? { body: JSON.stringify(payload) } : {}),
              }),
            )
          try {
            assert.equal((await app.handler(new Request(endpoint))).status, 401)
            const {
              listingId,
              applicantPartyId: partyId,
              amountPence,
              currencyCode,
              fundingType,
            } = s.input
            const body = { listingId, buyer: { partyId }, amountPence, currencyCode, fundingType }
            assert.equal(
              (await call("POST", { ...body, proposedCompletionDate: "2026-02-30" })).status,
              422,
            )
            const response = await call("POST", body)
            const created = Schema.decodeUnknownSync(SalesResult)(await response.json())
            assert.ok(created.offerId)
            const offerId = created.offerId
            assert.equal(response.status, 200, JSON.stringify(created))
            assert.deepEqual(await (await call("POST", body)).json(), created)
            assert.equal((await call("POST", { ...body, amountPence: 100 })).status, 409)
            assert.equal(
              (await (await call("GET", undefined, endpoint + "?limit=2")).json()).items.length,
              1,
            )
            const item = Schema.decodeUnknownSync(OfferDetail)(
              await (await call("GET", undefined, endpoint + "/" + offerId)).json(),
            )
            assert.equal(item.offer.id, created.offerId)
            const transport: typeof globalThis.fetch = async (request, options) => {
              const req = new Request(request, options)
              req.headers.set("authorization", "test")
              return app.handler(req)
            }
            const protocol = RpcClient.layerProtocolHttp({ url: url + "/rpc/sales" }).pipe(
              Layer.provide(FetchHttpClient.layer),
              Layer.provide(RpcSerialization.layerJson),
            )
            await Effect.runPromise(
              Effect.gen(function* () {
                const rpc = yield* RpcClient.make(SalesRpcs)
                const catalog = yield* rpc.SalesCatalog({})
                assert.equal(catalog.listings[0]?.id, listingId)
                assert.equal((yield* rpc.SalesListOffers({})).items[0]?.id, offerId)
                yield* rpc.SalesExecute({
                  command: { _tag: "relayOfferToVendor", offerId, reference: "Written notice" },
                  expectedVersion: 1,
                  idempotencyKey: "rpc_relay",
                })
                assert.equal(
                  (yield* rpc.SalesGetOffer({ offerId })).offer.status,
                  "relayed_to_vendor",
                )
              }).pipe(
                Effect.scoped,
                Effect.provide(protocol),
                Effect.provideService(FetchHttpClient.Fetch, transport),
              ),
            )
          } finally {
            await app.dispose()
          }
        }),
      ).pipe(Effect.provide(ServicesTest)),
    ),
)
