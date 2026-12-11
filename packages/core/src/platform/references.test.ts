import { assert, describe, it } from "@effect/vitest"

import { formatReference } from "./references"

describe("formatReference", () => {
  it("pads the sequence to six digits", () => {
    assert.strictEqual(formatReference("VAL", 1), "VAL-000001")
    assert.strictEqual(formatReference("VAL", 123), "VAL-000123")
    assert.strictEqual(formatReference("INS", 999_999), "INS-999999")
  })

  it("never truncates long sequences", () => {
    assert.strictEqual(formatReference("VAL", 1_234_567), "VAL-1234567")
  })
})
