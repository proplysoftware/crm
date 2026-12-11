import { it, expect } from "vitest"
import { Effect } from "effect"
import { Storage } from "@proply/storage"
import { envLayer } from "../integrations/testing"

it("disables archival when the bucket is missing", async () => {
  const enabled = await Effect.runPromise(
    Effect.gen(function* () {
      const storage = yield* Storage
      return storage.enabled
    }).pipe(Effect.provide(Storage.layer), Effect.provide(envLayer({}))),
  )
  expect(enabled).toBe(false)
})
