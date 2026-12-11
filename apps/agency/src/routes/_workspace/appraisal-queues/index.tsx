import { createFileRoute } from "@tanstack/react-router"

import {
  AppraisalQueuesScreen,
  DEFAULT_QUEUE,
  isQueueTab,
} from "../../../screens/appraisal-queues/queues-screen"
import { SectionPanel } from "../../../screens/workspace"

export const Route = createFileRoute("/_workspace/appraisal-queues/")({
  validateSearch: (search) => ({
    queue: isQueueTab(search.queue) ? search.queue : DEFAULT_QUEUE,
  }),
  component: AppraisalQueuesRoute,
})

function AppraisalQueuesRoute() {
  const { queue } = Route.useSearch()
  const navigate = Route.useNavigate()
  return (
    <>
      <SectionPanel />
      <AppraisalQueuesScreen
        onQueueChange={(next) => void navigate({ search: { queue: next } })}
        queue={queue}
      />
    </>
  )
}
