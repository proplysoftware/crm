import { useQuery } from "@tanstack/react-query"
import { rpc } from "../../lib/rpc"
import { Button } from "@proply/ui/components/button"
import { SettingsSection } from "@proply/ui/components/settings-section"
import { createFileRoute, useNavigate } from "@tanstack/react-router"

import { SalesOverview } from "@proply/ui/components/sales-overview"

import {
  HOME_OVERVIEW_COPY,
  HOME_OVERVIEW_SETTINGS,
  HOME_OVERVIEW_YEARS,
} from "../../data/home-overview"

export const Route = createFileRoute("/_workspace/")({
  component: HomeRoute,
})

function HomeRoute() {
  const navigate = useNavigate()
  const queue = useQuery({
    queryKey: ["viewing", "pending"],
    queryFn: () => rpc.agency((c) => c.ViewingListFollowUps({ dashboard: true })),
    retry: false,
  })
  return (
    <div className="px-4 py-6 sm:px-6">
      {queue.data && (
        <SettingsSection
          className="mb-4"
          title={"Pending viewing follow-ups (" + queue.data.length + ")"}
          description="Your overdue follow-ups and those due in the next seven days."
          action={
            <Button
              size="sm"
              variant="outline"
              onClick={() => void navigate({ to: "/viewings", search: { tab: "follow" } })}
            >
              Review follow-ups
            </Button>
          }
        />
      )}
      <SalesOverview
        copy={HOME_OVERVIEW_COPY}
        currency={HOME_OVERVIEW_SETTINGS.currency}
        title={HOME_OVERVIEW_SETTINGS.title}
        years={HOME_OVERVIEW_YEARS}
      />
    </div>
  )
}
