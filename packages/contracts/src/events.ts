import { Schema } from "effect"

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
    entity: Schema.Literals([
      "property",
      "contact",
      "tenancy",
      "repair",
      "diary",
      "document",
      "ledger",
    ]),
    id: Schema.String,
    branchId: Schema.NullOr(Schema.String),
    at: Schema.String,
  }),
  Schema.Struct({
    kind: Schema.Literal("chat.message"),
    threadId: Schema.String,
    messageId: Schema.String,
    at: Schema.String,
  }),
])

export type DomainEvent = typeof DomainEvent.Type
