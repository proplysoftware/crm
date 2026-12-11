import {
  AlertTriangleIcon,
  CalendarCheckIcon,
  CheckCircle2Icon,
  ClockIcon,
  EllipsisIcon,
  ExternalLinkIcon,
  EyeIcon,
  FileTextIcon,
  FlameIcon,
  HammerIcon,
  PlusIcon,
  SendIcon,
  WrenchIcon,
} from "lucide-react"
import type React from "react"
import { useCallback, useMemo, useState } from "react"
import { Alert, AlertDescription, AlertTitle } from "@proply/ui/components/alert"
import { Avatar, AvatarFallback } from "@proply/ui/components/avatar"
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
import { Textarea } from "@proply/ui/components/textarea"
import { toastManager } from "@proply/ui/components/toast"
import { BRANCH_LABELS, type BranchId } from "../data/lettings-applicants"
import {
  COST_ALLOCATION_LABELS,
  exceedsLandlordFloat,
  INSTRUCTION_TYPE_LABELS,
  MAINTENANCE_CATEGORIES,
  MAINTENANCE_CONFIG,
  MAINTENANCE_STATUS_META,
  type MaintenanceCategory,
  type MaintenanceIssueRecord,
  type MaintenanceStatus,
  type MaintenanceUrgency,
  TENANT_ACCESS_LABELS,
  type TenantAccessArrangement,
  URGENCY_META,
} from "../data/maintenance"
import { formatPence } from "../data/properties"
import { useAgencyWorkflows } from "../state/agency-store"

const PROPERTY_CHOICES = [
  {
    id: "prop-09",
    reference: "LET-2014",
    address: "Flat 9, 44 Grosvenor Hill",
    postcode: "W1K 3QQ",
    branchId: "mayfair" as BranchId,
    landlord: "Grosvenor Estates Ltd",
    floatPence: 50000,
  },
  {
    id: "prop-10",
    reference: "LET-2019",
    address: "18B Pan Peninsula Square",
    postcode: "E14 9HN",
    branchId: "canary-wharf" as BranchId,
    landlord: "Daniel & Mei Chen",
    floatPence: 30000,
  },
  {
    id: "prop-11",
    reference: "LET-2023",
    address: "62 Abingdon Road",
    postcode: "W8 6AP",
    branchId: "kensington" as BranchId,
    landlord: "Fiona McAllister",
    floatPence: 40000,
  },
  {
    id: "prop-12",
    reference: "LET-2027",
    address: "104 Westferry Road",
    postcode: "E14 8QB",
    branchId: "canary-wharf" as BranchId,
    landlord: "Thames Residential Holdings",
    floatPence: 35000,
  },
] as const

const URGENCY_FILTER_OPTIONS: { value: "all" | MaintenanceUrgency; label: string }[] = [
  { value: "all", label: "All urgencies" },
  { value: "emergency", label: "Emergency (24h)" },
  { value: "urgent", label: "Urgent (3–5d)" },
  { value: "routine", label: "Routine (14–28d)" },
]

const STATUS_GROUPS = {
  needsTriage: ["reported", "triaged"] as MaintenanceStatus[],
  awaitingApproval: ["awaiting_quote", "awaiting_approval"] as MaintenanceStatus[],
  inProgress: ["instructed", "scheduled"] as MaintenanceStatus[],
  completed: ["completed", "closed"] as MaintenanceStatus[],
}

function showToast(
  title: string,
  description?: string,
  type: "success" | "info" | "warning" = "success",
): void {
  toastManager.add({ title, description, type })
}

function buildColumns(params: {
  onSelect: (id: string) => void
  onOpenIssue?: (id: string) => void
  onOpenProperty: (propertyId: string) => void
  onAdvanceStatus: (id: string, nextStatus: MaintenanceStatus, summary: string) => void
}): DataTableColumnDef<MaintenanceIssueRecord>[] {
  const { onSelect, onOpenIssue, onOpenProperty, onAdvanceStatus } = params

  return [
    {
      accessorKey: "title",
      header: ({ column }) => <DataTableColumnHeader column={column} title="Issue & Property" />,
      cell: ({ row }) => {
        const issue = row.original
        return (
          <div className="flex min-w-60 flex-col">
            <span className="truncate font-medium text-foreground">{issue.title}</span>
            <div className="flex min-w-0 items-center gap-x-2 text-muted-foreground text-xs">
              <span className="shrink-0 font-mono text-[11px]">{issue.reference}</span>
              <span className="truncate">{issue.propertyAddress}</span>
              <span className="shrink-0">{issue.category}</span>
            </div>
          </div>
        )
      },
    },
    {
      accessorKey: "urgency",
      header: ({ column }) => <DataTableColumnHeader column={column} title="Urgency & SLA" />,
      cell: ({ row }) => {
        const issue = row.original
        const meta = URGENCY_META[issue.urgency]
        return (
          <div className="flex flex-col gap-1">
            <StatusPill label={meta.label} tone={meta.tone} />
            <span className="text-muted-foreground text-xs tabular-nums">
              Due {issue.slaTargetDate}
            </span>
          </div>
        )
      },
    },
    {
      accessorKey: "status",
      header: ({ column }) => <DataTableColumnHeader column={column} title="Status" />,
      cell: ({ row }) => {
        const issue = row.original
        const meta = MAINTENANCE_STATUS_META[issue.status]
        return (
          <div className="flex flex-col gap-1">
            <StatusPill label={meta.label} tone={meta.tone} />
            {issue.scheduledDate && (
              <span className="text-muted-foreground text-xs tabular-nums">
                {issue.scheduledDate}
              </span>
            )}
          </div>
        )
      },
    },
    {
      id: "cost",
      header: "Quote / Float",
      cell: ({ row }) => {
        const issue = row.original
        const overLimit = exceedsLandlordFloat(issue)
        return (
          <div className="flex flex-col">
            <span className="font-medium text-foreground tabular-nums">
              {issue.quotedCostPence !== null ? formatPence(issue.quotedCostPence) : "TBC"}
            </span>
            <div className="flex items-center gap-x-2 text-muted-foreground text-xs tabular-nums">
              <span>Float {formatPence(issue.landlordFloatPence)}</span>
              {overLimit && <span className="font-medium text-destructive">Over limit</span>}
            </div>
          </div>
        )
      },
    },
    {
      id: "contractor",
      header: "Contractor",
      cell: ({ row }) => {
        const issue = row.original
        if (!issue.contractorName) {
          return <StatusDot label="Unassigned" tone="neutral" />
        }
        return (
          <div className="flex flex-col">
            <span className="truncate text-foreground text-xs font-medium">
              {issue.contractorName}
            </span>
            <span className="truncate text-muted-foreground text-xs">{issue.contractorTrade}</span>
          </div>
        )
      },
    },
    {
      id: "assignee",
      header: "Coordinator",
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
        const issue = row.original
        return (
          <div className="flex items-center justify-end gap-0.5">
            <Button
              aria-label={`Quick peek ${issue.reference}`}
              onClick={(event) => {
                event.stopPropagation()
                onSelect(issue.id)
              }}
              size="icon-sm"
              variant="ghost"
            >
              <EyeIcon />
            </Button>
            <Menu>
              <MenuTrigger
                aria-label={`Actions for ${issue.reference}`}
                onClick={(event) => event.stopPropagation()}
                render={<Button size="icon-sm" variant="ghost" />}
              >
                <EllipsisIcon />
              </MenuTrigger>
              <MenuPopup align="end" className="w-56">
                {onOpenIssue && (
                  <MenuItem onClick={() => onOpenIssue(issue.id)}>
                    <ExternalLinkIcon />
                    Open full case
                  </MenuItem>
                )}
                <MenuItem onClick={() => onSelect(issue.id)}>
                  <EyeIcon />
                  Quick peek
                </MenuItem>
                <MenuItem onClick={() => onOpenProperty(issue.propertyId)}>
                  <ExternalLinkIcon />
                  Open property
                </MenuItem>
                <MenuSeparator />
                {(issue.status === "reported" || issue.status === "triaged") && (
                  <MenuItem
                    onClick={() =>
                      onAdvanceStatus(
                        issue.id,
                        "awaiting_quote",
                        "Quote requested from approved panel contractor",
                      )
                    }
                  >
                    <FileTextIcon />
                    Request quote
                  </MenuItem>
                )}
                {(issue.status === "triaged" || issue.status === "awaiting_quote") && (
                  <MenuItem
                    onClick={() =>
                      onAdvanceStatus(
                        issue.id,
                        "awaiting_approval",
                        "Sent to landlord for expenditure approval",
                      )
                    }
                  >
                    <SendIcon />
                    Send for landlord approval
                  </MenuItem>
                )}
                {(issue.status === "triaged" ||
                  issue.status === "awaiting_quote" ||
                  issue.status === "awaiting_approval") && (
                  <MenuItem
                    onClick={() =>
                      onAdvanceStatus(
                        issue.id,
                        "instructed",
                        "Contractor instructed with works order",
                      )
                    }
                  >
                    <HammerIcon />
                    Instruct contractor
                  </MenuItem>
                )}
                {issue.status === "instructed" && (
                  <MenuItem
                    onClick={() =>
                      onAdvanceStatus(
                        issue.id,
                        "scheduled",
                        "Attendance slot confirmed with tenant",
                      )
                    }
                  >
                    <CalendarCheckIcon />
                    Mark scheduled
                  </MenuItem>
                )}
                {(issue.status === "instructed" || issue.status === "scheduled") && (
                  <MenuItem
                    onClick={() =>
                      onAdvanceStatus(
                        issue.id,
                        "completed",
                        "Works signed off and invoice requested",
                      )
                    }
                  >
                    <CheckCircle2Icon />
                    Mark complete
                  </MenuItem>
                )}
                {issue.status === "completed" && (
                  <MenuItem
                    onClick={() =>
                      onAdvanceStatus(
                        issue.id,
                        "closed",
                        "Invoice posted to landlord statement & issue closed",
                      )
                    }
                  >
                    <CheckCircle2Icon />
                    Close issue
                  </MenuItem>
                )}
              </MenuPopup>
            </Menu>
          </div>
        )
      },
    },
  ]
}

export interface MaintenanceScreenProps {
  branchId: string
  onOpenProperty: (propertyId: string) => void
  onOpenIssue?: (issueId: string) => void
}

export function MaintenanceScreen({
  branchId,
  onOpenProperty,
  onOpenIssue,
}: MaintenanceScreenProps): React.ReactElement {
  const { maintenanceIssues: issues, setMaintenanceIssues: setIssues } = useAgencyWorkflows()
  const [activeTab, setActiveTab] = useState<string>("all")
  const [urgencyFilter, setUrgencyFilter] = useState<"all" | MaintenanceUrgency>("all")
  const [search, setSearch] = useState("")
  const [sorting, setSorting] = useState<SortingState>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [reportOpen, setReportOpen] = useState(false)

  const [newPropertyId, setNewPropertyId] = useState<string>(PROPERTY_CHOICES[0].id)
  const [newTitle, setNewTitle] = useState("")
  const [newDescription, setNewDescription] = useState("")
  const [newCategory, setNewCategory] = useState<MaintenanceCategory>("Plumbing & Bathroom")
  const [newUrgency, setNewUrgency] = useState<MaintenanceUrgency>("urgent")
  const [newReporter, setNewReporter] = useState("")
  const [newAccess, setNewAccess] = useState<TenantAccessArrangement>("office_keys")
  const [newQuotePounds, setNewQuotePounds] = useState("")

  const scopedIssues = useMemo(() => {
    return issues.filter((item) => branchId === "all" || item.branchId === branchId)
  }, [issues, branchId])

  const metrics = useMemo(() => {
    let openCount = 0
    let emergencyUrgentCount = 0
    let awaitingApprovalCount = 0
    let scheduledWeekCount = 0
    let needsTriageCount = 0
    let approvalTabCount = 0
    let inProgressCount = 0
    let completedCount = 0

    for (const item of scopedIssues) {
      const isClosedOrDone = STATUS_GROUPS.completed.includes(item.status)
      if (!isClosedOrDone) {
        openCount += 1
        if (item.urgency === "emergency" || item.urgency === "urgent") {
          emergencyUrgentCount += 1
        }
      }
      if (item.status === "awaiting_approval") {
        awaitingApprovalCount += 1
      }
      if (item.status === "scheduled" && item.scheduledThisWeek) {
        scheduledWeekCount += 1
      }
      if (STATUS_GROUPS.needsTriage.includes(item.status)) {
        needsTriageCount += 1
      } else if (STATUS_GROUPS.awaitingApproval.includes(item.status)) {
        approvalTabCount += 1
      } else if (STATUS_GROUPS.inProgress.includes(item.status)) {
        inProgressCount += 1
      } else {
        completedCount += 1
      }
    }

    return {
      allCount: scopedIssues.length,
      openCount,
      emergencyUrgentCount,
      awaitingApprovalCount,
      scheduledWeekCount,
      needsTriageCount,
      approvalTabCount,
      inProgressCount,
      completedCount,
    }
  }, [scopedIssues])

  const filteredRows = useMemo(() => {
    const query = search.trim().toLowerCase()
    return scopedIssues.filter((item) => {
      if (activeTab === "needs_triage" && !STATUS_GROUPS.needsTriage.includes(item.status)) {
        return false
      }
      if (
        activeTab === "awaiting_approval" &&
        !STATUS_GROUPS.awaitingApproval.includes(item.status)
      ) {
        return false
      }
      if (activeTab === "in_progress" && !STATUS_GROUPS.inProgress.includes(item.status)) {
        return false
      }
      if (activeTab === "completed" && !STATUS_GROUPS.completed.includes(item.status)) {
        return false
      }
      if (urgencyFilter !== "all" && item.urgency !== urgencyFilter) {
        return false
      }
      if (query.length > 0) {
        const haystack =
          `${item.reference} ${item.title} ${item.propertyAddress} ${item.category} ${item.landlordName} ${item.tenantReporter} ${item.contractorName ?? ""}`.toLowerCase()
        if (!haystack.includes(query)) {
          return false
        }
      }
      return true
    })
  }, [scopedIssues, activeTab, urgencyFilter, search])

  const selectedIssue = useMemo(() => {
    return issues.find((item) => item.id === selectedId) ?? null
  }, [issues, selectedId])

  const handleAdvanceStatus = useCallback(
    (id: string, nextStatus: MaintenanceStatus, summary: string) => {
      setIssues((previous) => {
        const target = previous.find((item) => item.id === id)
        if (!target) return previous
        showToast(
          `${target.reference} updated`,
          `Status set to ${MAINTENANCE_STATUS_META[nextStatus].label}`,
        )
        return previous.map((item) => {
          if (item.id !== id) return item
          const nextScheduledDate =
            nextStatus === "scheduled" && !item.scheduledDate
              ? "13 Dec 2026 at 09:30"
              : item.scheduledDate
          const nextInvoiceRef =
            nextStatus === "completed" && !item.invoiceRef
              ? `INV-${item.reference.replace("WO-", "")}`
              : item.invoiceRef
          const nextContractor =
            nextStatus === "instructed" && !item.contractorName
              ? "London Premier Property Services"
              : item.contractorName
          const nextTrade =
            nextStatus === "instructed" && !item.contractorTrade
              ? "Multi-trade Maintenance"
              : item.contractorTrade

          return {
            ...item,
            status: nextStatus,
            contractorName: nextContractor,
            contractorTrade: nextTrade,
            scheduledDate: nextScheduledDate,
            scheduledThisWeek: nextStatus === "scheduled" ? true : item.scheduledThisWeek,
            invoiceRef: nextInvoiceRef,
            timeline: [
              {
                id: `mt-adv-${Date.now()}`,
                text: summary,
                detail: `${MAINTENANCE_STATUS_META[item.status].label} → ${MAINTENANCE_STATUS_META[nextStatus].label}`,
                when: "Just now",
              },
              ...item.timeline,
            ],
          }
        })
      })
    },
    [setIssues],
  )

  const handleReportIssue = (event: React.FormEvent) => {
    event.preventDefault()
    const trimmedTitle = newTitle.trim()
    if (!trimmedTitle) return

    const chosenProperty =
      PROPERTY_CHOICES.find((item) => item.id === newPropertyId) ?? PROPERTY_CHOICES[0]
    const parsedQuote = Number(newQuotePounds.replaceAll(/[^0-9]/g, ""))
    const quotedCostPence = parsedQuote > 0 ? parsedQuote * MAINTENANCE_CONFIG.pencePerPound : null
    const reference = `WO-${MAINTENANCE_CONFIG.referenceSeed + issues.length}`
    const slaTargetDate =
      newUrgency === "emergency"
        ? "11 Dec 2026"
        : newUrgency === "urgent"
          ? "15 Dec 2026"
          : "28 Dec 2026"

    const record: MaintenanceIssueRecord = {
      id: `mnt-new-${Date.now()}`,
      reference,
      title: trimmedTitle,
      description: newDescription.trim() || "Reported to property management desk for triage.",
      urgency: newUrgency,
      category: newCategory,
      status: "reported",
      propertyId: chosenProperty.id,
      propertyReference: chosenProperty.reference,
      propertyAddress: chosenProperty.address,
      postcode: chosenProperty.postcode,
      branchId: chosenProperty.branchId,
      branchName: BRANCH_LABELS[chosenProperty.branchId],
      assignedUser: { name: "Hannah Brooks", initials: "HB" },
      tenantReporter: newReporter.trim() || "Resident Tenant",
      landlordName: chosenProperty.landlord,
      landlordFloatPence: chosenProperty.floatPence,
      quotedCostPence,
      contractorName: null,
      contractorTrade: null,
      instructionType:
        quotedCostPence !== null && quotedCostPence > chosenProperty.floatPence
          ? "quote"
          : "direct",
      tenantAccess: newAccess,
      slaTargetDate,
      scheduledDate: null,
      scheduledThisWeek: false,
      invoiceRef: null,
      costAllocation: "landlord",
      reportedAt: "Just now",
      timeline: [
        {
          id: `mt-new-${Date.now()}`,
          text: "Maintenance issue logged",
          detail: `${reference}, ${URGENCY_META[newUrgency].label} (${URGENCY_META[newUrgency].slaLabel})`,
          when: "Just now",
        },
      ],
    }

    setIssues((previous) => [record, ...previous])
    setSelectedId(record.id)
    setActiveTab("needs_triage")
    showToast("Issue reported", `${reference} logged for ${chosenProperty.address}`)
    setNewTitle("")
    setNewDescription("")
    setNewReporter("")
    setNewQuotePounds("")
    setReportOpen(false)
  }

  const statItems: StatBandItem[] = [
    {
      id: "open",
      label: "Open issues",
      value: metrics.openCount,
      caption: `${metrics.needsTriageCount} awaiting triage`,
      active: activeTab === "all",
      onClick: () => setActiveTab("all"),
    },
    {
      id: "emergency",
      label: "Emergency / Urgent",
      value: metrics.emergencyUrgentCount,
      caption: "24h & 3–5d SLA repairs open",
    },
    {
      id: "approval",
      label: "Awaiting approval",
      value: metrics.awaitingApprovalCount,
      caption: "Quotes over landlord float",
      active: activeTab === "awaiting_approval",
      onClick: () => setActiveTab("awaiting_approval"),
    },
    {
      id: "scheduled",
      label: "Scheduled this week",
      value: metrics.scheduledWeekCount,
      caption: "Confirmed contractor visits",
      active: activeTab === "in_progress",
      onClick: () => setActiveTab("in_progress"),
    },
  ]

  const filterTabs: FilterTabOption[] = [
    { id: "all", label: "All", count: metrics.allCount },
    { id: "needs_triage", label: "Needs Triage", count: metrics.needsTriageCount },
    { id: "awaiting_approval", label: "Awaiting Approval", count: metrics.approvalTabCount },
    { id: "in_progress", label: "In Progress", count: metrics.inProgressCount },
    { id: "completed", label: "Completed", count: metrics.completedCount },
  ]

  const columns = useMemo(
    () =>
      buildColumns({
        onSelect: setSelectedId,
        onOpenIssue,
        onOpenProperty,
        onAdvanceStatus: handleAdvanceStatus,
      }),
    [onOpenIssue, onOpenProperty, handleAdvanceStatus],
  )

  return (
    <div className="flex h-full flex-col gap-5 p-6">
      <PageHeader
        actions={
          <Button onClick={() => setReportOpen(true)} size="sm">
            <PlusIcon />
            Report issue
          </Button>
        }
        badge={
          <Badge size="sm" variant="secondary">
            {scopedIssues.length}
          </Badge>
        }
        description="Tenant repair tickets, SLA tracking, landlord expenditure floats, and contractor works orders."
        title="Maintenance & Works Orders"
      />

      <StatBand ariaLabel="Maintenance summary" items={statItems} />

      <FilterBar
        activeFilterCount={urgencyFilter !== "all" ? 1 : 0}
        activeTab={activeTab}
        filters={
          <Menu>
            <MenuTrigger
              render={
                <Button size="sm" variant={urgencyFilter !== "all" ? "secondary" : "outline"} />
              }
            >
              <FlameIcon />
              {URGENCY_FILTER_OPTIONS.find((opt) => opt.value === urgencyFilter)?.label ??
                "Urgency"}
            </MenuTrigger>
            <MenuPopup align="start" className="w-48">
              <MenuGroup>
                <MenuGroupLabel>Urgency level</MenuGroupLabel>
                <MenuRadioGroup
                  onValueChange={(value) => {
                    if (
                      value === "all" ||
                      value === "emergency" ||
                      value === "urgent" ||
                      value === "routine"
                    ) {
                      setUrgencyFilter(value)
                    }
                  }}
                  value={urgencyFilter}
                >
                  {URGENCY_FILTER_OPTIONS.map((option) => (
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
          setUrgencyFilter("all")
          setSearch("")
        }}
        onSearchChange={setSearch}
        onTabChange={setActiveTab}
        search={search}
        searchPlaceholder="Search works order, issue, property, contractor..."
        tabs={filterTabs}
      />

      <DataTable
        activeRowId={selectedId}
        columns={columns}
        data={filteredRows}
        emptyState={{
          icon: <WrenchIcon />,
          title: "No maintenance issues match these filters",
          description: "Clear your active filters or log a new property repair issue.",
          action: (
            <div className="flex items-center gap-2">
              <Button
                onClick={() => {
                  setUrgencyFilter("all")
                  setSearch("")
                  setActiveTab("all")
                }}
                size="sm"
                variant="outline"
              >
                Clear filters
              </Button>
              <Button onClick={() => setReportOpen(true)} size="sm">
                <PlusIcon />
                Report issue
              </Button>
            </div>
          ),
        }}
        fill
        getRowId={(row) => row.id}
        onRowClick={(row) => (onOpenIssue ? onOpenIssue(row.id) : setSelectedId(row.id))}
        onSortingChange={setSorting}
        sorting={sorting}
      />

      <RecordDrawer
        actions={
          selectedIssue ? (
            <>
              {onOpenIssue && (
                <Button
                  onClick={() => {
                    const id = selectedIssue.id
                    setSelectedId(null)
                    onOpenIssue(id)
                  }}
                  size="sm"
                  variant="outline"
                >
                  <ExternalLinkIcon />
                  Open full case
                </Button>
              )}
              {(selectedIssue.status === "reported" || selectedIssue.status === "triaged") && (
                <Button
                  onClick={() =>
                    handleAdvanceStatus(
                      selectedIssue.id,
                      "awaiting_quote",
                      "Quote requested from approved panel contractor",
                    )
                  }
                  size="sm"
                  variant="outline"
                >
                  <FileTextIcon />
                  Request quote
                </Button>
              )}
              {(selectedIssue.status === "triaged" ||
                selectedIssue.status === "awaiting_quote") && (
                <Button
                  onClick={() =>
                    handleAdvanceStatus(
                      selectedIssue.id,
                      "awaiting_approval",
                      "Sent to landlord for expenditure approval",
                    )
                  }
                  size="sm"
                  variant="outline"
                >
                  <SendIcon />
                  Landlord approval
                </Button>
              )}
              {(selectedIssue.status === "triaged" ||
                selectedIssue.status === "awaiting_quote" ||
                selectedIssue.status === "awaiting_approval") && (
                <Button
                  onClick={() =>
                    handleAdvanceStatus(
                      selectedIssue.id,
                      "instructed",
                      "Works order instructed to contractor",
                    )
                  }
                  size="sm"
                >
                  <HammerIcon />
                  Instruct contractor
                </Button>
              )}
              {selectedIssue.status === "instructed" && (
                <Button
                  onClick={() =>
                    handleAdvanceStatus(
                      selectedIssue.id,
                      "scheduled",
                      "Appointment scheduled with contractor and tenant",
                    )
                  }
                  size="sm"
                >
                  <CalendarCheckIcon />
                  Mark scheduled
                </Button>
              )}
              {(selectedIssue.status === "instructed" || selectedIssue.status === "scheduled") && (
                <Button
                  onClick={() =>
                    handleAdvanceStatus(
                      selectedIssue.id,
                      "completed",
                      "Works completed and sign-off recorded",
                    )
                  }
                  size="sm"
                  variant={selectedIssue.status === "scheduled" ? "default" : "outline"}
                >
                  <CheckCircle2Icon />
                  Mark complete
                </Button>
              )}
              {selectedIssue.status === "completed" && (
                <Button
                  onClick={() =>
                    handleAdvanceStatus(
                      selectedIssue.id,
                      "closed",
                      "Invoice reconciled and works order closed",
                    )
                  }
                  size="sm"
                >
                  <CheckCircle2Icon />
                  Close issue
                </Button>
              )}
              <Button
                onClick={() => onOpenProperty(selectedIssue.propertyId)}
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
          selectedIssue ? (
            <>
              <StatusPill
                label={MAINTENANCE_STATUS_META[selectedIssue.status].label}
                tone={MAINTENANCE_STATUS_META[selectedIssue.status].tone}
              />
              <StatusPill
                label={`${URGENCY_META[selectedIssue.urgency].label} (${URGENCY_META[selectedIssue.urgency].slaLabel})`}
                tone={URGENCY_META[selectedIssue.urgency].tone}
              />
              <Badge size="sm" variant="secondary">
                {selectedIssue.category}
              </Badge>
            </>
          ) : undefined
        }
        onOpenChange={(open) => {
          if (!open) setSelectedId(null)
        }}
        open={selectedIssue !== null}
        subtitle={
          selectedIssue
            ? `${selectedIssue.reference}, ${selectedIssue.propertyAddress} (${selectedIssue.postcode})`
            : undefined
        }
        title={selectedIssue?.title ?? ""}
      >
        {selectedIssue && (
          <>
            {exceedsLandlordFloat(selectedIssue) ? (
              <Alert variant="warning">
                <AlertTriangleIcon />
                <AlertTitle>Quote exceeds landlord pre-approved float</AlertTitle>
                <AlertDescription>
                  Quoted cost ({formatPence(selectedIssue.quotedCostPence ?? 0)}) is{" "}
                  {formatPence(
                    (selectedIssue.quotedCostPence ?? 0) - selectedIssue.landlordFloatPence,
                  )}{" "}
                  above {selectedIssue.landlordName}&apos;s{" "}
                  {formatPence(selectedIssue.landlordFloatPence)} expenditure limit. Written
                  landlord approval is required before instruction.
                </AlertDescription>
              </Alert>
            ) : (
              <Alert variant="info">
                <WrenchIcon />
                <AlertTitle>Within landlord maintenance float</AlertTitle>
                <AlertDescription>
                  Pre-approved float is {formatPence(selectedIssue.landlordFloatPence)} under the
                  management agreement with {selectedIssue.landlordName}.
                </AlertDescription>
              </Alert>
            )}

            <RecordSection title="Issue Details">
              <p className="rounded-xl border bg-card px-3.5 py-2.5 text-foreground text-xs leading-relaxed">
                {selectedIssue.description}
              </p>
              <RecordMetaGrid
                items={[
                  {
                    label: "Reported by",
                    value: selectedIssue.tenantReporter,
                  },
                  {
                    label: "Landlord",
                    value: selectedIssue.landlordName,
                  },
                  {
                    label: "SLA target",
                    value: selectedIssue.slaTargetDate,
                  },
                  {
                    label: "Access arrangement",
                    value: TENANT_ACCESS_LABELS[selectedIssue.tenantAccess],
                  },
                  {
                    label: "Instruction type",
                    value: INSTRUCTION_TYPE_LABELS[selectedIssue.instructionType],
                  },
                  {
                    label: "Branch coordinator",
                    value: selectedIssue.assignedUser.name,
                  },
                ]}
              />
            </RecordSection>

            <RecordSection title="Contractor & Costing">
              <RecordMetaGrid
                items={[
                  {
                    label: "Assigned contractor",
                    value: selectedIssue.contractorName ?? "Not assigned yet",
                  },
                  {
                    label: "Trade",
                    value: selectedIssue.contractorTrade ?? "Pending triage",
                  },
                  {
                    label: "Quoted cost",
                    value: (
                      <span className="tabular-nums">
                        {selectedIssue.quotedCostPence !== null
                          ? formatPence(selectedIssue.quotedCostPence)
                          : "Awaiting quote"}
                      </span>
                    ),
                  },
                  {
                    label: "Landlord float",
                    value: (
                      <span className="tabular-nums">
                        {formatPence(selectedIssue.landlordFloatPence)}
                      </span>
                    ),
                  },
                  {
                    label: "Cost allocation",
                    value: COST_ALLOCATION_LABELS[selectedIssue.costAllocation],
                  },
                  {
                    label: "Invoice ref",
                    value: selectedIssue.invoiceRef ?? "Not invoiced",
                  },
                ]}
              />
            </RecordSection>

            <RecordSection title="Activity">
              <RecordTimeline
                entries={selectedIssue.timeline.map((entry) => ({
                  id: entry.id,
                  icon: <ClockIcon />,
                  text: entry.text,
                  detail: entry.detail,
                  when: entry.when,
                }))}
              />
            </RecordSection>
          </>
        )}
      </RecordDrawer>

      <Dialog onOpenChange={setReportOpen} open={reportOpen}>
        <DialogPopup>
          <DialogHeader>
            <DialogTitle>Report maintenance issue</DialogTitle>
            <DialogDescription>
              Log a repair request, assign SLA urgency, and link it to the property&apos;s landlord
              float.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleReportIssue}>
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
                    {PROPERTY_CHOICES.map((prop) => (
                      <SelectItem key={prop.id} value={prop.id}>
                        {prop.address} ({prop.reference})
                      </SelectItem>
                    ))}
                  </SelectPopup>
                </Select>
              </Field>
              <Field>
                <FieldLabel>Issue summary</FieldLabel>
                <Input
                  onChange={(event) => setNewTitle(event.target.value)}
                  placeholder="e.g. Kitchen mixer tap dripping continuously"
                  required
                  value={newTitle}
                />
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field>
                  <FieldLabel>Category</FieldLabel>
                  <Select
                    onValueChange={(value) => {
                      const matched = MAINTENANCE_CATEGORIES.find((cat) => cat === value)
                      if (matched) setNewCategory(matched)
                    }}
                    value={newCategory}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectPopup>
                      {MAINTENANCE_CATEGORIES.map((category) => (
                        <SelectItem key={category} value={category}>
                          {category}
                        </SelectItem>
                      ))}
                    </SelectPopup>
                  </Select>
                </Field>
                <Field>
                  <FieldLabel>Urgency</FieldLabel>
                  <Select
                    onValueChange={(value) => {
                      if (value === "emergency" || value === "urgent" || value === "routine") {
                        setNewUrgency(value)
                      }
                    }}
                    value={newUrgency}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectPopup>
                      <SelectItem value="emergency">Emergency (24h)</SelectItem>
                      <SelectItem value="urgent">Urgent (3–5d)</SelectItem>
                      <SelectItem value="routine">Routine (14–28d)</SelectItem>
                    </SelectPopup>
                  </Select>
                </Field>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <Field>
                  <FieldLabel>Reported by</FieldLabel>
                  <Input
                    onChange={(event) => setNewReporter(event.target.value)}
                    placeholder="Tenant name"
                    value={newReporter}
                  />
                </Field>
                <Field>
                  <FieldLabel>Access</FieldLabel>
                  <Select
                    onValueChange={(value) => {
                      if (
                        value === "tenant_present" ||
                        value === "office_keys" ||
                        value === "entry_notice"
                      ) {
                        setNewAccess(value)
                      }
                    }}
                    value={newAccess}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectPopup>
                      <SelectItem value="office_keys">Office keys</SelectItem>
                      <SelectItem value="tenant_present">Tenant present</SelectItem>
                      <SelectItem value="entry_notice">24h notice</SelectItem>
                    </SelectPopup>
                  </Select>
                </Field>
                <Field>
                  <FieldLabel>Est. cost (£)</FieldLabel>
                  <Input
                    onChange={(event) => setNewQuotePounds(event.target.value)}
                    placeholder="Optional"
                    value={newQuotePounds}
                  />
                </Field>
              </div>
              <Field>
                <FieldLabel>Details</FieldLabel>
                <Textarea
                  onChange={(event) => setNewDescription(event.target.value)}
                  placeholder="Location, make/model, photos received, or interim mitigation..."
                  rows={3}
                  value={newDescription}
                />
              </Field>
            </DialogPanel>
            <DialogFooter>
              <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
              <Button type="submit">Log issue</Button>
            </DialogFooter>
          </form>
        </DialogPopup>
      </Dialog>
    </div>
  )
}
