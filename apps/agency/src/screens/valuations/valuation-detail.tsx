import { ClipboardCheckIcon, FileQuestionIcon } from "lucide-react"
import type React from "react"
import { useState } from "react"

import type { ValuationId } from "@proply/contracts/appraisal"
import { Badge } from "@proply/ui/components/badge"
import { Button } from "@proply/ui/components/button"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@proply/ui/components/empty"
import { RecordOverview, type RecordOverviewTab } from "@proply/ui/components/record-overview"
import { Skeleton } from "@proply/ui/components/skeleton"
import { StatusPill } from "@proply/ui/components/status-dot"

import { type ValuationDialog, ValuationDialogs } from "./action-dialogs"
import { ComparablesTab } from "./comparables-tab"
import { summariseError } from "./errors"
import {
  addressLine,
  branchName,
  formatDate,
  formatSlot,
  staffNames,
  toValuationId,
} from "./format"
import {
  APPOINTMENT_STATUS_META,
  LEAD_SOURCE_LABELS,
  MOVE_REASON_LABELS,
  OUTCOME_META,
  VALUATION_TYPE_LABELS,
} from "./labels"
import { LettingsLegTab, SalesLegTab } from "./leg-tabs"
import { OverviewTab } from "./overview-tab"
import { PackTab } from "./pack-tab"
import { PrepTab } from "./prep-tab"
import { ProposalTab } from "./proposal-tab"
import { useValuation, useWorkspace } from "./queries"
import { VisitTab } from "./visit-tab"

export interface ValuationDetailScreenProps {
  valuationId: string
  onBack: () => void
  onOpenVisit: (valuationId: string) => void
}

const TAB_IDS = [
  "overview",
  "pack",
  "prep",
  "visit",
  "sales",
  "lettings",
  "comparables",
  "proposal",
] as const
type TabId = (typeof TAB_IDS)[number]

function NotFoundState({
  onBack,
  title,
  description,
}: {
  onBack: () => void
  title: string
  description: string
}) {
  return (
    <div className="p-6">
      <Empty className="rounded-2xl border bg-card py-20">
        <EmptyMedia variant="icon">
          <FileQuestionIcon />
        </EmptyMedia>
        <EmptyHeader>
          <EmptyTitle>{title}</EmptyTitle>
          <EmptyDescription>{description}</EmptyDescription>
        </EmptyHeader>
        <Button onClick={onBack} size="sm">
          Back to valuations
        </Button>
      </Empty>
    </div>
  )
}

export function ValuationDetailScreen({
  valuationId,
  onBack,
  onOpenVisit,
}: ValuationDetailScreenProps): React.ReactElement {
  const id = toValuationId(valuationId)
  if (id === null) {
    return (
      <NotFoundState
        description="The link is not valid."
        onBack={onBack}
        title="Valuation not found"
      />
    )
  }
  return (
    <ValuationDetail
      key={id}
      onBack={onBack}
      onOpenVisit={() => onOpenVisit(id)}
      valuationId={id}
    />
  )
}

function ValuationDetail({
  valuationId,
  onBack,
  onOpenVisit,
}: {
  valuationId: ValuationId
  onBack: () => void
  onOpenVisit: () => void
}): React.ReactElement {
  const valuation = useValuation(valuationId)
  const workspace = useWorkspace()
  const [tab, setTab] = useState<TabId>("overview")
  const [dialog, setDialog] = useState<ValuationDialog | null>(null)

  if (valuation.isPending) {
    return (
      <div className="flex flex-col gap-4 p-6">
        <Skeleton className="h-8 w-72" />
        <Skeleton className="h-5 w-48" />
        <Skeleton className="h-64 w-full rounded-xl" />
      </div>
    )
  }
  if (valuation.isError) {
    const summary = summariseError(valuation.error)
    return <NotFoundState description={summary.description} onBack={onBack} title={summary.title} />
  }

  const data = valuation.data
  const tabs: RecordOverviewTab[] = [
    { id: "overview", label: "Overview" },
    { id: "pack", label: "Pack" },
    { id: "prep", label: "Prep" },
    { id: "visit", label: "Visit" },
    ...(data.salesLeg ? [{ id: "sales", label: "Sales leg" }] : []),
    ...(data.lettingsLeg ? [{ id: "lettings", label: "Lettings leg" }] : []),
    { id: "comparables", label: "Comparables" },
    { id: "proposal", label: "Proposal" },
  ]
  const appointment = APPOINTMENT_STATUS_META[data.appointmentStatus]
  const outcome = OUTCOME_META[data.overallOutcome]
  const activeTab = tabs.some((item) => item.id === tab) ? tab : "overview"

  return (
    <>
      <RecordOverview
        actions={
          <Button onClick={onOpenVisit} size="sm" variant="outline">
            <ClipboardCheckIcon />
            Visit capture
          </Button>
        }
        activeTab={activeTab}
        back={{ label: "Valuations", onClick: onBack }}
        badges={
          <>
            <Badge className="font-mono" variant="outline">
              {data.reference}
            </Badge>
            <Badge variant="secondary">{VALUATION_TYPE_LABELS[data.valuationType]}</Badge>
            <StatusPill label={appointment.label} tone={appointment.tone} />
            <StatusPill label={outcome.label} tone={outcome.tone} />
          </>
        }
        onTabChange={(next) => {
          const match = TAB_IDS.find((item) => item === next)
          if (match) setTab(match)
        }}
        properties={[
          { label: "Postcode", value: data.property.address.postcode },
          { label: "Branch", value: branchName(workspace.data, data.branchId) },
          {
            label: "Owners",
            value: data.owners.map((owner) => owner.displayName).join(", ") || "None",
          },
          { label: "Valuers", value: staffNames(workspace.data, data.valuerUserIds) },
          {
            label: "Next visit",
            value: data.nextAppointment
              ? formatSlot(data.nextAppointment.startAt, data.nextAppointment.endAt)
              : "None",
          },
          { label: "Lead", value: LEAD_SOURCE_LABELS[data.leadSource] },
          {
            label: "Moving",
            value: data.moveReason ? MOVE_REASON_LABELS[data.moveReason] : "Not known",
          },
          { label: "Timeframe", value: data.desiredMoveTimeframe ?? "Not known" },
          { label: "Booked", value: formatDate(data.createdAt) },
        ]}
        summary={data.owners.map((owner) => owner.displayName).join(", ")}
        tabs={tabs}
        title={addressLine(data.property.address)}
      >
        {activeTab === "overview" && (
          <OverviewTab
            onOpenDialog={setDialog}
            onOpenVisit={onOpenVisit}
            valuation={data}
            workspace={workspace.data}
          />
        )}
        {activeTab === "pack" && <PackTab valuation={data} />}
        {activeTab === "prep" && <PrepTab valuation={data} />}
        {activeTab === "visit" && <VisitTab onOpenVisit={onOpenVisit} valuation={data} />}
        {activeTab === "sales" && <SalesLegTab valuation={data} workspace={workspace.data} />}
        {activeTab === "lettings" && <LettingsLegTab valuation={data} workspace={workspace.data} />}
        {activeTab === "comparables" && <ComparablesTab valuation={data} />}
        {activeTab === "proposal" && <ProposalTab valuation={data} workspace={workspace.data} />}
      </RecordOverview>
      <ValuationDialogs
        dialog={dialog}
        onClose={() => setDialog(null)}
        valuation={data}
        workspace={workspace.data}
      />
    </>
  )
}
