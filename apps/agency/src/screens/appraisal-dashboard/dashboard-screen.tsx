import type { BranchId, DashboardStats } from "@proply/contracts/appraisal"
import { useQuery } from "@tanstack/react-query"
import { useState } from "react"

import { BarList } from "@proply/ui/components/instruction-bar-list"
import { ErrorAlert } from "@proply/ui/components/instruction-error-alert"
import { PageHeader } from "@proply/ui/components/page-header"
import { SettingsSection } from "@proply/ui/components/settings-section"
import { SelectField } from "@proply/ui/components/settings-select-field"
import { Skeleton } from "@proply/ui/components/skeleton"
import { StatBand, type StatBandItem } from "@proply/ui/components/stat-band"

import { rpc } from "../../lib/rpc"
import { DASHBOARD_PERIODS } from "../instructions/shared/config"
import { describeError } from "../instructions/shared/errors"
import {
  formatDate,
  formatPercent,
  londonToday,
  shiftIsoDate,
  sortedBy,
} from "../instructions/shared/format"
import { parseBranchId, parseIsoDate } from "../instructions/shared/parse"
import { useStaffAccess } from "../instructions/shared/queries"

type PeriodId = (typeof DASHBOARD_PERIODS)[number]["id"]

const ALL_BRANCHES = "all"
const PERCENT = 100

function rateMeter(value: number | null): StatBandItem["meter"] {
  if (value === null) return undefined
  return { filled: Math.round(value), total: PERCENT, tone: "primary" }
}

function periodRange(periodId: PeriodId) {
  const period = DASHBOARD_PERIODS.find((item) => item.id === periodId) ?? DASHBOARD_PERIODS[0]
  const today = londonToday()
  return { from: shiftIsoDate(today, -period.days), to: today }
}

export function AppraisalDashboardScreen() {
  const { workspace } = useStaffAccess()
  const [periodId, setPeriodId] = useState<PeriodId>("30d")
  const [branch, setBranch] = useState<string>(ALL_BRANCHES)

  const range = periodRange(periodId)
  const from = parseIsoDate(range.from)
  const to = parseIsoDate(range.to)
  const branchFilter = branch === ALL_BRANCHES ? null : parseBranchId(branch)
  const branchId: BranchId | null = branchFilter?.ok ? branchFilter.value : null

  const stats = useQuery({
    queryKey: ["dashboardStats", range.from, range.to, branchId],
    queryFn: () => {
      if (!from.ok || !to.ok) throw new Error("Invalid period.")
      return rpc.agency((client) =>
        client.DashboardStats({
          from: from.value,
          to: to.value,
          ...(branchId ? { branchId } : {}),
        }),
      )
    },
  })

  const branchOptions = [
    { value: ALL_BRANCHES, label: "All branches" },
    ...(workspace?.branches ?? []).map((item) => ({ value: item.id, label: item.name })),
  ]
  const loadError = stats.isError ? describeError(stats.error) : null

  return (
    <div className="flex flex-col gap-6 p-6">
      <PageHeader
        actions={
          <>
            <SelectField
              className="w-40"
              hideLabel
              label="Period"
              onValueChange={setPeriodId}
              options={DASHBOARD_PERIODS.map((item) => ({ value: item.id, label: item.label }))}
              size="sm"
              value={periodId}
            />
            <SelectField
              className="w-44"
              hideLabel
              label="Branch"
              onValueChange={setBranch}
              options={branchOptions}
              size="sm"
              value={branch}
            />
          </>
        }
        description={`Valuations from ${formatDate(range.from)} to ${formatDate(range.to)}.`}
        title="Appraisal dashboard"
      />

      {stats.isError ? (
        <ErrorAlert
          message={loadError?.message}
          onRetry={() => void stats.refetch()}
          title={loadError?.title ?? "Could not load the dashboard"}
        />
      ) : stats.isPending ? (
        <div className="flex flex-col gap-4">
          <Skeleton className="h-24 w-full rounded-xl" />
          <Skeleton className="h-24 w-full rounded-xl" />
          <Skeleton className="h-48 w-full rounded-xl" />
        </div>
      ) : (
        <DashboardBody stats={stats.data} />
      )}
    </div>
  )
}

function DashboardBody({ stats }: { stats: DashboardStats }) {
  const volume: StatBandItem[] = [
    { id: "booked", label: "Valuations booked", value: stats.valuationsBooked },
    { id: "packs", label: "Packs sent", value: stats.packsSent },
    { id: "proposals", label: "Proposals published", value: stats.proposalsPublished },
  ]

  const rates: StatBandItem[] = [
    {
      id: "packOpen",
      label: "Pack open rate",
      shortLabel: "Packs opened",
      value: formatPercent(stats.packOpenRatePercent),
      meter: rateMeter(stats.packOpenRatePercent),
    },
    {
      id: "questionnaire",
      label: "Questionnaire completion",
      shortLabel: "Questionnaires",
      value: formatPercent(stats.questionnaireCompletionPercent),
      meter: rateMeter(stats.questionnaireCompletionPercent),
    },
    {
      id: "proposalOpen",
      label: "Proposal open rate",
      shortLabel: "Proposals opened",
      value: formatPercent(stats.proposalOpenRatePercent),
      meter: rateMeter(stats.proposalOpenRatePercent),
    },
    {
      id: "instruction",
      label: "Instruction rate",
      shortLabel: "Instructed",
      value: formatPercent(stats.instructionRatePercent),
      meter: rateMeter(stats.instructionRatePercent),
    },
  ]

  const lost = sortedBy(stats.lostToCompetitors, (left, right) => right.count - left.count)

  return (
    <>
      <StatBand ariaLabel="Volume" items={volume} />
      <StatBand ariaLabel="Conversion rates" items={rates} />
      <div className="grid gap-6 lg:grid-cols-2">
        <SettingsSection
          description="Share of valuations that became instructions."
          title="Does the pack win business?"
        >
          <BarList
            ariaLabel="Instruction rate by pack engagement"
            emptyLabel="Not enough valuations in this period."
            items={[
              {
                id: "opened",
                label: "Owner opened the pack",
                value: stats.instructionRateWithPackOpenedPercent,
                display: formatPercent(stats.instructionRateWithPackOpenedPercent),
              },
              {
                id: "notOpened",
                label: "Owner did not open the pack",
                value: stats.instructionRateWithoutPackOpenedPercent,
                display: formatPercent(stats.instructionRateWithoutPackOpenedPercent),
              },
            ]}
            max={PERCENT}
          />
        </SettingsSection>
        <SettingsSection
          description="Legs marked lost to another agent."
          title="Lost to competitors"
        >
          <BarList
            ariaLabel="Lost to competitors"
            emptyLabel="No legs lost to another agent in this period."
            items={lost.map((entry) => ({
              id: entry.agency,
              label: entry.agency,
              value: entry.count,
              display: String(entry.count),
            }))}
          />
        </SettingsSection>
      </div>
    </>
  )
}
