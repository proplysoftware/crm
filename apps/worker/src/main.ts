import { Effect } from "effect"

const program = Effect.gen(function* () {
  yield* Effect.logInfo("@proply/worker booted (Effect v4 workflows & schedules)")
})

void Effect.runPromise(program)
