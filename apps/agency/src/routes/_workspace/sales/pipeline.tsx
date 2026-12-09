import { createFileRoute } from "@tanstack/react-router"
import { useState } from "react"

import { PipelineToday } from "@proply/ui/components/accounts-crm"

import {
  VALUATION_FOCUS,
  VALUATION_PIPELINE_COPY,
  VALUATION_PIPELINE_SETTINGS,
  VALUATION_STAGES,
  VALUATIONS,
  VALUERS,
} from "../../../data/valuation-pipeline"
import { SectionPanel } from "../../../screens/workspace"

export const Route = createFileRoute("/_workspace/sales/pipeline")({
  component: PipelineRoute,
})

const GREETING_HOURS = { afternoon: 12, evening: 18 } as const

const dateLabel = new Intl.DateTimeFormat(VALUATION_PIPELINE_SETTINGS.locale, {
  weekday: "long",
  day: "numeric",
  month: "long",
})

function greetingFor(date: Date): string {
  const hour = date.getHours()
  if (hour >= GREETING_HOURS.evening) return "Good evening"
  if (hour >= GREETING_HOURS.afternoon) return "Good afternoon"
  return "Good morning"
}

function PipelineRoute() {
  const [now] = useState(() => new Date())
  return (
    <>
      <SectionPanel />
      <PipelineToday
        className="h-full"
        copy={VALUATION_PIPELINE_COPY}
        currency={VALUATION_PIPELINE_SETTINGS.currency}
        currentUserId={VALUATION_PIPELINE_SETTINGS.currentUserId}
        dateLabel={dateLabel.format(now)}
        deals={VALUATIONS}
        focusSheet
        forecastLabel={VALUATION_PIPELINE_SETTINGS.forecastLabel}
        greeting={greetingFor(now)}
        locale={VALUATION_PIPELINE_SETTINGS.locale}
        owners={VALUERS}
        showRail={false}
        signals={VALUATION_FOCUS}
        stages={VALUATION_STAGES}
        target={VALUATION_PIPELINE_SETTINGS.feeTarget}
        workspace="Proply"
      />
    </>
  )
}
