import { Context, Effect, Layer } from "effect"

import { auditEvents, Database } from "@proply/db"

import { Ids } from "./ids"

export interface AuditEntry {
  readonly organisationId: string
  readonly actorUserId: string | null
  readonly entityType: string
  readonly entityId: string
  readonly action: string
  readonly detail?: string | null
  readonly restricted?: boolean
}

export class Audit extends Context.Service<
  Audit,
  {
    readonly record: (entry: AuditEntry) => Effect.Effect<void>
  }
>()("@proply/core/platform/Audit") {
  static readonly layer = Layer.effect(
    Audit,
    Effect.gen(function* () {
      const db = yield* Database
      const ids = yield* Ids
      const record = Effect.fn("Audit.record")(function* (entry: AuditEntry) {
        const id = yield* ids.make("audit")
        yield* db
          .insert(auditEvents)
          .values({
            id,
            organisationId: entry.organisationId,
            actorUserId: entry.actorUserId,
            entityType: entry.entityType,
            entityId: entry.entityId,
            action: entry.action,
            detail: entry.detail ?? null,
            restricted: entry.restricted ?? false,
          })
          .pipe(Effect.orDie)
      })
      return Audit.of({ record })
    }),
  )
}
