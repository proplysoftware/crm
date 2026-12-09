import { createFileRoute } from "@tanstack/react-router"

import { useShellPanel } from "@proply/ui/components/app-shell"
import { CalendarWeek } from "@proply/ui/components/calendar-week"

export const Route = createFileRoute("/_workspace/calendar")({
  component: CalendarWeekRoute,
})

function CalendarWeekRoute() {
  const sidebarHost = useShellPanel("Calendar")
  return <CalendarWeek className="h-full" sidebarHost={sidebarHost} />
}
