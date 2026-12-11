import type { Instruction, InstructionStatus } from "@proply/contracts/appraisal"
import { useQuery } from "@tanstack/react-query"
import { FileSignatureIcon } from "lucide-react"
import { useState } from "react"

import { Badge } from "@proply/ui/components/badge"
import { DataTable, type DataTableColumnDef } from "@proply/ui/components/data-table"
import { FilterBar } from "@proply/ui/components/filter-bar"
import { ErrorAlert } from "@proply/ui/components/instruction-error-alert"
import { PageHeader } from "@proply/ui/components/page-header"
import { StatusPill } from "@proply/ui/components/status-dot"

import { instructionListQuery } from "./queries"
import { describeError } from "./shared/errors"
import { formatDate, formatDateTime, sortedBy } from "./shared/format"
import { INSTRUCTION_KIND_LABELS, INSTRUCTION_STATUS_META } from "./shared/labels"
import { useStaffAccess } from "./shared/queries"

type StatusFilter = "all" | "contract" | "checks" | "pre_marketing" | "active" | "closed"

const FILTERS: ReadonlyArray<{ id: StatusFilter; label: string; statuses: InstructionStatus[] }> = [
  { id: "all", label: "All", statuses: [] },
  { id: "contract", label: "Contract", statuses: ["draft", "contract_sent"] },
  { id: "checks", label: "Owner checks", statuses: ["owner_checks"] },
  { id: "pre_marketing", label: "Pre-marketing", statuses: ["pre_marketing"] },
  { id: "active", label: "Active", statuses: ["active"] },
  { id: "closed", label: "Closed", statuses: ["withdrawn", "revoked", "completed"] },
]

function matchesFilter(instruction: Instruction, filter: StatusFilter): boolean {
  const entry = FILTERS.find((item) => item.id === filter)
  if (!entry || entry.statuses.length === 0) return true
  return entry.statuses.includes(instruction.status)
}

function isStatusFilter(value: string): value is StatusFilter {
  return FILTERS.some((item) => item.id === value)
}

function buildColumns(branchName: (branchId: string) => string): DataTableColumnDef<Instruction>[] {
  return [
    {
      id: "reference",
      header: "Reference",
      accessorFn: (row) => row.reference,
      cell: ({ row }) => (
        <div className="flex items-center gap-2">
          <span className="font-medium font-mono text-xs">{row.original.reference}</span>
          <Badge size="sm" variant="secondary">
            {INSTRUCTION_KIND_LABELS[row.original.kind]}
          </Badge>
        </div>
      ),
    },
    {
      id: "status",
      header: "Status",
      accessorFn: (row) => row.status,
      cell: ({ row }) => {
        const meta = INSTRUCTION_STATUS_META[row.original.status]
        return (
          <div className="flex flex-wrap items-center gap-1.5">
            <StatusPill label={meta.label} tone={meta.tone} />
            {row.original.complianceHoldActive && (
              <Badge size="sm" variant="warning">
                Compliance hold
              </Badge>
            )}
          </div>
        )
      },
    },
    {
      id: "branch",
      header: "Branch",
      cell: ({ row }) => branchName(row.original.branchId),
    },
    {
      id: "signed",
      header: "Signed",
      accessorFn: (row) => row.signedAt ?? "",
      cell: ({ row }) => (
        <span className="tabular-nums">{formatDateTime(row.original.signedAt, "Not signed")}</span>
      ),
    },
    {
      id: "coolingOff",
      header: "Cooling-off ends",
      cell: ({ row }) => (
        <span className="tabular-nums">
          {formatDate(row.original.coolingOffEndsAt, "Not applicable")}
        </span>
      ),
    },
    {
      id: "created",
      header: "Created",
      accessorFn: (row) => row.createdAt,
      cell: ({ row }) => <span className="tabular-nums">{formatDate(row.original.createdAt)}</span>,
    },
  ]
}

export interface InstructionsListScreenProps {
  onOpenInstruction: (instructionId: string) => void
}

export function InstructionsListScreen({ onOpenInstruction }: InstructionsListScreenProps) {
  const { workspace } = useStaffAccess()
  const [filter, setFilter] = useState<StatusFilter>("all")
  const [search, setSearch] = useState("")
  const list = useQuery(instructionListQuery)

  const branchName = (branchId: string) =>
    workspace?.branches.find((branch) => branch.id === branchId)?.name ?? "Branch"

  const all = list.data ?? []
  const term = search.trim().toLowerCase()
  const rows = sortedBy(
    all
      .filter((instruction) => matchesFilter(instruction, filter))
      .filter((instruction) => !term || instruction.reference.toLowerCase().includes(term)),
    (left, right) => right.createdAt.localeCompare(left.createdAt),
  )

  const columns = buildColumns(branchName)

  const loadError = list.isError ? describeError(list.error) : null

  return (
    <div className="flex flex-col gap-5 p-6">
      <PageHeader
        description="Sales and lettings instructions from signing through owner checks to launch."
        title="Instructions"
      />
      <FilterBar
        activeTab={filter}
        onSearchChange={setSearch}
        onTabChange={(id) => {
          if (isStatusFilter(id)) setFilter(id)
        }}
        search={search}
        searchPlaceholder="Search by reference"
        tabs={FILTERS.map((item) => ({
          id: item.id,
          label: item.label,
          count: list.data ? all.filter((row) => matchesFilter(row, item.id)).length : undefined,
        }))}
      />
      {loadError ? (
        <ErrorAlert
          message={loadError.message}
          onRetry={() => void list.refetch()}
          title={loadError.title}
        />
      ) : (
        <DataTable
          columns={columns}
          data={rows}
          emptyState={{
            icon: <FileSignatureIcon />,
            title: "No instructions",
            description: "Instructions appear here when a valuation leg is converted.",
          }}
          getRowId={(row) => row.id}
          loading={list.isPending}
          onRowClick={(row) => onOpenInstruction(row.id)}
        />
      )}
    </div>
  )
}
