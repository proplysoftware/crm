import { Effect } from "effect"
import { Tasks } from "../platform"
import type { ReviewCase } from "./store"
export const reviewTask = Effect.fn("RentIncrease.task")(function* (
  review: ReviewCase,
  title: string,
  urgent = false,
) {
  const queue = yield* Tasks
  const t = review.source
  yield* queue.create({
    organisationId: t.organisationId,
    branchId: t.branchId,
    kind: "rent_review",
    title: title + " (" + t.reference + ")",
    detail: "/tenancies/rent-increases?tenancyId=" + encodeURIComponent(t.tenancyId),
    dueAt: review.updatedAt,
    urgent,
    assigneeUserId: null,
    valuationId: null,
    instructionId: t.instructionId,
    legKind: "lettings",
    dedupeKey: "rent:" + review.id + ":" + review.version + ":" + title,
  })
})
