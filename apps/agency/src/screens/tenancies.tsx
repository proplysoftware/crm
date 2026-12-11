import {
  AlertTriangleIcon,
  CalendarClockIcon,
  CheckCircle2Icon,
  ClockIcon,
  EllipsisIcon,
  ExternalLinkIcon,
  EyeIcon,
  FileSignatureIcon,
  KeyRoundIcon,
  PlusIcon,
  PoundSterlingIcon,
  RefreshCwIcon,
  ShieldCheckIcon,
  SlidersHorizontalIcon,
  XCircleIcon,
} from "lucide-react"
import type React from "react"
import { useCallback, useMemo, useState } from "react"
import { Alert, AlertDescription, AlertTitle } from "@proply/ui/components/alert"
import { Avatar, AvatarFallback } from "@proply/ui/components/avatar"
import { Badge } from "@proply/ui/components/badge"
import { Button } from "@proply/ui/components/button"
import { Checkbox } from "@proply/ui/components/checkbox"
import { ConfirmDialog } from "@proply/ui/components/confirm-dialog"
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
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "@proply/ui/components/select"
import { StatBand, type StatBandItem } from "@proply/ui/components/stat-band"
import { StatusDot, StatusPill } from "@proply/ui/components/status-dot"
import { toastManager } from "@proply/ui/components/toast"
import { BRANCH_LABELS, type BranchId } from "../data/lettings-applicants"
import { formatPence } from "../data/properties"
import {
  calculateFiveWeekDepositCapPence,
  DEFAULT_CHECKLIST_ITEMS,
  DEPOSIT_SCHEME_OPTIONS,
  type DepositScheme,
  type MoveInChecklistKey,
  SERVICE_LEVEL_OPTIONS,
  type ServiceLevel,
  TENANCY_CONFIG,
  TENANCY_STATUS_META,
  TENANCY_TENURE_OPTIONS,
  type TenancyRecord,
  type TenancyTenure,
} from "../data/tenancies"
import { useAgencyWorkflows } from "../state/agency-store"

const MANAGED_PROPERTY_CHOICES = [
  {
    id: "prop-09",
    reference: "LET-2014",
    address: "Flat 9, 44 Grosvenor Hill",
    postcode: "W1K 3QQ",
    branchId: "mayfair" as BranchId,
    landlord: "Grosvenor Estates Ltd",
    defaultRentPounds: 4650,
  },
  {
    id: "prop-10",
    reference: "LET-2019",
    address: "18B Pan Peninsula Square",
    postcode: "E14 9HN",
    branchId: "canary-wharf" as BranchId,
    landlord: "Daniel & Mei Chen",
    defaultRentPounds: 2150,
  },
  {
    id: "prop-11",
    reference: "LET-2023",
    address: "62 Abingdon Road",
    postcode: "W8 6AP",
    branchId: "kensington" as BranchId,
    landlord: "Fiona McAllister",
    defaultRentPounds: 5800,
  },
  {
    id: "prop-12",
    reference: "LET-2027",
    address: "104 Westferry Road",
    postcode: "E14 8QB",
    branchId: "canary-wharf" as BranchId,
    landlord: "Thames Residential Holdings",
    defaultRentPounds: 4400,
  },
] as const

const DEPOSIT_SCHEME_REF_PREFIX: Record<DepositScheme, string> = {
  DPS: "DPS-91",
  MyDeposits: "MYD-48",
  TDS: "TDS-EW-90",
}

const SERVICE_FILTER_OPTIONS: { value: "all" | ServiceLevel; label: string }[] = [
  { value: "all", label: "All service levels" },
  ...SERVICE_LEVEL_OPTIONS.map((level) => ({ value: level, label: level })),
]

const TERM_LIMITS = {
  minMonths: 6,
  maxMonths: 36,
  fallbackRentPounds: 3000,
  schemeSeedOffset: 1000,
} as const

function showToast(
  title: string,
  description?: string,
  type: "success" | "error" | "info" | "warning" = "success",
): void {
  toastManager.add({ title, description, type })
}

function buildColumns(params: {
  onSelect: (id: string) => void
  onOpenTenancy?: (id: string) => void
  onOpenProperty: (propertyId: string) => void
  onActivate: (id: string) => void
  onStartRenewal: (id: string) => void
  onServeNotice: (id: string) => void
  onRequestTerminate: (tenancy: TenancyRecord) => void
}): DataTableColumnDef<TenancyRecord>[] {
  const {
    onSelect,
    onOpenTenancy,
    onOpenProperty,
    onActivate,
    onStartRenewal,
    onServeNotice,
    onRequestTerminate,
  } = params

  return [
    {
      accessorKey: "propertyAddress",
      header: ({ column }) => <DataTableColumnHeader column={column} title="Property & Tenants" />,
      cell: ({ row }) => {
        const tenancy = row.original
        const extraTenants = tenancy.coTenants.length
        return (
          <div className="flex min-w-56 flex-col">
            <span className="truncate font-medium text-foreground">{tenancy.propertyAddress}</span>
            <div className="flex min-w-0 items-center gap-x-2 text-muted-foreground text-xs">
              <span className="shrink-0 font-mono text-[11px]">{tenancy.reference}</span>
              <span className="truncate">
                {tenancy.leadTenant}
                {extraTenants > 0 ? ` +${extraTenants}` : ""}
              </span>
              <span className="shrink-0">{tenancy.branchName}</span>
            </div>
          </div>
        )
      },
    },
    {
      accessorKey: "status",
      header: ({ column }) => <DataTableColumnHeader column={column} title="Status & Service" />,
      cell: ({ row }) => {
        const tenancy = row.original
        const meta = TENANCY_STATUS_META[tenancy.status]
        return (
          <div className="flex flex-col gap-1">
            <StatusPill label={meta.label} tone={meta.tone} />
            <div className="flex items-center gap-x-2 text-muted-foreground text-xs">
              <span>{tenancy.tenure}</span>
              <span>{tenancy.serviceLevel}</span>
            </div>
          </div>
        )
      },
    },
    {
      accessorKey: "rentPence",
      header: ({ column }) => <DataTableColumnHeader column={column} title="Rent & Deposit" />,
      cell: ({ row }) => {
        const tenancy = row.original
        return (
          <div className="flex flex-col">
            <span className="font-medium text-foreground tabular-nums">
              {formatPence(tenancy.rentPence)} pcm
            </span>
            <div className="flex items-center gap-x-2 text-muted-foreground text-xs tabular-nums">
              <span>{formatPence(tenancy.depositPence)}</span>
              <span>{tenancy.depositScheme}</span>
            </div>
          </div>
        )
      },
    },
    {
      accessorKey: "endDate",
      header: ({ column }) => <DataTableColumnHeader column={column} title="Term Dates" />,
      cell: ({ row }) => {
        const tenancy = row.original
        return (
          <div className="flex flex-col">
            <span className="text-foreground text-sm tabular-nums">
              {tenancy.startDate} – {tenancy.endDate}
            </span>
            <div className="flex items-center gap-x-2 text-muted-foreground text-xs tabular-nums">
              <span>{tenancy.fixedTermMonths}m fixed</span>
              {tenancy.daysToExpiry !== null &&
                tenancy.daysToExpiry <= TENANCY_CONFIG.renewalWarningDays && (
                  <span>{tenancy.daysToExpiry}d remaining</span>
                )}
            </div>
          </div>
        )
      },
    },
    {
      accessorKey: "tenantBalancePence",
      header: ({ column }) => <DataTableColumnHeader column={column} title="Tenant Ledger" />,
      cell: ({ row }) => {
        const balance = row.original.tenantBalancePence
        if (balance === 0) {
          return <StatusDot label="Clear (£0)" tone="success" />
        }
        return <StatusPill label={`${formatPence(balance)} arrears`} tone="destructive" />
      },
    },
    {
      id: "manager",
      header: "Manager",
      cell: ({ row }) => {
        const user = row.original.assignedUser
        return (
          <div className="flex items-center gap-2">
            <Avatar className="size-6">
              <AvatarFallback className="text-[10px]">{user.initials}</AvatarFallback>
            </Avatar>
            <span className="text-muted-foreground text-xs">{user.name}</span>
          </div>
        )
      },
    },
    {
      id: "actions",
      header: "",
      cell: ({ row }) => {
        const tenancy = row.original
        return (
          <div className="flex items-center justify-end gap-0.5">
            <Button
              aria-label={`Quick peek ${tenancy.reference}`}
              onClick={(event) => {
                event.stopPropagation()
                onSelect(tenancy.id)
              }}
              size="icon-sm"
              variant="ghost"
            >
              <EyeIcon />
            </Button>
            <Menu>
              <MenuTrigger
                aria-label={`Actions for ${tenancy.reference}`}
                onClick={(event) => event.stopPropagation()}
                render={<Button size="icon-sm" variant="ghost" />}
              >
                <EllipsisIcon />
              </MenuTrigger>
              <MenuPopup align="end" className="w-52">
                {onOpenTenancy && (
                  <MenuItem onClick={() => onOpenTenancy(tenancy.id)}>
                    <ExternalLinkIcon />
                    Open full case
                  </MenuItem>
                )}
                <MenuItem onClick={() => onSelect(tenancy.id)}>
                  <EyeIcon />
                  Quick peek
                </MenuItem>
                <MenuItem onClick={() => onOpenProperty(tenancy.propertyId)}>
                  <ExternalLinkIcon />
                  Open property
                </MenuItem>
                {tenancy.status === "open" && (
                  <MenuItem onClick={() => onActivate(tenancy.id)}>
                    <CheckCircle2Icon />
                    Activate tenancy
                  </MenuItem>
                )}
                {tenancy.status === "active" && (
                  <MenuItem onClick={() => onStartRenewal(tenancy.id)}>
                    <RefreshCwIcon />
                    Start renewal
                  </MenuItem>
                )}
                {(tenancy.status === "active" || tenancy.status === "renewing") && (
                  <MenuItem onClick={() => onServeNotice(tenancy.id)}>
                    <CalendarClockIcon />
                    Serve notice
                  </MenuItem>
                )}
                {tenancy.status !== "terminated" && (
                  <>
                    <MenuSeparator />
                    <MenuItem onClick={() => onRequestTerminate(tenancy)} variant="destructive">
                      <XCircleIcon />
                      Terminate tenancy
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

export interface TenanciesScreenProps {
  branchId: string
  onOpenProperty: (propertyId: string) => void
  onOpenTenancy?: (tenancyId: string) => void
}

export function TenanciesScreen({
  branchId,
  onOpenProperty,
  onOpenTenancy,
}: TenanciesScreenProps): React.ReactElement {
  const { tenancies, setTenancies } = useAgencyWorkflows()
  const [activeTab, setActiveTab] = useState<string>("all")
  const [serviceFilter, setServiceFilter] = useState<"all" | ServiceLevel>("all")
  const [search, setSearch] = useState("")
  const [sorting, setSorting] = useState<SortingState>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [terminateTargetId, setTerminateTargetId] = useState<string | null>(null)
  const [createOpen, setCreateOpen] = useState(false)

  const [newPropertyId, setNewPropertyId] = useState<string>(MANAGED_PROPERTY_CHOICES[0].id)
  const [newLeadTenant, setNewLeadTenant] = useState("")
  const [newTenure, setNewTenure] = useState<TenancyTenure>("AST")
  const [newServiceLevel, setNewServiceLevel] = useState<ServiceLevel>("Fully Managed")
  const [newDepositScheme, setNewDepositScheme] = useState<DepositScheme>("TDS")
  const [newRentPounds, setNewRentPounds] = useState("")
  const [newStartDate, setNewStartDate] = useState("15 Jan 2027")
  const [newTermMonths, setNewTermMonths] = useState(String(TENANCY_CONFIG.defaultTermMonths))

  const scopedTenancies = useMemo(() => {
    return tenancies.filter((item) => branchId === "all" || item.branchId === branchId)
  }, [tenancies, branchId])

  const metrics = useMemo(() => {
    let activeCount = 0
    let preMoveInCount = 0
    let renewingNoticeCount = 0
    let terminatedCount = 0
    let monthlyRentRollPence = 0
    let renewalsDueCount = 0
    let totalArrearsPence = 0
    let arrearsCount = 0

    for (const item of scopedTenancies) {
      if (item.status === "open") {
        preMoveInCount += 1
      } else if (item.status === "terminated") {
        terminatedCount += 1
      } else {
        activeCount += 1
        monthlyRentRollPence += item.rentPence
        if (item.status === "renewing" || item.status === "notice_served") {
          renewingNoticeCount += 1
        }
        if (item.daysToExpiry !== null && item.daysToExpiry <= TENANCY_CONFIG.renewalWarningDays) {
          renewalsDueCount += 1
        }
      }
      if (item.tenantBalancePence !== 0) {
        totalArrearsPence += item.tenantBalancePence
        arrearsCount += 1
      }
    }

    return {
      allCount: scopedTenancies.length,
      activeCount,
      preMoveInCount,
      renewingNoticeCount,
      terminatedCount,
      monthlyRentRollPence,
      renewalsDueCount,
      totalArrearsPence,
      arrearsCount,
    }
  }, [scopedTenancies])

  const filteredRows = useMemo(() => {
    const query = search.trim().toLowerCase()
    return scopedTenancies.filter((item) => {
      if (activeTab === "active" && item.status !== "active") {
        return false
      }
      if (activeTab === "open" && item.status !== "open") {
        return false
      }
      if (
        activeTab === "renewing_notice" &&
        item.status !== "renewing" &&
        item.status !== "notice_served"
      ) {
        return false
      }
      if (activeTab === "terminated" && item.status !== "terminated") {
        return false
      }
      if (serviceFilter !== "all" && item.serviceLevel !== serviceFilter) {
        return false
      }
      if (query.length > 0) {
        const haystack =
          `${item.reference} ${item.propertyAddress} ${item.postcode} ${item.leadTenant} ${item.coTenants.join(" ")} ${item.landlordName} ${item.depositSchemeRef}`.toLowerCase()
        if (!haystack.includes(query)) {
          return false
        }
      }
      return true
    })
  }, [scopedTenancies, activeTab, serviceFilter, search])

  const selectedTenancy = useMemo(() => {
    return tenancies.find((item) => item.id === selectedId) ?? null
  }, [tenancies, selectedId])

  const terminateTarget = useMemo(() => {
    return tenancies.find((item) => item.id === terminateTargetId) ?? null
  }, [tenancies, terminateTargetId])

  const updateTenancy = (id: string, updater: (current: TenancyRecord) => TenancyRecord) => {
    setTenancies((previous) => previous.map((item) => (item.id === id ? updater(item) : item)))
  }

  const handleToggleChecklist = (tenancyId: string, key: MoveInChecklistKey) => {
    updateTenancy(tenancyId, (current) => ({
      ...current,
      checklist: current.checklist.map((item) =>
        item.key === key ? { ...item, completed: !item.completed } : item,
      ),
    }))
  }

  const handleServePrescribedInfo = (id: string) => {
    updateTenancy(id, (current) => ({
      ...current,
      prescribedInfoServedDate: "10 Dec 2026",
      checklist: current.checklist.map((item) =>
        item.key === "deposit_protected" ? { ...item, completed: true } : item,
      ),
      timeline: [
        {
          id: `tt-pi-${Date.now()}`,
          text: "Deposit Prescribed Information served to tenant",
          detail: `${current.depositScheme} (${current.depositSchemeRef})`,
          when: "Just now",
        },
        ...current.timeline,
      ],
    }))
    showToast("Prescribed Information served", "Logged on tenancy file and move-in checklist")
  }

  const handleActivate = useCallback(
    (id: string) => {
      setTenancies((previous) => {
        const target = previous.find((item) => item.id === id)
        if (!target) return previous
        showToast(
          "Tenancy activated",
          `${target.reference} (${target.propertyAddress}) is now active`,
        )
        return previous.map((current) =>
          current.id === id
            ? {
                ...current,
                status: "active",
                checklist: current.checklist.map((item) => ({ ...item, completed: true })),
                timeline: [
                  {
                    id: `tt-act-${Date.now()}`,
                    text: "Tenancy activated & keys handed over",
                    detail: `${current.propertyAddress}, rent schedule commenced`,
                    when: "Just now",
                  },
                  ...current.timeline,
                ],
              }
            : current,
        )
      })
    },
    [setTenancies],
  )

  const handleStartRenewal = useCallback(
    (id: string) => {
      setTenancies((previous) => {
        const target = previous.find((item) => item.id === id)
        if (!target) return previous
        showToast("Renewal started", `${target.reference} moved to Renewing`)
        return previous.map((current) =>
          current.id === id
            ? {
                ...current,
                status: "renewing",
                timeline: [
                  {
                    id: `tt-ren-${Date.now()}`,
                    text: "Renewal negotiation started",
                    detail: "Proposed terms sent to landlord and lead tenant",
                    when: "Just now",
                  },
                  ...current.timeline,
                ],
              }
            : current,
        )
      })
    },
    [setTenancies],
  )

  const handleServeNotice = useCallback(
    (id: string) => {
      setTenancies((previous) => {
        const target = previous.find((item) => item.id === id)
        if (!target) return previous
        showToast("Notice served", `${target.reference} updated to Notice Served`, "warning")
        return previous.map((current) =>
          current.id === id
            ? {
                ...current,
                status: "notice_served",
                timeline: [
                  {
                    id: `tt-not-${Date.now()}`,
                    text: "Notice served & check-out workflow opened",
                    detail: "Check-out inspection & deposit reconciliation queued",
                    when: "Just now",
                  },
                  ...current.timeline,
                ],
              }
            : current,
        )
      })
    },
    [setTenancies],
  )

  const handleClearArrears = (id: string) => {
    const target = tenancies.find((item) => item.id === id)
    if (!target || target.tenantBalancePence === 0) return
    const clearedAmount = formatPence(target.tenantBalancePence)
    updateTenancy(id, (current) => ({
      ...current,
      tenantBalancePence: 0,
      timeline: [
        {
          id: `tt-pay-${Date.now()}`,
          text: `Arrears payment cleared (${clearedAmount})`,
          detail: "Tenant ledger balance reconciled to £0",
          when: "Just now",
        },
        ...current.timeline,
      ],
    }))
    showToast("Tenant ledger cleared", `${clearedAmount} received — balance is now £0`)
  }

  const handleRequestTerminate = useCallback((tenancy: TenancyRecord) => {
    if (tenancy.tenantBalancePence !== 0) {
      showToast(
        "Cannot terminate tenancy with open balance",
        `${tenancy.reference} has ${formatPence(tenancy.tenantBalancePence)} outstanding on the tenant ledger. Clear the balance to £0 before terminating.`,
        "error",
      )
      return
    }
    setTerminateTargetId(tenancy.id)
  }, [])

  const handleConfirmTerminate = () => {
    if (!terminateTarget) return
    if (terminateTarget.tenantBalancePence !== 0) {
      showToast(
        "Cannot terminate tenancy with open balance",
        `Clear ${formatPence(terminateTarget.tenantBalancePence)} on the tenant ledger before terminating.`,
        "error",
      )
      setTerminateTargetId(null)
      return
    }
    updateTenancy(terminateTarget.id, (current) => ({
      ...current,
      status: "terminated",
      daysToExpiry: null,
      timeline: [
        {
          id: `tt-term-${Date.now()}`,
          text: "Tenancy terminated & closed",
          detail: "Tenant ledger confirmed at £0; deposit return instructed",
          when: "Just now",
        },
        ...current.timeline,
      ],
    }))
    showToast("Tenancy terminated", `${terminateTarget.reference} closed cleanly`)
    setTerminateTargetId(null)
  }

  const handleCreateTenancy = (event: React.FormEvent) => {
    event.preventDefault()
    const trimmedTenant = newLeadTenant.trim()
    if (!trimmedTenant) return

    const chosenProperty =
      MANAGED_PROPERTY_CHOICES.find((item) => item.id === newPropertyId) ??
      MANAGED_PROPERTY_CHOICES[0]
    const parsedRentPounds =
      Number(newRentPounds.replaceAll(/[^0-9]/g, "")) || chosenProperty.defaultRentPounds
    const rentPence =
      (parsedRentPounds > 0 ? parsedRentPounds : TERM_LIMITS.fallbackRentPounds) *
      TENANCY_CONFIG.pencePerPound
    const depositPence = calculateFiveWeekDepositCapPence(rentPence)
    const termMonths = Math.max(
      TERM_LIMITS.minMonths,
      Math.min(TERM_LIMITS.maxMonths, Number(newTermMonths) || TENANCY_CONFIG.defaultTermMonths),
    )
    const reference = `TEN-${TENANCY_CONFIG.referenceSeed + tenancies.length}`
    const schemeRef = `${DEPOSIT_SCHEME_REF_PREFIX[newDepositScheme]}${TERM_LIMITS.schemeSeedOffset + tenancies.length}`

    const record: TenancyRecord = {
      id: `ten-new-${Date.now()}`,
      reference,
      status: "open",
      tenure: newTenure,
      serviceLevel: newServiceLevel,
      propertyId: chosenProperty.id,
      propertyReference: chosenProperty.reference,
      propertyAddress: chosenProperty.address,
      postcode: chosenProperty.postcode,
      branchId: chosenProperty.branchId,
      branchName: BRANCH_LABELS[chosenProperty.branchId],
      assignedUser: { name: "Charlotte Davies", initials: "CD" },
      leadTenant: trimmedTenant,
      coTenants: [],
      guarantor: null,
      landlordName: chosenProperty.landlord,
      rentPence,
      depositPence,
      depositScheme: newDepositScheme,
      depositSchemeRef: schemeRef,
      prescribedInfoServedDate: null,
      startDate: newStartDate.trim() || "15 Jan 2027",
      fixedTermMonths: termMonths,
      endDate: "14 Jan 2028",
      breakClauseDate: null,
      daysToExpiry: 400,
      managementFeePercent:
        newServiceLevel === "Let Only" ? 0 : TENANCY_CONFIG.defaultManagementFeePercent,
      tenantBalancePence: 0,
      checklist: DEFAULT_CHECKLIST_ITEMS.map((item) => ({
        key: item.key,
        label: item.label,
        completed: item.key === "referencing",
      })),
      timeline: [
        {
          id: `tt-new-${Date.now()}`,
          text: "Pre-move-in tenancy file created",
          detail: `${reference} for ${chosenProperty.address} (5-week deposit cap ${formatPence(depositPence)})`,
          when: "Just now",
        },
      ],
    }

    setTenancies((previous) => [record, ...previous])
    setSelectedId(record.id)
    setActiveTab("open")
    showToast("Tenancy created", `${reference} opened in Pre-move-in`)
    setNewLeadTenant("")
    setNewRentPounds("")
    setCreateOpen(false)
  }

  const statItems: StatBandItem[] = [
    {
      id: "active",
      label: "Active tenancies",
      value: metrics.activeCount,
      caption: `${metrics.preMoveInCount} pre-move-in awaiting check-in`,
      active: activeTab === "active",
      onClick: () => setActiveTab("active"),
    },
    {
      id: "rent-roll",
      label: "Monthly rent roll",
      value: formatPence(metrics.monthlyRentRollPence),
      suffix: "pcm",
      caption: "Active, renewing & notice portfolio",
    },
    {
      id: "renewals",
      label: "Renewals due <60d",
      value: metrics.renewalsDueCount,
      caption: "Fixed term ending within 60 days",
      active: activeTab === "renewing_notice",
      onClick: () => setActiveTab("renewing_notice"),
    },
    {
      id: "arrears",
      label: "Rent arrears",
      value: formatPence(metrics.totalArrearsPence),
      caption:
        metrics.arrearsCount > 0
          ? `${metrics.arrearsCount} tenanc${metrics.arrearsCount === 1 ? "y" : "ies"} with open balance`
          : "All tenant ledgers clear",
    },
  ]

  const filterTabs: FilterTabOption[] = [
    { id: "all", label: "All", count: metrics.allCount },
    { id: "active", label: "Active", count: metrics.activeCount },
    { id: "open", label: "Pre-move-in", count: metrics.preMoveInCount },
    { id: "renewing_notice", label: "Renewing & Notice", count: metrics.renewingNoticeCount },
    { id: "terminated", label: "Terminated", count: metrics.terminatedCount },
  ]

  const columns = useMemo(
    () =>
      buildColumns({
        onSelect: setSelectedId,
        onOpenTenancy,
        onOpenProperty,
        onActivate: handleActivate,
        onStartRenewal: handleStartRenewal,
        onServeNotice: handleServeNotice,
        onRequestTerminate: handleRequestTerminate,
      }),
    [
      onOpenTenancy,
      onOpenProperty,
      handleActivate,
      handleStartRenewal,
      handleServeNotice,
      handleRequestTerminate,
    ],
  )

  const selectedChecklistDone = selectedTenancy
    ? selectedTenancy.checklist.filter((item) => item.completed).length
    : 0
  const selectedDepositCap = selectedTenancy
    ? calculateFiveWeekDepositCapPence(selectedTenancy.rentPence)
    : 0

  return (
    <div className="flex h-full flex-col gap-5 p-6">
      <PageHeader
        actions={
          <Button onClick={() => setCreateOpen(true)} size="sm">
            <PlusIcon />
            New tenancy
          </Button>
        }
        badge={
          <Badge size="sm" variant="secondary">
            {scopedTenancies.length}
          </Badge>
        }
        description="AST, HMO, and company let agreements, UK deposit protection, move-in checklists, and tenant ledgers."
        title="Tenancies"
      />

      <StatBand ariaLabel="Tenancy portfolio summary" items={statItems} />

      <FilterBar
        activeFilterCount={serviceFilter !== "all" ? 1 : 0}
        activeTab={activeTab}
        filters={
          <Menu>
            <MenuTrigger
              render={
                <Button size="sm" variant={serviceFilter !== "all" ? "secondary" : "outline"} />
              }
            >
              <SlidersHorizontalIcon />
              {serviceFilter === "all" ? "Service level" : serviceFilter}
            </MenuTrigger>
            <MenuPopup align="start" className="w-48">
              <MenuGroup>
                <MenuGroupLabel>Management service</MenuGroupLabel>
                <MenuRadioGroup
                  onValueChange={(value) => {
                    if (
                      value === "all" ||
                      value === "Fully Managed" ||
                      value === "Rent Collection" ||
                      value === "Let Only"
                    ) {
                      setServiceFilter(value)
                    }
                  }}
                  value={serviceFilter}
                >
                  {SERVICE_FILTER_OPTIONS.map((option) => (
                    <MenuRadioItem key={option.value} value={option.value}>
                      {option.label}
                    </MenuRadioItem>
                  ))}
                </MenuRadioGroup>
              </MenuGroup>
            </MenuPopup>
          </Menu>
        }
        onClearFilters={() => {
          setServiceFilter("all")
          setSearch("")
        }}
        onSearchChange={setSearch}
        onTabChange={setActiveTab}
        search={search}
        searchPlaceholder="Search ref, property, tenant, landlord, deposit ref..."
        tabs={filterTabs}
      />

      <DataTable
        activeRowId={selectedId}
        columns={columns}
        data={filteredRows}
        emptyState={{
          icon: <KeyRoundIcon />,
          title: "No tenancies match these filters",
          description: "Clear your active filters or open a new tenancy file.",
          action: (
            <div className="flex items-center gap-2">
              <Button
                onClick={() => {
                  setServiceFilter("all")
                  setSearch("")
                  setActiveTab("all")
                }}
                size="sm"
                variant="outline"
              >
                Clear filters
              </Button>
              <Button onClick={() => setCreateOpen(true)} size="sm">
                <PlusIcon />
                New tenancy
              </Button>
            </div>
          ),
        }}
        fill
        getRowId={(row) => row.id}
        onRowClick={(row) => (onOpenTenancy ? onOpenTenancy(row.id) : setSelectedId(row.id))}
        onSortingChange={setSorting}
        sorting={sorting}
      />

      <RecordDrawer
        actions={
          selectedTenancy ? (
            <>
              {onOpenTenancy && (
                <Button
                  onClick={() => {
                    const id = selectedTenancy.id
                    setSelectedId(null)
                    onOpenTenancy(id)
                  }}
                  size="sm"
                  variant="outline"
                >
                  <ExternalLinkIcon />
                  Open full case
                </Button>
              )}
              {selectedTenancy.status === "open" && (
                <Button onClick={() => handleActivate(selectedTenancy.id)} size="sm">
                  <CheckCircle2Icon />
                  Activate tenancy
                </Button>
              )}
              {selectedTenancy.status === "active" && (
                <Button onClick={() => handleStartRenewal(selectedTenancy.id)} size="sm">
                  <RefreshCwIcon />
                  Start renewal
                </Button>
              )}
              {(selectedTenancy.status === "active" || selectedTenancy.status === "renewing") && (
                <Button
                  onClick={() => handleServeNotice(selectedTenancy.id)}
                  size="sm"
                  variant="outline"
                >
                  <CalendarClockIcon />
                  Serve notice
                </Button>
              )}
              {selectedTenancy.status !== "terminated" && (
                <Button
                  onClick={() => handleRequestTerminate(selectedTenancy)}
                  size="sm"
                  variant="destructive-outline"
                >
                  <XCircleIcon />
                  Terminate
                </Button>
              )}
              <Button
                onClick={() => onOpenProperty(selectedTenancy.propertyId)}
                size="sm"
                variant="outline"
              >
                <ExternalLinkIcon />
                Property
              </Button>
            </>
          ) : undefined
        }
        badges={
          selectedTenancy ? (
            <>
              <StatusPill
                label={TENANCY_STATUS_META[selectedTenancy.status].label}
                tone={TENANCY_STATUS_META[selectedTenancy.status].tone}
              />
              <Badge size="sm" variant="secondary">
                {selectedTenancy.tenure}
              </Badge>
              <Badge size="sm" variant="outline">
                {selectedTenancy.serviceLevel}
              </Badge>
              {selectedTenancy.tenantBalancePence !== 0 && (
                <StatusPill
                  label={`${formatPence(selectedTenancy.tenantBalancePence)} arrears`}
                  tone="destructive"
                />
              )}
            </>
          ) : undefined
        }
        onOpenChange={(open) => {
          if (!open) setSelectedId(null)
        }}
        open={selectedTenancy !== null}
        subtitle={
          selectedTenancy
            ? `${selectedTenancy.reference}, ${selectedTenancy.postcode} (${selectedTenancy.branchName})`
            : undefined
        }
        title={selectedTenancy?.propertyAddress ?? ""}
      >
        {selectedTenancy && (
          <>
            {selectedTenancy.tenantBalancePence !== 0 && (
              <Alert variant="error">
                <AlertTriangleIcon />
                <AlertTitle>
                  Tenant ledger arrears: {formatPence(selectedTenancy.tenantBalancePence)}
                </AlertTitle>
                <AlertDescription>
                  <span>Termination is blocked until the tenant ledger is reconciled to £0.</span>
                  <div>
                    <Button
                      onClick={() => handleClearArrears(selectedTenancy.id)}
                      size="xs"
                      variant="outline"
                    >
                      <PoundSterlingIcon />
                      Record payment & clear balance
                    </Button>
                  </div>
                </AlertDescription>
              </Alert>
            )}

            <RecordSection title="Parties & Terms">
              <RecordMetaGrid
                items={[
                  {
                    label: "Lead tenant",
                    value: selectedTenancy.leadTenant,
                  },
                  {
                    label: "Co-tenants",
                    value:
                      selectedTenancy.coTenants.length > 0
                        ? selectedTenancy.coTenants.join(", ")
                        : "None",
                  },
                  {
                    label: "Landlord",
                    value: selectedTenancy.landlordName,
                  },
                  {
                    label: "Guarantor",
                    value: selectedTenancy.guarantor ?? "Not required",
                  },
                  {
                    label: "Rent & fee",
                    value: (
                      <div className="flex flex-wrap items-baseline gap-x-2 tabular-nums">
                        <span>{formatPence(selectedTenancy.rentPence)} pcm</span>
                        <span className="font-normal text-muted-foreground text-xs">
                          {selectedTenancy.managementFeePercent > 0
                            ? `${selectedTenancy.managementFeePercent}% fee`
                            : "Let Only"}
                        </span>
                      </div>
                    ),
                  },
                  {
                    label: "Tenant ledger",
                    value:
                      selectedTenancy.tenantBalancePence === 0 ? (
                        <StatusDot label="Clear (£0)" tone="success" />
                      ) : (
                        <StatusPill
                          label={`${formatPence(selectedTenancy.tenantBalancePence)} arrears`}
                          tone="destructive"
                        />
                      ),
                  },
                  {
                    label: "Fixed term",
                    value: `${selectedTenancy.startDate} – ${selectedTenancy.endDate} (${selectedTenancy.fixedTermMonths}m)`,
                  },
                  {
                    label: "Break clause",
                    value: selectedTenancy.breakClauseDate ?? "None",
                  },
                ]}
              />
            </RecordSection>

            <RecordSection
              action={
                !selectedTenancy.prescribedInfoServedDate ? (
                  <Button
                    onClick={() => handleServePrescribedInfo(selectedTenancy.id)}
                    size="xs"
                    variant="outline"
                  >
                    <ShieldCheckIcon />
                    Mark PI served
                  </Button>
                ) : undefined
              }
              title="Deposit Protection & Prescribed Info"
            >
              <RecordMetaGrid
                items={[
                  {
                    label: "Security deposit",
                    value: (
                      <span className="tabular-nums">
                        {formatPence(selectedTenancy.depositPence)} (5-wk cap{" "}
                        {formatPence(selectedDepositCap)})
                      </span>
                    ),
                  },
                  {
                    label: "Approved scheme",
                    value: (
                      <div className="flex flex-wrap items-baseline gap-x-2">
                        <span>{selectedTenancy.depositScheme}</span>
                        <span className="font-mono font-normal text-muted-foreground text-xs">
                          {selectedTenancy.depositSchemeRef}
                        </span>
                      </div>
                    ),
                  },
                  {
                    label: "Prescribed Info",
                    value: selectedTenancy.prescribedInfoServedDate ? (
                      <StatusDot
                        label={`Served ${selectedTenancy.prescribedInfoServedDate}`}
                        tone="success"
                      />
                    ) : (
                      <StatusPill label="Pending service" tone="warning" />
                    ),
                  },
                  {
                    label: "Statutory deadline",
                    value: "Within 30 days of receipt",
                  },
                ]}
              />
            </RecordSection>

            <RecordSection
              action={
                <Badge size="sm" variant="secondary">
                  {selectedChecklistDone}/{selectedTenancy.checklist.length}
                </Badge>
              }
              title="Move-in Checklist"
            >
              <div className="flex flex-col divide-y rounded-xl border bg-card">
                {selectedTenancy.checklist.map((item) => (
                  <label
                    className="flex cursor-pointer items-center gap-3 px-3.5 py-2.5 text-xs"
                    key={item.key}
                  >
                    <Checkbox
                      checked={item.completed}
                      onCheckedChange={() => handleToggleChecklist(selectedTenancy.id, item.key)}
                    />
                    <span
                      className={
                        item.completed ? "text-muted-foreground line-through" : "text-foreground"
                      }
                    >
                      {item.label}
                    </span>
                  </label>
                ))}
              </div>
            </RecordSection>

            <RecordSection title="Activity">
              <RecordTimeline
                entries={selectedTenancy.timeline.map((entry) => ({
                  id: entry.id,
                  icon: entry.text.toLowerCase().includes("ast") ? (
                    <FileSignatureIcon />
                  ) : (
                    <ClockIcon />
                  ),
                  text: entry.text,
                  detail: entry.detail,
                  when: entry.when,
                }))}
              />
            </RecordSection>
          </>
        )}
      </RecordDrawer>

      <ConfirmDialog
        confirmLabel="Terminate tenancy"
        description={
          terminateTarget
            ? `Terminate ${terminateTarget.reference} (${terminateTarget.propertyAddress})? Tenant ledger is £0 and deposit release will be queued.`
            : ""
        }
        destructive
        onConfirm={handleConfirmTerminate}
        onOpenChange={(open) => {
          if (!open) setTerminateTargetId(null)
        }}
        open={terminateTarget !== null}
        title="Terminate tenancy?"
      />

      <Dialog onOpenChange={setCreateOpen} open={createOpen}>
        <DialogPopup>
          <DialogHeader>
            <DialogTitle>New tenancy</DialogTitle>
            <DialogDescription>
              Open a pre-move-in tenancy file with automatic 5-week UK deposit cap calculation.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCreateTenancy}>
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
                    {MANAGED_PROPERTY_CHOICES.map((prop) => (
                      <SelectItem key={prop.id} value={prop.id}>
                        {prop.address} ({prop.reference})
                      </SelectItem>
                    ))}
                  </SelectPopup>
                </Select>
              </Field>
              <Field>
                <FieldLabel>Lead tenant name</FieldLabel>
                <Input
                  onChange={(event) => setNewLeadTenant(event.target.value)}
                  placeholder="e.g. Amelia Thornton"
                  required
                  value={newLeadTenant}
                />
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field>
                  <FieldLabel>Tenure</FieldLabel>
                  <Select
                    onValueChange={(value) => {
                      if (
                        value === "AST" ||
                        value === "Assured Periodic" ||
                        value === "Company Let" ||
                        value === "HMO"
                      ) {
                        setNewTenure(value)
                      }
                    }}
                    value={newTenure}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectPopup>
                      {TENANCY_TENURE_OPTIONS.map((option) => (
                        <SelectItem key={option} value={option}>
                          {option}
                        </SelectItem>
                      ))}
                    </SelectPopup>
                  </Select>
                </Field>
                <Field>
                  <FieldLabel>Service level</FieldLabel>
                  <Select
                    onValueChange={(value) => {
                      if (
                        value === "Fully Managed" ||
                        value === "Rent Collection" ||
                        value === "Let Only"
                      ) {
                        setNewServiceLevel(value)
                      }
                    }}
                    value={newServiceLevel}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectPopup>
                      {SERVICE_LEVEL_OPTIONS.map((option) => (
                        <SelectItem key={option} value={option}>
                          {option}
                        </SelectItem>
                      ))}
                    </SelectPopup>
                  </Select>
                </Field>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <Field>
                  <FieldLabel>Rent (£ pcm)</FieldLabel>
                  <Input
                    onChange={(event) => setNewRentPounds(event.target.value)}
                    placeholder="3500"
                    value={newRentPounds}
                  />
                </Field>
                <Field>
                  <FieldLabel>Start date</FieldLabel>
                  <Input
                    onChange={(event) => setNewStartDate(event.target.value)}
                    placeholder="15 Jan 2027"
                    value={newStartDate}
                  />
                </Field>
                <Field>
                  <FieldLabel>Term (months)</FieldLabel>
                  <Input
                    max={TERM_LIMITS.maxMonths}
                    min={TERM_LIMITS.minMonths}
                    onChange={(event) => setNewTermMonths(event.target.value)}
                    type="number"
                    value={newTermMonths}
                  />
                </Field>
              </div>
              <Field>
                <FieldLabel>Deposit protection scheme</FieldLabel>
                <Select
                  onValueChange={(value) => {
                    if (value === "DPS" || value === "MyDeposits" || value === "TDS") {
                      setNewDepositScheme(value)
                    }
                  }}
                  value={newDepositScheme}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectPopup>
                    {DEPOSIT_SCHEME_OPTIONS.map((scheme) => (
                      <SelectItem key={scheme} value={scheme}>
                        {scheme}
                      </SelectItem>
                    ))}
                  </SelectPopup>
                </Select>
              </Field>
            </DialogPanel>
            <DialogFooter>
              <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
              <Button type="submit">Create tenancy</Button>
            </DialogFooter>
          </form>
        </DialogPopup>
      </Dialog>
    </div>
  )
}
