import { assert, it } from "@effect/vitest"
import { TaskKind } from "@proply/contracts/appraisal"

import { QUEUE_KINDS } from "./tasks"

it("includes every workflow task exactly once in the all-open queue", () => {
  assert.sameMembers([...QUEUE_KINDS.all_open], [...TaskKind.literals])
  assert.equal(new Set(QUEUE_KINDS.all_open).size, QUEUE_KINDS.all_open.length)
})
