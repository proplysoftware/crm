import { createFileRoute } from "@tanstack/react-router"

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
  return (
    <div className="px-4 py-6 sm:px-6">
      <SalesOverview
        copy={HOME_OVERVIEW_COPY}
        currency={HOME_OVERVIEW_SETTINGS.currency}
        title={HOME_OVERVIEW_SETTINGS.title}
        years={HOME_OVERVIEW_YEARS}
      />
    </div>
  )
}
