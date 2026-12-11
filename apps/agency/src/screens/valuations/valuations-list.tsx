import { Building2Icon, CalendarPlusIcon, LayersIcon, TrophyIcon, UserIcon } from "lucide-react"
import type React from "react"
import { useMemo, useState } from "react"

import {
  AppointmentStatus,
  type BranchId,
  OverallOutcome,
  type UserId,
  ValuationType,
  type ValuationSummary,
  type Workspace,
} from "@proply/contracts/appraisal"
import { Alert, AlertDescription, AlertTitle } from "@proply/ui/components/alert"
import { AppraisalFilterMenu } from "@proply/ui/components/appraisal-filter-menu"
import { Badge } from "@proply/ui/components/badge"
import { Button } from "@proply/ui/components/button"
import { DataTable, type DataTableColumnDef } from "@proply/ui/components/data-table"
import { FilterBar, type FilterTabOption } from "@proply/ui/components/filter-bar"
import { Input } from "@proply/ui/components/input"
import { PageHeader } from "@proply/ui/components/page-header"
import { StatusPill } from "@proply/ui/components/status-dot"

import { BookValuationDrawer } from "./book-valuation-drawer"
import { VALUATION_LIST } from "./config"
import { summariseError } from "./errors"
import { addressLine, formatDateTime, toIsoDate } from "./format"
import { useDebouncedValue } from "./hooks"
import {
  APPOINTMENT_STATUS_META,
  OUTCOME_META,
  PACK_STATUS_META,
  VALUATION_TYPE_LABELS,
  optionsOf,
} from "./labels"
import { flattenPages, type ListFilter, useValuationList, useWorkspace } from "./queries"

export interface ValuationsListScreenProps {
  onOpenValuation: (valuationId: string) => void
}

const ALL_TAB = "all"

function buildColumns(): DataTableColumnDef<ValuationSummary>[] {
  return [
    {
      accessorKey: "reference",
      header: "Reference",
      cell: ({ row }) => (
        <Badge className="font-mono" size="sm" variant="outline">
          {row.original.reference}
        </Badge>
      ),
    },
    {
      id: "address",
      header: "Address",
      cell: ({ row }) => (
        <div className="flex min-w-48 flex-col">
          <span className="truncate font-medium text-foreground">
            {addressLine(row.original.property.address)}
          </span>
          <span className="text-muted-foreground text-xs">
            {row.original.property.address.postcode}
          </span>
        </div>
      ),
    },
    {
      id: "owner",
      header: "Owner",
      cell: ({ row }) => {
        const owners = row.original.owners
        if (owners.length === 0)
          return <span className="text-muted-foreground text-xs">No owner</span>
        return (
          <div className="flex min-w-32 flex-col">
            <span className="truncate text-sm">{owners[0]?.displayName}</span>
            {owners.length > 1 && (
              <span className="text-muted-foreground text-xs">and {owners.length - 1} more</span>
            )}
          </div>
        )
      },
    },
    {
      id: "type",
      header: "Type",
      cell: ({ row }) => (
        <span className="text-sm">{VALUATION_TYPE_LABELS[row.original.valuationType]}</span>
      ),
    },
    {
      id: "appointment",
      header: "Next appointment",
      cell: ({ row }) => {
        const meta = APPOINTMENT_STATUS_META[row.original.appointmentStatus]
        const next = row.original.nextAppointment
        return (
          <div className="flex min-w-36 flex-col items-start gap-1">
            <span className="text-sm tabular-nums">
              {next ? formatDateTime(next.startAt) : "None booked"}
            </span>
            <StatusPill className="h-5 text-[11px]" label={meta.label} tone={meta.tone} />
          </div>
        )
      },
    },
    {
      id: "outcome",
      header: "Outcome",
      cell: ({ row }) => {
        const meta = OUTCOME_META[row.original.overallOutcome]
        return <StatusPill label={meta.label} tone={meta.tone} />
      },
    },
    {
      id: "pack",
      header: "Pack",
      cell: ({ row }) => {
        const status = row.original.packStatus
        if (status === null) return <span className="text-muted-foreground text-xs">Not sent</span>
        const meta = PACK_STATUS_META[status]
        return <StatusPill label={meta.label} tone={meta.tone} />
      },
    },
    {
      id: "views",
      header: "Proposal views",
      cell: ({ row }) => (
        <div className="flex flex-col">
          <span className="font-medium text-sm tabular-nums">{row.original.proposalViewCount}</span>
          {row.original.proposalLastViewedAt && (
            <span className="text-muted-foreground text-xs">
              Last {formatDateTime(row.original.proposalLastViewedAt)}
            </span>
          )}
        </div>
      ),
    },
  ]
}

function branchOptions(workspace: Workspace | undefined) {
  return (workspace?.branches ?? []).map((branch) => ({ value: branch.id, label: branch.name }))
}

function valuerOptions(workspace: Workspace | undefined) {
  return (workspace?.staff ?? []).map((member) => ({ value: member.userId, label: member.name }))
}

export function ValuationsListScreen({
  onOpenValuation,
}: ValuationsListScreenProps): React.ReactElement {
  const workspace = useWorkspace()
  const [statusTab, setStatusTab] = useState<string>(ALL_TAB)
  const [branchId, setBranchId] = useState<BranchId | null>(null)
  const [valuerUserId, setValuerUserId] = useState<UserId | null>(null)
  const [valuationType, setValuationType] = useState<ValuationType | null>(null)
  const [overallOutcome, setOverallOutcome] = useState<OverallOutcome | null>(null)
  const [search, setSearch] = useState("")
  const [from, setFrom] = useState("")
  const [to, setTo] = useState("")
  const [bookOpen, setBookOpen] = useState(false)
  const debouncedSearch = useDebouncedValue(search, VALUATION_LIST.searchDebounceMs)

  const filter = useMemo<ListFilter>(() => {
    const appointmentStatus = AppointmentStatus.literals.find((status) => status === statusTab)
    const fromDate = toIsoDate(from)
    const toDate = toIsoDate(to)
    const query = debouncedSearch.trim()
    return {
      ...(branchId ? { branchId } : {}),
      ...(valuerUserId ? { valuerUserId } : {}),
      ...(valuationType ? { valuationType } : {}),
      ...(appointmentStatus ? { appointmentStatus } : {}),
      ...(overallOutcome ? { overallOutcome } : {}),
      ...(query.length > 0 ? { search: query } : {}),
      ...(fromDate ? { from: fromDate } : {}),
      ...(toDate ? { to: toDate } : {}),
    }
  }, [branchId, valuerUserId, valuationType, statusTab, overallOutcome, debouncedSearch, from, to])

  const list = useValuationList(filter)
  const rows = flattenPages(list.data)
  const columns = useMemo(() => buildColumns(), [])

  const activeFilterCount = [
    branchId,
    valuerUserId,
    valuationType,
    overallOutcome,
    from || null,
    to || null,
  ].filter((value) => value !== null).length

  const resetFilters = () => {
    setBranchId(null)
    setValuerUserId(null)
    setValuationType(null)
    setOverallOutcome(null)
    setSearch("")
    setFrom("")
    setTo("")
    setStatusTab(ALL_TAB)
  }

  const tabs: FilterTabOption[] = [
    { id: ALL_TAB, label: "All" },
    ...AppointmentStatus.literals.map((status) => ({
      id: status,
      label: APPOINTMENT_STATUS_META[status].label,
    })),
  ]

  return (
    <div className="flex h-full flex-col gap-5 p-4 sm:p-6">
      <PageHeader
        actions={
          <Button onClick={() => setBookOpen(true)} size="sm">
            <CalendarPlusIcon />
            Book valuation
          </Button>
        }
        description="Book, run and follow up market appraisals for sales and lettings."
        title="Valuations"
      />

      <FilterBar
        activeFilterCount={activeFilterCount}
        activeTab={statusTab}
        filters={
          <>
            <AppraisalFilterMenu
              allLabel="All branches"
              icon={<Building2Icon />}
              label="Branch"
              onValueChange={setBranchId}
              options={branchOptions(workspace.data)}
              value={branchId}
            />
            <AppraisalFilterMenu
              allLabel="All valuers"
              icon={<UserIcon />}
              label="Valuer"
              onValueChange={setValuerUserId}
              options={valuerOptions(workspace.data)}
              value={valuerUserId}
            />
            <AppraisalFilterMenu
              allLabel="All types"
              icon={<LayersIcon />}
              label="Type"
              onValueChange={setValuationType}
              options={optionsOf(VALUATION_TYPE_LABELS, ValuationType.literals)}
              value={valuationType}
            />
            <AppraisalFilterMenu
              allLabel="All outcomes"
              icon={<TrophyIcon />}
              label="Outcome"
              onValueChange={setOverallOutcome}
              options={OverallOutcome.literals.map((value) => ({
                value,
                label: OUTCOME_META[value].label,
              }))}
              value={overallOutcome}
            />
            <div className="flex items-center gap-1.5">
              <Input
                aria-label="From date"
                className="w-36"
                onChange={(event) => setFrom(event.target.value)}
                size="sm"
                type="date"
                value={from}
              />
              <span className="text-muted-foreground text-xs">to</span>
              <Input
                aria-label="To date"
                className="w-36"
                onChange={(event) => setTo(event.target.value)}
                size="sm"
                type="date"
                value={to}
              />
            </div>
          </>
        }
        onClearFilters={resetFilters}
        onSearchChange={setSearch}
        onTabChange={setStatusTab}
        search={search}
        searchPlaceholder="Search reference, address, owner"
        tabs={tabs}
      />

      {list.isError && (
        <Alert variant="error">
          <AlertTitle>{summariseError(list.error).title}</AlertTitle>
          <AlertDescription>{summariseError(list.error).description}</AlertDescription>
        </Alert>
      )}

      <DataTable
        columns={columns}
        data={rows}
        emptyState={{
          icon: <CalendarPlusIcon />,
          title:
            activeFilterCount > 0 || search.length > 0
              ? "No valuations match"
              : "No valuations yet",
          description:
            activeFilterCount > 0 || search.length > 0
              ? "Clear the filters to see every valuation."
              : "Book the first valuation to get started.",
          action: (
            <Button onClick={() => setBookOpen(true)} size="sm">
              <CalendarPlusIcon />
              Book valuation
            </Button>
          ),
        }}
        getRowId={(row) => row.id}
        loading={list.isPending}
        onRowClick={(row) => onOpenValuation(row.id)}
      />

      {list.hasNextPage && (
        <div className="flex justify-center">
          <Button
            disabled={list.isFetchingNextPage}
            onClick={() => void list.fetchNextPage()}
            size="sm"
            variant="outline"
          >
            {list.isFetchingNextPage ? "Loading" : "Load more"}
          </Button>
        </div>
      )}

      <BookValuationDrawer
        onBooked={(valuation) => {
          setBookOpen(false)
          onOpenValuation(valuation.id)
        }}
        onOpenChange={setBookOpen}
        open={bookOpen}
      />
    </div>
  )
}
