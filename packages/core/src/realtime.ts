import { Context, Effect, Layer, PubSub, Stream } from "effect"

import type { DomainEvent } from "@proply/contracts/events"

/**
 * In-process realtime event bus. In production, bridge PostgreSQL
 * LISTEN/NOTIFY (or the transactional outbox) into `publish`.
 */
export class EventBus extends Context.Service<
  EventBus,
  {
    readonly publish: (event: DomainEvent) => Effect.Effect<boolean>
    readonly subscribe: Stream.Stream<DomainEvent>
  }
>()("@proply/core/EventBus") {
  static readonly layer = Layer.effect(
    EventBus,
    Effect.gen(function* () {
      const pubsub = yield* PubSub.unbounded<DomainEvent>()
      return EventBus.of({
        publish: (event) => PubSub.publish(pubsub, event),
        subscribe: Stream.fromPubSub(pubsub),
      })
    }),
  )
}
