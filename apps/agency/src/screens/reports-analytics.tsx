import { CalendarClockIcon, DownloadIcon } from "lucide-react"
import type React from "react"
import { useState } from "react"

import { Badge } from "@proply/ui/components/badge"
import { Button } from "@proply/ui/components/button"
import { DashboardHeader } from "@proply/ui/components/dashboard-header"
import { DonutLegend } from "@proply/ui/components/donut-legend"
import { Leaderboard } from "@proply/ui/components/leaderboard"
import { PageHeader } from "@proply/ui/components/page-header"
import { RevenueStory } from "@proply/ui/components/revenue-overview"
import { SinceYouLeft } from "@proply/ui/components/since-you-left"
import { StackedExplorer } from "@proply/ui/components/stacked-explorer"
import { toastManager } from "@proply/ui/components/toast"

import {
  AGENCY_DASHBOARD_DAYS,
  ANALYTICS_CONFIG,
  BRANCH_LEADERBOARD,
  BRIEFING_METRICS,
  BRIEFING_PERIODS,
  NEGOTIATOR_LEADERBOARD,
  PORTFOLIO_MIX_SLICES,
  REVENUE_STORY_CHANNELS,
  REVENUE_STORY_DAYS,
  REVENUE_STORY_MOMENTS,
  STACKED_FEE_EXPLORER_DATA,
} from "../data/platform-hubs"

export interface ReportsAnalyticsScreenProps {
  branchId?: string
}

type RankingMode = "negotiators" | "branches"

const GBP_FORMAT: Intl.NumberFormatOptions = {
  style: "currency",
  currency: "GBP",
  maximumFractionDigits: 0,
}

const BRANCH_TITLES: Record<string, string> = {
  all: "All Branches",
  mayfair: "Head Office Mayfair",
  "canary-wharf": "City Centre Canary Wharf",
  kensington: "West End Kensington",
}

function scheduleWeeklyBriefing() {
  toastManager.add({
    title: "Weekly board digest scheduled",
    description: "Sent every Monday at 08:00 GMT to branch directors.",
    type: "info",
  })
}

export function ReportsAnalyticsScreen({
  branchId = "all",
}: ReportsAnalyticsScreenProps): React.ReactElement {
  const [rankingMode, setRankingMode] = useState<RankingMode>("negotiators")
  const branchLabel = BRANCH_TITLES[branchId] ?? "All Branches"

  const handleExportReport = () => {
    toastManager.add({
      title: "Executive report queued",
      description: `Generating RFC-4180 CSV and PDF management pack for ${branchLabel}.`,
      type: "success",
    })
  }

  return (
    <div className="flex flex-col gap-6 p-6">
      <PageHeader
        actions={
          <>
            <Button onClick={scheduleWeeklyBriefing} size="sm" variant="outline">
              <CalendarClockIcon />
              Board digest
            </Button>
            <Button onClick={handleExportReport} size="sm">
              <DownloadIcon />
              Export CSV / PDF
            </Button>
          </>
        }
        badge={
          <Badge size="sm" variant="secondary">
            {branchLabel}
          </Badge>
        }
        description="Executive agency reporting across sales progression, managed rent roll, negotiator performance and office referral receivables."
        title="Reports & Analytics"
      />

      <DashboardHeader
        className="max-w-none"
        currency={ANALYTICS_CONFIG.currency}
        dailyGoal={ANALYTICS_CONFIG.dailyFeeGoalGbp}
        days={AGENCY_DASHBOARD_DAYS}
        defaultRange={30}
        title="Branch fee revenue & instruction velocity"
      />

      <div className="grid gap-6 xl:grid-cols-12">
        <div className="xl:col-span-5">
          <SinceYouLeft
            className="h-full max-w-none"
            defaultPeriod="overnight"
            metrics={BRIEFING_METRICS}
            periods={BRIEFING_PERIODS}
            title="Morning agency briefing"
          />
        </div>
        <div className="xl:col-span-7">
          <StackedExplorer
            className="h-full max-w-none"
            data={STACKED_FEE_EXPLORER_DATA}
            defaultMeasure="fee_revenue"
            defaultSlice="department"
            locale={ANALYTICS_CONFIG.locale}
            title="12-month agency ledger"
          />
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <DonutLegend
          caption="FY 2026 recognised fees"
          className="h-full max-w-none"
          format={GBP_FORMAT}
          locale={ANALYTICS_CONFIG.locale}
          slices={PORTFOLIO_MIX_SLICES}
          title="Portfolio & fee mix"
          totalLabel="Total fees"
        />
        <Leaderboard
          action={
            <div className="flex items-center gap-1 rounded-lg bg-muted p-0.5">
              <Button
                onClick={() => setRankingMode("negotiators")}
                size="xs"
                variant={rankingMode === "negotiators" ? "secondary" : "ghost"}
              >
                Negotiators
              </Button>
              <Button
                onClick={() => setRankingMode("branches")}
                size="xs"
                variant={rankingMode === "branches" ? "secondary" : "ghost"}
              >
                Branches
              </Button>
            </div>
          }
          caption={
            rankingMode === "negotiators"
              ? "Recognised sales and lettings fees YTD"
              : "Branch fee totals across group offices"
          }
          className="h-full max-w-none"
          entries={rankingMode === "negotiators" ? NEGOTIATOR_LEADERBOARD : BRANCH_LEADERBOARD}
          format={GBP_FORMAT}
          locale={ANALYTICS_CONFIG.locale}
          title={rankingMode === "negotiators" ? "Negotiator leaderboard" : "Branch rankings"}
          visible={5}
          youId={rankingMode === "negotiators" ? "cd" : undefined}
        />
      </div>

      <section aria-label="Annotated revenue story" className="overflow-hidden rounded-2xl border">
        <RevenueStory
          channels={REVENUE_STORY_CHANNELS}
          className="h-[720px]"
          days={REVENUE_STORY_DAYS}
          defaultRange="30d"
          moments={REVENUE_STORY_MOMENTS}
          store={ANALYTICS_CONFIG.store}
          user={ANALYTICS_CONFIG.user}
        />
      </section>
    </div>
  )
}
