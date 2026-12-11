import {
  Building2Icon,
  CheckCircle2Icon,
  EyeIcon,
  FileSignatureIcon,
  LayersIcon,
  PlusIcon,
  ScaleIcon,
  SparklesIcon,
  TrendingUpIcon,
} from "lucide-react"
import type React from "react"
import { useCallback, useMemo, useState } from "react"
import { Badge } from "@proply/ui/components/badge"
import { Button } from "@proply/ui/components/button"
import { Card, CardDescription, CardHeader, CardPanel, CardTitle } from "@proply/ui/components/card"
import {
  DataTable,
  type DataTableColumnDef,
  DataTableColumnHeader,
  type SortingState,
} from "@proply/ui/components/data-table"
import { Funnel } from "@proply/ui/components/funnel"
import { InkStamp, StampSurface } from "@proply/ui/components/ink-stamp"
import { MetricCard } from "@proply/ui/components/metric-card"
import { PageHeader } from "@proply/ui/components/page-header"
import { SavedViews } from "@proply/ui/components/saved-views"
import { SignaturePad } from "@proply/ui/components/signature-pad"
import { Tabs, TabsList, TabsPanel, TabsTab } from "@proply/ui/components/tabs"
import { toastManager } from "@proply/ui/components/toast"
import { VersusTable, type VersusGroup } from "@proply/ui/components/versus-table"
import {
  COMPETITOR_SIGNALS,
  type ComparableEvidenceRecord,
  type CompetitorSignalRecord,
  computeGrossYieldBps,
  type DualLegValuationRecord,
  formatGbpFromPence,
  formatYieldFromBps,
  INITIAL_DUAL_VALUATIONS,
  LETTINGS_SERVICE_LABELS,
  type OverallValuationOutcome,
  SALES_AGENCY_LABELS,
  SHARED_COMPARABLES,
  VALUATION_FUNNEL_STEPS,
  VALUATION_METRIC_RANGES,
  VALUATION_METRIC_SERIES,
  VALUATION_SAVED_VIEWS,
  VALUATION_SCOPE_LABELS,
  VALUATION_VIEW_ISSUES,
  type ValuationLegStatus,
  WORKFLOW_CONFIG,
} from "../data/blueprint-workflows"

export interface ValuationsHubScreenProps {
  branchId?: string
}

const DEFAULT_ADDED_RENT_RATIO = 0.0036
const DEFAULT_ADDED_SALE_MULTIPLIER = 260
const DEFAULT_NET_PROCEEDS_RATIO = 0.98
const DEFAULT_ANNUAL_NET_RATIO = 0.85

function legBadgeVariant(
  status: ValuationLegStatus,
): "success" | "info" | "warning" | "destructive" | "secondary" | "outline" {
  if (status === "instructed") return "success"
  if (status === "awaiting_response") return "info"
  if (status === "deferred") return "warning"
  if (status === "lost" || status === "cancelled") return "destructive"
  if (status === "completed") return "secondary"
  return "outline"
}

function outcomeLabel(outcome: OverallValuationOutcome): string {
  switch (outcome) {
    case "instructed_both":
      return "Dual Instructed"
    case "instructed_sales":
      return "Sales Instructed"
    case "instructed_lettings":
      return "Lettings Instructed"
    case "partially_instructed":
      return "Partial Dual"
    case "awaiting_response":
      return "Proposal Viewed"
    case "lost":
      return "Lost"
    case "cancelled":
      return "Cancelled"
    default:
      return "Open"
  }
}

function deriveOverallOutcome(record: DualLegValuationRecord): OverallValuationOutcome {
  const s = record.salesLeg?.legStatus
  const l = record.lettingsLeg?.legStatus
  if (s === "instructed" && l === "instructed") return "instructed_both"
  if (s === "instructed" && l) return "partially_instructed"
  if (l === "instructed" && s) return "partially_instructed"
  if (s === "instructed") return "instructed_sales"
  if (l === "instructed") return "instructed_lettings"
  if (s === "awaiting_response" || l === "awaiting_response") return "awaiting_response"
  return "open"
}

function stampMetaFor(record: DualLegValuationRecord): {
  label: string
  caption: string
  tone: "emerald" | "sky" | "violet" | "amber"
} {
  if (record.overallOutcome === "instructed_both") {
    return {
      label: "DUAL MANDATE",
      caption: `${record.reference} SALES + LETTINGS`,
      tone: "emerald",
    }
  }
  if (
    record.overallOutcome === "instructed_sales" ||
    record.overallOutcome === "instructed_lettings" ||
    record.overallOutcome === "partially_instructed" ||
    record.tobSigned
  ) {
    return {
      label: "INSTRUCTED",
      caption: record.coolingOffWaived
        ? `${record.reference} WAIVER SIGNED`
        : `${record.reference} TOB EXECUTED`,
      tone: "violet",
    }
  }
  return {
    label: "PROPOSAL VIEWED",
    caption: `${record.proposalViewCount} OWNER OPENS`,
    tone: "sky",
  }
}

interface ValuationColumnHandlers {
  onAddMissingLeg: (id: string) => void
  onInstructLegs: (id: string, legs: readonly ("sales" | "lettings")[]) => void
}

function createValuationColumns(
  handlers: ValuationColumnHandlers,
): DataTableColumnDef<DualLegValuationRecord>[] {
  return [
    {
      accessorKey: "propertyAddress",
      header: ({ column }) => <DataTableColumnHeader column={column} title="Property & Owner" />,
      cell: ({ row }) => {
        const item = row.original
        return (
          <div className="flex flex-col gap-0.5">
            <div className="flex items-center gap-2">
              <span className="font-medium text-sm">{item.propertyAddress}</span>
              <Badge size="sm" variant="outline">
                {item.reference}
              </Badge>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-muted-foreground text-xs">
              <span>{item.ownerName}</span>
              <span>{item.postcode}</span>
            </div>
          </div>
        )
      },
    },
    {
      accessorKey: "valuationType",
      header: "Scope",
      cell: ({ row }) => {
        const item = row.original
        return (
          <div className="flex flex-col items-start gap-1">
            <Badge
              size="sm"
              variant={item.valuationType === "sales_and_lettings" ? "info" : "secondary"}
            >
              {VALUATION_SCOPE_LABELS[item.valuationType]}
            </Badge>
            {item.estimatedGrossYieldBps !== null && (
              <span className="text-muted-foreground text-xs tabular-nums">
                {formatYieldFromBps(item.estimatedGrossYieldBps)} gross yield
              </span>
            )}
          </div>
        )
      },
    },
    {
      id: "salesLeg",
      header: "Sales Leg",
      cell: ({ row }) => {
        const leg = row.original.salesLeg
        if (!leg) {
          return <span className="text-muted-foreground text-xs">Not scoped</span>
        }
        return (
          <div className="flex flex-col items-start gap-1">
            <span className="font-medium text-sm tabular-nums">
              {formatGbpFromPence(leg.recommendedPricePence)}
            </span>
            <div className="flex items-center gap-1.5">
              <Badge size="sm" variant={legBadgeVariant(leg.legStatus)}>
                {leg.legStatus.replaceAll("_", " ")}
              </Badge>
              <span className="text-muted-foreground text-xs">{leg.feePercent}%</span>
            </div>
          </div>
        )
      },
    },
    {
      id: "lettingsLeg",
      header: "Lettings Leg",
      cell: ({ row }) => {
        const leg = row.original.lettingsLeg
        if (!leg) {
          return <span className="text-muted-foreground text-xs">Not scoped</span>
        }
        return (
          <div className="flex flex-col items-start gap-1">
            <span className="font-medium text-sm tabular-nums">
              {formatGbpFromPence(leg.recommendedRentPcmPence)} pcm
            </span>
            <div className="flex items-center gap-1.5">
              <Badge size="sm" variant={legBadgeVariant(leg.legStatus)}>
                {leg.legStatus.replaceAll("_", " ")}
              </Badge>
              <span className="text-muted-foreground text-xs">EPC {leg.epcRating}</span>
            </div>
          </div>
        )
      },
    },
    {
      accessorKey: "proposalViewCount",
      header: "Engagement",
      cell: ({ row }) => {
        const item = row.original
        return (
          <div className="flex flex-col gap-0.5 text-xs">
            <span className="inline-flex items-center gap-1 font-medium tabular-nums">
              <EyeIcon className="size-3 text-muted-foreground" />
              {item.proposalViewCount} opens
            </span>
            <span className="text-muted-foreground">
              {item.proposalLastViewedAt ?? "Not sent yet"}
            </span>
          </div>
        )
      },
    },
    {
      id: "actions",
      header: "Leg Actions",
      cell: ({ row }) => {
        const item = row.original
        const canAddLettings = item.salesLeg !== null && item.lettingsLeg === null
        const canAddSales = item.lettingsLeg !== null && item.salesLeg === null
        const canInstructSales = item.salesLeg !== null && item.salesLeg.legStatus !== "instructed"
        const canInstructLettings =
          item.lettingsLeg !== null && item.lettingsLeg.legStatus !== "instructed"

        return (
          <div
            className="flex flex-wrap items-center gap-1.5"
            onClick={(event) => event.stopPropagation()}
          >
            {canAddLettings && (
              <Button onClick={() => handlers.onAddMissingLeg(item.id)} size="xs" variant="outline">
                <PlusIcon />
                Add Lettings Leg
              </Button>
            )}
            {canAddSales && (
              <Button onClick={() => handlers.onAddMissingLeg(item.id)} size="xs" variant="outline">
                <PlusIcon />
                Add Sales Leg
              </Button>
            )}
            {canInstructSales && canInstructLettings ? (
              <Button
                onClick={() => handlers.onInstructLegs(item.id, ["sales", "lettings"])}
                size="xs"
              >
                Instruct Both
              </Button>
            ) : null}
            {canInstructSales && (
              <Button
                onClick={() => handlers.onInstructLegs(item.id, ["sales"])}
                size="xs"
                variant="secondary"
              >
                Instruct Sales
              </Button>
            )}
            {canInstructLettings && (
              <Button
                onClick={() => handlers.onInstructLegs(item.id, ["lettings"])}
                size="xs"
                variant="secondary"
              >
                Instruct Lettings
              </Button>
            )}
            {!canInstructSales && !canInstructLettings && (
              <Badge size="sm" variant="success">
                {outcomeLabel(item.overallOutcome)}
              </Badge>
            )}
          </div>
        )
      },
    },
  ]
}

const COMPARABLE_COLUMNS: DataTableColumnDef<ComparableEvidenceRecord>[] = [
  {
    accessorKey: "address",
    header: "Comparable Property",
    cell: ({ row }) => (
      <div className="flex flex-col gap-0.5">
        <span className="font-medium text-sm">{row.original.address}</span>
        <span className="text-muted-foreground text-xs">{row.original.postcode}</span>
      </div>
    ),
  },
  {
    accessorKey: "kind",
    header: "Evidence Type",
    cell: ({ row }) => (
      <Badge size="sm" variant={row.original.kind === "sold" ? "info" : "success"}>
        {row.original.kind === "sold" ? "Sold Evidence" : "Let Evidence"}
      </Badge>
    ),
  },
  {
    accessorKey: "achievedAmountPence",
    header: "Achieved Value",
    cell: ({ row }) => (
      <span className="font-medium text-sm tabular-nums">
        {formatGbpFromPence(row.original.achievedAmountPence)}
        {row.original.kind === "let" ? " pcm" : ""}
      </span>
    ),
  },
  {
    accessorKey: "floorAreaSqFt",
    header: "Spec",
    cell: ({ row }) => (
      <div className="flex flex-col text-xs">
        <span>
          {row.original.bedrooms} bed {row.original.propertyType}
        </span>
        <span className="text-muted-foreground tabular-nums">
          {row.original.floorAreaSqFt} sq ft (EPC {row.original.epcBand})
        </span>
      </div>
    ),
  },
  {
    accessorKey: "source",
    header: "Source & Date",
    cell: ({ row }) => (
      <div className="flex flex-col text-xs">
        <span>{row.original.source}</span>
        <span className="text-muted-foreground">{row.original.dateCompleted}</span>
      </div>
    ),
  },
  {
    accessorKey: "linkedToFttPack",
    header: "Shared Scope",
    cell: ({ row }) => (
      <div className="flex flex-wrap items-center gap-1.5">
        <Badge size="sm" variant="outline">
          {row.original.linkedValuationRef}
        </Badge>
        {row.original.linkedToFttPack && (
          <Badge size="sm" variant="info">
            WF-09 FTT Pack
          </Badge>
        )}
      </div>
    ),
  },
]

interface SignalColumnConfig {
  reapproachedIds: Record<string, boolean>
  onReapproach: (signal: CompetitorSignalRecord) => void
}

function createSignalColumns(
  config: SignalColumnConfig,
): DataTableColumnDef<CompetitorSignalRecord>[] {
  return [
    {
      accessorKey: "propertyAddress",
      header: "Prospect Property",
      cell: ({ row }) => (
        <div className="flex flex-col gap-0.5">
          <span className="font-medium text-sm">{row.original.propertyAddress}</span>
          <div className="flex items-center gap-2 text-muted-foreground text-xs">
            <span>{row.original.ownerName}</span>
            <span>{row.original.postcode}</span>
          </div>
        </div>
      ),
    },
    {
      accessorKey: "signalType",
      header: "Market Signal",
      cell: ({ row }) => (
        <div className="flex flex-col items-start gap-1">
          <Badge
            size="sm"
            variant={row.original.reapproachPriority === "urgent" ? "destructive" : "warning"}
          >
            {row.original.signalType.replaceAll("_", " ")}
          </Badge>
          <span className="text-muted-foreground text-xs">{row.original.competitorAgency}</span>
        </div>
      ),
    },
    {
      accessorKey: "listedPricePence",
      header: "Current Asking",
      cell: ({ row }) => (
        <div className="flex flex-col text-xs tabular-nums">
          <span className="font-medium text-sm">
            {formatGbpFromPence(row.original.listedPricePence)}
            {row.original.marketKind === "letting" ? " pcm" : ""}
          </span>
          <span className="text-muted-foreground">{row.original.daysOnMarket} days on market</span>
        </div>
      ),
    },
    {
      accessorKey: "recommendedAngle",
      header: "Re-Approach Pitch",
      cell: ({ row }) => (
        <p className="max-w-xs text-pretty text-xs">{row.original.recommendedAngle}</p>
      ),
    },
    {
      id: "reapproach",
      header: "Action",
      cell: ({ row }) => {
        const sent = Boolean(config.reapproachedIds[row.original.id])
        return (
          <Button
            disabled={sent}
            onClick={() => config.onReapproach(row.original)}
            size="xs"
            variant={sent ? "outline" : "default"}
          >
            {sent ? "Queued" : "Launch Re-Approach"}
          </Button>
        )
      },
    },
  ]
}

export function ValuationsHubScreen({
  branchId = "all",
}: ValuationsHubScreenProps): React.ReactElement {
  const [valuations, setValuations] = useState<DualLegValuationRecord[]>(INITIAL_DUAL_VALUATIONS)
  const [activeTab, setActiveTab] = useState<string>("appraisals")
  const [selectedId, setSelectedId] = useState<string>(INITIAL_DUAL_VALUATIONS[0]?.id ?? "")
  const [sorting, setSorting] = useState<SortingState>([])
  const [stampCounter, setStampCounter] = useState<number>(1)
  const [reapproachedIds, setReapproachedIds] = useState<Record<string, boolean>>({})

  const scopedValuations = useMemo(
    () => valuations.filter((v) => branchId === "all" || v.branchId === branchId),
    [valuations, branchId],
  )

  const scopedSignals = useMemo(
    () => COMPETITOR_SIGNALS.filter((s) => branchId === "all" || s.branchId === branchId),
    [branchId],
  )

  const selectedValuation = useMemo(
    () => scopedValuations.find((v) => v.id === selectedId) ?? scopedValuations[0] ?? valuations[0],
    [scopedValuations, selectedId, valuations],
  )

  const handleAddMissingLeg = useCallback((id: string) => {
    let addedLabel = ""
    let address = ""
    setValuations((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item
        address = item.propertyAddress
        if (!item.lettingsLeg && item.salesLeg) {
          addedLabel = "Lettings"
          const recRent =
            Math.round(
              (item.salesLeg.recommendedPricePence * DEFAULT_ADDED_RENT_RATIO) /
                WORKFLOW_CONFIG.pencePerPound,
            ) * WORKFLOW_CONFIG.pencePerPound
          const annualRent = recRent * WORKFLOW_CONFIG.monthsPerYear
          const next: DualLegValuationRecord = {
            ...item,
            valuationType: "sales_and_lettings",
            estimatedGrossYieldBps: computeGrossYieldBps(
              annualRent,
              item.salesLeg.recommendedPricePence,
            ),
            lettingsLeg: {
              valuer: "Priya Shah",
              legStatus: "completed",
              lowRentPcmPence: Math.round(recRent * 0.94),
              highRentPcmPence: Math.round(recRent * 1.06),
              recommendedRentPcmPence: recRent,
              serviceLevel: "fully_managed",
              managementFeePercent: 12,
              setupFeePence: 65000,
              annualNetIncomePence: Math.round(annualRent * DEFAULT_ANNUAL_NET_RATIO),
              epcRating: "C",
              complianceGaps: ["CP12 and EICR pre-let check queued"],
            },
          }
          return { ...next, overallOutcome: deriveOverallOutcome(next) }
        }
        if (!item.salesLeg && item.lettingsLeg) {
          addedLabel = "Sales"
          const recSale =
            Math.round(
              (item.lettingsLeg.recommendedRentPcmPence * DEFAULT_ADDED_SALE_MULTIPLIER) /
                WORKFLOW_CONFIG.pencePerPound,
            ) * WORKFLOW_CONFIG.pencePerPound
          const annualRent =
            item.lettingsLeg.recommendedRentPcmPence * WORKFLOW_CONFIG.monthsPerYear
          const next: DualLegValuationRecord = {
            ...item,
            valuationType: "sales_and_lettings",
            estimatedGrossYieldBps: computeGrossYieldBps(annualRent, recSale),
            salesLeg: {
              valuer: "Oliver Grant",
              legStatus: "completed",
              lowPricePence: Math.round(recSale * 0.95),
              highPricePence: Math.round(recSale * 1.05),
              recommendedPricePence: recSale,
              ownerExpectationPence: recSale,
              agencyType: "sole",
              feePercent: 1.5,
              contractWeeks: 16,
              netProceedsPence: Math.round(recSale * DEFAULT_NET_PROCEEDS_RATIO),
              complianceNote: "Material Info Part A and title check queued",
            },
          }
          return { ...next, overallOutcome: deriveOverallOutcome(next) }
        }
        return item
      }),
    )
    if (addedLabel) {
      setSelectedId(id)
      setStampCounter((c) => c + 1)
      toastManager.add({
        title: `${addedLabel} leg added`,
        description: `${address} upgraded in place to Sales & Lettings dual appraisal.`,
        type: "success",
      })
    }
  }, [])

  const handleInstructLegs = useCallback((id: string, legs: readonly ("sales" | "lettings")[]) => {
    let targetAddress = ""
    setValuations((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item
        targetAddress = item.propertyAddress
        const nextSales =
          legs.includes("sales") && item.salesLeg
            ? { ...item.salesLeg, legStatus: "instructed" as const }
            : item.salesLeg
        const nextLettings =
          legs.includes("lettings") && item.lettingsLeg
            ? { ...item.lettingsLeg, legStatus: "instructed" as const }
            : item.lettingsLeg
        const next: DualLegValuationRecord = {
          ...item,
          salesLeg: nextSales,
          lettingsLeg: nextLettings,
          tobSigned: true,
        }
        return { ...next, overallOutcome: deriveOverallOutcome(next) }
      }),
    )
    setSelectedId(id)
    setStampCounter((c) => c + 1)
    toastManager.add({
      title: legs.length === 2 ? "Dual mandate instructed" : "Instruction leg created",
      description: `${targetAddress} converted to active instruction draft and off-market listing.`,
      type: "success",
    })
  }, [])

  const handleToggleCoolingOff = useCallback((id: string) => {
    setValuations((prev) =>
      prev.map((item) =>
        item.id === id ? { ...item, coolingOffWaived: !item.coolingOffWaived } : item,
      ),
    )
  }, [])

  const handleTobSigned = useCallback((id: string, ownerName: string) => {
    setValuations((prev) =>
      prev.map((item) => (item.id === id ? { ...item, tobSigned: true } : item)),
    )
    setStampCounter((c) => c + 1)
    toastManager.add({
      title: "Terms of Business signed",
      description: `E-signature recorded for ${ownerName}; AML and HM Land Registry checks unlocked.`,
      type: "success",
    })
  }, [])

  const handleReapproach = useCallback((signal: CompetitorSignalRecord) => {
    setReapproachedIds((prev) => ({ ...prev, [signal.id]: true }))
    toastManager.add({
      title: "Re-approach campaign queued",
      description: `Updated comparable report prepared for ${signal.ownerName}.`,
      type: "info",
    })
  }, [])

  const valuationColumns = useMemo(
    () =>
      createValuationColumns({
        onAddMissingLeg: handleAddMissingLeg,
        onInstructLegs: handleInstructLegs,
      }),
    [handleAddMissingLeg, handleInstructLegs],
  )

  const comparableColumns = COMPARABLE_COLUMNS

  const signalColumns = useMemo(
    () =>
      createSignalColumns({
        reapproachedIds,
        onReapproach: handleReapproach,
      }),
    [reapproachedIds, handleReapproach],
  )

  const versusGroups = useMemo<VersusGroup[]>(() => {
    if (!selectedValuation) return []
    const sales = selectedValuation.salesLeg
    const lettings = selectedValuation.lettingsLeg
    const annualRent = lettings
      ? lettings.recommendedRentPcmPence * WORKFLOW_CONFIG.monthsPerYear
      : 0
    const yieldText =
      selectedValuation.estimatedGrossYieldBps !== null
        ? formatYieldFromBps(selectedValuation.estimatedGrossYieldBps)
        : "Add second leg to compute"

    return [
      {
        name: "Valuation & Yield",
        rows: [
          {
            label: "Recommended Guide / Rent",
            hint: "Based on verified local comparables",
            values: {
              dual:
                sales && lettings
                  ? `${formatGbpFromPence(sales.recommendedPricePence)} or ${formatGbpFromPence(lettings.recommendedRentPcmPence)} pcm`
                  : "Upgrade to dual scope",
              sell: sales ? formatGbpFromPence(sales.recommendedPricePence) : false,
              let: lettings ? `${formatGbpFromPence(lettings.recommendedRentPcmPence)} pcm` : false,
            },
          },
          {
            label: "Estimated Gross Rental Yield",
            hint: "Derived automatically when both legs are valued",
            values: {
              dual: yieldText,
              sell: "Capital exit only",
              let: annualRent > 0 ? `${formatGbpFromPence(annualRent)} gross / yr` : false,
            },
          },
        ],
      },
      {
        name: "Net Proceeds & Cash Flow",
        rows: [
          {
            label: "Projected Net Proceeds / Net Income",
            hint: "After agency fee and VAT assumptions",
            values: {
              dual:
                sales && lettings
                  ? `${formatGbpFromPence(sales.netProceedsPence)} exit / ${formatGbpFromPence(lettings.annualNetIncomePence)} yr`
                  : "Dual scenario ready",
              sell: sales ? `${formatGbpFromPence(sales.netProceedsPence)} net exit` : false,
              let: lettings
                ? `${formatGbpFromPence(lettings.annualNetIncomePence)} net / yr`
                : false,
            },
          },
          {
            label: "Independent Listing Isolation",
            hint: "Two separate listings under one permanent property",
            values: {
              dual: true,
              sell: false,
              let: false,
            },
          },
        ],
      },
      {
        name: "Compliance & MEES Readiness",
        rows: [
          {
            label: "EPC / MEES Gate Status",
            hint: "EPC Band F/G blocks lettings while permitting sales",
            values: {
              dual: lettings
                ? `EPC Band ${lettings.epcRating} (${lettings.epcRating === "F" ? "Sales cleared, Lettings MEES gate" : "Both legs cleared"})`
                : "Sales EPC verified",
              sell: sales ? sales.complianceNote : false,
              let: lettings
                ? lettings.complianceGaps.length === 0
                  ? "CP12, EICR and MEES E+ clear"
                  : (lettings.complianceGaps[0] ?? "Compliance checks pending")
                : false,
            },
          },
          {
            label: "Shared AML CDD & HM Land Registry Reuse",
            hint: "Owner verification completed once across both legs",
            values: {
              dual: true,
              sell: true,
              let: true,
            },
          },
        ],
      },
      {
        name: "TOB Fee Structure & Terms",
        rows: [
          {
            label: "Commercial Terms & Fee",
            hint: "Separate Sales TOB and Lettings TOB envelopes",
            values: {
              dual:
                sales && lettings
                  ? `${sales.feePercent}% sale + ${lettings.managementFeePercent}% mgmt`
                  : "Dual fee schedule",
              sell: sales
                ? `${SALES_AGENCY_LABELS[sales.agencyType]} (${sales.feePercent}% / ${sales.contractWeeks} wks)`
                : false,
              let: lettings
                ? `${LETTINGS_SERVICE_LABELS[lettings.serviceLevel]} (${lettings.managementFeePercent}%)`
                : false,
            },
          },
          {
            label: "14-Day Cooling-Off + Early-Start Waiver",
            hint: "Required under Consumer Contracts Regulations",
            values: {
              dual: true,
              sell: true,
              let: true,
            },
          },
        ],
      },
    ]
  }, [selectedValuation])

  const dualCount = scopedValuations.filter((v) => v.valuationType === "sales_and_lettings").length
  const instructedCount = scopedValuations.filter(
    (v) =>
      v.overallOutcome === "instructed_both" ||
      v.overallOutcome === "instructed_sales" ||
      v.overallOutcome === "instructed_lettings" ||
      v.overallOutcome === "partially_instructed",
  ).length

  const activeStamp = selectedValuation ? stampMetaFor(selectedValuation) : null

  return (
    <div className="flex min-h-full flex-col gap-5 p-6">
      <PageHeader
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button onClick={() => setActiveTab("proposal")} size="sm" variant="outline">
              <ScaleIcon />
              Sell vs Let Comparison
            </Button>
            {selectedValuation && selectedValuation.valuationType !== "sales_and_lettings" && (
              <Button onClick={() => handleAddMissingLeg(selectedValuation.id)} size="sm">
                <PlusIcon />
                Upgrade Selected to Dual
              </Button>
            )}
          </div>
        }
        badge={
          <div className="flex items-center gap-1.5">
            <Badge size="sm" variant="info">
              {dualCount} Dual Mandates
            </Badge>
            <Badge size="sm" variant="success">
              {instructedCount} Instructed
            </Badge>
          </div>
        }
        description="Module 5 (WF-01) dual-leg market appraisals, Sell vs Let yield proposals, TOB e-signing, shared comparable evidence, and competitor re-approach signals."
        title="Dual-Leg Valuations Hub"
      />

      <Tabs onValueChange={(value) => setActiveTab(String(value))} value={activeTab}>
        <TabsList variant="underline">
          <TabsTab value="appraisals">Active Appraisals</TabsTab>
          <TabsTab value="proposal">Sell vs Let Proposal</TabsTab>
          <TabsTab value="comparables">Shared Comparables</TabsTab>
          <TabsTab value="prospects">Prospects & Competitor Signals</TabsTab>
        </TabsList>

        <TabsPanel className="mt-4 flex flex-col gap-5" value="appraisals">
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
            <div className="xl:col-span-5">
              <Funnel
                caption="Last 30 days"
                className="h-full max-w-none"
                locale="en-GB"
                steps={VALUATION_FUNNEL_STEPS}
                title="Appraisal to Instruction Funnel"
              />
            </div>
            <div className="xl:col-span-7">
              <MetricCard
                className="h-full max-w-none"
                defaultRange="30d"
                format={{ maximumFractionDigits: 0 }}
                locale="en-GB"
                ranges={VALUATION_METRIC_RANGES}
                series={VALUATION_METRIC_SERIES}
                title="Instruction Conversion & Dual-Mandate Capture (%)"
              />
            </div>
          </div>

          <DataTable
            activeRowId={selectedValuation?.id ?? null}
            columns={valuationColumns}
            data={scopedValuations}
            getRowId={(row) => row.id}
            onRowClick={(row) => {
              setSelectedId(row.id)
            }}
            onSortingChange={setSorting}
            sorting={sorting}
          />
        </TabsPanel>

        <TabsPanel className="mt-4 flex flex-col gap-5" value="proposal">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border bg-card p-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium text-muted-foreground text-xs uppercase tracking-wider">
                Active Appraisal
              </span>
              {scopedValuations.map((item) => (
                <Button
                  key={item.id}
                  onClick={() => {
                    setSelectedId(item.id)
                    setStampCounter((c) => c + 1)
                  }}
                  size="xs"
                  variant={selectedValuation?.id === item.id ? "default" : "outline"}
                >
                  {item.reference} ({item.postcode})
                </Button>
              ))}
            </div>
            {selectedValuation && (
              <div className="flex items-center gap-2">
                {selectedValuation.salesLeg &&
                  selectedValuation.salesLeg.legStatus !== "instructed" && (
                    <Button
                      onClick={() => handleInstructLegs(selectedValuation.id, ["sales"])}
                      size="xs"
                      variant="secondary"
                    >
                      Instruct Sales Leg
                    </Button>
                  )}
                {selectedValuation.lettingsLeg &&
                  selectedValuation.lettingsLeg.legStatus !== "instructed" && (
                    <Button
                      onClick={() => handleInstructLegs(selectedValuation.id, ["lettings"])}
                      size="xs"
                      variant="secondary"
                    >
                      Instruct Lettings Leg
                    </Button>
                  )}
                {selectedValuation.salesLeg &&
                  selectedValuation.lettingsLeg &&
                  selectedValuation.overallOutcome !== "instructed_both" && (
                    <Button
                      onClick={() =>
                        handleInstructLegs(selectedValuation.id, ["sales", "lettings"])
                      }
                      size="xs"
                    >
                      <LayersIcon />
                      Instruct Dual Mandate
                    </Button>
                  )}
              </div>
            )}
          </div>

          {selectedValuation && (
            <>
              <StampSurface className="rounded-2xl border bg-card p-6">
                <div className="flex flex-wrap items-start justify-between gap-6">
                  <div className="flex min-w-0 flex-1 flex-col gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="info">
                        {VALUATION_SCOPE_LABELS[selectedValuation.valuationType]}
                      </Badge>
                      <Badge variant="outline">{selectedValuation.reference}</Badge>
                      <Badge variant={selectedValuation.tobSigned ? "success" : "warning"}>
                        {selectedValuation.tobSigned ? "TOB Signed" : "Awaiting TOB Signature"}
                      </Badge>
                    </div>
                    <h2 className="font-heading font-semibold text-xl tracking-tight">
                      {selectedValuation.propertyAddress}
                    </h2>
                    <div className="flex flex-wrap items-center gap-4 text-muted-foreground text-sm">
                      <span>Owner: {selectedValuation.ownerName}</span>
                      <span>Owned {selectedValuation.yearsOwned} years</span>
                      <span>Motivation: {selectedValuation.moveReason}</span>
                    </div>
                  </div>
                  {activeStamp && (
                    <InkStamp
                      caption={activeStamp.caption}
                      className="shrink-0"
                      label={activeStamp.label}
                      rotate={-7}
                      stampKey={`${selectedValuation.id}-${activeStamp.label}-${stampCounter}`}
                      tone={activeStamp.tone}
                    />
                  )}
                </div>

                <div className="mt-6">
                  <VersusTable
                    className="max-w-none"
                    description="Side-by-side yield, net proceeds, MEES compliance, and independent TOB terms."
                    eyebrow="Combined Owner Proposal"
                    groups={versusGroups}
                    them={[
                      {
                        id: "sell",
                        name: "Sell Only",
                        note: "Capital disposal",
                      },
                      {
                        id: "let",
                        name: "Let Only / Managed",
                        note: "Ongoing rental income",
                      },
                    ]}
                    title="Sell vs Let Commercial Comparison"
                    us={{
                      id: "dual",
                      name: "Dual Mandate",
                      note: "Two independent legs",
                      mark: <SparklesIcon className="size-4 text-primary" />,
                    }}
                  />
                </div>
              </StampSurface>

              <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
                <Card className="lg:col-span-7">
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2 text-base">
                      <FileSignatureIcon className="size-4" />
                      Terms of Business & 14-Day Cooling-Off Waiver
                    </CardTitle>
                    <CardDescription>
                      Estate Agents Act 1979 s.18 disclosures and Consumer Contracts Regulations
                      early-start authority for {selectedValuation.ownerName}.
                    </CardDescription>
                  </CardHeader>
                  <CardPanel className="flex flex-col gap-4">
                    <label className="flex cursor-pointer items-start gap-3 rounded-xl border bg-muted/40 p-3 text-sm">
                      <input
                        checked={selectedValuation.coolingOffWaived}
                        className="mt-0.5 size-4 accent-primary"
                        onChange={() => handleToggleCoolingOff(selectedValuation.id)}
                        type="checkbox"
                      />
                      <span className="flex flex-col gap-0.5">
                        <span className="font-medium">
                          Request immediate marketing launch within {WORKFLOW_CONFIG.coolingOffDays}
                          -day cooling-off period
                        </span>
                        <span className="text-muted-foreground text-xs">
                          Owner acknowledges statutory right to cancel and authorises photo,
                          measure, and portal launch prior to expiry of the 14-day window.
                        </span>
                      </span>
                    </label>
                    <SignaturePad
                      key={selectedValuation.id}
                      label={`Owner e-signature (${selectedValuation.ownerName})`}
                      onSign={() =>
                        handleTobSigned(selectedValuation.id, selectedValuation.ownerName)
                      }
                      signer={selectedValuation.ownerName}
                    />
                  </CardPanel>
                </Card>

                <Card className="lg:col-span-5">
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2 text-base">
                      <TrendingUpIcon className="size-4" />
                      Proposal Engagement & Compliance Summary
                    </CardTitle>
                    <CardDescription>
                      Live digital report telemetry and pre-marketing gate checks.
                    </CardDescription>
                  </CardHeader>
                  <CardPanel className="flex flex-col gap-3 text-sm">
                    <div className="flex items-center justify-between rounded-xl border px-3.5 py-2.5">
                      <span className="text-muted-foreground">Owner proposal opens</span>
                      <span className="font-semibold tabular-nums">
                        {selectedValuation.proposalViewCount} views
                      </span>
                    </div>
                    <div className="flex items-center justify-between rounded-xl border px-3.5 py-2.5">
                      <span className="text-muted-foreground">Last opened</span>
                      <span className="font-medium">
                        {selectedValuation.proposalLastViewedAt ?? "Not opened yet"}
                      </span>
                    </div>
                    <div className="flex items-center justify-between rounded-xl border px-3.5 py-2.5">
                      <span className="text-muted-foreground">Gross rental yield</span>
                      <span className="font-semibold tabular-nums">
                        {selectedValuation.estimatedGrossYieldBps !== null
                          ? formatYieldFromBps(selectedValuation.estimatedGrossYieldBps)
                          : "Single leg"}
                      </span>
                    </div>
                    <div className="flex flex-col gap-2 rounded-xl border bg-muted/30 p-3.5">
                      <span className="font-medium text-xs uppercase tracking-wider text-muted-foreground">
                        Leg Readiness Checklist
                      </span>
                      <div className="flex items-center gap-2 text-xs">
                        <CheckCircle2Icon className="size-3.5 text-success" />
                        <span>
                          Owner identity & HM Land Registry title check shared across legs
                        </span>
                      </div>
                      <div className="flex items-center gap-2 text-xs">
                        <Building2Icon className="size-3.5 text-info" />
                        <span>
                          {selectedValuation.lettingsLeg?.complianceGaps.length
                            ? selectedValuation.lettingsLeg.complianceGaps.join(", ")
                            : "All statutory MEES and pre-marketing checks green"}
                        </span>
                      </div>
                    </div>
                  </CardPanel>
                </Card>
              </div>
            </>
          )}
        </TabsPanel>

        <TabsPanel className="mt-4 flex flex-col gap-4" value="comparables">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                Shared Comparable Evidence Library (WF-01 & WF-09)
              </CardTitle>
              <CardDescription>
                Verified sold and let records reused across market appraisal reports and Renters'
                Rights Act First-tier Tribunal evidence packs.
              </CardDescription>
            </CardHeader>
            <CardPanel>
              <DataTable
                columns={comparableColumns}
                data={SHARED_COMPARABLES}
                getRowId={(row) => row.id}
              />
            </CardPanel>
          </Card>
        </TabsPanel>

        <TabsPanel className="mt-4 flex flex-col gap-5" value="prospects">
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
            <div className="xl:col-span-5">
              <SavedViews
                baseUrl="https://agency.proply.uk/valuations"
                className="h-[420px] max-w-none"
                issues={VALUATION_VIEW_ISSUES}
                me="riley"
                views={VALUATION_SAVED_VIEWS}
              />
            </div>
            <div className="xl:col-span-7">
              <Card className="h-full">
                <CardHeader>
                  <CardTitle className="text-base">
                    Competitor Market Signals & Re-Approach Queue
                  </CardTitle>
                  <CardDescription>
                    Withdrawn stock, price reductions, expiring sole agency terms, and self-managed
                    tenancy anniversaries.
                  </CardDescription>
                </CardHeader>
                <CardPanel>
                  <DataTable
                    columns={signalColumns}
                    data={scopedSignals}
                    getRowId={(row) => row.id}
                  />
                </CardPanel>
              </Card>
            </div>
          </div>
        </TabsPanel>
      </Tabs>
    </div>
  )
}
