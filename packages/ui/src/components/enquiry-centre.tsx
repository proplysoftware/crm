"use client"

import {
  ArrowLeftIcon,
  BadgeCheckIcon,
  ChevronDownIcon,
  CircleAlertIcon,
  ClipboardListIcon,
  HomeIcon,
  InboxIcon,
  KeyRoundIcon,
  type LucideIcon,
  MailIcon,
  MessageSquareTextIcon,
  PhoneIcon,
  SaveIcon,
  SearchIcon,
  SlidersHorizontalIcon,
  Trash2Icon,
  UserPlusIcon,
  XIcon,
} from "lucide-react"
import { AnimatePresence, motion } from "motion/react"
import { Fragment, type ReactElement, type ReactNode, useMemo, useState } from "react"
import { Avatar, AvatarFallback } from "@proply/ui/components/avatar"
import { Badge } from "@proply/ui/components/badge"
import { Button } from "@proply/ui/components/button"
import {
  Card,
  CardFrame,
  CardFrameAction,
  CardFrameDescription,
  CardFrameHeader,
  CardFrameTitle,
  CardPanel,
} from "@proply/ui/components/card"
import { Checkbox } from "@proply/ui/components/checkbox"
import {
  Combobox,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
  ComboboxPopup,
} from "@proply/ui/components/combobox"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@proply/ui/components/empty"
import { Field, FieldLabel } from "@proply/ui/components/field"
import { Group, GroupSeparator, GroupText } from "@proply/ui/components/group"
import {
  Menu,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuPopup,
  MenuTrigger,
} from "@proply/ui/components/menu"
import { Popover, PopoverPopup, PopoverTitle, PopoverTrigger } from "@proply/ui/components/popover"
import { ScrollArea } from "@proply/ui/components/scroll-area"
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "@proply/ui/components/select"
import {
  Stepper,
  StepperIndicator,
  StepperItem,
  StepperSeparator,
  StepperTitle,
  StepperTrigger,
} from "@proply/ui/components/stepper"
import { Table, TableBody, TableCell, TableRow } from "@proply/ui/components/table"
import { Tabs, TabsList, TabsPanel, TabsTab } from "@proply/ui/components/tabs"
import { toastManager } from "@proply/ui/components/toast"
import { ToggleGroup, ToggleGroupItem } from "@proply/ui/components/toggle-group"
import {
  Toolbar,
  ToolbarButton,
  ToolbarGroup,
  ToolbarSeparator,
} from "@proply/ui/components/toolbar"
import {
  Tooltip,
  TooltipPopup,
  TooltipProvider,
  TooltipTrigger,
} from "@proply/ui/components/tooltip"
import { cn } from "@proply/ui/lib/utils"

export type EnquiryKind = "sales-viewing" | "lettings-viewing" | "valuation" | "enquiry"
export type EnquiryStatus = "new" | "attention" | "in-progress" | "closed"
export type EnquiryResponse = "on-time" | "at-risk" | "late"

export interface EnquiryBranch {
  id: string
  label: string
}

export interface EnquiryPersonStats {
  ownedProperties: number
  viewings: number
  enquiries: number
  offers: number
}

export interface EnquiryPerson {
  id: string
  name: string
  initials: string
  phone: string
  email: string
  verified: boolean
  flagged?: boolean
  stats: EnquiryPersonStats
  about: { label: string; value: string }[]
}

export interface EnquiryAssignee {
  id: string
  name: string
  initials: string
}

export interface EnquiryProperty {
  id: string
  address: string
  fullAddress: string
  description: string
  priceLabel: string
}

export interface EnquiryStep {
  label: string
  done: boolean
}

export interface EnquiryRecord {
  id: string
  personId: string
  status: EnquiryStatus
  kinds: EnquiryKind[]
  title: string
  receivedLabel: string
  receivedAt: string
  receivedDaysAgo: number
  age: string
  response: EnquiryResponse
  branchId: string
  property: EnquiryProperty | null
  assigneeId: string | null
  source: string
  message: string
  steps: EnquiryStep[]
  opportunities: string[]
  requestTypes: string[]
}

export interface EnquiryCentreProps {
  enquiries: EnquiryRecord[]
  people: EnquiryPerson[]
  assignees: EnquiryAssignee[]
  sources: string[]
  branches: EnquiryBranch[]
  onBookValuation?: (enquiry: EnquiryRecord, person: EnquiryPerson | undefined) => void
  className?: string
}

const ENQUIRY_LAYOUT = {
  headerHeight: 103,
} as const

const ENQUIRY_MOTION = {
  ease: [0.23, 1, 0.32, 1],
  enterSeconds: 0.18,
  shift: 6,
} as const

const DATE_RANGES = [
  { id: "today", label: "Today", maxDays: 0 },
  { id: "week", label: "Last 7 days", maxDays: 7 },
  { id: "month", label: "Last 30 days", maxDays: 30 },
] as const

type DateRangeId = (typeof DATE_RANGES)[number]["id"]

const SAVED_VIEWS = [
  { id: "all", label: "All enquiries" },
  { id: "unassigned", label: "Unassigned" },
  { id: "attention", label: "Needs attention" },
  { id: "valuations", label: "Valuation requests" },
] as const

type SavedViewId = (typeof SAVED_VIEWS)[number]["id"]

const ALL = "all"

const STATUS_FILTERS = [
  { id: ALL, label: "All" },
  { id: "new", label: "New" },
  { id: "in-progress", label: "In progress" },
  { id: "closed", label: "Closed" },
] as const

type StatusFilterId = (typeof STATUS_FILTERS)[number]["id"]

const RESPONSE_FILTERS = [
  { id: ALL, label: "All" },
  { id: "on-time", label: "On time" },
  { id: "at-risk", label: "At risk" },
  { id: "late", label: "Late" },
] as const

type ResponseFilterId = (typeof RESPONSE_FILTERS)[number]["id"]

const responseBadge: Record<EnquiryResponse, "info" | "warning" | "error"> = {
  "on-time": "info",
  "at-risk": "warning",
  late: "error",
}

const FILTER_TOGGLE_CLASS =
  "h-8 rounded-lg border border-input bg-background px-3 shadow-xs/5 data-pressed:border-info data-pressed:bg-info/8 data-pressed:text-foreground data-pressed:ring-1 data-pressed:ring-info/40 dark:bg-input/32"

const kindMeta: Record<EnquiryKind, { label: string; icon: LucideIcon }> = {
  "sales-viewing": { label: "Sales viewing", icon: HomeIcon },
  "lettings-viewing": { label: "Lettings viewing", icon: KeyRoundIcon },
  valuation: { label: "Valuation", icon: ClipboardListIcon },
  enquiry: { label: "Enquiry", icon: MessageSquareTextIcon },
}

const statusMeta: Record<EnquiryStatus, { label: string; dot: string }> = {
  new: { label: "New", dot: "bg-info" },
  attention: { label: "Needs attention", dot: "bg-warning" },
  "in-progress": { label: "In progress", dot: "bg-success" },
  closed: { label: "Closed", dot: "bg-muted-foreground/50" },
}

const ENQUIRY_KINDS = Object.keys(kindMeta) as EnquiryKind[]
const ENQUIRY_STATUSES = Object.keys(statusMeta) as EnquiryStatus[]

function StatusDot({ status }: { status: EnquiryStatus }): ReactElement {
  return (
    <span
      aria-label={statusMeta[status].label}
      className={cn("size-2 shrink-0 rounded-full", statusMeta[status].dot)}
      role="img"
    />
  )
}

function PersonAvatar({
  initials,
  className,
}: {
  initials: string
  className?: string
}): ReactElement {
  return (
    <Avatar className={cn("[--avatar-size:--spacing(6)]", className)}>
      <AvatarFallback className="text-[calc(var(--avatar-size)*0.36)]">{initials}</AvatarFallback>
    </Avatar>
  )
}

function KindAvatar({ kind, className }: { kind: EnquiryKind; className?: string }): ReactElement {
  const Icon = kindMeta[kind].icon
  return (
    <Avatar className={cn("rounded-lg [--avatar-size:--spacing(7)]", className)}>
      <AvatarFallback className="rounded-lg bg-teal-900 text-teal-50 dark:bg-teal-500/20 dark:text-teal-200">
        <Icon className="size-[60%]" />
      </AvatarFallback>
    </Avatar>
  )
}

function PersonMark({ person, size }: { person: EnquiryPerson; size: string }): ReactNode {
  if (person.flagged) {
    return (
      <CircleAlertIcon
        aria-label="Needs checking"
        className={cn(size, "shrink-0 text-destructive")}
      />
    )
  }
  if (person.verified) {
    return <BadgeCheckIcon aria-label="Verified" className={cn(size, "shrink-0 text-success")} />
  }
  return null
}

function EnquiryListItem({
  enquiry,
  person,
  assignee,
  selected,
  checked,
  selecting,
  onSelect,
  onCheck,
}: {
  enquiry: EnquiryRecord
  person: EnquiryPerson | undefined
  assignee: EnquiryAssignee | undefined
  selected: boolean
  checked: boolean
  selecting: boolean
  onSelect: () => void
  onCheck: (value: boolean) => void
}): ReactElement {
  const primary = enquiry.kinds[0] ?? "enquiry"
  const unread = enquiry.status === "new"
  return (
    <li>
      <div
        aria-current={selected ? "true" : undefined}
        className={cn(
          "group/row relative flex w-full cursor-pointer items-start gap-3 rounded-lg py-2.5 ps-3.5 pe-3 text-left outline-none transition-colors duration-100 focus-visible:ring-2 focus-visible:ring-ring",
          selected ? "bg-accent" : "hover:bg-accent/60",
        )}
        onClick={onSelect}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault()
            onSelect()
          }
        }}
        role="button"
        tabIndex={0}
      >
        <span className="relative mt-0.5 flex size-8 shrink-0 items-center justify-center">
          <PersonAvatar
            className={cn(
              "[--avatar-size:--spacing(8)] transition-opacity",
              (checked || selecting) && "opacity-0",
              "group-focus-within/row:opacity-0 group-hover/row:opacity-0",
            )}
            initials={person?.initials ?? "?"}
          />
          <Checkbox
            aria-label={`Select enquiry from ${person?.name ?? "unknown"}`}
            checked={checked}
            className={cn(
              "absolute transition-opacity",
              checked || selecting
                ? "opacity-100"
                : "opacity-0 group-focus-within/row:opacity-100 group-hover/row:opacity-100",
            )}
            onCheckedChange={(value) => onCheck(Boolean(value))}
            onClick={(event) => event.stopPropagation()}
          />
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="flex h-5 items-center gap-1.5">
            <StatusDot status={enquiry.status} />
            <span
              className={cn(
                "truncate",
                unread ? "font-semibold text-foreground" : "font-medium text-foreground/80",
              )}
            >
              {person?.name ?? "Unknown"}
            </span>
            {person && <PersonMark person={person} size="size-3.5" />}
            {person && person.stats.enquiries > 1 && (
              <span className="text-muted-foreground text-xs tabular-nums">
                {person.stats.enquiries}
              </span>
            )}
            <span className="ms-auto flex shrink-0 items-center gap-1.5 ps-2 text-muted-foreground text-xs tabular-nums">
              <Badge
                className="rounded-full tabular-nums"
                size="sm"
                variant={responseBadge[enquiry.response]}
              >
                {enquiry.age}
              </Badge>
              <span className={cn(unread && "font-medium text-foreground")}>
                {enquiry.receivedLabel}
              </span>
            </span>
          </span>
          <span
            className={cn(
              "flex h-5 min-w-0 items-center",
              unread ? "font-medium text-foreground" : "text-foreground/80",
            )}
          >
            <span className="truncate">{enquiry.property?.address ?? "No property linked"}</span>
          </span>
          <span className="mt-1 flex h-6 min-w-0 items-center gap-2">
            <KindAvatar className="[--avatar-size:--spacing(5)]" kind={primary} />
            <span className="flex min-w-0 flex-1 gap-x-2.5 truncate text-muted-foreground">
              {enquiry.kinds.map((kind) => (
                <span className="truncate" key={kind}>
                  {kindMeta[kind].label}
                </span>
              ))}
            </span>
            {assignee && (
              <PersonAvatar className="[--avatar-size:--spacing(5)]" initials={assignee.initials} />
            )}
          </span>
        </span>
      </div>
    </li>
  )
}

function ProgressSteps({ steps }: { steps: EnquiryStep[] }): ReactElement {
  const doneCount = steps.filter((step) => step.done).length
  return (
    <div className="rounded-xl bg-muted/50 px-2 py-4 dark:bg-muted/30">
      <Stepper aria-label={`${doneCount} of ${steps.length} steps done`} value={doneCount + 1}>
        {steps.map((step, index) => (
          <StepperItem className="relative flex-1 flex-col!" key={step.label} step={index + 1}>
            <StepperTrigger asChild>
              <div className="flex flex-col items-center gap-3 rounded">
                <StepperIndicator />
                <StepperTitle className="px-2 text-center font-normal text-xs group-data-[state=completed]/step:text-foreground group-data-[state=inactive]/step:text-muted-foreground">
                  {step.label}
                </StepperTitle>
              </div>
            </StepperTrigger>
            {index < steps.length - 1 && (
              <StepperSeparator className="absolute inset-x-0 top-3 left-[calc(50%+0.75rem+0.125rem)] -order-1 m-0 -translate-y-1/2 group-data-[orientation=horizontal]/stepper:w-[calc(100%-1.5rem-0.25rem)] group-data-[orientation=horizontal]/stepper:flex-none" />
            )}
          </StepperItem>
        ))}
      </Stepper>
    </div>
  )
}

function DetailTable({ rows }: { rows: { label: string; value: ReactNode }[] }): ReactElement {
  return (
    <Table>
      <TableBody>
        {rows.map((row) => (
          <TableRow className="hover:bg-transparent" key={row.label}>
            <TableCell className="w-40 py-3 align-top text-muted-foreground">{row.label}</TableCell>
            <TableCell className="whitespace-normal py-3">{row.value}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}

function ToolbarTip({ label, children }: { label: string; children: ReactElement }): ReactElement {
  return (
    <Tooltip>
      <TooltipTrigger render={children} />
      <TooltipPopup sideOffset={8}>{label}</TooltipPopup>
    </Tooltip>
  )
}

export function EnquiryCentre({
  enquiries: initialEnquiries,
  people,
  assignees,
  sources,
  branches,
  onBookValuation,
  className,
}: EnquiryCentreProps): ReactElement {
  const [enquiries, setEnquiries] = useState(initialEnquiries)
  const [selectedId, setSelectedId] = useState<string | null>(initialEnquiries[0]?.id ?? null)
  const [mobileDetail, setMobileDetail] = useState(false)
  const [checked, setChecked] = useState<string[]>([])
  const [filterOpen, setFilterOpen] = useState(false)
  const [view, setView] = useState<SavedViewId | null>(null)
  const [kindFilter, setKindFilter] = useState<EnquiryKind | null>(null)
  const [propertyFilter, setPropertyFilter] = useState<EnquiryProperty | null>(null)
  const [statusFilter, setStatusFilter] = useState<StatusFilterId>(ALL)
  const [assigneeFilter, setAssigneeFilter] = useState<string | null>(null)
  const [responseFilter, setResponseFilter] = useState<ResponseFilterId>(ALL)
  const [branchFilter, setBranchFilter] = useState<string | null>(null)
  const [dateRange, setDateRange] = useState<DateRangeId | null>(null)
  const [source, setSource] = useState<string | null>(null)
  const [tab, setTab] = useState("enquiry")

  const personOf = (id: string) => people.find((person) => person.id === id)
  const assigneeOf = (id: string | null) =>
    id ? assignees.find((assignee) => assignee.id === id) : undefined

  const properties = useMemo(() => {
    const seen = new Map<string, EnquiryProperty>()
    for (const enquiry of enquiries) {
      if (enquiry.property) seen.set(enquiry.property.id, enquiry.property)
    }
    return [...seen.values()]
  }, [enquiries])

  const maxDays = DATE_RANGES.find((range) => range.id === dateRange)?.maxDays ?? Infinity

  const statusMatches = (status: EnquiryStatus) => {
    if (statusFilter === ALL) return true
    if (statusFilter === "new") return status === "new" || status === "attention"
    return status === statusFilter
  }

  const visible = enquiries.filter((enquiry) => {
    if (view === "unassigned" && enquiry.assigneeId) return false
    if (view === "attention" && enquiry.status !== "attention") return false
    if (view === "valuations" && !enquiry.kinds.includes("valuation")) return false
    if (kindFilter && !enquiry.kinds.includes(kindFilter)) return false
    if (propertyFilter && enquiry.property?.id !== propertyFilter.id) return false
    if (!statusMatches(enquiry.status)) return false
    if (assigneeFilter && enquiry.assigneeId !== assigneeFilter) return false
    if (responseFilter !== ALL && enquiry.response !== responseFilter) return false
    if (branchFilter && enquiry.branchId !== branchFilter) return false
    if (enquiry.receivedDaysAgo > maxDays) return false
    if (source && enquiry.source !== source) return false
    return true
  })

  const filterCount = [
    view,
    kindFilter,
    propertyFilter,
    statusFilter === ALL ? null : statusFilter,
    assigneeFilter,
    responseFilter === ALL ? null : responseFilter,
    branchFilter,
    dateRange,
    source,
  ].filter((value) => value !== null).length

  const selected = enquiries.find((enquiry) => enquiry.id === selectedId) ?? null
  const person = selected ? personOf(selected.personId) : undefined
  const assignee = selected ? assigneeOf(selected.assigneeId) : undefined
  const visibleIds = visible.map((enquiry) => enquiry.id)
  const checkedVisible = checked.filter((id) => visibleIds.includes(id))
  const allChecked = visible.length > 0 && checkedVisible.length === visible.length
  const someChecked = checkedVisible.length > 0 && !allChecked
  const bulkTargets = checkedVisible.length > 0 ? checkedVisible : selected ? [selected.id] : []

  const updateEnquiries = (targetIds: string[], patch: Partial<EnquiryRecord>) => {
    setEnquiries((current) =>
      current.map((enquiry) =>
        targetIds.includes(enquiry.id) ? { ...enquiry, ...patch } : enquiry,
      ),
    )
  }

  const markAs = (status: EnquiryStatus) => {
    updateEnquiries(bulkTargets, { status })
    toastManager.add({
      title: `Marked ${bulkTargets.length} ${bulkTargets.length === 1 ? "enquiry" : "enquiries"} as ${statusMeta[status].label.toLowerCase()}`,
      type: "success",
    })
  }

  const assignTo = (targetIds: string[], assigneeId: string | null) => {
    updateEnquiries(targetIds, { assigneeId })
    const name = assigneeOf(assigneeId)?.name
    toastManager.add({
      title: name ? `Assigned to ${name}` : "Assignment removed",
      type: "success",
    })
  }

  const removeEnquiry = (id: string) => {
    setEnquiries((current) => current.filter((enquiry) => enquiry.id !== id))
    setChecked((current) => current.filter((value) => value !== id))
    setSelectedId(visible.find((enquiry) => enquiry.id !== id)?.id ?? null)
    setMobileDetail(false)
    toastManager.add({ title: "Enquiry deleted", type: "success" })
  }

  const clearFilters = () => {
    setView(null)
    setKindFilter(null)
    setPropertyFilter(null)
    setStatusFilter(ALL)
    setAssigneeFilter(null)
    setResponseFilter(ALL)
    setBranchFilter(null)
    setDateRange(null)
    setSource(null)
  }

  const filterPanel = (
    <div className="flex flex-col">
      <div className="flex flex-col gap-3 p-4">
        <div className="flex items-center justify-between gap-3">
          <PopoverTitle className="text-base">Filter</PopoverTitle>
          <Button
            className="-me-2 text-info-foreground"
            onClick={() =>
              toastManager.add({
                title: "View saved",
                description: "This filter set is available under Select a view.",
                type: "success",
              })
            }
            size="sm"
            variant="ghost"
          >
            <SaveIcon />
            Save view
          </Button>
        </div>
        <Select
          items={SAVED_VIEWS.map((item) => ({ value: item.id, label: item.label }))}
          onValueChange={(value) => setView((value as SavedViewId | null) ?? null)}
          value={view}
        >
          <SelectTrigger aria-label="Saved view">
            <SelectValue placeholder="Select a view" />
          </SelectTrigger>
          <SelectPopup>
            {SAVED_VIEWS.map((item) => (
              <SelectItem key={item.id} value={item.id}>
                {item.label}
              </SelectItem>
            ))}
          </SelectPopup>
        </Select>
      </div>

      <div className="flex flex-col gap-5 border-t p-4">
        <Field>
          <FieldLabel>Enquiry type</FieldLabel>
          <Select
            items={ENQUIRY_KINDS.map((kind) => ({ value: kind, label: kindMeta[kind].label }))}
            onValueChange={(value) => setKindFilter((value as EnquiryKind | null) ?? null)}
            value={kindFilter}
          >
            <SelectTrigger>
              <SelectValue placeholder="Select enquiry type" />
            </SelectTrigger>
            <SelectPopup>
              {ENQUIRY_KINDS.map((kind) => (
                <SelectItem key={kind} value={kind}>
                  {kindMeta[kind].label}
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
        </Field>

        <Field>
          <FieldLabel>Property</FieldLabel>
          <Combobox
            items={properties}
            itemToStringLabel={(item: EnquiryProperty) => item.address}
            onValueChange={(value) => setPropertyFilter((value as EnquiryProperty | null) ?? null)}
            value={propertyFilter}
          >
            <ComboboxInput
              aria-label="Search properties"
              placeholder="Search properties"
              showTrigger={false}
              startAddon={<SearchIcon />}
            />
            <ComboboxPopup>
              <ComboboxEmpty>No properties found.</ComboboxEmpty>
              <ComboboxList>
                {(item: EnquiryProperty) => (
                  <ComboboxItem key={item.id} value={item}>
                    {item.address}
                  </ComboboxItem>
                )}
              </ComboboxList>
            </ComboboxPopup>
          </Combobox>
        </Field>

        <Field>
          <FieldLabel>Status</FieldLabel>
          <ToggleGroup
            aria-label="Status"
            className="w-full flex-wrap gap-2"
            onValueChange={(value) =>
              setStatusFilter((value[0] as StatusFilterId | undefined) ?? ALL)
            }
            value={[statusFilter]}
          >
            {STATUS_FILTERS.map((item) => (
              <ToggleGroupItem className={FILTER_TOGGLE_CLASS} key={item.id} value={item.id}>
                {item.label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </Field>

        <Field>
          <FieldLabel>Assigned to</FieldLabel>
          <Select
            items={assignees.map((item) => ({ value: item.id, label: item.name }))}
            onValueChange={(value) => setAssigneeFilter((value as string | null) ?? null)}
            value={assigneeFilter}
          >
            <SelectTrigger>
              <SelectValue placeholder="Select assigned to" />
            </SelectTrigger>
            <SelectPopup>
              {assignees.map((item) => (
                <SelectItem key={item.id} value={item.id}>
                  <span className="flex items-center gap-2">
                    <PersonAvatar
                      className="[--avatar-size:--spacing(5)]"
                      initials={item.initials}
                    />
                    <span className="truncate">{item.name}</span>
                  </span>
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
        </Field>

        <Field>
          <FieldLabel>Target response time</FieldLabel>
          <ToggleGroup
            aria-label="Target response time"
            className="w-full flex-wrap gap-2"
            onValueChange={(value) =>
              setResponseFilter((value[0] as ResponseFilterId | undefined) ?? ALL)
            }
            value={[responseFilter]}
          >
            {RESPONSE_FILTERS.map((item) => (
              <ToggleGroupItem className={FILTER_TOGGLE_CLASS} key={item.id} value={item.id}>
                {item.label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </Field>

        <Field>
          <FieldLabel>Branch</FieldLabel>
          <Select
            items={branches.map((item) => ({ value: item.id, label: item.label }))}
            onValueChange={(value) => setBranchFilter((value as string | null) ?? null)}
            value={branchFilter}
          >
            <SelectTrigger>
              <SelectValue placeholder="Select branch" />
            </SelectTrigger>
            <SelectPopup>
              {branches.map((item) => (
                <SelectItem key={item.id} value={item.id}>
                  {item.label}
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
        </Field>

        <Field>
          <FieldLabel>Date received</FieldLabel>
          <Select
            items={DATE_RANGES.map((range) => ({ value: range.id, label: range.label }))}
            onValueChange={(value) => setDateRange((value as DateRangeId | null) ?? null)}
            value={dateRange}
          >
            <SelectTrigger>
              <SelectValue placeholder="Select date range" />
            </SelectTrigger>
            <SelectPopup>
              {DATE_RANGES.map((range) => (
                <SelectItem key={range.id} value={range.id}>
                  {range.label}
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
        </Field>

        <Field>
          <FieldLabel>Source</FieldLabel>
          <Select
            items={sources.map((value) => ({ value, label: value }))}
            onValueChange={(value) => setSource((value as string | null) ?? null)}
            value={source}
          >
            <SelectTrigger>
              <SelectValue placeholder="Select source" />
            </SelectTrigger>
            <SelectPopup>
              {sources.map((value) => (
                <SelectItem key={value} value={value}>
                  {value}
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
        </Field>
      </div>

      <div className="sticky bottom-0 flex items-center justify-between gap-2 border-t bg-popover p-3">
        <Button onClick={clearFilters} size="sm" variant="ghost">
          Clear
        </Button>
        <Button onClick={() => setFilterOpen(false)} size="sm">
          Show {visible.length} {visible.length === 1 ? "enquiry" : "enquiries"}
        </Button>
      </div>
    </div>
  )

  const list = (
    <section
      aria-label="Enquiries"
      className={cn(
        "flex min-h-0 w-full min-w-0 flex-col @3xl:w-[340px] @3xl:shrink-0 @3xl:border-e @6xl:w-[380px]",
        mobileDetail && "hidden @3xl:flex",
      )}
    >
      <header
        className="flex shrink-0 flex-col justify-between border-b px-3 pt-3 pb-2"
        style={{ height: ENQUIRY_LAYOUT.headerHeight }}
      >
        <div className="flex h-8 items-center gap-1.5">
          <h1 className="ps-1 font-heading font-semibold text-base">Enquiry centre</h1>
          <span className="text-muted-foreground text-xs tabular-nums">{visible.length}</span>
          <Popover onOpenChange={setFilterOpen} open={filterOpen}>
            <PopoverTrigger render={<Button className="ms-auto" size="sm" variant="outline" />}>
              <SlidersHorizontalIcon />
              Filter
              <Badge
                className="rounded-full tabular-nums"
                variant={filterCount > 0 ? "default" : "secondary"}
              >
                {filterCount}
              </Badge>
            </PopoverTrigger>
            <PopoverPopup align="end" className="w-[380px] p-0" sideOffset={6}>
              <ScrollArea className="max-h-[min(720px,var(--available-height))]">
                {filterPanel}
              </ScrollArea>
            </PopoverPopup>
          </Popover>
        </div>
        <Toolbar className="w-full items-center rounded-none border-0 bg-transparent p-0 shadow-none before:hidden">
          <ToolbarGroup>
            <ToolbarTip label={allChecked ? "Clear selection" : "Select all"}>
              <span className="ms-2 flex size-8 items-center justify-center">
                <Checkbox
                  aria-label="Select all enquiries"
                  checked={allChecked}
                  indeterminate={someChecked}
                  onCheckedChange={(value) =>
                    setChecked((current) =>
                      value
                        ? [...new Set([...current, ...visibleIds])]
                        : current.filter((id) => !visibleIds.includes(id)),
                    )
                  }
                />
              </span>
            </ToolbarTip>
          </ToolbarGroup>
          <ToolbarSeparator />
          <ToolbarGroup>
            <ToolbarTip label="Email selected">
              <ToolbarButton
                aria-label="Email selected"
                disabled={bulkTargets.length === 0}
                onClick={() =>
                  toastManager.add({
                    title: `Email drafted to ${bulkTargets.length} ${bulkTargets.length === 1 ? "person" : "people"}`,
                    type: "info",
                  })
                }
                render={<Button size="icon-sm" variant="ghost" />}
              >
                <MailIcon />
              </ToolbarButton>
            </ToolbarTip>
            <Menu>
              <ToolbarTip label="Assign selected">
                <ToolbarButton
                  aria-label="Assign selected"
                  disabled={bulkTargets.length === 0}
                  render={<MenuTrigger render={<Button size="icon-sm" variant="ghost" />} />}
                >
                  <UserPlusIcon />
                </ToolbarButton>
              </ToolbarTip>
              <MenuPopup align="start" className="w-52">
                <MenuGroup>
                  <MenuGroupLabel>Assign to</MenuGroupLabel>
                  {assignees.map((item) => (
                    <MenuItem key={item.id} onClick={() => assignTo(bulkTargets, item.id)}>
                      <PersonAvatar
                        className="[--avatar-size:--spacing(5)]"
                        initials={item.initials}
                      />
                      {item.name}
                    </MenuItem>
                  ))}
                </MenuGroup>
              </MenuPopup>
            </Menu>
          </ToolbarGroup>
          <AnimatePresence initial={false}>
            {checkedVisible.length > 0 && (
              <motion.span
                animate={{ opacity: 1, x: 0 }}
                className="ms-auto flex items-center gap-2"
                exit={{ opacity: 0, x: ENQUIRY_MOTION.shift }}
                initial={{ opacity: 0, x: ENQUIRY_MOTION.shift }}
                transition={{ duration: ENQUIRY_MOTION.enterSeconds, ease: ENQUIRY_MOTION.ease }}
              >
                <span className="text-muted-foreground text-xs tabular-nums">
                  {checkedVisible.length} selected
                </span>
                <ToolbarGroup>
                  <Menu>
                    <ToolbarButton
                      render={
                        <MenuTrigger
                          render={<Button className="rounded-full" size="sm" variant="outline" />}
                        />
                      }
                    >
                      <span className="size-2 rounded-full border border-muted-foreground/60" />
                      Mark as…
                      <ChevronDownIcon />
                    </ToolbarButton>
                    <MenuPopup align="end" className="w-48">
                      {ENQUIRY_STATUSES.map((status) => (
                        <MenuItem key={status} onClick={() => markAs(status)}>
                          <StatusDot status={status} />
                          {statusMeta[status].label}
                        </MenuItem>
                      ))}
                    </MenuPopup>
                  </Menu>
                </ToolbarGroup>
              </motion.span>
            )}
          </AnimatePresence>
        </Toolbar>
      </header>
      <ScrollArea className="min-h-0 flex-1">
        <div className="px-1.5 pt-2 pb-2">
          {visible.length === 0 ? (
            <Empty className="py-16">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <InboxIcon />
                </EmptyMedia>
                <EmptyTitle className="text-base">No enquiries match</EmptyTitle>
                <EmptyDescription>Clear a filter to see more.</EmptyDescription>
              </EmptyHeader>
              <Button onClick={clearFilters} size="sm" variant="outline">
                Clear filters
              </Button>
            </Empty>
          ) : (
            <ul className="flex flex-col gap-0.5">
              {visible.map((enquiry) => (
                <EnquiryListItem
                  assignee={assigneeOf(enquiry.assigneeId)}
                  checked={checked.includes(enquiry.id)}
                  enquiry={enquiry}
                  selecting={checkedVisible.length > 0}
                  key={enquiry.id}
                  onCheck={(value) =>
                    setChecked((current) =>
                      value ? [...current, enquiry.id] : current.filter((id) => id !== enquiry.id),
                    )
                  }
                  onSelect={() => {
                    setSelectedId(enquiry.id)
                    setMobileDetail(true)
                    setTab("enquiry")
                  }}
                  person={personOf(enquiry.personId)}
                  selected={enquiry.id === selectedId}
                />
              ))}
            </ul>
          )}
        </div>
      </ScrollArea>
    </section>
  )

  const primaryKind = selected?.kinds[0] ?? "enquiry"

  const detail =
    selected && person ? (
      <motion.div
        animate={{ opacity: 1, y: 0 }}
        className="flex min-h-0 flex-1 flex-col"
        initial={{ opacity: 0, y: ENQUIRY_MOTION.shift }}
        key={selected.id}
        transition={{ duration: ENQUIRY_MOTION.enterSeconds, ease: ENQUIRY_MOTION.ease }}
      >
        <Tabs
          className="flex min-h-0 flex-1 flex-col gap-0"
          onValueChange={(value) => setTab(String(value))}
          value={tab}
        >
          <header
            className="flex shrink-0 flex-col justify-between border-b px-4 pt-3 @xl:px-6"
            style={{ height: ENQUIRY_LAYOUT.headerHeight }}
          >
            <div className="flex h-8 min-w-0 items-center gap-2">
              <Button
                aria-label="Back to enquiries"
                className="-ms-2 @3xl:hidden"
                onClick={() => setMobileDetail(false)}
                size="icon-sm"
                variant="ghost"
              >
                <ArrowLeftIcon />
              </Button>
              <h2 className="truncate font-heading font-semibold text-lg tracking-tight">
                {person.name}
              </h2>
              <PersonMark person={person} size="size-4" />
              <Badge className="rounded-full tabular-nums" variant="info">
                {person.stats.enquiries}
              </Badge>
              <span className="ms-auto hidden @4xl:flex">
                <Group aria-label={`${person.name} activity`}>
                  {(
                    [
                      ["Owned properties", person.stats.ownedProperties],
                      ["Viewings", person.stats.viewings],
                      ["Enquiries", person.stats.enquiries],
                      ["Offers", person.stats.offers],
                    ] as const
                  ).map(([label, value], index) => (
                    <Fragment key={label}>
                      {index > 0 && <GroupSeparator />}
                      <GroupText className="h-7 text-xs">
                        <span className="font-medium text-foreground tabular-nums">{value}</span>
                        {label}
                      </GroupText>
                    </Fragment>
                  ))}
                </Group>
              </span>
            </div>
            <div className="flex min-w-0 items-end gap-2">
              <TabsList className="-mb-px" variant="underline">
                <TabsTab value="enquiry">Enquiry</TabsTab>
                <TabsTab value="about">About person</TabsTab>
              </TabsList>
              <span className="ms-auto hidden items-center gap-1 pb-1.5 @2xl:flex">
                <Button
                  className="text-muted-foreground"
                  render={<a href={`tel:${person.phone.replace(/\s/g, "")}`} />}
                  size="xs"
                  variant="ghost"
                >
                  <PhoneIcon />
                  {person.phone}
                </Button>
                <Button
                  className="text-muted-foreground"
                  render={<a href={`mailto:${person.email}`} />}
                  size="xs"
                  variant="ghost"
                >
                  <MailIcon />
                  {person.email}
                </Button>
              </span>
            </div>
          </header>

          <ScrollArea className="min-h-0 flex-1">
            <div className="flex flex-col px-4 pt-5 pb-6 @xl:px-6">
              <TabsPanel className="flex flex-col gap-5" value="enquiry">
                <div className="flex flex-wrap items-center gap-2 border-b pb-4">
                  <Select
                    items={ENQUIRY_KINDS.map((kind) => ({
                      value: kind,
                      label: kindMeta[kind].label,
                    }))}
                    onValueChange={(value) => {
                      if (!value) return
                      const kind = value as EnquiryKind
                      updateEnquiries([selected.id], {
                        kinds: [kind, ...selected.kinds.filter((item) => item !== kind)],
                      })
                    }}
                    value={primaryKind}
                  >
                    <SelectTrigger
                      aria-label="Enquiry type"
                      className="w-auto min-w-0 rounded-full"
                      size="sm"
                    >
                      <SelectValue>
                        {(value: EnquiryKind) => (
                          <span className="flex items-center gap-2">
                            <StatusDot status={selected.status} />
                            <span className="truncate">{kindMeta[value].label}</span>
                          </span>
                        )}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectPopup>
                      {ENQUIRY_KINDS.map((kind) => (
                        <SelectItem key={kind} value={kind}>
                          {kindMeta[kind].label}
                        </SelectItem>
                      ))}
                    </SelectPopup>
                  </Select>
                  {assignee ? (
                    <Badge
                      className="h-8 gap-2 rounded-full ps-1 pe-1"
                      size="lg"
                      variant="secondary"
                    >
                      <PersonAvatar initials={assignee.initials} />
                      {assignee.name}
                      <button
                        aria-label={`Unassign ${assignee.name}`}
                        className="inline-flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-[inherit] p-0 text-secondary-foreground/60 outline-none transition-[color,box-shadow] hover:text-secondary-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50"
                        onClick={() => assignTo([selected.id], null)}
                        type="button"
                      >
                        <XIcon aria-hidden="true" />
                      </button>
                    </Badge>
                  ) : (
                    <Select
                      items={assignees.map((item) => ({ value: item.id, label: item.name }))}
                      onValueChange={(value) => value && assignTo([selected.id], value as string)}
                      value={null}
                    >
                      <SelectTrigger
                        aria-label="Assign enquiry"
                        className="w-auto min-w-0 rounded-full"
                        size="sm"
                      >
                        <UserPlusIcon className="size-4 opacity-72" />
                        <SelectValue placeholder="Assign" />
                      </SelectTrigger>
                      <SelectPopup>
                        {assignees.map((item) => (
                          <SelectItem key={item.id} value={item.id}>
                            <span className="flex items-center gap-2">
                              <PersonAvatar
                                className="[--avatar-size:--spacing(5)]"
                                initials={item.initials}
                              />
                              <span className="truncate">{item.name}</span>
                            </span>
                          </SelectItem>
                        ))}
                      </SelectPopup>
                    </Select>
                  )}
                  <span className="ms-auto flex items-center gap-1.5">
                    <Tooltip>
                      <TooltipTrigger
                        render={
                          <Button
                            aria-label="Delete enquiry"
                            onClick={() => removeEnquiry(selected.id)}
                            size="icon-sm"
                            variant="ghost"
                          />
                        }
                      >
                        <Trash2Icon />
                      </TooltipTrigger>
                      <TooltipPopup>Delete enquiry</TooltipPopup>
                    </Tooltip>
                    <Button
                      onClick={() => onBookValuation?.(selected, person)}
                      size="sm"
                      variant="outline"
                    >
                      Book valuation
                    </Button>
                  </span>
                </div>
                <CardFrame>
                  <CardFrameHeader className="px-4 py-3">
                    <CardFrameTitle className="flex items-center gap-3 text-base">
                      <KindAvatar className="[--avatar-size:--spacing(8)]" kind={primaryKind} />
                      {selected.title}
                    </CardFrameTitle>
                    <CardFrameAction className="gap-3">
                      <Badge
                        className="rounded-full tabular-nums"
                        variant={responseBadge[selected.response]}
                      >
                        {selected.age}
                      </Badge>
                      <CardFrameDescription className="hidden tabular-nums @lg:block">
                        {selected.receivedAt}
                      </CardFrameDescription>
                    </CardFrameAction>
                  </CardFrameHeader>
                  <Card>
                    <CardPanel className="flex flex-col gap-5 p-4">
                      {selected.property && (
                        <div className="flex flex-col gap-4 @xl:flex-row @xl:items-center">
                          <Avatar className="aspect-[4/3] h-auto w-full rounded-xl @xl:w-56">
                            <AvatarFallback className="rounded-xl bg-gradient-to-br from-amber-100 to-orange-200 text-orange-700 dark:from-amber-900/40 dark:to-orange-900/40 dark:text-orange-200">
                              <HomeIcon className="size-10" />
                            </AvatarFallback>
                          </Avatar>
                          <div className="flex min-w-0 flex-col gap-1">
                            <span className="text-pretty font-medium">
                              {selected.property.fullAddress}
                            </span>
                            <span className="text-muted-foreground text-sm">
                              {selected.property.description}
                            </span>
                            <span className="text-muted-foreground text-sm">
                              {selected.property.priceLabel}
                            </span>
                          </div>
                        </div>
                      )}
                      <ProgressSteps steps={selected.steps} />
                    </CardPanel>
                  </Card>
                </CardFrame>

                <DetailTable
                  rows={[
                    {
                      label: "Opportunities",
                      value:
                        selected.opportunities.length > 0 ? (
                          <span className="flex flex-wrap gap-1.5">
                            {selected.opportunities.map((item) => (
                              <Badge key={item} variant="info">
                                {item}
                              </Badge>
                            ))}
                          </span>
                        ) : (
                          <span className="text-muted-foreground">None spotted yet</span>
                        ),
                    },
                    {
                      label: "Message",
                      value: <p className="text-pretty italic">{selected.message}</p>,
                    },
                    {
                      label: "Enquiry type",
                      value: (
                        <span className="flex flex-wrap gap-1.5">
                          {selected.requestTypes.map((item) => (
                            <Badge key={item} variant="outline">
                              {item}
                            </Badge>
                          ))}
                        </span>
                      ),
                    },
                    { label: "Source", value: selected.source },
                  ]}
                />
              </TabsPanel>

              <TabsPanel value="about">
                <DetailTable
                  rows={[
                    { label: "Phone", value: person.phone },
                    { label: "Email", value: person.email },
                    ...person.about.map((item) => ({ label: item.label, value: item.value })),
                  ]}
                />
              </TabsPanel>
            </div>
          </ScrollArea>
        </Tabs>
      </motion.div>
    ) : (
      <Empty className="flex-1">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <InboxIcon />
          </EmptyMedia>
          <EmptyTitle className="text-base">Select an enquiry</EmptyTitle>
          <EmptyDescription>
            Pick one from the list to see the person and their request.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    )

  return (
    <TooltipProvider delay={400}>
      <div className={cn("@container flex h-full min-h-0 w-full bg-background text-sm", className)}>
        {list}
        <section
          aria-label="Enquiry details"
          className={cn(
            "min-h-0 min-w-0 flex-1 flex-col",
            mobileDetail ? "flex" : "hidden @3xl:flex",
          )}
        >
          <AnimatePresence initial={false} mode="wait">
            {detail}
          </AnimatePresence>
        </section>
      </div>
    </TooltipProvider>
  )
}
