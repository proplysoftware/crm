import { Schema } from "effect"

export const HealthResponse = Schema.Struct({
  status: Schema.Literal("ok"),
  service: Schema.String,
  timestamp: Schema.String,
})

export type HealthResponse = typeof HealthResponse.Type

export * from "./events"
