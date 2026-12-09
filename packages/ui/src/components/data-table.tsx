"use client"

import {
  flexRender,
  type OnChangeFn,
  type RowData,
  type RowSelectionState,
  type SortingState,
} from "@tanstack/react-table"
import {
  getCoreRowModel,
  getSortedRowModel,
  type LegacyColumn,
  type LegacyColumnDef,
  useLegacyTable,
} from "@tanstack/react-table/legacy"
import { ArrowDownIcon, ArrowUpIcon } from "lucide-react"
import type React from "react"
import { useState } from "react"
import { Checkbox } from "@proply/ui/components/checkbox"
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@proply/ui/components/empty"
import { Skeleton } from "@proply/ui/components/skeleton"
import { Spinner } from "@proply/ui/components/spinner"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@proply/ui/components/table"
import { cn } from "@proply/ui/lib/utils"

export type DataTableColumnDef<TData extends RowData> = LegacyColumnDef<TData, unknown>
export type DataTableColumn<TData extends RowData> = LegacyColumn<TData, unknown>
export type { OnChangeFn, RowSelectionState, SortingState }

const DEFAULT_BATCH_SIZE = 25
const SKELETON_ROWS = 6
const INFINITE_SCROLL_ROOT_MARGIN = "240px"

export interface DataTableEmptyState {
  icon?: React.ReactNode
  title: string
  description?: string
  action?: React.ReactNode
}

export interface DataTableProps<TData extends RowData> {
  data: TData[]
  columns: DataTableColumnDef<TData>[]
  getRowId?: (row: TData) => string
  rowSelection?: RowSelectionState
  onRowSelectionChange?: OnChangeFn<RowSelectionState>
  sorting?: SortingState
  onSortingChange?: OnChangeFn<SortingState>
  onRowClick?: (row: TData) => void
  activeRowId?: string | null
  enableSelection?: boolean
  loading?: boolean
  batchSize?: number
  emptyState?: DataTableEmptyState
  fill?: boolean
  className?: string
}

export function DataTableColumnHeader<TData extends RowData>({
  column,
  title,
  className,
}: {
  column: DataTableColumn<TData>
  title: string
  className?: string
}): React.ReactElement {
  const sorted = column.getIsSorted()
  return (
    <button
      aria-label={`Sort by ${title}`}
      className={cn(
        "-mx-1 inline-flex cursor-pointer items-center gap-1 rounded px-1 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
        className,
      )}
      onClick={() => column.toggleSorting(sorted === "asc")}
      type="button"
    >
      <span>{title}</span>
      <span
        className={cn(
          "flex size-3.5 items-center justify-center transition-opacity",
          sorted ? "opacity-100" : "opacity-0",
        )}
      >
        {sorted === "desc" ? (
          <ArrowDownIcon className="size-3" />
        ) : (
          <ArrowUpIcon className="size-3" />
        )}
      </span>
    </button>
  )
}

function createSelectionColumn<TData extends RowData>(): DataTableColumnDef<TData> {
  return {
    id: "__select__",
    header: ({ table }) => (
      <Checkbox
        aria-label="Select all rows"
        checked={table.getIsAllPageRowsSelected()}
        indeterminate={table.getIsSomePageRowsSelected() && !table.getIsAllPageRowsSelected()}
        onCheckedChange={(checked) => table.toggleAllPageRowsSelected(Boolean(checked))}
      />
    ),
    cell: ({ row }) => (
      <Checkbox
        aria-label="Select row"
        checked={row.getIsSelected()}
        onCheckedChange={(checked) => row.toggleSelected(Boolean(checked))}
        onClick={(event) => event.stopPropagation()}
      />
    ),
    enableSorting: false,
    size: 36,
  }
}

export function DataTable<TData extends RowData>({
  data,
  columns,
  getRowId,
  rowSelection: controlledSelection,
  onRowSelectionChange,
  sorting: controlledSorting,
  onSortingChange,
  onRowClick,
  activeRowId,
  enableSelection = false,
  loading = false,
  batchSize = DEFAULT_BATCH_SIZE,
  emptyState,
  fill = false,
  className,
}: DataTableProps<TData>): React.ReactElement {
  const [internalSorting, setInternalSorting] = useState<SortingState>([])
  const [internalSelection, setInternalSelection] = useState<RowSelectionState>({})

  const sorting = controlledSorting ?? internalSorting
  const setSorting = onSortingChange ?? setInternalSorting
  const rowSelection = controlledSelection ?? internalSelection
  const setRowSelection = onRowSelectionChange ?? setInternalSelection

  const allColumns = enableSelection ? [createSelectionColumn<TData>(), ...columns] : columns

  const table = useLegacyTable({
    data,
    columns: allColumns,
    getRowId,
    state: {
      sorting,
      rowSelection,
    },
    enableRowSelection: enableSelection,
    onSortingChange: setSorting,
    onRowSelectionChange: setRowSelection,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
  })

  const [visibleCount, setVisibleCount] = useState(batchSize)
  const [batchKey, setBatchKey] = useState({ sorting, length: data.length })
  if (batchKey.sorting !== sorting || batchKey.length !== data.length) {
    setBatchKey({ sorting, length: data.length })
    setVisibleCount(batchSize)
  }

  const allRows = table.getRowModel().rows
  const totalCount = allRows.length
  const visibleRows = allRows.slice(0, visibleCount)
  const hasMore = visibleRows.length < totalCount
  const observeSentinel = (sentinel: HTMLTableRowElement | null) => {
    if (!sentinel) return undefined
    const root = fill ? sentinel.closest<HTMLElement>("[data-slot=table-container]") : null
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisibleCount((current) => current + batchSize)
        }
      },
      { root, rootMargin: INFINITE_SCROLL_ROOT_MARGIN },
    )
    observer.observe(sentinel)
    return () => observer.disconnect()
  }

  const cardClasses = cn(
    "overflow-hidden rounded-xl border bg-card",
    fill && "flex min-h-80 flex-1 flex-col",
  )

  if (loading) {
    return (
      <div className={cn(cardClasses, className)}>
        <div className="divide-y">
          {Array.from({ length: SKELETON_ROWS }, (_, index) => (
            <div className="flex items-center gap-4 px-4 py-3.5" key={index}>
              <Skeleton className="size-4 rounded-xs" />
              <Skeleton className="h-4 w-48" />
              <Skeleton className="ms-auto h-4 w-24" />
              <Skeleton className="h-5 w-20 rounded-full" />
            </div>
          ))}
        </div>
      </div>
    )
  }

  if (totalCount === 0 && emptyState) {
    return (
      <div className={cn(cardClasses, fill && "justify-center", className)}>
        <Empty className="py-14">
          {emptyState.icon && <EmptyMedia variant="icon">{emptyState.icon}</EmptyMedia>}
          <EmptyHeader>
            <EmptyTitle className="text-base">{emptyState.title}</EmptyTitle>
            {emptyState.description && (
              <EmptyDescription>{emptyState.description}</EmptyDescription>
            )}
          </EmptyHeader>
          {emptyState.action && <EmptyContent>{emptyState.action}</EmptyContent>}
        </Empty>
      </div>
    )
  }

  return (
    <div
      className={cn(
        cardClasses,
        fill &&
          "[&>[data-slot=table-container]]:min-h-0 [&>[data-slot=table-container]]:flex-1 [&>[data-slot=table-container]]:overflow-auto",
        className,
      )}
    >
      <Table>
        <TableHeader
          className={cn(
            fill && "sticky top-0 z-10 bg-card [&_th]:shadow-[inset_0_-1px_var(--color-border)]",
          )}
        >
          {table.getHeaderGroups().map((headerGroup) => (
            <TableRow className="hover:bg-transparent" key={headerGroup.id}>
              {headerGroup.headers.map((header) => (
                <TableHead key={header.id}>
                  {header.isPlaceholder
                    ? null
                    : flexRender(header.column.columnDef.header, header.getContext())}
                </TableHead>
              ))}
            </TableRow>
          ))}
        </TableHeader>
        <TableBody>
          {visibleRows.map((row) => {
            const isSelected = row.getIsSelected()
            const isActive =
              activeRowId !== undefined && activeRowId !== null && row.id === activeRowId
            return (
              <TableRow
                className={cn(onRowClick && "cursor-pointer", isActive && "bg-accent/50")}
                data-state={isSelected ? "selected" : undefined}
                key={row.id}
                onClick={onRowClick ? () => onRowClick(row.original) : undefined}
              >
                {row.getVisibleCells().map((cell) => (
                  <TableCell key={cell.id}>
                    {flexRender(cell.column.columnDef.cell, cell.getContext())}
                  </TableCell>
                ))}
              </TableRow>
            )
          })}
          {hasMore && (
            <TableRow className="hover:bg-transparent" key={visibleCount} ref={observeSentinel}>
              <TableCell colSpan={allColumns.length}>
                <span className="flex items-center justify-center gap-2 py-1 text-muted-foreground text-xs">
                  <Spinner className="size-3.5" />
                  Loading more
                </span>
              </TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>

      <div className="mt-auto flex shrink-0 items-center justify-between gap-3 border-t px-4 py-2.5 text-muted-foreground text-xs">
        <span className="tabular-nums">
          Showing {visibleRows.length} of {totalCount}
        </span>
        {!hasMore && totalCount > batchSize && <span>End of list</span>}
      </div>
    </div>
  )
}
