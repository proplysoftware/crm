import { Effect } from "effect"

import { Conflict, PreconditionFailed } from "@proply/contracts/appraisal"
import type { ConflictCode, PreconditionCode } from "@proply/contracts/appraisal"

export const preconditionFailed = (
  code: PreconditionCode,
  message: string,
  details: ReadonlyArray<string> = [],
): Effect.Effect<never, PreconditionFailed> =>
  Effect.fail(new PreconditionFailed({ code, message, details, gates: [], riskCodes: [] }))

export const conflict = (code: ConflictCode, message: string): Effect.Effect<never, Conflict> =>
  Effect.fail(new Conflict({ code, message, existingId: null }))
