import {
  AlertTriangleIcon,
  ArrowUpRightIcon,
  CheckCircle2Icon,
  ClockIcon,
  EllipsisIcon,
  EyeIcon,
  FileTextIcon,
  FolderKanbanIcon,
  MessageSquarePlusIcon,
  PlusIcon,
  ScaleIcon,
  SendIcon,
  ShieldAlertIcon,
} from "lucide-react"
import type React from "react"
import { useCallback, useMemo, useState } from "react"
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
import {
  COMPLAINT_CATEGORIES,
  COMPLAINT_CHANNELS,
  COMPLAINT_SEVERITY_META,
  COMPLAINT_STAGE_META,
  type ComplaintCategory,
  type ComplaintChannel,
  type ComplaintRecord,
  type ComplaintSeverity,
  type ComplaintStage,
  SLA_STATUS_META,
  TPO_SLA_STANDARDS,
} from "../data/complaints"
import { AGENCY_STAFF, BRANCH_LABELS, type BranchId } from "../data/people"
import { useAgencyWorkflows } from "../state/agency-store"

export interface ComplaintsScreenProps {
  branchId: string
  onOpenProperty: (propertyId: string) => void
  onOpenComplaint?: (complaintId: string) => void
}

const REFERENCE_DATE_LABEL = "09 Dec 2026"
const DEFAULT_NEW_ACK_DUE = "14 Dec 2026"
const DEFAULT_NEW_STAGE1_DUE = "04 Jan 2027"
const DEFAULT_NEW_FINAL_DUE = "03 Feb 2027"
const COMPLAINT_REF_PAD = 3

const COMPLAINANT_ROLES = [
  "Tenant",
  "Landlord",
  "Vendor",
  "Buyer",
  "Applicant",
  "Guarantor",
] as const

const COMPLAINT_SEVERITIES: readonly ComplaintSeverity[] = ["high", "medium", "low"] as const

const LINKABLE_PROPERTIES = [
  { id: "none", label: "No linked property" },
  { id: "prop-01", label: "14 Mount Street, Mayfair" },
  { id: "prop-02", label: "28 Kensington Park Road" },
  { id: "prop-03", label: "Apt 412, Wardian East Tower" },
  { id: "prop-04", label: "7B Holland Park Mews" },
  { id: "prop-06", label: "35 Narrow Street, Limehouse" },
  { id: "prop-09", label: "Flat 9, 44 Grosvenor Hill" },
  { id: "prop-10", label: "18B Pan Peninsula Square" },
  { id: "prop-11", label: "62 Abingdon Road" },
  { id: "prop-12", label: "104 Westferry Road" },
] as const

function resolveBranchId(branchId: string): BranchId {
  if (branchId === "canary-wharf" || branchId === "kensington") {
    return branchId
  }
  return "mayfair"
}

function isComplaintCategory(value: string | null): value is ComplaintCategory {
  return value !== null && COMPLAINT_CATEGORIES.some((item) => item === value)
}

function isComplaintChannel(value: string | null): value is ComplaintChannel {
  return value !== null && COMPLAINT_CHANNELS.some((item) => item === value)
}

function isComplaintSeverity(value: string | null): value is ComplaintSeverity {
  return value !== null && COMPLAINT_SEVERITIES.some((item) => item === value)
}

function isEscalatedStage(stage: ComplaintStage): boolean {
  return stage === "stage_2_review" || stage === "final_viewpoint" || stage === "ombudsman_referred"
}

function nextDeadlineLabel(record: ComplaintRecord): string {
  if (record.stage === "resolved") return "Closed"
  if (record.stage === "logged") return `Ack due ${record.ackDueDate}`
  if (record.stage === "acknowledged" || record.stage === "investigating") {
    return `Stage 1 due ${record.stage1DueDate}`
  }
  return `Final VP ${record.finalViewpointDueDate}`
}

function buildComplaintColumns(params: {
  onSelect: (id: string) => void
  onOpenFullCase?: (id: string) => void
  onAdvanceStage: (record: ComplaintRecord, nextStage: ComplaintStage, summary: string) => void
}): DataTableColumnDef<ComplaintRecord>[] {
  const { onSelect, onOpenFullCase, onAdvanceStage } = params
  return [
    {
      accessorKey: "reference",
      header: ({ column }) => <DataTableColumnHeader column={column} title="Ref & Complainant" />,
      cell: ({ row }) => {
        const record = row.original
        return (
          <div className="flex min-w-52 flex-col gap-0.5">
            <div className="flex items-center gap-2">
              <Badge className="font-mono" size="sm" variant="outline">
                {record.reference}
              </Badge>
              <span className="truncate font-medium text-foreground">{record.complainantName}</span>
            </div>
            <div className="flex items-center gap-x-2 text-muted-foreground text-xs">
              <span className="shrink-0">{record.complainantRole}</span>
              {record.propertyAddress && <span className="truncate">{record.propertyAddress}</span>}
            </div>
          </div>
        )
      },
    },
    {
      accessorKey: "category",
      header: "Category & Issue",
      cell: ({ row }) => {
        const record = row.original
        return (
          <div className="flex max-w-xs flex-col">
            <span className="font-medium text-foreground text-xs">{record.category}</span>
            <span className="truncate text-muted-foreground text-xs">{record.summary}</span>
          </div>
        )
      },
    },
    {
      accessorKey: "stage",
      header: ({ column }) => <DataTableColumnHeader column={column} title="TPO / PRS Stage" />,
      cell: ({ row }) => {
        const meta = COMPLAINT_STAGE_META[row.original.stage]
        return <StatusPill label={meta.label} tone={meta.tone} />
      },
    },
    {
      accessorKey: "severity",
      header: ({ column }) => <DataTableColumnHeader column={column} title="Severity" />,
      cell: ({ row }) => {
        const meta = COMPLAINT_SEVERITY_META[row.original.severity]
        return <StatusDot label={meta.label} tone={meta.tone} />
      },
    },
    {
      accessorKey: "slaStatus",
      header: "SLA Tracker",
      cell: ({ row }) => {
        const record = row.original
        const slaMeta = SLA_STATUS_META[record.slaStatus]
        return (
          <div className="flex flex-col">
            <StatusDot label={slaMeta.label} tone={slaMeta.tone} />
            <span className="text-muted-foreground text-[11px] tabular-nums">
              {nextDeadlineLabel(record)}
            </span>
          </div>
        )
      },
    },
    {
      id: "owner",
      header: "Handler",
      cell: ({ row }) => {
        const record = row.original
        return (
          <div className="flex items-center gap-2">
            <Avatar className="size-6">
              <AvatarFallback className="text-[10px]">{record.owner.initials}</AvatarFallback>
            </Avatar>
            <div className="flex flex-col">
              <span className="text-foreground text-xs">{record.owner.name}</span>
              <span className="text-muted-foreground text-[11px]">{record.branchName}</span>
            </div>
          </div>
        )
      },
    },
    {
      id: "actions",
      header: "",
      cell: ({ row }) => {
        const record = row.original
        return (
          <div className="flex items-center justify-end gap-1">
            <Button
              aria-label={`Quick peek ${record.reference}`}
              onClick={(event) => {
                event.stopPropagation()
                onSelect(record.id)
              }}
              size="icon-sm"
              variant="ghost"
            >
              <EyeIcon />
            </Button>
            <Menu>
              <MenuTrigger
                aria-label={`Actions for ${record.reference}`}
                onClick={(event) => event.stopPropagation()}
                render={<Button size="icon-sm" variant="ghost" />}
              >
                <EllipsisIcon />
              </MenuTrigger>
              <MenuPopup align="end" className="w-56">
                {onOpenFullCase && (
                  <MenuItem onClick={() => onOpenFullCase(record.id)}>
                    <ArrowUpRightIcon />
                    Open full case
                  </MenuItem>
                )}
                <MenuItem onClick={() => onSelect(record.id)}>
                  <EyeIcon />
                  Quick peek drawer
                </MenuItem>
                {record.stage === "logged" && (
                  <MenuItem
                    onClick={() =>
                      onAdvanceStage(
                        record,
                        "acknowledged",
                        "Written acknowledgement sent within 3-working-day TPO window.",
                      )
                    }
                  >
                    <SendIcon />
                    Send acknowledgement
                  </MenuItem>
                )}
                {(record.stage === "acknowledged" || record.stage === "investigating") && (
                  <MenuItem
                    onClick={() =>
                      onAdvanceStage(
                        record,
                        "stage_1_issued",
                        "Stage 1 written investigation response issued to complainant.",
                      )
                    }
                  >
                    <FileTextIcon />
                    Issue Stage 1 response
                  </MenuItem>
                )}
                {record.stage !== "resolved" && (
                  <>
                    <MenuSeparator />
                    <MenuItem
                      onClick={() =>
                        onAdvanceStage(
                          record,
                          "resolved",
                          "Complaint closed and resolution confirmed with complainant.",
                        )
                      }
                    >
                      <CheckCircle2Icon />
                      Mark resolved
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

export function ComplaintsScreen({
  branchId,
  onOpenProperty,
  onOpenComplaint,
}: ComplaintsScreenProps): React.ReactElement {
  const { complaints, setComplaints } = useAgencyWorkflows()
  const [activeTab, setActiveTab] = useState<string>("all")
  const [categoryFilter, setCategoryFilter] = useState<string>("all")
  const [search, setSearch] = useState("")
  const [sorting, setSorting] = useState<SortingState>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [noteDraft, setNoteDraft] = useState("")
  const [addOpen, setAddOpen] = useState(false)

  const [newComplainant, setNewComplainant] = useState("")
  const [newRole, setNewRole] = useState<string>(COMPLAINANT_ROLES[0])
  const [newCategory, setNewCategory] = useState<ComplaintCategory>("Service & Communication")
  const [newSeverity, setNewSeverity] = useState<ComplaintSeverity>("medium")
  const [newChannel, setNewChannel] = useState<ComplaintChannel>("Email")
  const [newPropertyId, setNewPropertyId] = useState<string>("none")
  const [newOwnerName, setNewOwnerName] = useState<string>(
    AGENCY_STAFF[0]?.name ?? "Charlotte Davies",
  )
  const [newSummary, setNewSummary] = useState("")

  const scopedComplaints = useMemo(() => {
    if (branchId === "all") return complaints
    return complaints.filter((record) => record.branchId === branchId)
  }, [branchId, complaints])

  const counts = useMemo(() => {
    const open = scopedComplaints.filter((record) => record.stage !== "resolved")
    const escalated = scopedComplaints.filter((record) => isEscalatedStage(record.stage))
    const resolved = scopedComplaints.filter((record) => record.stage === "resolved")
    const slaRisk = open.filter(
      (record) => record.slaStatus === "at_risk" || record.slaStatus === "breached",
    )
    return {
      all: scopedComplaints.length,
      open: open.length,
      escalated: escalated.length,
      resolved: resolved.length,
      slaRisk: slaRisk.length,
    }
  }, [scopedComplaints])

  const filteredRows = useMemo(() => {
    const query = search.trim().toLowerCase()
    return scopedComplaints.filter((record) => {
      if (activeTab === "open" && record.stage === "resolved") return false
      if (activeTab === "escalated" && !isEscalatedStage(record.stage)) return false
      if (activeTab === "resolved" && record.stage !== "resolved") return false
      if (categoryFilter !== "all" && record.category !== categoryFilter) return false

      if (query.length > 0) {
        const haystack =
          `${record.reference} ${record.complainantName} ${record.category} ${record.propertyAddress ?? ""} ${record.summary} ${record.ombudsmanRef ?? ""}`.toLowerCase()
        if (!haystack.includes(query)) return false
      }
      return true
    })
  }, [activeTab, categoryFilter, scopedComplaints, search])

  const selectedComplaint = useMemo(
    () => complaints.find((record) => record.id === selectedId) ?? null,
    [complaints, selectedId],
  )

  const handleAdvanceStage = useCallback(
    (record: ComplaintRecord, nextStage: ComplaintStage, detailText: string) => {
      const nextMeta = COMPLAINT_STAGE_META[nextStage]
      setComplaints((current) =>
        current.map((item) =>
          item.id === record.id
            ? {
                ...item,
                stage: nextStage,
                slaStatus: nextStage === "resolved" ? "met" : item.slaStatus,
                timeline: [
                  {
                    id: `ct-${Date.now()}`,
                    actor: "Charlotte Davies",
                    summary: `Moved to ${nextMeta.label}`,
                    detail: detailText,
                    when: "Just now",
                  },
                  ...item.timeline,
                ],
              }
            : item,
        ),
      )
      toastManager.add({
        title: `${record.reference} updated`,
        description: `Stage set to ${nextMeta.label}.`,
        type: "success",
      })
    },
    [setComplaints],
  )

  const handleAddNote = (event: React.FormEvent) => {
    event.preventDefault()
    if (!selectedComplaint) return
    const trimmed = noteDraft.trim()
    if (!trimmed) return

    setComplaints((current) =>
      current.map((item) =>
        item.id === selectedComplaint.id
          ? {
              ...item,
              timeline: [
                {
                  id: `ct-note-${Date.now()}`,
                  actor: "Charlotte Davies",
                  summary: "Investigation note recorded",
                  detail: trimmed,
                  when: "Just now",
                },
                ...item.timeline,
              ],
            }
          : item,
      ),
    )
    setNoteDraft("")
    toastManager.add({
      title: "Investigation note saved",
      description: `Logged on ${selectedComplaint.reference}.`,
      type: "success",
    })
  }

  const handleLogComplaint = (event: React.FormEvent) => {
    event.preventDefault()
    const trimmedName = newComplainant.trim()
    const trimmedSummary = newSummary.trim()
    if (!trimmedName || !trimmedSummary) return

    const assignedBranch = resolveBranchId(branchId)
    const owner = AGENCY_STAFF.find((member) => member.name === newOwnerName) ?? {
      name: "Charlotte Davies",
      initials: "CD",
    }
    const propOption = LINKABLE_PROPERTIES.find((item) => item.id === newPropertyId)
    const propertyId = newPropertyId === "none" ? null : newPropertyId
    const nextRef = `CMP-2026-${String(complaints.length + 1).padStart(COMPLAINT_REF_PAD, "0")}`

    const record: ComplaintRecord = {
      id: `cmp-new-${Date.now()}`,
      reference: nextRef,
      stage: "logged",
      severity: newSeverity,
      category: newCategory,
      channel: newChannel,
      complainantName: trimmedName,
      complainantRole: newRole,
      propertyId,
      propertyAddress: propertyId && propOption ? propOption.label : null,
      branchId: assignedBranch,
      branchName: BRANCH_LABELS[assignedBranch],
      owner,
      receivedDate: REFERENCE_DATE_LABEL,
      ackDueDate: DEFAULT_NEW_ACK_DUE,
      stage1DueDate: DEFAULT_NEW_STAGE1_DUE,
      finalViewpointDueDate: DEFAULT_NEW_FINAL_DUE,
      slaStatus: "on_track",
      summary: trimmedSummary,
      rootCause: "Pending formal investigation",
      redressOffered: "None yet",
      ombudsmanRef: null,
      timeline: [
        {
          id: `ct-create-${Date.now()}`,
          actor: owner.name,
          summary: "Formal complaint logged",
          detail: `Received via ${newChannel}. TPO/PRS acknowledgement due ${DEFAULT_NEW_ACK_DUE}.`,
          when: "Just now",
        },
      ],
    }

    setComplaints((current) => [record, ...current])
    toastManager.add({
      title: `Complaint ${nextRef} logged`,
      description: `Assigned to ${owner.name}, acknowledgement due ${DEFAULT_NEW_ACK_DUE}.`,
      type: "success",
    })
    setNewComplainant("")
    setNewSummary("")
    setNewPropertyId("none")
    setAddOpen(false)
    setSelectedId(record.id)
  }

  const statItems: StatBandItem[] = [
    {
      id: "open-complaints",
      label: "Open complaints",
      value: counts.open,
      caption: "Active formal complaint files",
      active: activeTab === "open",
      onClick: () => setActiveTab("open"),
    },
    {
      id: "sla-risk",
      label: "SLA at risk / breached",
      value: counts.slaRisk,
      caption: `${TPO_SLA_STANDARDS.ackWorkingDays}d ack, ${TPO_SLA_STANDARDS.stage1WorkingDays}d Stage 1, ${TPO_SLA_STANDARDS.finalViewpointWeeks}wk Final VP`,
      icon:
        counts.slaRisk > 0 ? <AlertTriangleIcon className="size-4 text-destructive" /> : undefined,
      active: activeTab === "open" && counts.slaRisk > 0,
      onClick: () => setActiveTab("open"),
    },
    {
      id: "stage2-ombudsman",
      label: "In Stage 2 / Ombudsman",
      value: counts.escalated,
      caption: "Director review or TPO / PRS referral",
      icon: counts.escalated > 0 ? <ScaleIcon className="size-4 text-warning" /> : undefined,
      active: activeTab === "escalated",
      onClick: () => setActiveTab("escalated"),
    },
    {
      id: "resolved-ytd",
      label: "Resolved YTD",
      value: counts.resolved,
      caption: "Closed with audit trail retained",
      active: activeTab === "resolved",
      onClick: () => setActiveTab("resolved"),
    },
  ]

  const filterTabs: FilterTabOption[] = [
    { id: "all", label: "All", count: counts.all },
    { id: "open", label: "Open", count: counts.open },
    { id: "escalated", label: "Stage 2 & Ombudsman", count: counts.escalated },
    { id: "resolved", label: "Resolved", count: counts.resolved },
  ]

  const columns = useMemo(
    () =>
      buildComplaintColumns({
        onSelect: (id) => setSelectedId(id),
        onOpenFullCase: onOpenComplaint,
        onAdvanceStage: handleAdvanceStage,
      }),
    [handleAdvanceStage, onOpenComplaint],
  )

  const resetFilters = () => {
    setActiveTab("all")
    setCategoryFilter("all")
    setSearch("")
  }

  return (
    <div className="flex h-full flex-col gap-5 p-6">
      <PageHeader
        actions={
          <Button onClick={() => setAddOpen(true)} size="sm">
            <PlusIcon />
            Log complaint
          </Button>
        }
        badge={
          <Badge size="sm" variant="secondary">
            {counts.open} open
          </Badge>
        }
        description="Formal UK estate agency complaints register aligned with TPO and Property Redress Scheme statutory SLAs."
        title="Complaints Register"
      />

      <StatBand ariaLabel="Complaints overview" items={statItems} />

      <FilterBar
        activeFilterCount={categoryFilter !== "all" ? 1 : 0}
        activeTab={activeTab}
        filters={
          <Menu>
            <MenuTrigger
              render={
                <Button size="sm" variant={categoryFilter !== "all" ? "secondary" : "outline"} />
              }
            >
              <FolderKanbanIcon />
              {categoryFilter === "all" ? "All categories" : categoryFilter}
            </MenuTrigger>
            <MenuPopup align="start" className="w-56">
              <MenuGroup>
                <MenuGroupLabel>Complaint category</MenuGroupLabel>
                <MenuRadioGroup onValueChange={setCategoryFilter} value={categoryFilter}>
                  <MenuRadioItem value="all">All categories</MenuRadioItem>
                  {COMPLAINT_CATEGORIES.map((category) => (
                    <MenuRadioItem key={category} value={category}>
                      {category}
                    </MenuRadioItem>
                  ))}
                </MenuRadioGroup>
              </MenuGroup>
            </MenuPopup>
          </Menu>
        }
        onClearFilters={resetFilters}
        onSearchChange={setSearch}
        onTabChange={setActiveTab}
        search={search}
        searchPlaceholder="Search ref, complainant, property, ombudsman ref..."
        tabs={filterTabs}
      />

      <DataTable
        activeRowId={selectedId}
        columns={columns}
        data={filteredRows}
        emptyState={{
          icon: <ScaleIcon />,
          title: "No complaints match these filters",
          description: "Clear your active filters or log a new formal complaint.",
          action: (
            <div className="flex items-center gap-2">
              <Button onClick={resetFilters} size="sm" variant="outline">
                Clear filters
              </Button>
              <Button onClick={() => setAddOpen(true)} size="sm">
                <PlusIcon />
                Log complaint
              </Button>
            </div>
          ),
        }}
        fill
        getRowId={(row) => row.id}
        onRowClick={(row) => (onOpenComplaint ? onOpenComplaint(row.id) : setSelectedId(row.id))}
        onSortingChange={setSorting}
        sorting={sorting}
      />

      <RecordDrawer
        actions={
          selectedComplaint ? (
            <>
              {onOpenComplaint && (
                <Button
                  onClick={() => {
                    const id = selectedComplaint.id
                    setSelectedId(null)
                    onOpenComplaint(id)
                  }}
                  size="sm"
                >
                  <ArrowUpRightIcon />
                  Open full case
                </Button>
              )}
              {selectedComplaint.stage === "logged" && (
                <Button
                  onClick={() =>
                    handleAdvanceStage(
                      selectedComplaint,
                      "acknowledged",
                      "Written acknowledgement sent with copy of formal complaints procedure.",
                    )
                  }
                  size="sm"
                  variant={onOpenComplaint ? "outline" : "default"}
                >
                  <SendIcon />
                  Send Acknowledgement
                </Button>
              )}
              {(selectedComplaint.stage === "acknowledged" ||
                selectedComplaint.stage === "investigating") && (
                <Button
                  onClick={() =>
                    handleAdvanceStage(
                      selectedComplaint,
                      "stage_1_issued",
                      "Stage 1 written investigation outcome sent to complainant.",
                    )
                  }
                  size="sm"
                >
                  <FileTextIcon />
                  Issue Stage 1 Response
                </Button>
              )}
              {selectedComplaint.stage === "stage_1_issued" && (
                <Button
                  onClick={() =>
                    handleAdvanceStage(
                      selectedComplaint,
                      "stage_2_review",
                      "Escalated to Stage 2 Director review following complainant response.",
                    )
                  }
                  size="sm"
                >
                  <ShieldAlertIcon />
                  Escalate to Stage 2
                </Button>
              )}
              {selectedComplaint.stage === "stage_2_review" && (
                <Button
                  onClick={() =>
                    handleAdvanceStage(
                      selectedComplaint,
                      "final_viewpoint",
                      "Final Viewpoint letter issued advising 12-month referral right to TPO / PRS.",
                    )
                  }
                  size="sm"
                >
                  <ScaleIcon />
                  Issue Final Viewpoint
                </Button>
              )}
              {selectedComplaint.stage !== "resolved" && (
                <Button
                  onClick={() =>
                    handleAdvanceStage(
                      selectedComplaint,
                      "resolved",
                      "Complaint marked resolved and closure notice recorded.",
                    )
                  }
                  size="sm"
                  variant="outline"
                >
                  <CheckCircle2Icon />
                  Mark Resolved
                </Button>
              )}
              {selectedComplaint.propertyId && (
                <Button
                  onClick={() => {
                    if (selectedComplaint.propertyId) {
                      onOpenProperty(selectedComplaint.propertyId)
                    }
                  }}
                  size="sm"
                  variant="outline"
                >
                  <ArrowUpRightIcon />
                  Open property
                </Button>
              )}
            </>
          ) : undefined
        }
        badges={
          selectedComplaint ? (
            <>
              <StatusPill
                label={COMPLAINT_STAGE_META[selectedComplaint.stage].label}
                tone={COMPLAINT_STAGE_META[selectedComplaint.stage].tone}
              />
              <StatusPill
                label={`${COMPLAINT_SEVERITY_META[selectedComplaint.severity].label} severity`}
                tone={COMPLAINT_SEVERITY_META[selectedComplaint.severity].tone}
              />
              <StatusPill
                label={SLA_STATUS_META[selectedComplaint.slaStatus].label}
                tone={SLA_STATUS_META[selectedComplaint.slaStatus].tone}
              />
            </>
          ) : undefined
        }
        onOpenChange={(open) => {
          if (!open) setSelectedId(null)
        }}
        open={selectedComplaint !== null}
        subtitle={
          selectedComplaint
            ? `${selectedComplaint.complainantName} (${selectedComplaint.complainantRole}), ${selectedComplaint.branchName}`
            : undefined
        }
        title={
          selectedComplaint ? `${selectedComplaint.category} (${selectedComplaint.reference})` : ""
        }
      >
        {selectedComplaint && (
          <>
            <RecordSection title="TPO / PRS Statutory SLA Tracker">
              <div className="flex flex-col gap-3 rounded-xl border bg-card p-3.5">
                <div className="grid grid-cols-3 gap-2">
                  <div className="flex flex-col gap-0.5 rounded-lg bg-muted/50 p-2.5">
                    <span className="text-muted-foreground text-[11px]">
                      Ack ({TPO_SLA_STANDARDS.ackWorkingDays} working days)
                    </span>
                    <span className="font-medium text-foreground text-xs tabular-nums">
                      {selectedComplaint.ackDueDate}
                    </span>
                  </div>
                  <div className="flex flex-col gap-0.5 rounded-lg bg-muted/50 p-2.5">
                    <span className="text-muted-foreground text-[11px]">
                      Stage 1 ({TPO_SLA_STANDARDS.stage1WorkingDays} working days)
                    </span>
                    <span className="font-medium text-foreground text-xs tabular-nums">
                      {selectedComplaint.stage1DueDate}
                    </span>
                  </div>
                  <div className="flex flex-col gap-0.5 rounded-lg bg-muted/50 p-2.5">
                    <span className="text-muted-foreground text-[11px]">
                      Final VP ({TPO_SLA_STANDARDS.finalViewpointWeeks} weeks)
                    </span>
                    <span className="font-medium text-foreground text-xs tabular-nums">
                      {selectedComplaint.finalViewpointDueDate}
                    </span>
                  </div>
                </div>
                {selectedComplaint.ombudsmanRef && (
                  <div className="flex items-center justify-between border-t pt-2.5 text-xs">
                    <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                      <ScaleIcon className="size-3.5 text-destructive" />
                      Ombudsman case reference
                    </span>
                    <span className="font-semibold text-foreground tabular-nums">
                      {selectedComplaint.ombudsmanRef}
                    </span>
                  </div>
                )}
              </div>
            </RecordSection>

            <RecordSection title="Case Details">
              <RecordMetaGrid
                items={[
                  { label: "Complainant", value: selectedComplaint.complainantName },
                  { label: "Relationship", value: selectedComplaint.complainantRole },
                  { label: "Channel", value: selectedComplaint.channel },
                  { label: "Received date", value: selectedComplaint.receivedDate },
                  { label: "Handler", value: selectedComplaint.owner.name },
                  {
                    label: "Linked property",
                    value: selectedComplaint.propertyAddress ?? "None",
                  },
                ]}
              />
            </RecordSection>

            <RecordSection title="Summary, Root Cause & Redress">
              <div className="flex flex-col gap-3 rounded-xl border bg-card p-3.5 text-sm">
                <div className="flex flex-col gap-1">
                  <span className="text-muted-foreground text-xs">Complaint summary</span>
                  <p className="text-foreground leading-relaxed">{selectedComplaint.summary}</p>
                </div>
                <div className="flex flex-col gap-1 border-t pt-2.5">
                  <span className="text-muted-foreground text-xs">Root cause</span>
                  <p className="text-foreground text-xs">{selectedComplaint.rootCause}</p>
                </div>
                <div className="flex flex-col gap-1 border-t pt-2.5">
                  <span className="text-muted-foreground text-xs">
                    Redress / resolution offered
                  </span>
                  <p className="text-foreground text-xs">{selectedComplaint.redressOffered}</p>
                </div>
              </div>
            </RecordSection>

            <RecordSection title="Investigation Log">
              <form className="flex flex-col gap-2" onSubmit={handleAddNote}>
                <Textarea
                  onChange={(event) => setNoteDraft(event.target.value)}
                  placeholder="Record call notes, evidence gathered, or redress approvals..."
                  size="sm"
                  value={noteDraft}
                />
                <div className="flex justify-end">
                  <Button disabled={noteDraft.trim().length === 0} size="sm" type="submit">
                    <MessageSquarePlusIcon />
                    Add log entry
                  </Button>
                </div>
              </form>
              <RecordTimeline
                entries={selectedComplaint.timeline.map((entry) => ({
                  id: entry.id,
                  icon: <ClockIcon />,
                  text: entry.summary,
                  detail: `${entry.detail} (${entry.actor})`,
                  when: entry.when,
                }))}
              />
            </RecordSection>
          </>
        )}
      </RecordDrawer>

      <Dialog onOpenChange={setAddOpen} open={addOpen}>
        <DialogPopup>
          <DialogHeader>
            <DialogTitle>Log formal complaint</DialogTitle>
            <DialogDescription>
              Open a tracked complaint case with automatic 3-day, 15-day, and 8-week TPO / PRS SLA
              milestones.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleLogComplaint}>
            <DialogPanel className="flex flex-col gap-4">
              <div className="grid grid-cols-2 gap-3">
                <Field>
                  <FieldLabel>Complainant name</FieldLabel>
                  <Input
                    onChange={(event) => setNewComplainant(event.target.value)}
                    placeholder="e.g. Dr. Hannah Lindqvist"
                    required
                    value={newComplainant}
                  />
                </Field>
                <Field>
                  <FieldLabel>Complainant role</FieldLabel>
                  <Select
                    onValueChange={(value) => {
                      if (value) setNewRole(value)
                    }}
                    value={newRole}
                  >
                    <SelectTrigger>
                      <SelectValue>{newRole}</SelectValue>
                    </SelectTrigger>
                    <SelectPopup>
                      {COMPLAINANT_ROLES.map((role) => (
                        <SelectItem key={role} value={role}>
                          {role}
                        </SelectItem>
                      ))}
                    </SelectPopup>
                  </Select>
                </Field>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <Field>
                  <FieldLabel>Category</FieldLabel>
                  <Select
                    onValueChange={(value) => {
                      if (isComplaintCategory(value)) setNewCategory(value)
                    }}
                    value={newCategory}
                  >
                    <SelectTrigger>
                      <SelectValue>{newCategory}</SelectValue>
                    </SelectTrigger>
                    <SelectPopup>
                      {COMPLAINT_CATEGORIES.map((category) => (
                        <SelectItem key={category} value={category}>
                          {category}
                        </SelectItem>
                      ))}
                    </SelectPopup>
                  </Select>
                </Field>
                <Field>
                  <FieldLabel>Severity</FieldLabel>
                  <Select
                    onValueChange={(value) => {
                      if (isComplaintSeverity(value)) setNewSeverity(value)
                    }}
                    value={newSeverity}
                  >
                    <SelectTrigger>
                      <SelectValue>{COMPLAINT_SEVERITY_META[newSeverity].label}</SelectValue>
                    </SelectTrigger>
                    <SelectPopup>
                      {COMPLAINT_SEVERITIES.map((severity) => (
                        <SelectItem key={severity} value={severity}>
                          {COMPLAINT_SEVERITY_META[severity].label}
                        </SelectItem>
                      ))}
                    </SelectPopup>
                  </Select>
                </Field>
                <Field>
                  <FieldLabel>Channel</FieldLabel>
                  <Select
                    onValueChange={(value) => {
                      if (isComplaintChannel(value)) setNewChannel(value)
                    }}
                    value={newChannel}
                  >
                    <SelectTrigger>
                      <SelectValue>{newChannel}</SelectValue>
                    </SelectTrigger>
                    <SelectPopup>
                      {COMPLAINT_CHANNELS.map((channel) => (
                        <SelectItem key={channel} value={channel}>
                          {channel}
                        </SelectItem>
                      ))}
                    </SelectPopup>
                  </Select>
                </Field>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <Field>
                  <FieldLabel>Linked property</FieldLabel>
                  <Select
                    onValueChange={(value) => {
                      if (value) setNewPropertyId(value)
                    }}
                    value={newPropertyId}
                  >
                    <SelectTrigger>
                      <SelectValue>
                        {LINKABLE_PROPERTIES.find((item) => item.id === newPropertyId)?.label ??
                          "No linked property"}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectPopup>
                      {LINKABLE_PROPERTIES.map((prop) => (
                        <SelectItem key={prop.id} value={prop.id}>
                          {prop.label}
                        </SelectItem>
                      ))}
                    </SelectPopup>
                  </Select>
                </Field>
                <Field>
                  <FieldLabel>Complaint handler</FieldLabel>
                  <Select
                    onValueChange={(value) => {
                      if (value) setNewOwnerName(value)
                    }}
                    value={newOwnerName}
                  >
                    <SelectTrigger>
                      <SelectValue>{newOwnerName}</SelectValue>
                    </SelectTrigger>
                    <SelectPopup>
                      {AGENCY_STAFF.map((member) => (
                        <SelectItem key={member.name} value={member.name}>
                          {member.name}
                        </SelectItem>
                      ))}
                    </SelectPopup>
                  </Select>
                </Field>
              </div>

              <Field>
                <FieldLabel>Summary of complaint</FieldLabel>
                <Textarea
                  onChange={(event) => setNewSummary(event.target.value)}
                  placeholder="Outline the complainant's core concerns and requested remedy..."
                  required
                  value={newSummary}
                />
              </Field>
            </DialogPanel>
            <DialogFooter>
              <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
              <Button type="submit">Log complaint</Button>
            </DialogFooter>
          </form>
        </DialogPopup>
      </Dialog>
    </div>
  )
}
