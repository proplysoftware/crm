"use client"

import {
  AlertTriangleIcon,
  EllipsisIcon,
  EyeIcon,
  KeyRoundIcon,
  LogInIcon,
  LogOutIcon,
  PlusIcon,
  UserRoundIcon,
} from "lucide-react"
import type React from "react"
import { useMemo, useState } from "react"

import { Badge } from "@proply/ui/components/badge"
import { Button } from "@proply/ui/components/button"
import {
  DataTable,
  type DataTableColumnDef,
  DataTableColumnHeader,
  type RowSelectionState,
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
import { StatusDot, StatusPill, type StatusTone } from "@proply/ui/components/status-dot"
import { Textarea } from "@proply/ui/components/textarea"
import { toastManager } from "@proply/ui/components/toast"
import { cn } from "@proply/ui/lib/utils"

const MINUTE_MS = 60_000
const HOUR_MS = 60 * MINUTE_MS

export const KEY_REGISTER_LIMITS = {
  defaultLoanMs: 4 * HOUR_MS,
  dateTimeInputLength: 16,
} as const

export type KeyStatus = "in" | "out" | "lost"
export type KeyHolderRole = "Negotiator" | "Contractor" | "Tenant" | "Landlord" | "Inventory clerk"

export interface KeyHolder {
  id: string
  name: string
  role: KeyHolderRole
}

export interface KeyLogEntry {
  id: string
  action: "added" | "out" | "in" | "lost"
  who: string
  detail?: string
  at: string
}

export interface KeySetRecord {
  id: string
  tag: string
  hook: string
  propertyAddress: string
  postcode: string
  branchName: string
  setLabel: string
  contents: string
  status: KeyStatus
  holder: KeyHolder | null
  checkedOutAt: string | null
  dueBackAt: string | null
  log: KeyLogEntry[]
}

export interface KeyCheckOut {
  holder: KeyHolder
  dueBackAt: string
  note: string
}

export interface KeyRegisterProps {
  keySets: KeySetRecord[]
  holders: KeyHolder[]
  currentUser: string
  branchName: string
  now?: Date
  onChange?: (keySets: KeySetRecord[]) => void
  className?: string
}

type KeyView = "all" | "in" | "out" | "overdue" | "lost"
type RoleFilter = "any" | KeyHolderRole

const HOLDER_ROLES: KeyHolderRole[] = [
  "Negotiator",
  "Contractor",
  "Tenant",
  "Landlord",
  "Inventory clerk",
]

const STATUS_META: Record<KeyStatus | "overdue", { label: string; tone: StatusTone }> = {
  in: { label: "In office", tone: "success" },
  out: { label: "Checked out", tone: "info" },
  overdue: { label: "Overdue", tone: "destructive" },
  lost: { label: "Lost", tone: "neutral" },
}

const LOG_LABELS: Record<KeyLogEntry["action"], string> = {
  added: "Added to register",
  out: "Checked out",
  in: "Checked in",
  lost: "Reported lost",
}

const dateTimeFormat = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
})

function formatDateTime(value: string | null): string {
  return value ? dateTimeFormat.format(new Date(value)) : "—"
}

function toDateTimeInput(date: Date): string {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * MINUTE_MS)
  return local.toISOString().slice(0, KEY_REGISTER_LIMITS.dateTimeInputLength)
}

function isOverdue(keySet: KeySetRecord, now: Date): boolean {
  return (
    keySet.status === "out" &&
    keySet.dueBackAt !== null &&
    new Date(keySet.dueBackAt).getTime() < now.getTime()
  )
}

function statusKey(keySet: KeySetRecord, now: Date): KeyStatus | "overdue" {
  return isOverdue(keySet, now) ? "overdue" : keySet.status
}

function matchesView(keySet: KeySetRecord, view: KeyView, now: Date): boolean {
  if (view === "all") return true
  if (view === "overdue") return isOverdue(keySet, now)
  return keySet.status === view
}

function logEntry(action: KeyLogEntry["action"], who: string, at: Date, detail?: string) {
  return { id: `log-${action}-${at.getTime()}-${who}`, action, who, detail, at: at.toISOString() }
}

function buildKeyColumns(params: {
  now: Date
  onView: (id: string) => void
  onCheckOut: (id: string) => void
  onCheckIn: (id: string) => void
  onMarkLost: (id: string) => void
}): DataTableColumnDef<KeySetRecord>[] {
  const { now, onView, onCheckOut, onCheckIn, onMarkLost } = params
  return [
    {
      accessorKey: "tag",
      header: ({ column }) => <DataTableColumnHeader column={column} title="Tag" />,
      cell: ({ row }) => (
        <div className="flex items-center gap-3">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
            <KeyRoundIcon className="size-4" />
          </span>
          <div className="flex flex-col">
            <span className="font-medium font-mono text-foreground text-xs">
              {row.original.tag}
            </span>
            <span className="text-muted-foreground text-xs">Hook {row.original.hook}</span>
          </div>
        </div>
      ),
    },
    {
      accessorKey: "propertyAddress",
      header: ({ column }) => <DataTableColumnHeader column={column} title="Property" />,
      cell: ({ row }) => (
        <div className="flex min-w-48 flex-col">
          <span className="truncate font-medium text-foreground">
            {row.original.propertyAddress}
          </span>
          <span className="truncate text-muted-foreground text-xs">
            <span className="font-mono text-[11px]">{row.original.postcode}</span> ·{" "}
            {row.original.branchName}
          </span>
        </div>
      ),
    },
    {
      accessorKey: "setLabel",
      header: ({ column }) => <DataTableColumnHeader column={column} title="Set" />,
      cell: ({ row }) => (
        <div className="flex min-w-36 flex-col">
          <span className="text-foreground text-xs font-medium">{row.original.setLabel}</span>
          <span className="truncate text-muted-foreground text-xs">{row.original.contents}</span>
        </div>
      ),
    },
    {
      id: "status",
      accessorFn: (keySet) => STATUS_META[statusKey(keySet, now)].label,
      header: ({ column }) => <DataTableColumnHeader column={column} title="Status" />,
      cell: ({ row }) => {
        const meta = STATUS_META[statusKey(row.original, now)]
        return <StatusPill label={meta.label} tone={meta.tone} />
      },
    },
    {
      id: "holder",
      accessorFn: (keySet) => keySet.holder?.name ?? "",
      header: ({ column }) => <DataTableColumnHeader column={column} title="With" />,
      cell: ({ row }) =>
        row.original.holder ? (
          <div className="flex flex-col">
            <span className="text-foreground text-xs font-medium">{row.original.holder.name}</span>
            <span className="text-muted-foreground text-xs">{row.original.holder.role}</span>
          </div>
        ) : (
          <span className="text-muted-foreground text-xs">—</span>
        ),
    },
    {
      accessorKey: "dueBackAt",
      header: ({ column }) => <DataTableColumnHeader column={column} title="Due back" />,
      cell: ({ row }) => (
        <span
          className={cn(
            "text-xs tabular-nums",
            isOverdue(row.original, now)
              ? "font-medium text-destructive-foreground"
              : "text-muted-foreground",
          )}
        >
          {formatDateTime(row.original.dueBackAt)}
        </span>
      ),
    },
    {
      id: "actions",
      header: "",
      cell: ({ row }) => {
        const keySet = row.original
        return (
          <div className="flex justify-end">
            <Menu>
              <MenuTrigger
                aria-label={`Actions for ${keySet.tag}`}
                onClick={(event) => event.stopPropagation()}
                render={<Button size="icon-sm" variant="ghost" />}
              >
                <EllipsisIcon />
              </MenuTrigger>
              <MenuPopup align="end" className="w-48">
                <MenuItem onClick={() => onView(keySet.id)}>
                  <EyeIcon />
                  View log
                </MenuItem>
                {keySet.status === "in" ? (
                  <MenuItem onClick={() => onCheckOut(keySet.id)}>
                    <LogOutIcon />
                    Check out
                  </MenuItem>
                ) : (
                  <MenuItem onClick={() => onCheckIn(keySet.id)}>
                    <LogInIcon />
                    Check in
                  </MenuItem>
                )}
                {keySet.status !== "lost" && (
                  <>
                    <MenuSeparator />
                    <MenuItem onClick={() => onMarkLost(keySet.id)} variant="destructive">
                      <AlertTriangleIcon />
                      Report lost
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

export function KeyRegister({
  keySets: initialKeySets,
  holders,
  currentUser,
  branchName,
  now: nowProp,
  onChange,
  className,
}: KeyRegisterProps): React.ReactElement {
  const [now] = useState(() => nowProp ?? new Date())
  const [keySets, setKeySets] = useState(initialKeySets)
  const [view, setView] = useState<KeyView>("all")
  const [search, setSearch] = useState("")
  const [roleFilter, setRoleFilter] = useState<RoleFilter>("any")
  const [rowSelection, setRowSelection] = useState<RowSelectionState>({})
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [checkOutIds, setCheckOutIds] = useState<string[]>([])
  const [addOpen, setAddOpen] = useState(false)

  const commit = (next: KeySetRecord[]) => {
    setKeySets(next)
    onChange?.(next)
  }

  const checkIn = (ids: string[]) => {
    const at = new Date()
    commit(
      keySets.map((keySet) =>
        ids.includes(keySet.id) && keySet.status !== "in"
          ? {
              ...keySet,
              status: "in",
              holder: null,
              checkedOutAt: null,
              dueBackAt: null,
              log: [
                logEntry(
                  "in",
                  currentUser,
                  at,
                  keySet.holder ? `From ${keySet.holder.name}` : undefined,
                ),
                ...keySet.log,
              ],
            }
          : keySet,
      ),
    )
    toastManager.add({
      title: ids.length === 1 ? "Key set checked in" : `${ids.length} key sets checked in`,
      type: "success",
    })
  }

  const checkOut = (ids: string[], loan: KeyCheckOut) => {
    const at = new Date()
    const detail = [`To ${loan.holder.name} (${loan.holder.role})`, loan.note]
      .filter(Boolean)
      .join(" · ")
    commit(
      keySets.map((keySet) =>
        ids.includes(keySet.id)
          ? {
              ...keySet,
              status: "out",
              holder: loan.holder,
              checkedOutAt: at.toISOString(),
              dueBackAt: loan.dueBackAt,
              log: [logEntry("out", currentUser, at, detail), ...keySet.log],
            }
          : keySet,
      ),
    )
    toastManager.add({
      title: ids.length === 1 ? "Key set checked out" : `${ids.length} key sets checked out`,
      description: `${loan.holder.name} · due back ${formatDateTime(loan.dueBackAt)}`,
      type: "success",
    })
  }

  const markLost = (id: string) => {
    const at = new Date()
    commit(
      keySets.map((keySet) =>
        keySet.id === id
          ? {
              ...keySet,
              status: "lost",
              log: [
                logEntry(
                  "lost",
                  currentUser,
                  at,
                  keySet.holder ? `Last with ${keySet.holder.name}` : undefined,
                ),
                ...keySet.log,
              ],
            }
          : keySet,
      ),
    )
    toastManager.add({ title: "Key set reported lost", type: "warning" })
  }

  const addKeySet = (record: KeySetRecord) => {
    commit([record, ...keySets])
    toastManager.add({
      title: `${record.tag} added`,
      description: record.propertyAddress,
      type: "success",
    })
  }

  const counts = useMemo(() => {
    const total = { all: keySets.length, in: 0, out: 0, overdue: 0, lost: 0 }
    for (const keySet of keySets) {
      total[keySet.status] += 1
      if (isOverdue(keySet, now)) total.overdue += 1
    }
    return total
  }, [keySets, now])

  const tabs: FilterTabOption[] = [
    { id: "all", label: "All", count: counts.all },
    { id: "in", label: "In office", count: counts.in },
    { id: "out", label: "Checked out", count: counts.out },
    { id: "overdue", label: "Overdue", count: counts.overdue },
    { id: "lost", label: "Lost", count: counts.lost },
  ]

  const rows = useMemo(() => {
    const query = search.trim().toLowerCase()
    return keySets.filter((keySet) => {
      if (!matchesView(keySet, view, now)) return false
      if (roleFilter !== "any" && keySet.holder?.role !== roleFilter) return false
      if (!query) return true
      return [keySet.tag, keySet.hook, keySet.propertyAddress, keySet.postcode, keySet.holder?.name]
        .filter(Boolean)
        .some((value) => value?.toLowerCase().includes(query))
    })
  }, [keySets, view, roleFilter, search, now])

  const selectedIds = Object.keys(rowSelection).filter((id) => rowSelection[id])
  const selected = keySets.find((keySet) => keySet.id === selectedId) ?? null

  const columns = buildKeyColumns({
    now,
    onView: setSelectedId,
    onCheckOut: (id) => setCheckOutIds([id]),
    onCheckIn: (id) => checkIn([id]),
    onMarkLost: markLost,
  })

  const resetFilters = () => {
    setView("all")
    setSearch("")
    setRoleFilter("any")
  }

  const selectedInOffice = selectedIds.filter(
    (id) => keySets.find((keySet) => keySet.id === id)?.status === "in",
  )
  const selectedAway = selectedIds.filter((id) => !selectedInOffice.includes(id))

  return (
    <div
      className={cn("flex h-full flex-col gap-5 px-4 pt-5 pb-4 sm:px-6 sm:pt-6 sm:pb-6", className)}
    >
      <PageHeader
        actions={
          <Button onClick={() => setAddOpen(true)} size="sm">
            <PlusIcon />
            Add key set
          </Button>
        }
        badge={
          <Badge size="sm" variant="secondary">
            {keySets.length}
          </Badge>
        }
        description={`${counts.in} in the office, ${counts.out} out${counts.overdue ? `, ${counts.overdue} overdue` : ""}.`}
        title="Keys"
      />

      <FilterBar
        activeFilterCount={roleFilter === "any" ? 0 : 1}
        activeTab={view}
        filters={
          <Menu>
            <MenuTrigger
              render={<Button size="sm" variant={roleFilter === "any" ? "outline" : "secondary"} />}
            >
              <UserRoundIcon />
              {roleFilter === "any" ? "Held by" : roleFilter}
            </MenuTrigger>
            <MenuPopup align="start" className="w-44">
              <MenuGroup>
                <MenuGroupLabel>Held by</MenuGroupLabel>
                <MenuRadioGroup
                  onValueChange={(value) => setRoleFilter(value as RoleFilter)}
                  value={roleFilter}
                >
                  <MenuRadioItem value="any">Anyone</MenuRadioItem>
                  {HOLDER_ROLES.map((role) => (
                    <MenuRadioItem key={role} value={role}>
                      {role}
                    </MenuRadioItem>
                  ))}
                </MenuRadioGroup>
              </MenuGroup>
            </MenuPopup>
          </Menu>
        }
        onClearFilters={() => setRoleFilter("any")}
        onSearchChange={setSearch}
        onTabChange={(id) => setView(id as KeyView)}
        search={search}
        searchPlaceholder="Search tag, hook, address or holder"
        tabs={tabs}
      />

      <DataTable
        activeRowId={selectedId}
        columns={columns}
        data={rows}
        emptyState={{
          icon: <KeyRoundIcon />,
          title: "No key sets match these filters",
          description: "Clear a filter or add a key set to the register.",
          action: (
            <Button onClick={resetFilters} size="sm" variant="outline">
              Clear filters
            </Button>
          ),
        }}
        enableSelection
        fill
        getRowId={(keySet) => keySet.id}
        onRowClick={(keySet) => setSelectedId(keySet.id)}
        onRowSelectionChange={setRowSelection}
        rowSelection={rowSelection}
      />

      <FloatingActionBar onClear={() => setRowSelection({})} selectedCount={selectedIds.length}>
        {selectedInOffice.length > 0 && (
          <FloatingActionBarButton onClick={() => setCheckOutIds(selectedInOffice)}>
            <LogOutIcon />
            Check out {selectedInOffice.length}
          </FloatingActionBarButton>
        )}
        {selectedAway.length > 0 && (
          <FloatingActionBarButton
            onClick={() => {
              checkIn(selectedAway)
              setRowSelection({})
            }}
          >
            <LogInIcon />
            Check in {selectedAway.length}
          </FloatingActionBarButton>
        )}
      </FloatingActionBar>

      <RecordDrawer
        actions={
          selected ? (
            <>
              {selected.status === "in" ? (
                <Button onClick={() => setCheckOutIds([selected.id])} size="sm">
                  <LogOutIcon />
                  Check out
                </Button>
              ) : (
                <Button onClick={() => checkIn([selected.id])} size="sm">
                  <LogInIcon />
                  Check in
                </Button>
              )}
              {selected.status !== "lost" && (
                <Button onClick={() => markLost(selected.id)} size="sm" variant="outline">
                  <AlertTriangleIcon />
                  Report lost
                </Button>
              )}
            </>
          ) : undefined
        }
        badges={
          selected ? (
            <StatusPill
              label={STATUS_META[statusKey(selected, now)].label}
              tone={STATUS_META[statusKey(selected, now)].tone}
            />
          ) : undefined
        }
        leading={
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted text-muted-foreground">
            <KeyRoundIcon className="size-5" />
          </span>
        }
        onOpenChange={(open) => {
          if (!open) setSelectedId(null)
        }}
        open={selected !== null}
        subtitle={
          selected ? `${selected.tag} · Hook ${selected.hook} · ${selected.branchName}` : undefined
        }
        title={selected?.propertyAddress ?? ""}
      >
        {selected && (
          <>
            <RecordSection title="Key set">
              <RecordMetaGrid
                items={[
                  { label: "Set", value: selected.setLabel },
                  { label: "Contents", value: selected.contents },
                  {
                    label: "With",
                    value: selected.holder
                      ? `${selected.holder.name} (${selected.holder.role})`
                      : "In office",
                  },
                  {
                    label: "Status",
                    value: (
                      <StatusDot
                        label={STATUS_META[statusKey(selected, now)].label}
                        tone={STATUS_META[statusKey(selected, now)].tone}
                      />
                    ),
                  },
                  { label: "Checked out", value: formatDateTime(selected.checkedOutAt) },
                  { label: "Due back", value: formatDateTime(selected.dueBackAt) },
                ]}
              />
            </RecordSection>
            <RecordSection title="Log">
              <RecordTimeline
                entries={selected.log.map((entry) => ({
                  id: entry.id,
                  text: `${LOG_LABELS[entry.action]} by ${entry.who}`,
                  detail: entry.detail,
                  when: formatDateTime(entry.at),
                }))}
              />
            </RecordSection>
          </>
        )}
      </RecordDrawer>

      <CheckOutDialog
        holders={holders}
        keySets={keySets.filter((keySet) => checkOutIds.includes(keySet.id))}
        now={now}
        onConfirm={(loan) => {
          checkOut(checkOutIds, loan)
          setCheckOutIds([])
          setRowSelection({})
        }}
        onOpenChange={(open) => {
          if (!open) setCheckOutIds([])
        }}
        open={checkOutIds.length > 0}
      />

      <AddKeySetDialog
        branchName={branchName}
        currentUser={currentUser}
        onConfirm={(record) => {
          addKeySet(record)
          setAddOpen(false)
        }}
        onOpenChange={setAddOpen}
        open={addOpen}
      />
    </div>
  )
}

function CheckOutDialog({
  open,
  onOpenChange,
  keySets,
  holders,
  now,
  onConfirm,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  keySets: KeySetRecord[]
  holders: KeyHolder[]
  now: Date
  onConfirm: (loan: KeyCheckOut) => void
}): React.ReactElement {
  const [holderId, setHolderId] = useState(holders[0]?.id ?? "")
  const [dueBack, setDueBack] = useState(() =>
    toDateTimeInput(new Date(now.getTime() + KEY_REGISTER_LIMITS.defaultLoanMs)),
  )
  const [note, setNote] = useState("")
  const holder = holders.find((entry) => entry.id === holderId)
  const first = keySets[0]

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!holder || !dueBack) return
    onConfirm({ holder, dueBackAt: new Date(dueBack).toISOString(), note: note.trim() })
    setNote("")
  }

  return (
    <Dialog onOpenChange={onOpenChange} open={open}>
      <DialogPopup>
        <DialogHeader>
          <DialogTitle>Check out keys</DialogTitle>
          <DialogDescription>
            {keySets.length === 1 && first
              ? `${first.tag} · ${first.propertyAddress}`
              : `${keySets.length} key sets`}
          </DialogDescription>
        </DialogHeader>
        <form className="contents" onSubmit={handleSubmit}>
          <DialogPanel className="flex flex-col gap-4">
            <Field>
              <FieldLabel>Given to</FieldLabel>
              <Select
                items={holders.map((entry) => ({
                  value: entry.id,
                  label: `${entry.name} · ${entry.role}`,
                }))}
                onValueChange={(value) => {
                  if (value) setHolderId(value)
                }}
                value={holderId}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectPopup>
                  {holders.map((entry) => (
                    <SelectItem key={entry.id} value={entry.id}>
                      {entry.name} · {entry.role}
                    </SelectItem>
                  ))}
                </SelectPopup>
              </Select>
            </Field>
            <Field>
              <FieldLabel>Due back</FieldLabel>
              <Input
                onChange={(event) => setDueBack(event.target.value)}
                required
                type="datetime-local"
                value={dueBack}
              />
            </Field>
            <Field>
              <FieldLabel>Reason</FieldLabel>
              <Textarea
                onChange={(event) => setNote(event.target.value)}
                placeholder="Viewing, inventory, repair…"
                value={note}
              />
            </Field>
          </DialogPanel>
          <DialogFooter>
            <DialogClose render={<Button type="button" variant="ghost" />}>Cancel</DialogClose>
            <Button disabled={!holder} type="submit">
              <LogOutIcon />
              Check out
            </Button>
          </DialogFooter>
        </form>
      </DialogPopup>
    </Dialog>
  )
}

function AddKeySetDialog({
  open,
  onOpenChange,
  branchName,
  currentUser,
  onConfirm,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  branchName: string
  currentUser: string
  onConfirm: (record: KeySetRecord) => void
}): React.ReactElement {
  const [address, setAddress] = useState("")
  const [postcode, setPostcode] = useState("")
  const [tag, setTag] = useState("")
  const [hook, setHook] = useState("")
  const [setLabel, setSetLabel] = useState("Office set")
  const [contents, setContents] = useState("")

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const at = new Date()
    onConfirm({
      id: `key-${at.getTime()}`,
      tag: tag.trim(),
      hook: hook.trim(),
      propertyAddress: address.trim(),
      postcode: postcode.trim().toUpperCase(),
      branchName,
      setLabel: setLabel.trim(),
      contents: contents.trim(),
      status: "in",
      holder: null,
      checkedOutAt: null,
      dueBackAt: null,
      log: [logEntry("added", currentUser, at)],
    })
    setAddress("")
    setPostcode("")
    setTag("")
    setHook("")
    setContents("")
  }

  return (
    <Dialog onOpenChange={onOpenChange} open={open}>
      <DialogPopup>
        <DialogHeader>
          <DialogTitle>Add key set</DialogTitle>
          <DialogDescription>Register a set of keys and the hook it lives on.</DialogDescription>
        </DialogHeader>
        <form className="contents" onSubmit={handleSubmit}>
          <DialogPanel className="flex flex-col gap-4">
            <Field>
              <FieldLabel>Property address</FieldLabel>
              <Input
                onChange={(event) => setAddress(event.target.value)}
                required
                value={address}
              />
            </Field>
            <div className="grid grid-cols-3 gap-3">
              <Field>
                <FieldLabel>Postcode</FieldLabel>
                <Input
                  onChange={(event) => setPostcode(event.target.value)}
                  required
                  value={postcode}
                />
              </Field>
              <Field>
                <FieldLabel>Tag</FieldLabel>
                <Input
                  onChange={(event) => setTag(event.target.value)}
                  placeholder="K-101"
                  required
                  value={tag}
                />
              </Field>
              <Field>
                <FieldLabel>Hook</FieldLabel>
                <Input
                  onChange={(event) => setHook(event.target.value)}
                  placeholder="A1"
                  required
                  value={hook}
                />
              </Field>
            </div>
            <Field>
              <FieldLabel>Set</FieldLabel>
              <Input
                onChange={(event) => setSetLabel(event.target.value)}
                required
                value={setLabel}
              />
            </Field>
            <Field>
              <FieldLabel>Contents</FieldLabel>
              <Input
                onChange={(event) => setContents(event.target.value)}
                placeholder="2 × Yale, 1 × mortice, fob"
                value={contents}
              />
            </Field>
          </DialogPanel>
          <DialogFooter>
            <DialogClose render={<Button type="button" variant="ghost" />}>Cancel</DialogClose>
            <Button type="submit">
              <PlusIcon />
              Add key set
            </Button>
          </DialogFooter>
        </form>
      </DialogPopup>
    </Dialog>
  )
}
