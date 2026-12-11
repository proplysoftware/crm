import { Array as Arr, Context, Effect, Layer, Option, Order, Schema } from "effect"

import { DomainEntity, EventAudience } from "@proply/contracts/events"
import { Database, outboxEvents } from "@proply/db"

import { EventBus } from "../realtime"
import { Ids } from "./ids"
import { now } from "./time"

export interface OutboxMessage {
  readonly organisationId: string
  readonly branchId: string | null
  readonly topic: string
  readonly entity: DomainEntity
  readonly entityId: string
  readonly audience?: EventAudience
}

export interface OutboxPayload<A, I extends Schema.Json> {
  readonly schema: Schema.Codec<A, I>
  readonly value: A
}

export interface ClaimedOutboxEvent {
  readonly id: string
  readonly organisationId: string
  readonly branchId: string | null
  readonly topic: string
  readonly audience: EventAudience
  readonly entity: string
  readonly entityId: string
  readonly createdAt: Date
}

const ClaimedRows = Schema.Array(
  Schema.Struct({
    id: Schema.String,
    organisation_id: Schema.String,
    branch_id: Schema.NullOr(Schema.String),
    topic: Schema.String,
    audience: EventAudience,
    entity: Schema.String,
    entity_id: Schema.String,
    created_at: Schema.Date,
  }),
)

const EMPTY_PAYLOAD: Schema.Json = {}

const byCreatedAt = Order.mapInput(Order.Number, (event: ClaimedOutboxEvent) =>
  event.createdAt.getTime(),
)

export class Outbox extends Context.Service<
  Outbox,
  {
    readonly enqueue: <A, I extends Schema.Json>(
      message: OutboxMessage,
      payload?: OutboxPayload<A, I>,
    ) => Effect.Effect<void>
    readonly claim: (limit: number) => Effect.Effect<ReadonlyArray<ClaimedOutboxEvent>>
  }
>()("@proply/core/platform/Outbox") {
  static readonly layer = Layer.effect(
    Outbox,
    Effect.gen(function* () {
      const db = yield* Database
      const ids = yield* Ids
      const sql = db.$client

      const enqueue = Effect.fn("Outbox.enqueue")(function* <A, I extends Schema.Json>(
        message: OutboxMessage,
        payload?: OutboxPayload<A, I>,
      ) {
        const encoded: Schema.Json =
          payload === undefined
            ? EMPTY_PAYLOAD
            : yield* Schema.encodeEffect(payload.schema)(payload.value).pipe(Effect.orDie)
        const id = yield* ids.make("outbox")
        yield* db
          .insert(outboxEvents)
          .values({
            id,
            organisationId: message.organisationId,
            branchId: message.branchId,
            topic: message.topic,
            audience: message.audience ?? "branch",
            entity: message.entity,
            entityId: message.entityId,
            payload: encoded,
          })
          .pipe(Effect.orDie)
      })

      const claim = Effect.fn("Outbox.claim")(function* (limit: number) {
        const claimedAt = yield* now
        const rows = yield* sql`
          UPDATE outbox_events
          SET published_at = ${claimedAt}, attempts = attempts + 1
          WHERE id IN (
            SELECT id FROM outbox_events
            WHERE published_at IS NULL
            ORDER BY created_at
            LIMIT ${limit}
            FOR UPDATE SKIP LOCKED
          )
          RETURNING id, organisation_id, branch_id, topic, audience, entity, entity_id, created_at
        `.pipe(Effect.flatMap(Schema.decodeUnknownEffect(ClaimedRows)), Effect.orDie)
        const claimed = rows.map((row): ClaimedOutboxEvent => ({
          id: row.id,
          organisationId: row.organisation_id,
          branchId: row.branch_id,
          topic: row.topic,
          audience: row.audience,
          entity: row.entity,
          entityId: row.entity_id,
          createdAt: row.created_at,
        }))
        return Arr.sort(claimed, byCreatedAt)
      })

      return Outbox.of({ enqueue, claim })
    }),
  )
}

export const relayOutbox = Effect.fn("Outbox.relay")(function* (limit: number) {
  const outbox = yield* Outbox
  const bus = yield* EventBus
  const events = yield* outbox.claim(limit)
  for (const event of events) {
    const entity = Schema.decodeUnknownOption(DomainEntity)(event.entity)
    if (Option.isNone(entity)) {
      yield* Effect.logWarning("Skipping outbox event with unknown entity", event.entity, event.id)
      continue
    }
    yield* bus.publish({
      kind: "entity.changed",
      entity: entity.value,
      id: event.entityId,
      branchId: event.branchId,
      at: event.createdAt.toISOString(),
      organisationId: event.organisationId,
      audience: event.audience,
      topic: event.topic,
    })
  }
  return events.length
})
