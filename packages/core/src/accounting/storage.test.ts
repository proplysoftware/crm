import { describe, expect, it } from "vitest"
import { Effect } from "effect"
import { Storage } from "@proply/storage"
import { envLayer } from "../integrations/testing"

describe("optional vault", () => {
  it("boots without a bucket", async () => {
    const result = await Effect.runPromise(
      Effect.gen(function* () {
        return (yield* Storage).enabled
      }).pipe(Effect.provide(Storage.layer), Effect.provide(envLayer({}))),
    )
    expect(result).toBe(false)
  })
})
