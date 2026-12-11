import { assert, describe, it } from "@effect/vitest"
import { Effect } from "effect"

import { encodeBase32, Ids } from "./ids"

describe("encodeBase32", () => {
  it("encodes bytes with the RFC 4648 lowercase alphabet", () => {
    assert.strictEqual(encodeBase32(new TextEncoder().encode("foobar")), "mzxw6ytboi")
    assert.strictEqual(encodeBase32(new Uint8Array([])), "")
  })
})

describe("Ids", () => {
  it.effect("makes prefixed ids with 128 bits of randomness", () =>
    Effect.gen(function* () {
      const ids = yield* Ids
      const valuation = yield* ids.make("valuation")
      const task = yield* ids.make("task")
      assert.match(valuation, /^val_[a-z2-7]{26}$/)
      assert.match(task, /^task_[a-z2-7]{26}$/)
    }).pipe(Effect.provide(Ids.layer)),
  )

  it.effect("makes long unguessable public tokens", () =>
    Effect.gen(function* () {
      const ids = yield* Ids
      const tokens = yield* Effect.all(Array.from({ length: 50 }, () => ids.token))
      for (const token of tokens) assert.match(token, /^tok_[a-z2-7]{52}$/)
      assert.strictEqual(new Set(tokens).size, tokens.length)
    }).pipe(Effect.provide(Ids.layer)),
  )

  it.effect("test layer is deterministic", () =>
    Effect.gen(function* () {
      const ids = yield* Ids
      assert.strictEqual(yield* ids.make("valuation"), "val_test1")
      assert.strictEqual(yield* ids.token, "tok_test2")
    }).pipe(Effect.provide(Ids.layerTest)),
  )
})
