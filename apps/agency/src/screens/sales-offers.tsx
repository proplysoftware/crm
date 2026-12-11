import {
  ArrowUpRightIcon,
  Building2Icon,
  CalendarDaysIcon,
  CheckCircle2Icon,
  CircleIcon,
  EllipsisIcon,
  EyeIcon,
  FileCheck2Icon,
  HandshakeIcon,
  Link2Icon,
  PlusIcon,
  PoundSterlingIcon,
  RotateCcwIcon,
  ScaleIcon,
  SlidersHorizontalIcon,
  TrendingUpIcon,
  XCircleIcon,
} from "lucide-react"
import type React from "react"
import { useCallback, useMemo, useState } from "react"
import { Badge } from "@proply/ui/components/badge"
import { Button } from "@proply/ui/components/button"
import {
  DataTable,
  type DataTableColumnDef,
  DataTableColumnHeader,
  type SortingState,
} from "@proply/ui/components/data-table"
import {
  Dialog,
  DialogClose,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "@proply/ui/components/dialog"
import { Field, FieldLabel } from "@proply/ui/components/field"
import { FilterBar, type FilterTabOption } from "@proply/ui/components/filter-bar"
import { Input } from "@proply/ui/components/input"
import {
  Menu,
  MenuCheckboxItem,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuPopup,
  MenuSeparator,
  MenuTrigger,
} from "@proply/ui/components/menu"
import { PageHeader } from "@proply/ui/components/page-header"
import { Progress } from "@proply/ui/components/progress"
import {
  RecordDrawer,
  RecordMetaGrid,
  RecordSection,
  RecordTimeline,
} from "@proply/ui/components/record-drawer"
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "@proply/ui/components/select"
import { StatBand, type StatBandItem } from "@proply/ui/components/stat-band"
import { StatusDot, StatusPill } from "@proply/ui/components/status-dot"
import { Textarea } from "@proply/ui/components/textarea"
import { toastManager } from "@proply/ui/components/toast"
import { cn } from "@proply/ui/lib/utils"
import { formatPence, INITIAL_PROPERTIES } from "../data/properties"
import {
  AGENCY_STAFF,
  BUYING_POSITION_META,
  BUYING_POSITIONS,
  type BuyingPosition,
} from "../data/sales-applicants"
import {
  CHAIN_POSITION_LABELS,
  computeAskingPercent,
  computeMilestoneProgress,
  createInitialProgression,
  formatFeeStructure,
  type MilestoneKey,
  OFFER_STATUS_META,
  PROGRESSION_CONFIG,
  PROGRESSION_STATUS_META,
  type SalesOfferRecord,
} from "../data/sales-offers"
import { useAgencyWorkflows } from "../state/agency-store"

type OfferTab = "all" | "pending" | "progression" | "exchanged" | "closed"

const OFFER_SCREEN_CONFIG = {
  pencePerPound: 100,
  referenceBase: 4020,
  todayLabel: "09 Dec 2026",
  defaultTargetCompletion: "15 Mar 2027",
} as const

const SALE_PROPERTIES = INITIAL_PROPERTIES.filter((property) => property.kind === "sale")

function isOfferTab(value: string): value is OfferTab {
  return (
    value === "all" ||
    value === "pending" ||
    value === "progression" ||
    value === "exchanged" ||
    value === "closed"
  )
}

function isBuyingPosition(value: string): value is BuyingPosition {
  return BUYING_POSITIONS.some((position) => position === value)
}

function isInProgression(offer: SalesOfferRecord): boolean {
  return offer.progression?.status === "in_progress" && offer.status !== "contracts_exchanged"
}

function isExchangedOrCompleted(offer: SalesOfferRecord): boolean {
  return offer.status === "contracts_exchanged" || offer.progression?.status === "completed"
}

function isClosedOrFallenThrough(offer: SalesOfferRecord): boolean {
  return (
    offer.status === "declined" ||
    offer.status === "withdrawn" ||
    offer.progression?.status === "fallen_through"
  )
}

function showOfferToast(title: string, description?: string): void {
  toastManager.add({ title, description, type: "success" })
}

function buildOfferColumns(params: {
  onSelect: (id: string) => void
  onOpenOffer?: (id: string) => void
  onOpenProperty: (propertyId: string) => void
  onAccept: (offer: SalesOfferRecord) => void
  onDecline: (offer: SalesOfferRecord) => void
  onWithdraw: (offer: SalesOfferRecord) => void
}): DataTableColumnDef<SalesOfferRecord>[] {
  const { onSelect, onOpenOffer, onOpenProperty, onAccept, onDecline, onWithdraw } = params
  return [
    {
      accessorKey: "propertyAddress",
      header: ({ column }) => <DataTableColumnHeader column={column} title="Property" />,
      cell: ({ row }) => {
        const offer = row.original
        return (
          <div className="flex min-w-52 flex-col">
            <button
              className="inline-flex w-fit cursor-pointer items-center gap-1 font-medium text-foreground text-left hover:text-primary"
              onClick={(event) => {
                event.stopPropagation()
                onOpenProperty(offer.propertyId)
              }}
              type="button"
            >
              <span className="truncate">{offer.propertyAddress}</span>
              <ArrowUpRightIcon className="size-3.5 shrink-0 text-muted-foreground" />
            </button>
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-muted-foreground text-xs">
              <span className="font-mono text-[11px]">{offer.reference}</span>
              <span className="font-mono text-[11px]">{offer.propertyRef}</span>
              <span className="font-mono text-[11px]">{offer.postcode}</span>
            </div>
          </div>
        )
      },
    },
    {
      accessorKey: "purchaserName",
      header: ({ column }) => <DataTableColumnHeader column={column} title="Purchaser" />,
      cell: ({ row }) => {
        const offer = row.original
        const position = BUYING_POSITION_META[offer.buyingPosition]
        return (
          <div className="flex min-w-40 flex-col gap-1">
            <span className="truncate font-medium text-foreground">{offer.purchaserName}</span>
            <div>
              <StatusPill label={position.label} tone={position.tone} />
            </div>
          </div>
        )
      },
    },
    {
      accessorKey: "offerAmountPence",
      header: ({ column }) => <DataTableColumnHeader column={column} title="Offer Price" />,
      cell: ({ row }) => {
        const offer = row.original
        const pct = computeAskingPercent(offer.offerAmountPence, offer.askingPricePence)
        return (
          <div className="flex flex-col tabular-nums">
            <span className="font-medium text-foreground">
              {formatPence(offer.offerAmountPence)}
            </span>
            <span className="text-muted-foreground text-xs">
              {pct}% of {formatPence(offer.askingPricePence)}
            </span>
          </div>
        )
      },
    },
    {
      id: "progression",
      header: "Status & Progression",
      cell: ({ row }) => {
        const offer = row.original
        const offerMeta = OFFER_STATUS_META[offer.status]
        if (offer.progression) {
          const progMeta = PROGRESSION_STATUS_META[offer.progression.status]
          const progress = computeMilestoneProgress(offer.progression.milestones)
          return (
            <div className="flex min-w-44 flex-col gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <StatusPill label={progMeta.label} tone={progMeta.tone} />
                <span className="text-muted-foreground text-xs tabular-nums">
                  {progress.completed}/{progress.total}
                </span>
              </div>
              <Progress value={progress.percent} />
            </div>
          )
        }
        return <StatusPill label={offerMeta.label} tone={offerMeta.tone} />
      },
    },
    {
      accessorKey: "targetCompletionDate",
      header: "Target Completion",
      cell: ({ row }) => {
        const offer = row.original
        return (
          <div className="flex flex-col tabular-nums">
            <span className="text-foreground text-xs">{offer.targetCompletionDate}</span>
            <span className="text-muted-foreground text-xs">
              {offer.progression
                ? `Fee ${formatPence(offer.progression.projectedFeePence)}`
                : `Logged ${offer.submittedAt}`}
            </span>
          </div>
        )
      },
    },
    {
      id: "actions",
      header: "",
      cell: ({ row }) => {
        const offer = row.original
        return (
          <div className="flex items-center justify-end gap-1">
            <Button
              aria-label={`Quick peek ${offer.reference}`}
              onClick={(event) => {
                event.stopPropagation()
                onSelect(offer.id)
              }}
              size="icon-sm"
              variant="ghost"
            >
              <EyeIcon />
            </Button>
            <Menu>
              <MenuTrigger
                aria-label={`Actions for ${offer.reference}`}
                onClick={(event) => event.stopPropagation()}
                render={<Button size="icon-sm" variant="ghost" />}
              >
                <EllipsisIcon />
              </MenuTrigger>
              <MenuPopup align="end" className="w-52">
                {onOpenOffer && (
                  <MenuItem onClick={() => onOpenOffer(offer.id)}>
                    <ArrowUpRightIcon />
                    Open full case
                  </MenuItem>
                )}
                <MenuItem onClick={() => onSelect(offer.id)}>
                  <EyeIcon />
                  Quick peek drawer
                </MenuItem>
                <MenuItem onClick={() => onOpenProperty(offer.propertyId)}>
                  <Building2Icon />
                  Open property
                </MenuItem>
                {offer.status === "pending" && (
                  <>
                    <MenuSeparator />
                    <MenuItem onClick={() => onAccept(offer)}>
                      <CheckCircle2Icon />
                      Accept & create sale
                    </MenuItem>
                    <MenuItem onClick={() => onDecline(offer)} variant="destructive">
                      <XCircleIcon />
                      Decline offer
                    </MenuItem>
                    <MenuItem onClick={() => onWithdraw(offer)}>
                      <RotateCcwIcon />
                      Mark withdrawn
                    </MenuItem>
                  </>
                )}
              </MenuPopup>
            </Menu>
          </div>
        )
      },
    },
  ]
}

export interface SalesOffersScreenProps {
  branchId: string
  onOpenProperty: (propertyId: string) => void
  onOpenOffer?: (offerId: string) => void
}

export function SalesOffersScreen({
  branchId,
  onOpenProperty,
  onOpenOffer,
}: SalesOffersScreenProps): React.ReactElement {
  const { salesOffers: offers, setSalesOffers: setOffers } = useAgencyWorkflows()
  const [activeTab, setActiveTab] = useState<OfferTab>("all")
  const [search, setSearch] = useState("")
  const [positionFilter, setPositionFilter] = useState<BuyingPosition[]>([])
  const [sorting, setSorting] = useState<SortingState>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)

  const [logOpen, setLogOpen] = useState(false)
  const [newPropertyId, setNewPropertyId] = useState<string>(SALE_PROPERTIES[0]?.id ?? "prop-01")
  const [newPurchaser, setNewPurchaser] = useState("")
  const [newAmount, setNewAmount] = useState("")
  const [newPosition, setNewPosition] = useState<BuyingPosition>("cash_buyer")
  const [newFinancingProof, setNewFinancingProof] = useState("")
  const [newTargetCompletion, setNewTargetCompletion] = useState("")
  const [newConditions, setNewConditions] = useState("")

  const branchScoped = useMemo(() => {
    if (branchId === "all") return offers
    return offers.filter((offer) => offer.branchId === branchId)
  }, [branchId, offers])

  const tabCounts = useMemo(() => {
    let pending = 0
    let progression = 0
    let exchanged = 0
    let closed = 0
    for (const offer of branchScoped) {
      if (offer.status === "pending") pending += 1
      if (isInProgression(offer)) progression += 1
      if (isExchangedOrCompleted(offer)) exchanged += 1
      if (isClosedOrFallenThrough(offer)) closed += 1
    }
    return {
      all: branchScoped.length,
      pending,
      progression,
      exchanged,
      closed,
    }
  }, [branchScoped])

  const stats = useMemo((): StatBandItem[] => {
    const pendingOffers = branchScoped.filter((offer) => offer.status === "pending")
    const activeSales = branchScoped.filter(
      (offer) =>
        offer.progression !== null &&
        (offer.progression.status === "in_progress" || offer.progression.status === "completed"),
    )
    const inProgressionSales = branchScoped.filter(
      (offer) => offer.progression?.status === "in_progress",
    )
    const pipelineValuePence = inProgressionSales.reduce(
      (sum, offer) => sum + offer.offerAmountPence,
      0,
    )
    const projectedFeePence = activeSales.reduce(
      (sum, offer) => sum + (offer.progression?.projectedFeePence ?? 0),
      0,
    )
    const avgMilestonePercent =
      inProgressionSales.length > 0
        ? Math.round(
            inProgressionSales.reduce((sum, offer) => {
              const progress = offer.progression
                ? computeMilestoneProgress(offer.progression.milestones).percent
                : 0
              return sum + progress
            }, 0) / inProgressionSales.length,
          )
        : 0

    return [
      {
        id: "pending-offers",
        label: "Pending offers",
        value: pendingOffers.length,
        caption: "Awaiting vendor instruction",
        icon: <HandshakeIcon className="size-4 text-amber-600 dark:text-amber-400" />,
      },
      {
        id: "in-progression",
        label: "In progression pipeline",
        value: inProgressionSales.length,
        hint: formatPence(pipelineValuePence),
        caption: "Active conveyancing files",
        meter: {
          filled: inProgressionSales.length,
          total: Math.max(1, branchScoped.length),
          tone: "info",
        },
      },
      {
        id: "projected-fees",
        label: "Projected fees",
        value: formatPence(projectedFeePence),
        caption: `Across ${activeSales.length} accepted & completed sales`,
        icon: <PoundSterlingIcon className="size-4 text-emerald-600 dark:text-emerald-400" />,
      },
      {
        id: "avg-milestone",
        label: "Avg milestone progress",
        value: `${avgMilestonePercent}%`,
        caption: `${PROGRESSION_CONFIG.milestoneCount} tracked conveyancing stages`,
        meter: {
          filled: avgMilestonePercent,
          total: PROGRESSION_CONFIG.percentBase,
          tone: "success",
        },
      },
    ]
  }, [branchScoped])

  const filteredOffers = useMemo(() => {
    const query = search.trim().toLowerCase()
    return branchScoped.filter((offer) => {
      if (activeTab === "pending" && offer.status !== "pending") return false
      if (activeTab === "progression" && !isInProgression(offer)) return false
      if (activeTab === "exchanged" && !isExchangedOrCompleted(offer)) return false
      if (activeTab === "closed" && !isClosedOrFallenThrough(offer)) return false

      if (positionFilter.length > 0 && !positionFilter.includes(offer.buyingPosition)) {
        return false
      }

      if (query.length > 0) {
        const haystack = [
          offer.reference,
          offer.propertyRef,
          offer.propertyAddress,
          offer.postcode,
          offer.purchaserName,
          offer.vendorSolicitor.firmName,
          offer.purchaserSolicitor.firmName,
          offer.assignedUser.name,
        ]
          .join(" ")
          .toLowerCase()
        if (!haystack.includes(query)) return false
      }

      return true
    })
  }, [activeTab, branchScoped, positionFilter, search])

  const selectedOffer = useMemo(
    () => offers.find((offer) => offer.id === selectedId) ?? null,
    [offers, selectedId],
  )

  const updateOffer = useCallback(
    (offerId: string, updater: (current: SalesOfferRecord) => SalesOfferRecord): void => {
      setOffers((current) =>
        current.map((offer) => (offer.id === offerId ? updater(offer) : offer)),
      )
    },
    [setOffers],
  )

  const handleAcceptOffer = useCallback(
    (offer: SalesOfferRecord): void => {
      updateOffer(offer.id, (current) => ({
        ...current,
        status: "accepted",
        progression:
          current.progression ??
          createInitialProgression(current.offerAmountPence, current.propertyAddress),
        timeline: [
          {
            id: `ot-acc-${Date.now()}`,
            summary: `Offer accepted at ${formatPence(current.offerAmountPence)} — Sale created`,
            detail: "Sales progression checklist opened with 6 milestones",
            user: current.assignedUser.name,
            when: "Just now",
          },
          ...current.timeline,
        ],
      }))
      showOfferToast(
        "Offer accepted & sale created",
        `${offer.propertyAddress} at ${formatPence(offer.offerAmountPence)}`,
      )
    },
    [updateOffer],
  )

  const handleDeclineOffer = useCallback(
    (offer: SalesOfferRecord): void => {
      updateOffer(offer.id, (current) => ({
        ...current,
        status: "declined",
        timeline: [
          {
            id: `ot-dec-${Date.now()}`,
            summary: "Offer declined by vendor",
            detail: `${formatPence(current.offerAmountPence)} from ${current.purchaserName}`,
            user: current.assignedUser.name,
            when: "Just now",
          },
          ...current.timeline,
        ],
      }))
      showOfferToast("Offer declined", `${offer.reference} marked declined`)
    },
    [updateOffer],
  )

  const handleWithdrawOffer = useCallback(
    (offer: SalesOfferRecord): void => {
      updateOffer(offer.id, (current) => ({
        ...current,
        status: "withdrawn",
        timeline: [
          {
            id: `ot-wd-${Date.now()}`,
            summary: "Offer withdrawn by purchaser",
            detail: `${current.purchaserName} withdrew ${formatPence(current.offerAmountPence)} offer`,
            user: current.assignedUser.name,
            when: "Just now",
          },
          ...current.timeline,
        ],
      }))
      showOfferToast("Offer withdrawn", `${offer.reference} marked withdrawn`)
    },
    [updateOffer],
  )

  function handleToggleMilestone(offer: SalesOfferRecord, milestoneKey: MilestoneKey): void {
    if (!offer.progression) return
    const targetMilestone = offer.progression.milestones.find(
      (milestone) => milestone.key === milestoneKey,
    )
    if (!targetMilestone) return
    const markingComplete = targetMilestone.completedDate === null

    updateOffer(offer.id, (current) => {
      if (!current.progression) return current
      const nextMilestones = current.progression.milestones.map((milestone) =>
        milestone.key === milestoneKey
          ? {
              ...milestone,
              completedDate: markingComplete ? OFFER_SCREEN_CONFIG.todayLabel : null,
            }
          : milestone,
      )
      const progress = computeMilestoneProgress(nextMilestones)
      const isExchanged = nextMilestones.some(
        (milestone) => milestone.key === "exchange" && milestone.completedDate !== null,
      )
      const isCompleted = nextMilestones.some(
        (milestone) => milestone.key === "completion" && milestone.completedDate !== null,
      )

      return {
        ...current,
        status: isExchanged ? "contracts_exchanged" : "accepted",
        progression: {
          ...current.progression,
          status: isCompleted ? "completed" : "in_progress",
          milestones: nextMilestones,
          chain: current.progression.chain.map((link) =>
            link.position === "subject"
              ? {
                  ...link,
                  completedMilestones: progress.completed,
                  statusLabel: isCompleted
                    ? "Completed"
                    : isExchanged
                      ? "Contracts exchanged"
                      : `${progress.completed}/${progress.total} milestones`,
                }
              : link,
          ),
        },
        timeline: [
          {
            id: `ot-ms-${Date.now()}`,
            summary: markingComplete
              ? `Milestone completed: ${targetMilestone.label}`
              : `Milestone reopened: ${targetMilestone.label}`,
            detail: `Progression now at ${progress.percent}% (${progress.completed}/${progress.total})`,
            user: current.assignedUser.name,
            when: "Just now",
          },
          ...current.timeline,
        ],
      }
    })
  }

  function handleIssueMemorandum(offer: SalesOfferRecord): void {
    if (!offer.progression) return
    updateOffer(offer.id, (current) => {
      if (!current.progression) return current
      return {
        ...current,
        progression: {
          ...current.progression,
          memorandumIssued: true,
          memorandumIssuedDate: OFFER_SCREEN_CONFIG.todayLabel,
        },
        timeline: [
          {
            id: `ot-memo-${Date.now()}`,
            summary: "Memorandum of Sale issued",
            detail: `Sent to ${current.vendorSolicitor.firmName} and ${current.purchaserSolicitor.firmName}`,
            user: current.assignedUser.name,
            when: "Just now",
          },
          ...current.timeline,
        ],
      }
    })
    showOfferToast(
      "Memorandum of Sale issued",
      `Distributed to both solicitors for ${offer.propertyAddress}`,
    )
  }

  function handleMarkCompleted(offer: SalesOfferRecord): void {
    updateOffer(offer.id, (current) => {
      const baseProgression =
        current.progression ??
        createInitialProgression(current.offerAmountPence, current.propertyAddress)
      const allCompleted = baseProgression.milestones.map((milestone) => ({
        ...milestone,
        completedDate: milestone.completedDate ?? OFFER_SCREEN_CONFIG.todayLabel,
      }))
      return {
        ...current,
        status: "contracts_exchanged",
        progression: {
          ...baseProgression,
          status: "completed",
          memorandumIssued: true,
          memorandumIssuedDate:
            baseProgression.memorandumIssuedDate ?? OFFER_SCREEN_CONFIG.todayLabel,
          milestones: allCompleted,
          chain: baseProgression.chain.map((link) =>
            link.position === "subject"
              ? {
                  ...link,
                  completedMilestones: allCompleted.length,
                  statusLabel: "Completed",
                }
              : link,
          ),
        },
        timeline: [
          {
            id: `ot-comp-${Date.now()}`,
            summary: `Sale marked completed at ${formatPence(current.offerAmountPence)}`,
            detail: `Projected fee ${formatPence(baseProgression.projectedFeePence)} ready for invoicing`,
            user: current.assignedUser.name,
            when: "Just now",
          },
          ...current.timeline,
        ],
      }
    })
    showOfferToast("Sale completed", `${offer.propertyAddress} marked completed`)
  }

  function handleMarkFallenThrough(offer: SalesOfferRecord): void {
    updateOffer(offer.id, (current) => {
      if (!current.progression) return current
      return {
        ...current,
        status: "withdrawn",
        progression: {
          ...current.progression,
          status: "fallen_through",
          fallenThroughReason: "Marked fallen through by negotiator during conveyancing.",
        },
        timeline: [
          {
            id: `ot-fall-${Date.now()}`,
            summary: "Sale marked Fallen Through",
            detail: "Progression closed; property ready for re-marketing",
            user: current.assignedUser.name,
            when: "Just now",
          },
          ...current.timeline,
        ],
      }
    })
    showOfferToast("Marked fallen through", `${offer.propertyAddress} moved to closed`)
  }

  function handleReopen(offer: SalesOfferRecord): void {
    updateOffer(offer.id, (current) => ({
      ...current,
      status: current.progression ? "accepted" : "pending",
      progression: current.progression
        ? {
            ...current.progression,
            status: "in_progress",
            fallenThroughReason: null,
          }
        : null,
      timeline: [
        {
          id: `ot-reopen-${Date.now()}`,
          summary: current.progression ? "Sale progression reopened" : "Offer reopened for review",
          detail: `Returned ${current.reference} to active workflow`,
          user: current.assignedUser.name,
          when: "Just now",
        },
        ...current.timeline,
      ],
    }))
    showOfferToast("Reopened", `${offer.reference} restored to active pipeline`)
  }

  function handleLogOffer(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault()
    const purchaser = newPurchaser.trim()
    const property = SALE_PROPERTIES.find((item) => item.id === newPropertyId)
    if (!purchaser || !property) return

    const parsedAmount = Number(newAmount.replaceAll(/[^0-9]/g, ""))
    const amountPence =
      parsedAmount > 0 ? parsedAmount * OFFER_SCREEN_CONFIG.pencePerPound : property.pricePence
    const reference = `OFR-${OFFER_SCREEN_CONFIG.referenceBase + offers.length}`
    const defaultStaff = AGENCY_STAFF[0] ?? { name: "Charlotte Davies", initials: "CD" }

    const created: SalesOfferRecord = {
      id: `ofr-new-${Date.now()}`,
      reference,
      propertyId: property.id,
      propertyRef: property.reference,
      propertyAddress: property.displayAddress,
      postcode: property.postcode,
      branchId: property.branchId,
      branchName: property.branchName,
      status: "pending",
      offerAmountPence: amountPence,
      askingPricePence: property.pricePence,
      purchaserName: purchaser,
      purchaserEmail: `${purchaser.toLowerCase().replaceAll(/\s+/g, ".")}@example.co.uk`,
      buyingPosition: newPosition,
      financingProof: newFinancingProof.trim() || "Proof of funding requested",
      submittedAt: OFFER_SCREEN_CONFIG.todayLabel,
      targetCompletionDate:
        newTargetCompletion.trim() || OFFER_SCREEN_CONFIG.defaultTargetCompletion,
      vendorSolicitor: {
        firmName: "Solicitor TBC",
        contactName: "To be confirmed",
        email: "conveyancing@vendor-solicitor.co.uk",
        phone: "020 7946 0100",
      },
      purchaserSolicitor: {
        firmName: "Solicitor TBC",
        contactName: "To be confirmed",
        email: "conveyancing@buyer-solicitor.co.uk",
        phone: "020 7946 0200",
      },
      specialConditions: newConditions.trim() || "Standard subject to contract terms.",
      notes: "Newly logged offer awaiting vendor review.",
      assignedUser: defaultStaff,
      progression: null,
      timeline: [
        {
          id: `ot-new-${Date.now()}`,
          summary: `Offer logged at ${formatPence(amountPence)}`,
          detail: `${purchaser} (${BUYING_POSITION_META[newPosition].label})`,
          user: defaultStaff.name,
          when: "Just now",
        },
      ],
    }

    setOffers((current) => [created, ...current])
    setSelectedId(created.id)
    showOfferToast("Offer logged", `${property.displayAddress} at ${formatPence(amountPence)}`)
    setNewPurchaser("")
    setNewAmount("")
    setNewFinancingProof("")
    setNewTargetCompletion("")
    setNewConditions("")
    setLogOpen(false)
  }

  function togglePositionFilter(position: BuyingPosition): void {
    setPositionFilter((current) =>
      current.includes(position)
        ? current.filter((item) => item !== position)
        : [...current, position],
    )
  }

  function resetFilters(): void {
    setSearch("")
    setPositionFilter([])
  }

  const columns = useMemo(
    () =>
      buildOfferColumns({
        onSelect: setSelectedId,
        onOpenOffer,
        onOpenProperty,
        onAccept: handleAcceptOffer,
        onDecline: handleDeclineOffer,
        onWithdraw: handleWithdrawOffer,
      }),
    [handleAcceptOffer, handleDeclineOffer, handleWithdrawOffer, onOpenOffer, onOpenProperty],
  )

  const filterTabs: FilterTabOption[] = [
    { id: "all", label: "All offers", count: tabCounts.all },
    { id: "pending", label: "Pending", count: tabCounts.pending },
    { id: "progression", label: "Accepted / In progression", count: tabCounts.progression },
    { id: "exchanged", label: "Exchanged & completed", count: tabCounts.exchanged },
    { id: "closed", label: "Declined / Fallen through", count: tabCounts.closed },
  ]

  const selectedProgress = selectedOffer?.progression
    ? computeMilestoneProgress(selectedOffer.progression.milestones)
    : null

  return (
    <div className="flex h-full flex-col gap-5 p-6">
      <PageHeader
        actions={
          <Button onClick={() => setLogOpen(true)} size="sm">
            <PlusIcon />
            Log offer
          </Button>
        }
        badge={
          <Badge size="sm" variant="secondary">
            {branchScoped.length}
          </Badge>
        }
        description="Track incoming sales offers, solicitor instructions, conveyancing milestones, and chain progression."
        title="Offers & Sales Progression"
      />

      <StatBand ariaLabel="Sales offers and progression overview" items={stats} />

      <FilterBar
        activeFilterCount={positionFilter.length > 0 ? 1 : 0}
        activeTab={activeTab}
        filters={
          <Menu>
            <MenuTrigger
              render={
                <Button size="sm" variant={positionFilter.length > 0 ? "secondary" : "outline"} />
              }
            >
              <SlidersHorizontalIcon />
              Buying position
              {positionFilter.length > 0 && (
                <Badge size="sm" variant="default">
                  {positionFilter.length}
                </Badge>
              )}
            </MenuTrigger>
            <MenuPopup align="start" className="w-56">
              <MenuGroup>
                <MenuGroupLabel>Buying position</MenuGroupLabel>
                {BUYING_POSITIONS.map((position) => (
                  <MenuCheckboxItem
                    checked={positionFilter.includes(position)}
                    key={position}
                    onCheckedChange={() => togglePositionFilter(position)}
                  >
                    {BUYING_POSITION_META[position].label}
                  </MenuCheckboxItem>
                ))}
              </MenuGroup>
            </MenuPopup>
          </Menu>
        }
        onClearFilters={resetFilters}
        onSearchChange={setSearch}
        onTabChange={(next) => {
          if (isOfferTab(next)) {
            setActiveTab(next)
          }
        }}
        search={search}
        searchPlaceholder="Search property, purchaser, solicitor, ref..."
        tabs={filterTabs}
      />

      <DataTable
        activeRowId={selectedId}
        columns={columns}
        data={filteredOffers}
        emptyState={{
          icon: <HandshakeIcon />,
          title: "No offers or sales match these filters",
          description: "Clear active filters or log a new offer against a sales property.",
          action: (
            <div className="flex items-center gap-2">
              <Button onClick={resetFilters} size="sm" variant="outline">
                Clear filters
              </Button>
              <Button onClick={() => setLogOpen(true)} size="sm">
                <PlusIcon />
                Log offer
              </Button>
            </div>
          ),
        }}
        fill
        getRowId={(row) => row.id}
        onRowClick={(row) => {
          if (onOpenOffer) {
            onOpenOffer(row.id)
          } else {
            setSelectedId(row.id)
          }
        }}
        onSortingChange={setSorting}
        sorting={sorting}
      />

      <RecordDrawer
        actions={
          selectedOffer ? (
            <>
              {onOpenOffer && (
                <Button
                  onClick={() => {
                    setSelectedId(null)
                    onOpenOffer(selectedOffer.id)
                  }}
                  size="sm"
                >
                  <ArrowUpRightIcon />
                  Open full case
                </Button>
              )}
              <Button
                onClick={() => onOpenProperty(selectedOffer.propertyId)}
                size="sm"
                variant="outline"
              >
                <Building2Icon />
                Property
              </Button>
              {selectedOffer.status === "pending" && (
                <>
                  <Button
                    onClick={() => handleAcceptOffer(selectedOffer)}
                    size="sm"
                    variant={onOpenOffer ? "outline" : "default"}
                  >
                    <CheckCircle2Icon />
                    Accept & Create Sale
                  </Button>
                  <Button
                    onClick={() => handleDeclineOffer(selectedOffer)}
                    size="sm"
                    variant="outline"
                  >
                    Decline
                  </Button>
                  <Button
                    onClick={() => handleWithdrawOffer(selectedOffer)}
                    size="sm"
                    variant="outline"
                  >
                    Withdraw
                  </Button>
                </>
              )}
              {selectedOffer.progression?.status === "in_progress" && (
                <>
                  {!selectedOffer.progression.memorandumIssued && (
                    <Button onClick={() => handleIssueMemorandum(selectedOffer)} size="sm">
                      <FileCheck2Icon />
                      Issue Memorandum of Sale
                    </Button>
                  )}
                  <Button
                    onClick={() => handleMarkCompleted(selectedOffer)}
                    size="sm"
                    variant="outline"
                  >
                    <CheckCircle2Icon />
                    Mark Completed
                  </Button>
                  <Button
                    onClick={() => handleMarkFallenThrough(selectedOffer)}
                    size="sm"
                    variant="outline"
                  >
                    <XCircleIcon />
                    Mark Fallen Through
                  </Button>
                </>
              )}
              {isClosedOrFallenThrough(selectedOffer) && (
                <Button onClick={() => handleReopen(selectedOffer)} size="sm">
                  <RotateCcwIcon />
                  Reopen
                </Button>
              )}
            </>
          ) : undefined
        }
        badges={
          selectedOffer ? (
            <>
              <StatusPill
                label={OFFER_STATUS_META[selectedOffer.status].label}
                tone={OFFER_STATUS_META[selectedOffer.status].tone}
              />
              {selectedOffer.progression && (
                <StatusPill
                  label={PROGRESSION_STATUS_META[selectedOffer.progression.status].label}
                  tone={PROGRESSION_STATUS_META[selectedOffer.progression.status].tone}
                />
              )}
              <StatusPill
                label={BUYING_POSITION_META[selectedOffer.buyingPosition].label}
                tone={BUYING_POSITION_META[selectedOffer.buyingPosition].tone}
              />
            </>
          ) : undefined
        }
        onOpenChange={(open) => {
          if (!open) setSelectedId(null)
        }}
        open={selectedOffer !== null}
        subtitle={
          selectedOffer
            ? `${selectedOffer.reference}, ${selectedOffer.purchaserName} (${selectedOffer.branchName})`
            : undefined
        }
        title={selectedOffer?.propertyAddress ?? ""}
      >
        {selectedOffer && (
          <>
            <RecordSection title="Offer Summary">
              <RecordMetaGrid
                items={[
                  {
                    label: "Offer amount",
                    value: (
                      <span className="tabular-nums">
                        {formatPence(selectedOffer.offerAmountPence)} (
                        {computeAskingPercent(
                          selectedOffer.offerAmountPence,
                          selectedOffer.askingPricePence,
                        )}
                        %)
                      </span>
                    ),
                  },
                  {
                    label: "Asking price",
                    value: (
                      <span className="tabular-nums">
                        {formatPence(selectedOffer.askingPricePence)}
                      </span>
                    ),
                  },
                  {
                    label: "Purchaser",
                    value: selectedOffer.purchaserName,
                  },
                  {
                    label: "Target completion",
                    value: (
                      <span className="inline-flex items-center gap-1 tabular-nums">
                        <CalendarDaysIcon className="size-3.5 text-muted-foreground" />
                        {selectedOffer.targetCompletionDate}
                      </span>
                    ),
                  },
                  {
                    label: "Agency fee",
                    value: selectedOffer.progression
                      ? `${formatPence(selectedOffer.progression.projectedFeePence)} (${formatFeeStructure(selectedOffer.progression.fee)})`
                      : `${PROGRESSION_CONFIG.defaultFeePercent}% + VAT (projected)`,
                  },
                  {
                    label: "Negotiator",
                    value: selectedOffer.assignedUser.name,
                  },
                ]}
              />
              <div className="rounded-xl border bg-card px-3.5 py-2.5 text-muted-foreground text-xs leading-relaxed">
                <div>
                  <span className="font-medium text-foreground">Financing proof: </span>
                  {selectedOffer.financingProof}
                </div>
                <div className="mt-1">
                  <span className="font-medium text-foreground">Conditions: </span>
                  {selectedOffer.specialConditions}
                </div>
              </div>
            </RecordSection>

            {selectedOffer.progression && selectedProgress && (
              <RecordSection
                action={
                  <StatusDot
                    label={
                      selectedOffer.progression.memorandumIssued
                        ? `Memo issued ${selectedOffer.progression.memorandumIssuedDate ?? ""}`
                        : "Memo not issued"
                    }
                    tone={selectedOffer.progression.memorandumIssued ? "success" : "warning"}
                  />
                }
                title={`Sales Progression (${selectedProgress.percent}%)`}
              >
                <div className="flex flex-col gap-3 rounded-xl border bg-card p-3.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-muted-foreground">
                      Click any milestone to toggle completion
                    </span>
                    <span className="font-medium text-foreground tabular-nums">
                      {selectedProgress.completed} of {selectedProgress.total} complete
                    </span>
                  </div>
                  <Progress value={selectedProgress.percent} />
                  <div className="flex flex-col divide-y rounded-lg border">
                    {selectedOffer.progression.milestones.map((milestone) => {
                      const isDone = milestone.completedDate !== null
                      return (
                        <button
                          className="flex w-full cursor-pointer items-center justify-between gap-3 px-3 py-2 text-left transition-colors hover:bg-accent/50"
                          key={milestone.key}
                          onClick={() => handleToggleMilestone(selectedOffer, milestone.key)}
                          type="button"
                        >
                          <span className="flex items-center gap-2 text-xs">
                            {isDone ? (
                              <CheckCircle2Icon className="size-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                            ) : (
                              <CircleIcon className="size-4 shrink-0 text-muted-foreground" />
                            )}
                            <span
                              className={cn(
                                isDone ? "font-medium text-foreground" : "text-muted-foreground",
                              )}
                            >
                              {milestone.label}
                            </span>
                          </span>
                          <span className="shrink-0 text-muted-foreground text-xs tabular-nums">
                            {milestone.completedDate ?? "Pending"}
                          </span>
                        </button>
                      )
                    })}
                  </div>
                </div>
              </RecordSection>
            )}

            <RecordSection title="Vendor & Purchaser Solicitors">
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <div className="flex flex-col gap-1 rounded-xl border bg-card p-3">
                  <span className="flex items-center gap-1.5 font-medium text-muted-foreground text-[11px] uppercase tracking-wider">
                    <ScaleIcon className="size-3" />
                    Vendor Solicitor
                  </span>
                  <span className="font-medium text-foreground text-xs">
                    {selectedOffer.vendorSolicitor.firmName}
                  </span>
                  <span className="text-muted-foreground text-xs">
                    {selectedOffer.vendorSolicitor.contactName}
                  </span>
                  <span className="truncate text-muted-foreground text-xs">
                    {selectedOffer.vendorSolicitor.email}
                  </span>
                  <span className="text-muted-foreground text-xs tabular-nums">
                    {selectedOffer.vendorSolicitor.phone}
                  </span>
                </div>
                <div className="flex flex-col gap-1 rounded-xl border bg-card p-3">
                  <span className="flex items-center gap-1.5 font-medium text-muted-foreground text-[11px] uppercase tracking-wider">
                    <ScaleIcon className="size-3" />
                    Purchaser Solicitor
                  </span>
                  <span className="font-medium text-foreground text-xs">
                    {selectedOffer.purchaserSolicitor.firmName}
                  </span>
                  <span className="text-muted-foreground text-xs">
                    {selectedOffer.purchaserSolicitor.contactName}
                  </span>
                  <span className="truncate text-muted-foreground text-xs">
                    {selectedOffer.purchaserSolicitor.email}
                  </span>
                  <span className="text-muted-foreground text-xs tabular-nums">
                    {selectedOffer.purchaserSolicitor.phone}
                  </span>
                </div>
              </div>
            </RecordSection>

            {selectedOffer.progression && selectedOffer.progression.chain.length > 0 && (
              <RecordSection title="Sales Chain">
                <ol className="flex flex-col divide-y rounded-xl border bg-card">
                  {selectedOffer.progression.chain.map((link) => {
                    const posMeta = CHAIN_POSITION_LABELS[link.position]
                    return (
                      <li
                        className={cn(
                          "flex items-start justify-between gap-3 px-3.5 py-2.5",
                          link.position === "subject" && "bg-accent/40",
                        )}
                        key={link.id}
                      >
                        <div className="flex min-w-0 flex-1 flex-col gap-1">
                          <div className="flex items-center gap-1.5">
                            <Link2Icon className="size-3.5 shrink-0 text-muted-foreground" />
                            <StatusPill label={posMeta.label} tone={posMeta.tone} />
                            <span className="truncate font-medium text-foreground text-xs">
                              {link.address}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-muted-foreground text-xs">
                            <span>{link.agencyName}</span>
                            <span>{link.statusLabel}</span>
                          </div>
                        </div>
                        <div className="flex shrink-0 flex-col items-end tabular-nums">
                          <span className="font-medium text-foreground text-xs">
                            {link.pricePence > 0 ? formatPence(link.pricePence) : "—"}
                          </span>
                          <span className="text-muted-foreground text-xs">
                            {link.completedMilestones}/{link.totalMilestones} stages
                          </span>
                        </div>
                      </li>
                    )
                  })}
                </ol>
              </RecordSection>
            )}

            <RecordSection title="Activity Timeline">
              <RecordTimeline
                entries={selectedOffer.timeline.map((entry) => ({
                  id: entry.id,
                  icon: <TrendingUpIcon />,
                  text: entry.summary,
                  detail: `${entry.detail} (${entry.user})`,
                  when: entry.when,
                }))}
              />
            </RecordSection>
          </>
        )}
      </RecordDrawer>

      <Dialog onOpenChange={setLogOpen} open={logOpen}>
        <DialogPopup>
          <DialogHeader>
            <DialogTitle>Log sales offer</DialogTitle>
            <DialogDescription>
              Record an incoming offer against a residential sales property.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleLogOffer}>
            <DialogPanel className="flex flex-col gap-4">
              <Field>
                <FieldLabel>Property</FieldLabel>
                <Select
                  onValueChange={(value) => {
                    if (value) setNewPropertyId(value)
                  }}
                  value={newPropertyId}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectPopup>
                    {SALE_PROPERTIES.map((property) => (
                      <SelectItem key={property.id} value={property.id}>
                        {property.displayAddress} ({formatPence(property.pricePence)})
                      </SelectItem>
                    ))}
                  </SelectPopup>
                </Select>
              </Field>

              <div className="grid grid-cols-2 gap-3">
                <Field>
                  <FieldLabel>Purchaser name</FieldLabel>
                  <Input
                    onChange={(event) => setNewPurchaser(event.target.value)}
                    placeholder="e.g. Jonathan Hargreaves"
                    required
                    value={newPurchaser}
                  />
                </Field>
                <Field>
                  <FieldLabel>Offer amount (£)</FieldLabel>
                  <Input
                    onChange={(event) => setNewAmount(event.target.value)}
                    placeholder="2800000"
                    required
                    value={newAmount}
                  />
                </Field>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <Field>
                  <FieldLabel>Buying position</FieldLabel>
                  <Select
                    onValueChange={(value) => {
                      if (value && isBuyingPosition(value)) {
                        setNewPosition(value)
                      }
                    }}
                    value={newPosition}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectPopup>
                      {BUYING_POSITIONS.map((position) => (
                        <SelectItem key={position} value={position}>
                          {BUYING_POSITION_META[position].label}
                        </SelectItem>
                      ))}
                    </SelectPopup>
                  </Select>
                </Field>
                <Field>
                  <FieldLabel>Target completion</FieldLabel>
                  <Input
                    onChange={(event) => setNewTargetCompletion(event.target.value)}
                    placeholder="e.g. 28 Mar 2027"
                    value={newTargetCompletion}
                  />
                </Field>
              </div>

              <Field>
                <FieldLabel>Financing proof</FieldLabel>
                <Input
                  onChange={(event) => setNewFinancingProof(event.target.value)}
                  placeholder="e.g. Barclays Premier AIP confirmed"
                  value={newFinancingProof}
                />
              </Field>

              <Field>
                <FieldLabel>Special conditions</FieldLabel>
                <Textarea
                  onChange={(event) => setNewConditions(event.target.value)}
                  placeholder="Fixtures, chain conditions, or exclusivity requests..."
                  size="sm"
                  value={newConditions}
                />
              </Field>
            </DialogPanel>
            <DialogFooter>
              <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
              <Button type="submit">Log offer</Button>
            </DialogFooter>
          </form>
        </DialogPopup>
      </Dialog>
    </div>
  )
}
