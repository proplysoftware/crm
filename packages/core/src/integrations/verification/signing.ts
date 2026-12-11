import { createHmac, timingSafeEqual } from "node:crypto"

import { Array as Arr, Option, Order, Predicate, Schema } from "effect"

const byKey = Order.mapInput(Order.String, (entry: readonly [string, unknown]) => entry[0])

const canonical = (value: unknown): string => {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`
  if (Predicate.isObject(value)) {
    const entries = Arr.sort(Object.entries(value), byKey)
    return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${canonical(item)}`).join(",")}}`
  }
  return JSON.stringify(value) ?? "null"
}

const decodeJson = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Unknown))

export const canonicalJson = (body: string): string | null =>
  Option.getOrNull(Option.map(decodeJson(body), canonical))

export const hmacSha256Hex = (secret: string, message: string): string =>
  createHmac("sha256", secret).update(message, "utf8").digest("hex")

export const constantTimeEqual = (left: string, right: string): boolean => {
  const a = Buffer.from(left, "utf8")
  const b = Buffer.from(right, "utf8")
  return a.length === b.length && timingSafeEqual(a, b)
}
