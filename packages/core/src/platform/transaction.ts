import { Context, Effect, Layer } from "effect"
import { SqlError } from "effect/sql/SqlError"

import { Database } from "@proply/db"

const isSqlError = (error: unknown): error is SqlError => error instanceof SqlError

export class Transaction extends Context.Service<
  Transaction,
  {
    readonly run: <A, E, R>(effect: Effect.Effect<A, E, R>) => Effect.Effect<A, E, R>
  }
>()("@proply/core/platform/Transaction") {
  static readonly layer = Layer.effect(
    Transaction,
    Effect.gen(function* () {
      const db = yield* Database
      return Transaction.of({
        run: <A, E, R>(effect: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> =>
          Effect.catchIf(db.$client.withTransaction(effect), isSqlError, (error) =>
            Effect.die(error),
          ),
      })
    }),
  )

  static readonly layerTest = Layer.succeed(
    Transaction,
    Transaction.of({ run: (effect) => effect }),
  )
}
