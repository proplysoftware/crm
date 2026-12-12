import { useState } from "react"
import { useInfiniteQuery } from "@tanstack/react-query"
import { PlusIcon, RefreshCwIcon } from "lucide-react"
import type { Resource, Summary } from "@proply/contracts/lettings"
import { ActionFieldsDialog } from "@proply/ui/components/action-fields-dialog"
import { AppraisalOptionSelect } from "@proply/ui/components/appraisal-option-select"
import { Button } from "@proply/ui/components/button"
import { DataTable, type DataTableColumnDef } from "@proply/ui/components/data-table"
import { Input } from "@proply/ui/components/input"
import { ErrorAlert } from "@proply/ui/components/instruction-error-alert"
import { PageHeader } from "@proply/ui/components/page-header"
import { StatusPill } from "@proply/ui/components/status-dot"
import { rpc } from "../lib/rpc"
import { useLettingEditor } from "./lettings/editor"
import { choices } from "./lettings/form"
import {
  create,
  day,
  errorProps,
  human,
  labels,
  manager,
  negotiator,
  rent,
  statuses,
  titles,
  tone,
} from "./lettings/labels"
import { VALUATION_LIST } from "./valuations/config"
import { useDebouncedValue } from "./valuations/hooks"

const description = {
  offer: "Track proposals, landlord responses and agreed terms.",
  application: "Check the household, references and holding deposit before opening a tenancy.",
  tenancy: "Manage agreements, move-in funds, deposit protection and keys.",
}
function buildColumns(
  kind: Resource,
  branches: readonly { value: string; label: string }[],
  show: (row: Summary) => void,
): DataTableColumnDef<Summary>[] {
  return [
    {
      accessorKey: "reference",
      header: "Reference",
      cell: ({ row }) => (
        <Button onClick={() => show(row.original)} size="sm" variant="link">
          {row.original.reference}
        </Button>
      ),
    },
    { accessorKey: "address", header: "Property" },
    { accessorKey: "leadName", header: kind === "tenancy" ? "Lead tenant" : "Applicant" },
    {
      id: "status",
      header: "Status",
      cell: ({ row }) => (
        <StatusPill label={human(row.original.status)} tone={tone(row.original.status)} />
      ),
    },
    { id: "rent", header: "Rent", cell: ({ row }) => rent(row.original) },
    { id: "start", header: "Move-in", cell: ({ row }) => day(row.original.startDate) },
    {
      id: "branch",
      header: "Branch",
      cell: ({ row }) =>
        branches.find((b) => b.value === row.original.branchId)?.label ?? "Unavailable",
    },
  ]
}

export function TenanciesScreen({ kind }: { kind: Resource }) {
  const { show, open, dialog, role, workspace } = useLettingEditor()
  const [search, setSearch] = useState("")
  const [branchId, setBranchId] = useState<string | null>(null)
  const [status, setStatus] = useState<string | null>(null)
  const query = useDebouncedValue(search.trim(), VALUATION_LIST.searchDebounceMs)
  const filter = { kind, query, status, branchId }
  const list = useInfiniteQuery({
    queryKey: ["lettings", "list", filter],
    initialPageParam: 0,
    queryFn: ({ pageParam }) => rpc.agency((c) => c.LettingsList({ ...filter, offset: pageParam })),
    getNextPageParam: (last, _pages, offset) =>
      last.more ? offset + last.items.length : undefined,
  })
  const rows = list.data?.pages.flatMap((page) => page.items) ?? []
  const branches = (workspace?.branches ?? [])
    .filter((b) => workspace?.me.branchIds.includes(b.id))
    .map((b) => ({ value: b.id, label: b.name }))
  const columns = buildColumns(kind, branches, show)
  const canCreate = kind === "tenancy" ? manager(role) : negotiator(role)
  return (
    <div className="flex h-full min-w-0 flex-1 flex-col gap-5 p-4 sm:p-6">
      <PageHeader
        actions={
          <>
            <Button
              aria-label="Refresh"
              loading={list.isRefetching}
              onClick={() => void list.refetch()}
              size="icon-sm"
              variant="outline"
            >
              <RefreshCwIcon />
            </Button>
            {canCreate && (
              <Button onClick={() => open(create[kind])} size="sm">
                <PlusIcon />
                {labels[create[kind]]}
              </Button>
            )}
          </>
        }
        description={description[kind]}
        title={titles[kind]}
      />
      <div className="grid gap-2 sm:grid-cols-[minmax(12rem,1fr)_12rem_12rem]">
        <Input
          aria-label="Search by address, party or reference"
          maxLength={200}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Address, name or reference"
          type="search"
          value={search}
        />
        <AppraisalOptionSelect
          aria-label="Branch"
          clearLabel="All branches"
          onValueChange={setBranchId}
          options={branches}
          placeholder="All branches"
          value={branchId}
        />
        <AppraisalOptionSelect
          aria-label="Status"
          clearLabel="All statuses"
          onValueChange={setStatus}
          options={choices(statuses[kind])}
          placeholder="All statuses"
          value={status}
        />
      </div>
      {list.error ? (
        <ErrorAlert {...errorProps(list.error)} onRetry={() => void list.refetch()} />
      ) : (
        <DataTable
          columns={columns}
          data={rows}
          emptyState={{
            title: "No matching records",
            description:
              query || status || branchId
                ? "Change your search or filters."
                : "Saved records will appear here.",
          }}
          getRowId={(r) => r.id}
          loading={list.isPending}
          onRowClick={show}
        />
      )}
      {list.hasNextPage && (
        <Button
          className="self-center"
          loading={list.isFetchingNextPage}
          onClick={() => void list.fetchNextPage()}
          variant="outline"
        >
          Load more
        </Button>
      )}
      {dialog && <ActionFieldsDialog {...dialog} />}
    </div>
  )
}
