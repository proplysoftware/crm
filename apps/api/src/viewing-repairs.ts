import { Effect } from "effect"
import { makeRaiseLocksmith } from "@proply/core/viewing"

export const raiseLocksmith = makeRaiseLocksmith(() =>
  Effect.fail("Maintenance intake unavailable"),
)
