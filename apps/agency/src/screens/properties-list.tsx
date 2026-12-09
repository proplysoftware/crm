import {
  ArchiveIcon,
  ArchiveRestoreIcon,
  BedDoubleIcon,
  Building2Icon,
  ChevronDownIcon,
  EllipsisIcon,
  EyeIcon,
  FlagIcon,
  GlobeIcon,
  HomeIcon,
  PlusIcon,
  PrinterIcon,
  SlidersHorizontalIcon,
  TagIcon,
  TrendingUpIcon,
} from "lucide-react"
import type React from "react"
import { useMemo, useState } from "react"
import { Avatar, AvatarFallback } from "@proply/ui/components/avatar"
import { Badge } from "@proply/ui/components/badge"
import { Button } from "@proply/ui/components/button"
import { ConfirmDialog } from "@proply/ui/components/confirm-dialog"
import {
  DataTable,
  type DataTableColumnDef,
  DataTableColumnHeader,
  type RowSelectionState,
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
import {
  FloatingActionBar,
  FloatingActionBarButton,
} from "@proply/ui/components/floating-action-bar"
import { Input } from "@proply/ui/components/input"
import {
  Menu,
  MenuCheckboxItem,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuPopup,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuTrigger,
} from "@proply/ui/components/menu"
import { PageHeader } from "@proply/ui/components/page-header"
import {
  RecordDrawer,
  RecordMetaGrid,
  RecordSection,
  RecordTimeline,
} from "@proply/ui/components/record-drawer"
import { SegmentedControl, SegmentedControlItem } from "@proply/ui/components/segmented-control"
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "@proply/ui/components/select"
import { StatBand, type StatBandItem } from "@proply/ui/components/stat-band"
import { StatusDot, StatusPill, type StatusTone } from "@proply/ui/components/status-dot"
import { toastManager } from "@proply/ui/components/toast"
import { cn } from "@proply/ui/lib/utils"
import {
  BOARD_STATUS_META,
  type BoardStatus,
  formatPence,
  formatPropertyPrice,
  type ListingKind,
  PRICE_QUALIFIER_LABELS,
  PROPERTY_STATUS_META,
  PROPERTY_TYPES,
  type PropertyRecord,
  type PropertyStatus,
  type PropertyTypeName,
  statusOptionsForKind,
  type TenureKind,
} from "../data/properties"

export type PropertiesViewMode = "sale" | "letting" | "boards" | "archived"

const BEDROOM_OPTIONS = [
  { value: "any", label: "Any beds" },
  { value: "0", label: "Studio" },
  { value: "1", label: "1+ beds" },
  { value: "2", label: "2+ beds" },
  { value: "3", label: "3+ beds" },
  { value: "4", label: "4+ beds" },
  { value: "5", label: "5+ beds" },
] as const

const BOARD_STATUS_OPTIONS: BoardStatus[] = [
  "not_set",
  "not_required",
  "required",
  "installed",
  "under_offer",
  "sold_let",
  "removed",
]

const PENCE_PER_POUND = 100

const propertyIconBg: Record<StatusTone, string> = {
  neutral: "bg-muted text-muted-foreground",
  info: "bg-sky-500/12 text-sky-700 dark:text-sky-300",
  success: "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300",
  warning: "bg-amber-500/14 text-amber-800 dark:text-amber-300",
  destructive: "bg-red-500/12 text-red-700 dark:text-red-300",
  violet: "bg-violet-500/12 text-violet-700 dark:text-violet-300",
  teal: "bg-teal-500/12 text-teal-700 dark:text-teal-300",
  orange: "bg-orange-500/12 text-orange-700 dark:text-orange-300",
}

const epcTone: Record<PropertyRecord["epcCurrentBand"], StatusTone> = {
  A: "success",
  B: "success",
  C: "teal",
  D: "warning",
  E: "orange",
  F: "destructive",
  G: "destructive",
}

function showToast(title: string, description?: string): void {
  toastManager.add({
    title,
    description,
    type: "success",
  })
}

function buildPropertyColumns(params: {
  mode: PropertiesViewMode
  onSelectProperty: (id: string | null) => void
  onUpdateProperties: (ids: string[], patch: Partial<PropertyRecord>, summary: string) => void
  onArchiveProperty: (id: string) => void
}): DataTableColumnDef<PropertyRecord>[] {
  const { mode, onSelectProperty, onUpdateProperties, onArchiveProperty } = params
  return [
    {
      accessorKey: "displayAddress",
      header: ({ column }) => <DataTableColumnHeader column={column} title="Property" />,
      cell: ({ row }) => {
        const property = row.original
        return (
          <div className="flex min-w-52 items-center gap-3">
            <span
              className={cn(
                "flex size-8 shrink-0 items-center justify-center rounded-lg",
                propertyIconBg[property.accentTone],
              )}
            >
              <HomeIcon className="size-4" />
            </span>
            <div className="flex min-w-0 flex-col">
              <span className="truncate font-medium text-foreground">
                {property.displayAddress}
              </span>
              <span className="flex items-center gap-1.5 truncate text-muted-foreground text-xs">
                <span className="font-mono text-[11px]">{property.postcode}</span>
                <span>·</span>
                <span>{property.propertyType}</span>
                <span className="hidden sm:inline">·</span>
                <span className="hidden font-mono text-[11px] sm:inline">{property.reference}</span>
              </span>
            </div>
          </div>
        )
      },
    },
    {
      accessorKey: "bedrooms",
      header: ({ column }) => <DataTableColumnHeader column={column} title="Specs" />,
      cell: ({ row }) => {
        const property = row.original
        return (
          <div className="flex flex-col">
            <span className="tabular-nums text-foreground text-xs font-medium">
              {property.bedrooms === 0 ? "Studio" : `${property.bedrooms} bed`} ·{" "}
              {property.bathrooms} bath
            </span>
            <span className="text-muted-foreground text-xs">{property.tenure}</span>
          </div>
        )
      },
    },
    {
      accessorKey: "pricePence",
      header: ({ column }) => (
        <DataTableColumnHeader column={column} title={mode === "letting" ? "Rent" : "Price"} />
      ),
      cell: ({ row }) => {
        const property = row.original
        const qualifier = PRICE_QUALIFIER_LABELS[property.priceQualifier]
        return (
          <div className="flex flex-col">
            <span className="font-medium tabular-nums text-foreground">
              {formatPropertyPrice(property)}
            </span>
            {qualifier && <span className="text-muted-foreground text-xs">{qualifier}</span>}
          </div>
        )
      },
    },
    {
      accessorKey: "status",
      header: "Status",
      cell: ({ row }) => {
        const property = row.original
        const meta = PROPERTY_STATUS_META[property.status]
        const options = statusOptionsForKind(property.kind)
        return (
          <Menu>
            <MenuTrigger
              aria-label={`Change status for ${property.displayAddress}`}
              className="group/status inline-flex cursor-pointer items-center gap-1 rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring"
              onClick={(event) => event.stopPropagation()}
            >
              <StatusPill label={meta.label} tone={meta.tone} />
              <ChevronDownIcon className="size-3.5 text-muted-foreground opacity-0 transition-opacity group-hover/status:opacity-100 group-data-popup-open/status:opacity-100" />
            </MenuTrigger>
            <MenuPopup align="start" className="w-48">
              <MenuGroup>
                <MenuGroupLabel>Listing status</MenuGroupLabel>
                <MenuRadioGroup
                  onValueChange={(value) => {
                    const nextStatus = value as PropertyStatus
                    onUpdateProperties(
                      [property.id],
                      { status: nextStatus },
                      `Status changed to ${PROPERTY_STATUS_META[nextStatus].label}`,
                    )
                    showToast(
                      property.displayAddress,
                      `Status set to ${PROPERTY_STATUS_META[nextStatus].label}`,
                    )
                  }}
                  value={property.status}
                >
                  {options.map((statusOption) => (
                    <MenuRadioItem key={statusOption} value={statusOption}>
                      {PROPERTY_STATUS_META[statusOption].label}
                    </MenuRadioItem>
                  ))}
                </MenuRadioGroup>
              </MenuGroup>
            </MenuPopup>
          </Menu>
        )
      },
    },
    {
      accessorKey: "boardStatus",
      header: "Board",
      cell: ({ row }) => {
        const meta = BOARD_STATUS_META[row.original.boardStatus]
        return <StatusDot label={meta.label} tone={meta.tone} />
      },
    },
    {
      accessorKey: "branchName",
      header: "Branch",
      cell: ({ row }) => {
        const property = row.original
        return (
          <div className="flex items-center gap-2">
            <Avatar className="[--avatar-size:--spacing(6)]">
              <AvatarFallback className="bg-muted font-medium text-[10px] text-foreground">
                {property.assignedUser.initials}
              </AvatarFallback>
            </Avatar>
            <div className="flex flex-col">
              <span className="text-foreground text-xs">{property.branchName}</span>
              <span className="text-muted-foreground text-[11px]">
                {property.assignedUser.name}
              </span>
            </div>
          </div>
        )
      },
    },
    {
      accessorKey: "onMarket",
      header: mode === "letting" ? "Available" : "On Market",
      cell: ({ row }) => {
        const property = row.original
        if (mode === "letting") {
          return (
            <div className="flex flex-col">
              <span className="text-foreground text-xs">{property.availableFromDate ?? "TBC"}</span>
              <span className="text-muted-foreground text-[11px]">
                {property.onMarket ? "On market" : "Off market"}
              </span>
            </div>
          )
        }
        return property.onMarket ? (
          <div className="flex flex-col">
            <StatusDot label="Live" tone="success" />
            <span className="text-muted-foreground text-[11px] tabular-nums">
              {property.marketFromDate}
            </span>
          </div>
        ) : (
          <StatusDot label="Off market" tone="neutral" />
        )
      },
    },
    {
      id: "actions",
      header: "",
      cell: ({ row }) => {
        const property = row.original
        return (
          <div className="flex justify-end">
            <Menu>
              <MenuTrigger
                aria-label={`Actions for ${property.displayAddress}`}
                onClick={(event) => event.stopPropagation()}
                render={<Button size="icon-sm" variant="ghost" />}
              >
                <EllipsisIcon />
              </MenuTrigger>
              <MenuPopup align="end" className="w-52">
                <MenuItem onClick={() => onSelectProperty(property.id)}>
                  <EyeIcon />
                  View summary
                </MenuItem>
                <MenuItem
                  onClick={() => {
                    const nextOnMarket = !property.onMarket
                    onUpdateProperties(
                      [property.id],
                      {
                        onMarket: nextOnMarket,
                        marketFromDate: nextOnMarket ? "09 Dec 2026" : property.marketFromDate,
                      },
                      nextOnMarket ? "Put on market" : "Taken off market",
                    )
                    showToast(
                      property.displayAddress,
                      nextOnMarket ? "Now live on portals & website" : "Taken off market",
                    )
                  }}
                >
                  <GlobeIcon />
                  {property.onMarket ? "Take off market" : "Put on market"}
                </MenuItem>
                <MenuItem
                  onClick={() => {
                    const nextBoard: BoardStatus =
                      property.boardStatus === "installed" ? "removed" : "installed"
                    onUpdateProperties(
                      [property.id],
                      { boardStatus: nextBoard },
                      `Board status set to ${BOARD_STATUS_META[nextBoard].label}`,
                    )
                    showToast(
                      property.displayAddress,
                      `Board set to ${BOARD_STATUS_META[nextBoard].label}`,
                    )
                  }}
                >
                  <FlagIcon />
                  {property.boardStatus === "installed"
                    ? "Mark board removed"
                    : "Mark board installed"}
                </MenuItem>
                <MenuSeparator />
                <MenuItem
                  onClick={() => onArchiveProperty(property.id)}
                  variant={property.archivedAt ? "default" : "destructive"}
                >
                  {property.archivedAt ? <ArchiveRestoreIcon /> : <ArchiveIcon />}
                  {property.archivedAt ? "Restore property" : "Archive property"}
                </MenuItem>
              </MenuPopup>
            </Menu>
          </div>
        )
      },
    },
  ]
}

export interface PropertiesListScreenProps {
  mode: PropertiesViewMode
  onModeChange: (mode: PropertiesViewMode) => void
  branchId: string
  properties: PropertyRecord[]
  onUpdateProperties: (ids: string[], patch: Partial<PropertyRecord>, summary: string) => void
  onCreateProperty: (record: PropertyRecord) => void
  selectedPropertyId: string | null
  onSelectProperty: (id: string | null) => void
}

export function PropertiesListScreen({
  mode,
  onModeChange,
  branchId,
  properties,
  onUpdateProperties,
  onCreateProperty,
  selectedPropertyId,
  onSelectProperty,
}: PropertiesListScreenProps): React.ReactElement {
  const [statusTab, setStatusTab] = useState<string>("all")
  const [search, setSearch] = useState("")
  const [minBeds, setMinBeds] = useState<string>("any")
  const [typeFilter, setTypeFilter] = useState<PropertyTypeName[]>([])
  const [boardFilter, setBoardFilter] = useState<BoardStatus[]>([])
  const [onMarketOnly, setOnMarketOnly] = useState(false)
  const [sorting, setSorting] = useState<SortingState>([])
  const [rowSelection, setRowSelection] = useState<RowSelectionState>({})
  const [archiveIds, setArchiveIds] = useState<string[] | null>(null)
  const [addOpen, setAddOpen] = useState(false)

  const [newAddress, setNewAddress] = useState("")
  const [newPostcode, setNewPostcode] = useState("")
  const [newOwner, setNewOwner] = useState("")
  const [newType, setNewType] = useState<PropertyTypeName>("Flat / Apartment")
  const [newBeds, setNewBeds] = useState("2")
  const [newPrice, setNewPrice] = useState("")
  const [newKind, setNewKind] = useState<ListingKind>(mode === "letting" ? "letting" : "sale")

  const scopedByMode = useMemo(() => {
    return properties.filter((property) => {
      if (branchId !== "all" && property.branchId !== branchId) {
        return false
      }
      if (mode === "archived") {
        return property.archivedAt !== null
      }
      if (property.archivedAt !== null) {
        return false
      }
      if (mode === "boards") {
        return (
          property.boardStatus === "required" ||
          property.boardStatus === "installed" ||
          property.boardStatus === "under_offer" ||
          property.boardStatus === "sold_let"
        )
      }
      return property.kind === mode
    })
  }, [branchId, mode, properties])

  const counts = useMemo(() => {
    const stcKey: PropertyStatus = mode === "letting" ? "let_stc" : "sold_stc"
    return {
      all: scopedByMode.length,
      available: scopedByMode.filter((p) => p.status === "available").length,
      underOffer: scopedByMode.filter((p) => p.status === "under_offer").length,
      stc: scopedByMode.filter(
        (p) => p.status === stcKey || p.status === "sold_stc" || p.status === "let_stc",
      ).length,
      valuation: scopedByMode.filter(
        (p) => p.status === "new_valuation" || p.status === "valuation_completed",
      ).length,
      onMarket: scopedByMode.filter((p) => p.onMarket).length,
      boardsRequired: scopedByMode.filter((p) => p.boardStatus === "required").length,
    }
  }, [mode, scopedByMode])

  const filteredRows = useMemo(() => {
    const query = search.trim().toLowerCase()
    return scopedByMode.filter((property) => {
      if (statusTab === "available" && property.status !== "available") return false
      if (statusTab === "under_offer" && property.status !== "under_offer") return false
      if (statusTab === "stc" && property.status !== "sold_stc" && property.status !== "let_stc") {
        return false
      }
      if (
        statusTab === "valuation" &&
        property.status !== "new_valuation" &&
        property.status !== "valuation_completed"
      ) {
        return false
      }
      if (minBeds !== "any") {
        const bedsNum = Number(minBeds)
        if (bedsNum === 0) {
          if (property.bedrooms !== 0) return false
        } else if (property.bedrooms < bedsNum) {
          return false
        }
      }
      if (typeFilter.length > 0 && !typeFilter.includes(property.propertyType)) return false
      if (boardFilter.length > 0 && !boardFilter.includes(property.boardStatus)) return false
      if (onMarketOnly && !property.onMarket) return false
      if (query.length > 0) {
        const haystack =
          `${property.displayAddress} ${property.postcode} ${property.reference} ${property.ownerName} ${property.branchName}`.toLowerCase()
        if (!haystack.includes(query)) return false
      }
      return true
    })
  }, [boardFilter, minBeds, onMarketOnly, scopedByMode, search, statusTab, typeFilter])

  const activeFilterCount =
    (minBeds !== "any" ? 1 : 0) + typeFilter.length + boardFilter.length + (onMarketOnly ? 1 : 0)

  const selectedIds = useMemo(
    () =>
      Object.keys(rowSelection).filter(
        (id) => rowSelection[id] && filteredRows.some((row) => row.id === id),
      ),
    [filteredRows, rowSelection],
  )

  const selectedProperty = useMemo(
    () => properties.find((property) => property.id === selectedPropertyId) ?? null,
    [properties, selectedPropertyId],
  )

  const resetFilters = () => {
    setStatusTab("all")
    setSearch("")
    setMinBeds("any")
    setTypeFilter([])
    setBoardFilter([])
    setOnMarketOnly(false)
  }

  const toggleType = (type: PropertyTypeName) => {
    setTypeFilter((current) =>
      current.includes(type) ? current.filter((item) => item !== type) : [...current, type],
    )
  }

  const toggleBoard = (board: BoardStatus) => {
    setBoardFilter((current) =>
      current.includes(board) ? current.filter((item) => item !== board) : [...current, board],
    )
  }

  const handleBulkStatus = (status: PropertyStatus) => {
    const label = PROPERTY_STATUS_META[status].label
    onUpdateProperties(selectedIds, { status }, `Status updated to ${label}`)
    showToast(`Updated ${selectedIds.length} properties`, `Status set to ${label}`)
    setRowSelection({})
  }

  const handleBulkBoard = (boardStatus: BoardStatus) => {
    const label = BOARD_STATUS_META[boardStatus].label
    onUpdateProperties(selectedIds, { boardStatus }, `Board status updated to ${label}`)
    showToast(`Updated ${selectedIds.length} properties`, `Board set to ${label}`)
    setRowSelection({})
  }

  const handleBulkMarket = (onMarket: boolean) => {
    const marketFromDate = onMarket ? "09 Dec 2026" : null
    onUpdateProperties(
      selectedIds,
      { onMarket, marketFromDate },
      onMarket ? "Put on market" : "Taken off market",
    )
    showToast(
      onMarket ? "Put on market" : "Taken off market",
      `${selectedIds.length} properties updated`,
    )
    setRowSelection({})
  }

  const handleConfirmArchive = () => {
    if (!archiveIds || archiveIds.length === 0) return
    const isRestore = mode === "archived"
    onUpdateProperties(
      archiveIds,
      isRestore ? { archivedAt: null } : { archivedAt: "09 Dec 2026", onMarket: false },
      isRestore ? "Restored from archive" : "Archived property",
    )
    showToast(
      isRestore ? "Properties restored" : "Properties archived",
      isRestore
        ? `${archiveIds.length} restored (kept off-market until relisted)`
        : `${archiveIds.length} moved to archive and taken off market`,
    )
    if (selectedPropertyId && archiveIds.includes(selectedPropertyId)) {
      onSelectProperty(null)
    }
    setRowSelection({})
    setArchiveIds(null)
  }

  const handleAddProperty = (event: React.FormEvent) => {
    event.preventDefault()
    const trimmedAddress = newAddress.trim()
    const trimmedPostcode = newPostcode.trim().toUpperCase()
    if (!trimmedAddress || !trimmedPostcode) return

    const parsedPrice = Number(newPrice.replaceAll(/[^0-9]/g, ""))
    const fallbackPrice = newKind === "letting" ? 2800 : 850000
    const pricePence = (parsedPrice > 0 ? parsedPrice : fallbackPrice) * PENCE_PER_POUND
    const bedsNumber = Number(newBeds) || 0
    const tenure: TenureKind = newKind === "letting" ? "AST" : "Freehold"
    const nextRef =
      newKind === "letting" ? `LET-${2030 + properties.length}` : `PRP-${1075 + properties.length}`

    const record: PropertyRecord = {
      id: `prop-new-${Date.now()}`,
      reference: nextRef,
      kind: newKind,
      displayAddress: trimmedAddress,
      street: trimmedAddress,
      town: "London",
      postcode: trimmedPostcode,
      propertyType: newType,
      bedrooms: bedsNumber,
      bathrooms: Math.max(1, Math.min(bedsNumber, 3)),
      receptions: 1,
      floorAreaSqm: Math.max(42, bedsNumber * 36 + 38),
      tenure,
      tenureUnexpiredYears: null,
      pricePence,
      priceQualifier: newKind === "sale" ? "guide_price" : "none",
      rentFrequency: newKind === "letting" ? "monthly" : null,
      status: "available",
      boardStatus: "required",
      onMarket: true,
      marketFromDate: "09 Dec 2026",
      availableFromDate: newKind === "letting" ? "Immediate" : null,
      branchId: branchId === "canary-wharf" || branchId === "kensington" ? branchId : "mayfair",
      branchName:
        branchId === "canary-wharf"
          ? "City Centre"
          : branchId === "kensington"
            ? "West End"
            : "Head Office",
      assignedUser: { name: "Charlotte Davies", initials: "CD" },
      ownerName: newOwner.trim() || "Private Client",
      councilTaxBand: "E",
      epcCurrentRating: 78,
      epcPotentialRating: 85,
      epcCurrentBand: "C",
      annualGroundRentPence: null,
      annualServiceChargePence: null,
      depositPence: newKind === "letting" ? Math.round((pricePence * 5) / 4) : null,
      createdAt: "09 Dec 2026",
      archivedAt: null,
      accentTone: newKind === "letting" ? "violet" : "teal",
      history: [
        {
          id: `h-new-${Date.now()}`,
          field: "market_state",
          user: "Charlotte Davies",
          summary: "Property created and put on market",
          detail: `${nextRef} · ${trimmedPostcode}`,
          when: "Just now",
        },
      ],
    }

    onCreateProperty(record)
    showToast("Property added", `${trimmedAddress} (${nextRef})`)
    setNewAddress("")
    setNewPostcode("")
    setNewOwner("")
    setNewPrice("")
    setAddOpen(false)
  }

  const statItems: StatBandItem[] = [
    {
      id: "on-market",
      label: "On market",
      value: counts.onMarket,
      suffix: `of ${counts.all}`,
      hint: `${counts.all > 0 ? Math.round((counts.onMarket / counts.all) * 100) : 0}% live`,
      meter: {
        filled: counts.onMarket,
        total: Math.max(1, counts.all),
        tone: "primary",
      },
      active: onMarketOnly,
      onClick: () => setOnMarketOnly((current) => !current),
    },
    {
      id: "available",
      label: "Available",
      value: counts.available,
      caption: "Ready for viewings & matching",
      active: statusTab === "available",
      onClick: () => setStatusTab((current) => (current === "available" ? "all" : "available")),
    },
    {
      id: "under-offer",
      label: mode === "letting" ? "Under offer / Let STC" : "Under offer / Sold STC",
      shortLabel: "Offers / STC",
      value: counts.underOffer + counts.stc,
      caption: `${counts.underOffer} under offer · ${counts.stc} STC`,
      active: statusTab === "under_offer" || statusTab === "stc",
      onClick: () => setStatusTab((current) => (current === "under_offer" ? "all" : "under_offer")),
    },
    {
      id: "boards-required",
      label: "Boards required",
      shortLabel: "Boards",
      value: counts.boardsRequired,
      icon:
        counts.boardsRequired > 0 ? (
          <FlagIcon className="size-4 text-warning-foreground" />
        ) : undefined,
      caption: "Awaiting contractor install",
      active: boardFilter.includes("required"),
      onClick: () =>
        setBoardFilter((current) =>
          current.includes("required") ? current.filter((b) => b !== "required") : ["required"],
        ),
    },
  ]

  const filterTabs: FilterTabOption[] =
    mode === "archived"
      ? [{ id: "all", label: "All archived", count: counts.all }]
      : [
          { id: "all", label: "All", count: counts.all },
          { id: "available", label: "Available", count: counts.available },
          { id: "under_offer", label: "Under Offer", count: counts.underOffer },
          {
            id: "stc",
            label: mode === "letting" ? "Let STC" : "Sold STC",
            count: counts.stc,
          },
          { id: "valuation", label: "Valuations", count: counts.valuation },
        ]

  const columns = useMemo(
    () =>
      buildPropertyColumns({
        mode,
        onSelectProperty,
        onUpdateProperties,
        onArchiveProperty: (id) => setArchiveIds([id]),
      }),
    [mode, onSelectProperty, onUpdateProperties],
  )

  const headerTitle =
    mode === "letting"
      ? "Lettings Properties"
      : mode === "boards"
        ? "Board Status Overview"
        : mode === "archived"
          ? "Archived Properties"
          : "Sales Properties"

  const headerDescription =
    mode === "letting"
      ? "Managed residential rentals, availability dates, deposits, and marketing status."
      : mode === "boards"
        ? "Track For Sale and To Let board installs, updates, and removals across branches."
        : mode === "archived"
          ? "Completed and archived properties retained for compliance and audit history."
          : "Active residential sales instructions, valuations, pricing, and portal marketing."

  return (
    <div className="flex flex-col gap-5 px-4 pt-5 pb-28 sm:px-6 sm:pt-6">
      <PageHeader
        actions={
          <>
            <SegmentedControl size="sm">
              <SegmentedControlItem
                aria-current={mode === "sale" ? "page" : undefined}
                data-pressed={mode === "sale" ? "" : undefined}
                onClick={() => {
                  onModeChange("sale")
                  setStatusTab("all")
                }}
              >
                Sales
              </SegmentedControlItem>
              <SegmentedControlItem
                aria-current={mode === "letting" ? "page" : undefined}
                data-pressed={mode === "letting" ? "" : undefined}
                onClick={() => {
                  onModeChange("letting")
                  setStatusTab("all")
                }}
              >
                Lettings
              </SegmentedControlItem>
              <SegmentedControlItem
                aria-current={mode === "archived" ? "page" : undefined}
                data-pressed={mode === "archived" ? "" : undefined}
                onClick={() => {
                  onModeChange("archived")
                  setStatusTab("all")
                }}
              >
                Archived
              </SegmentedControlItem>
            </SegmentedControl>
            <Button
              onClick={() => {
                setNewKind(mode === "letting" ? "letting" : "sale")
                setAddOpen(true)
              }}
              size="sm"
            >
              <PlusIcon />
              Add property
            </Button>
          </>
        }
        badge={
          <Badge size="sm" variant="secondary">
            {scopedByMode.length}
          </Badge>
        }
        description={headerDescription}
        title={headerTitle}
      />

      {mode !== "archived" && <StatBand items={statItems} />}

      <FilterBar
        activeFilterCount={activeFilterCount}
        activeTab={statusTab}
        filters={
          <>
            <Menu>
              <MenuTrigger
                render={<Button size="sm" variant={minBeds !== "any" ? "secondary" : "outline"} />}
              >
                <BedDoubleIcon />
                {BEDROOM_OPTIONS.find((option) => option.value === minBeds)?.label ?? "Bedrooms"}
              </MenuTrigger>
              <MenuPopup align="start" className="w-44">
                <MenuGroup>
                  <MenuGroupLabel>Minimum bedrooms</MenuGroupLabel>
                  <MenuRadioGroup onValueChange={setMinBeds} value={minBeds}>
                    {BEDROOM_OPTIONS.map((option) => (
                      <MenuRadioItem key={option.value} value={option.value}>
                        {option.label}
                      </MenuRadioItem>
                    ))}
                  </MenuRadioGroup>
                </MenuGroup>
              </MenuPopup>
            </Menu>

            <Menu>
              <MenuTrigger
                render={
                  <Button size="sm" variant={typeFilter.length > 0 ? "secondary" : "outline"} />
                }
              >
                <Building2Icon />
                Type
                {typeFilter.length > 0 && (
                  <Badge size="sm" variant="default">
                    {typeFilter.length}
                  </Badge>
                )}
              </MenuTrigger>
              <MenuPopup align="start" className="w-52">
                <MenuGroup>
                  <MenuGroupLabel>Property type</MenuGroupLabel>
                  {PROPERTY_TYPES.map((type) => (
                    <MenuCheckboxItem
                      checked={typeFilter.includes(type)}
                      key={type}
                      onCheckedChange={() => toggleType(type)}
                    >
                      {type}
                    </MenuCheckboxItem>
                  ))}
                </MenuGroup>
              </MenuPopup>
            </Menu>

            <Menu>
              <MenuTrigger
                render={
                  <Button size="sm" variant={boardFilter.length > 0 ? "secondary" : "outline"} />
                }
              >
                <SlidersHorizontalIcon />
                Board
                {boardFilter.length > 0 && (
                  <Badge size="sm" variant="default">
                    {boardFilter.length}
                  </Badge>
                )}
              </MenuTrigger>
              <MenuPopup align="start" className="w-48">
                <MenuGroup>
                  <MenuGroupLabel>Board status</MenuGroupLabel>
                  {BOARD_STATUS_OPTIONS.map((board) => (
                    <MenuCheckboxItem
                      checked={boardFilter.includes(board)}
                      key={board}
                      onCheckedChange={() => toggleBoard(board)}
                    >
                      {BOARD_STATUS_META[board].label}
                    </MenuCheckboxItem>
                  ))}
                </MenuGroup>
              </MenuPopup>
            </Menu>

            {mode !== "archived" && (
              <Button
                onClick={() => setOnMarketOnly((current) => !current)}
                size="sm"
                variant={onMarketOnly ? "secondary" : "outline"}
              >
                <GlobeIcon />
                On market
              </Button>
            )}
          </>
        }
        onClearFilters={resetFilters}
        onSearchChange={setSearch}
        onTabChange={setStatusTab}
        search={search}
        searchPlaceholder="Search address, postcode, ref, owner..."
        tabs={filterTabs}
      />

      <DataTable
        activeRowId={selectedPropertyId}
        columns={columns}
        data={filteredRows}
        emptyState={{
          icon: <Building2Icon />,
          title: "No properties match these filters",
          description: "Try clearing one of your active filters or add a new property instruction.",
          action: (
            <div className="flex items-center gap-2">
              <Button onClick={resetFilters} size="sm" variant="outline">
                Clear filters
              </Button>
              <Button onClick={() => setAddOpen(true)} size="sm">
                <PlusIcon />
                Add property
              </Button>
            </div>
          ),
        }}
        enableSelection
        getRowId={(row) => row.id}
        onRowClick={(row) => onSelectProperty(row.id)}
        onRowSelectionChange={setRowSelection}
        onSortingChange={setSorting}
        rowSelection={rowSelection}
        sorting={sorting}
      />

      <FloatingActionBar onClear={() => setRowSelection({})} selectedCount={selectedIds.length}>
        <Menu>
          <MenuTrigger render={<FloatingActionBarButton />}>
            <TagIcon />
            Status
          </MenuTrigger>
          <MenuPopup align="center" side="top">
            <MenuGroup>
              <MenuGroupLabel>Set status</MenuGroupLabel>
              {statusOptionsForKind(mode === "letting" ? "letting" : "sale").map((status) => (
                <MenuItem key={status} onClick={() => handleBulkStatus(status)}>
                  {PROPERTY_STATUS_META[status].label}
                </MenuItem>
              ))}
            </MenuGroup>
          </MenuPopup>
        </Menu>

        <Menu>
          <MenuTrigger render={<FloatingActionBarButton />}>
            <FlagIcon />
            Board
          </MenuTrigger>
          <MenuPopup align="center" side="top">
            <MenuGroup>
              <MenuGroupLabel>Update board status</MenuGroupLabel>
              {BOARD_STATUS_OPTIONS.map((board) => (
                <MenuItem key={board} onClick={() => handleBulkBoard(board)}>
                  {BOARD_STATUS_META[board].label}
                </MenuItem>
              ))}
            </MenuGroup>
          </MenuPopup>
        </Menu>

        <FloatingActionBarButton onClick={() => handleBulkMarket(true)}>
          <GlobeIcon />
          Put on market
        </FloatingActionBarButton>

        <FloatingActionBarButton
          onClick={() => {
            showToast(
              "Print summary ready",
              `Prepared property summary list for ${selectedIds.length} properties`,
            )
          }}
        >
          <PrinterIcon />
          Print list
        </FloatingActionBarButton>

        <FloatingActionBarButton
          destructive={mode !== "archived"}
          onClick={() => setArchiveIds(selectedIds)}
        >
          {mode === "archived" ? <ArchiveRestoreIcon /> : <ArchiveIcon />}
          {mode === "archived" ? "Restore" : "Archive"}
        </FloatingActionBarButton>
      </FloatingActionBar>

      <RecordDrawer
        actions={
          selectedProperty ? (
            <>
              <Button
                onClick={() => {
                  const nextOnMarket = !selectedProperty.onMarket
                  onUpdateProperties(
                    [selectedProperty.id],
                    {
                      onMarket: nextOnMarket,
                      marketFromDate: nextOnMarket
                        ? "09 Dec 2026"
                        : selectedProperty.marketFromDate,
                    },
                    nextOnMarket ? "Put on market" : "Taken off market",
                  )
                  showToast(
                    selectedProperty.displayAddress,
                    nextOnMarket ? "Put on market" : "Taken off market",
                  )
                }}
                size="sm"
                variant="outline"
              >
                <GlobeIcon />
                {selectedProperty.onMarket ? "Take off market" : "Put on market"}
              </Button>
              <Button
                onClick={() => setArchiveIds([selectedProperty.id])}
                size="sm"
                variant="outline"
              >
                {selectedProperty.archivedAt ? <ArchiveRestoreIcon /> : <ArchiveIcon />}
                {selectedProperty.archivedAt ? "Restore" : "Archive"}
              </Button>
            </>
          ) : undefined
        }
        badges={
          selectedProperty ? (
            <>
              <StatusPill
                label={PROPERTY_STATUS_META[selectedProperty.status].label}
                tone={PROPERTY_STATUS_META[selectedProperty.status].tone}
              />
              <StatusPill
                label={selectedProperty.onMarket ? "On Market" : "Off Market"}
                tone={selectedProperty.onMarket ? "success" : "neutral"}
              />
              <StatusPill
                label={`EPC ${selectedProperty.epcCurrentBand} (${selectedProperty.epcCurrentRating}/${selectedProperty.epcPotentialRating})`}
                tone={epcTone[selectedProperty.epcCurrentBand]}
              />
            </>
          ) : undefined
        }
        leading={
          selectedProperty ? (
            <span
              className={cn(
                "flex size-10 shrink-0 items-center justify-center rounded-xl",
                propertyIconBg[selectedProperty.accentTone],
              )}
            >
              <HomeIcon className="size-5" />
            </span>
          ) : undefined
        }
        onOpenChange={(open) => {
          if (!open) onSelectProperty(null)
        }}
        open={selectedProperty !== null}
        subtitle={
          selectedProperty
            ? `${selectedProperty.postcode} · ${selectedProperty.reference} · ${selectedProperty.branchName}`
            : undefined
        }
        title={selectedProperty?.displayAddress ?? ""}
      >
        {selectedProperty && (
          <>
            <RecordSection title="Listing & Specs">
              <RecordMetaGrid
                items={[
                  {
                    label: selectedProperty.kind === "letting" ? "Asking rent" : "Asking price",
                    value: (
                      <span className="tabular-nums">{formatPropertyPrice(selectedProperty)}</span>
                    ),
                  },
                  {
                    label: "Property type",
                    value: selectedProperty.propertyType,
                  },
                  {
                    label: "Accommodation",
                    value: `${selectedProperty.bedrooms === 0 ? "Studio" : `${selectedProperty.bedrooms} bed`} · ${selectedProperty.bathrooms} bath · ${selectedProperty.receptions} rec`,
                  },
                  {
                    label: "Floor area",
                    value: `${selectedProperty.floorAreaSqm} sq m`,
                  },
                  {
                    label: "Board status",
                    value: (
                      <StatusDot
                        label={BOARD_STATUS_META[selectedProperty.boardStatus].label}
                        tone={BOARD_STATUS_META[selectedProperty.boardStatus].tone}
                      />
                    ),
                  },
                  {
                    label: "Negotiator",
                    value: selectedProperty.assignedUser.name,
                  },
                ]}
              />
            </RecordSection>

            <RecordSection title="UK Material Information">
              <RecordMetaGrid
                items={[
                  {
                    label: "Owner",
                    value: selectedProperty.ownerName,
                  },
                  {
                    label: "Tenure",
                    value: selectedProperty.tenureUnexpiredYears
                      ? `${selectedProperty.tenure} (${selectedProperty.tenureUnexpiredYears} yrs)`
                      : selectedProperty.tenure,
                  },
                  {
                    label: "Council tax",
                    value: `Band ${selectedProperty.councilTaxBand}`,
                  },
                  {
                    label: "EPC rating",
                    value: `${selectedProperty.epcCurrentBand} · ${selectedProperty.epcCurrentRating} / ${selectedProperty.epcPotentialRating}`,
                  },
                  ...(selectedProperty.annualServiceChargePence !== null
                    ? [
                        {
                          label: "Service charge",
                          value: `${formatPence(selectedProperty.annualServiceChargePence)} / yr`,
                        },
                      ]
                    : []),
                  ...(selectedProperty.depositPence !== null
                    ? [
                        {
                          label: "Deposit",
                          value: formatPence(selectedProperty.depositPence),
                        },
                      ]
                    : []),
                ]}
              />
            </RecordSection>

            <RecordSection title="Change History">
              <RecordTimeline
                entries={selectedProperty.history.map((entry) => ({
                  id: entry.id,
                  icon: <TrendingUpIcon />,
                  text: entry.summary,
                  detail: `${entry.detail} · ${entry.user}`,
                  when: entry.when,
                }))}
              />
            </RecordSection>
          </>
        )}
      </RecordDrawer>

      <ConfirmDialog
        confirmLabel={mode === "archived" ? "Restore" : "Archive"}
        description={
          mode === "archived"
            ? `Restore ${archiveIds?.length ?? 0} propert${archiveIds?.length === 1 ? "y" : "ies"}? Listings remain off-market until explicitly relisted.`
            : `Archive ${archiveIds?.length ?? 0} propert${archiveIds?.length === 1 ? "y" : "ies"}? Active listings will automatically be taken off the market.`
        }
        destructive={mode !== "archived"}
        onConfirm={handleConfirmArchive}
        onOpenChange={(open) => {
          if (!open) setArchiveIds(null)
        }}
        open={archiveIds !== null}
        title={mode === "archived" ? "Restore properties?" : "Archive properties?"}
      />

      <Dialog onOpenChange={setAddOpen} open={addOpen}>
        <DialogPopup>
          <DialogHeader>
            <DialogTitle>Add property</DialogTitle>
            <DialogDescription>
              Create a physical property record and attach an initial sales or letting listing.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleAddProperty}>
            <DialogPanel className="flex flex-col gap-4">
              <div className="grid grid-cols-2 gap-3">
                <Field>
                  <FieldLabel>Listing kind</FieldLabel>
                  <Select
                    onValueChange={(value) => {
                      if (value === "sale" || value === "letting") {
                        setNewKind(value)
                      }
                    }}
                    value={newKind}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectPopup>
                      <SelectItem value="sale">Sale</SelectItem>
                      <SelectItem value="letting">Letting</SelectItem>
                    </SelectPopup>
                  </Select>
                </Field>
                <Field>
                  <FieldLabel>Property type</FieldLabel>
                  <Select
                    onValueChange={(value) => {
                      if (value) setNewType(value as PropertyTypeName)
                    }}
                    value={newType}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectPopup>
                      {PROPERTY_TYPES.map((type) => (
                        <SelectItem key={type} value={type}>
                          {type}
                        </SelectItem>
                      ))}
                    </SelectPopup>
                  </Select>
                </Field>
              </div>

              <Field>
                <FieldLabel>Street address</FieldLabel>
                <Input
                  onChange={(event) => setNewAddress(event.target.value)}
                  placeholder="e.g. 22 Berkeley Square, Mayfair"
                  required
                  value={newAddress}
                />
              </Field>

              <div className="grid grid-cols-3 gap-3">
                <Field>
                  <FieldLabel>Postcode</FieldLabel>
                  <Input
                    onChange={(event) => setNewPostcode(event.target.value)}
                    placeholder="W1J 6BR"
                    required
                    value={newPostcode}
                  />
                </Field>
                <Field>
                  <FieldLabel>Bedrooms</FieldLabel>
                  <Input
                    max={30}
                    min={0}
                    onChange={(event) => setNewBeds(event.target.value)}
                    type="number"
                    value={newBeds}
                  />
                </Field>
                <Field>
                  <FieldLabel>{newKind === "letting" ? "Rent (£ pcm)" : "Price (£)"}</FieldLabel>
                  <Input
                    onChange={(event) => setNewPrice(event.target.value)}
                    placeholder={newKind === "letting" ? "3250" : "1250000"}
                    value={newPrice}
                  />
                </Field>
              </div>

              <Field>
                <FieldLabel>{newKind === "letting" ? "Landlord name" : "Vendor name"}</FieldLabel>
                <Input
                  onChange={(event) => setNewOwner(event.target.value)}
                  placeholder="e.g. James & Sarah Henderson"
                  value={newOwner}
                />
              </Field>
            </DialogPanel>
            <DialogFooter>
              <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
              <Button type="submit">Create property</Button>
            </DialogFooter>
          </form>
        </DialogPopup>
      </Dialog>
    </div>
  )
}
