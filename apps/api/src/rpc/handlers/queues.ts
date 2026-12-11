import { queueList, taskComplete, taskSnooze } from "@proply/core/appraisal/services/queues"

import { type AgencyHandlers, withActor } from "../shared"

export const queueHandlers = {
  QueueList: ({ queue, branchId, assigneeUserId }) =>
    withActor((actor) =>
      queueList(actor, {
        queue,
        ...(branchId === undefined ? {} : { branchId }),
        ...(assigneeUserId === undefined ? {} : { assigneeUserId }),
      }),
    ),
  TaskComplete: ({ taskId, note }) =>
    withActor((actor) => taskComplete(actor, { taskId, ...(note === undefined ? {} : { note }) })),
  TaskSnooze: ({ taskId, until }) => withActor((actor) => taskSnooze(actor, { taskId, until })),
} satisfies Pick<AgencyHandlers, "QueueList" | "TaskComplete" | "TaskSnooze">
