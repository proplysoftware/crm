import { Schema } from "effect"

export const DomainEntity = Schema.Literals([
  "compliance",
  "sales",
  "property",
  "contact",
  "tenancy",
  "lettings",
  "decant",
  "repair",
  "diary",
  "viewing",
  "key_set",
  "document",
  "ledger",
  "complaint",
  "valuation",
  "instruction",
  "listing",
  "verification",
  "task",
  "pack",
  "report",
])
export type DomainEntity = typeof DomainEntity.Type

export const EventAudience = Schema.Literals(["branch", "restricted"])
export type EventAudience = typeof EventAudience.Type

/**
 * Domain invalidation & realtime events streamed over Effect RPC / SSE
 * (backed by PostgreSQL LISTEN/NOTIFY or the transactional outbox).
 */
export const DomainEvent = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("heartbeat"),
    at: Schema.String,
  }),
  Schema.Struct({
    kind: Schema.Literal("entity.changed"),
    entity: DomainEntity,
    id: Schema.String,
    branchId: Schema.NullOr(Schema.String),
    at: Schema.String,
    organisationId: Schema.optionalKey(Schema.String),
    audience: Schema.optionalKey(EventAudience),
    topic: Schema.optionalKey(Schema.String),
  }),
  Schema.Struct({
    kind: Schema.Literal("chat.message"),
    threadId: Schema.String,
    messageId: Schema.String,
    at: Schema.String,
  }),
])

export type DomainEvent = typeof DomainEvent.Type
