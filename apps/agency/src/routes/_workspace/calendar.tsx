import { Button } from "@proply/ui/components/button"
import { createFileRoute, useNavigate } from "@tanstack/react-router"

import { useShellPanel } from "@proply/ui/components/app-shell"
import { CalendarWeek } from "@proply/ui/components/calendar-week"

export const Route = createFileRoute("/_workspace/calendar")({
  component: CalendarWeekRoute,
})

function CalendarWeekRoute() {
  const sidebarHost = useShellPanel("Calendar")
  const navigate = useNavigate()
  return (
    <div className="flex h-full flex-col">
      <div className="flex justify-end border-b px-4 py-2">
        <Button
          size="sm"
          variant="outline"
          onClick={() => void navigate({ to: "/viewings", search: { tab: "diary" } })}
        >
          Viewing diary
        </Button>
      </div>
      <CalendarWeek className="min-h-0 flex-1" sidebarHost={sidebarHost} />
    </div>
  )
}
