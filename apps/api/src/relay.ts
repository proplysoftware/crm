import { Effect, Layer, Schedule } from "effect"

import { WORKER } from "@proply/core/appraisal"
import { relayOutbox } from "@proply/core/platform"

export const OutboxRelayLive = Layer.effectDiscard(
  relayOutbox(WORKER.outboxBatchSize).pipe(
    Effect.catchCause((cause) => Effect.logError("Outbox relay failed", cause)),
    Effect.repeat(Schedule.spaced(WORKER.outboxPollMs)),
    Effect.forkScoped,
  ),
)
