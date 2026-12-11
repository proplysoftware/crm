import { Clock, Effect } from "effect"

import { IsoDateTime } from "@proply/contracts/appraisal"

export const now: Effect.Effect<Date> = Effect.map(Clock.currentTimeMillis, (ms) => new Date(ms))

export const toIso = (instant: Date): IsoDateTime => IsoDateTime.make(instant.toISOString())

export const toIsoOrNull = (instant: Date | null): IsoDateTime | null =>
  instant === null ? null : toIso(instant)

export const nowIso: Effect.Effect<IsoDateTime> = Effect.map(now, toIso)
