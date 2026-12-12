import { Cause, Effect, Exit, Fiber, Layer, Option, Schedule, Schema } from "effect"

import { ACCOUNTING_JOBS, VaultLive } from "@proply/core/accounting"
import { JOBS, WORKER } from "@proply/core/appraisal"
import { APPRAISAL_JOBS, type JobDefinition } from "@proply/core/appraisal/services/jobs"
import { ARREARS_JOBS } from "@proply/core/arrears"
import { decantJob, handoffJob } from "@proply/core/decants"
import { COMPLIANCE_JOB } from "@proply/core/compliance"
import { IntegrationsLive } from "@proply/core/integrations"
import { LETTING_JOB } from "@proply/core/lettings"
import { MAINTENANCE_JOBS } from "@proply/core/maintenance"
import { PAYOUT_JOBS } from "@proply/core/payouts"
import { now, PlatformLive } from "@proply/core/platform"
import { RENT_INCREASE_JOBS, RentReviewBillingLive } from "@proply/core/rent-increases"
import { SALES_JOBS } from "@proply/core/sales"
import { LIFECYCLE_JOBS, LifecycleDependencies } from "@proply/core/tenancy"
import { VIEWING_JOBS } from "@proply/core/viewing"
import { Database, DatabaseLive } from "@proply/db"

const LockRows = Schema.Array(Schema.Struct({ locked: Schema.Boolean }))

const WorkerLive = Layer.mergeAll(
  PlatformLive,
  VaultLive,
  RentReviewBillingLive,
  LifecycleDependencies.live,
).pipe(Layer.provideMerge(IntegrationsLive), Layer.provideMerge(DatabaseLive))

const withAdvisoryLock = <A, E, R>(name: string, effect: Effect.Effect<A, E, R>) =>
  Effect.scoped(
    Effect.gen(function* () {
      const db = yield* Database
      const connection = yield* db.$client.reserve
      const rows = yield* connection
        .execute(
          "SELECT pg_try_advisory_lock($1, hashtext($2)) AS locked",
          [JOBS.lockNamespace, name],
          undefined,
        )
        .pipe(Effect.flatMap(Schema.decodeUnknownEffect(LockRows)))
      if (rows[0]?.locked !== true) return Option.none<A>()
      yield* Effect.addFinalizer(() =>
        connection
          .execute(
            "SELECT pg_advisory_unlock($1, hashtext($2))",
            [JOBS.lockNamespace, name],
            undefined,
          )
          .pipe(Effect.ignore),
      )
      return Option.some(yield* effect)
    }),
  )

const lastRunAt = new Map<string, number>()

const jobs: ReadonlyArray<JobDefinition<unknown, Layer.Success<typeof WorkerLive>>> = [
  ...APPRAISAL_JOBS,
  ...VIEWING_JOBS,
  ...SALES_JOBS,
  LETTING_JOB,
  ...MAINTENANCE_JOBS,
  ...ACCOUNTING_JOBS,
  ...LIFECYCLE_JOBS,
  ...RENT_INCREASE_JOBS,
  decantJob,
  handoffJob,
  ...ARREARS_JOBS,
  ...PAYOUT_JOBS,
  COMPLIANCE_JOB,
]

const tick = Effect.gen(function* () {
  for (const job of jobs) {
    const at = (yield* now).getTime()
    const last = lastRunAt.get(job.name)
    if (last !== undefined && at - last < job.intervalMs) continue
    lastRunAt.set(job.name, at)
    yield* withAdvisoryLock(job.name, job.run).pipe(
      Effect.tap((result) =>
        Option.isSome(result) && result.value > 0
          ? Effect.logInfo(`${job.name} processed ${result.value}`)
          : Effect.void,
      ),
      Effect.catchCause((cause) => Effect.logError(`${job.name} failed`, Cause.pretty(cause))),
    )
  }
})

const program = Effect.gen(function* () {
  yield* Effect.logInfo("@proply/worker started")
  return yield* tick.pipe(Effect.repeat(Schedule.spaced(WORKER.schedulerTickMs)))
}).pipe(Effect.provide(WorkerLive))

const fiber = Effect.runFork(program)

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    Effect.runFork(Fiber.interrupt(fiber))
  })
}

fiber.addObserver((exit) => {
  if (Exit.isFailure(exit) && !Cause.hasInterruptsOnly(exit.cause)) process.exitCode = 1
})
