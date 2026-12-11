import { useNavigate } from "@tanstack/react-router"
import {
  AlertCircleIcon,
  ArrowUpRightIcon,
  Building2Icon,
  CalendarClockIcon,
  CheckCircle2Icon,
  CheckSquareIcon,
  ClockIcon,
  EllipsisIcon,
  EyeIcon,
  FlagIcon,
  KanbanIcon,
  PlusIcon,
  RotateCcwIcon,
  TableIcon,
  UserIcon,
} from "lucide-react"
import type React from "react"
import { useCallback, useMemo, useState } from "react"
import { Avatar, AvatarFallback } from "@proply/ui/components/avatar"
import { Badge } from "@proply/ui/components/badge"
import { Button } from "@proply/ui/components/button"
import { Checkbox } from "@proply/ui/components/checkbox"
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
  type BoardColumn,
  type BoardLabel,
  type BoardTask,
  KanbanBoard,
  type TaskPriority as KanbanTaskPriority,
  type LabelTone,
} from "@proply/ui/components/kanban-board"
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
import { RecordDrawer, RecordMetaGrid, RecordSection } from "@proply/ui/components/record-drawer"
import { SegmentedControl, SegmentedControlItem } from "@proply/ui/components/segmented-control"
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
import { cn } from "@proply/ui/lib/utils"
import { AGENCY_STAFF, BRANCH_LABELS, type BranchId } from "../data/people"
import {
  addDaysToIso,
  computeDueState,
  EVENT_KIND_TONE,
  type EventFollowUpItem,
  FOLLOW_UP_OUTCOME_META,
  FOLLOW_UP_OUTCOME_OPTIONS,
  type FollowUpOutcome,
  formatIsoDate,
  REFERENCE_TODAY_ISO,
  SNOOZE_OFFSETS,
  TASK_CATEGORY_META,
  TASK_DUE_STATE_META,
  TASK_PRIORITY_META,
  type TaskCategory,
  type TaskDueState,
  type TaskItem,
  type TaskPriority,
} from "../data/tasks"
import { useAgencyWorkflows } from "../state/agency-store"

export interface TasksScreenProps {
  branchId: string
  onOpenProperty: (propertyId: string) => void
  onOpenTask?: (taskId: string) => void
}

const REFERENCE_DATE_LABEL = "09 Dec 2026"
const TASK_REF_BASE = 310

type TasksViewMode = "board" | "table"

interface BoardChecklistItem {
  id: string
  text: string
  done: boolean
}

const BOARD_COLUMNS: BoardColumn[] = [
  { id: "overdue", title: "Overdue", tone: "red" },
  { id: "today", title: "Due Today", tone: "amber" },
  { id: "upcoming", title: "Upcoming", tone: "blue" },
  { id: "completed", title: "Completed", tone: "green" },
]

const BOARD_COLUMN_TITLES: Record<TaskDueState, string> = {
  overdue: "Overdue",
  today: "Due Today",
  upcoming: "Upcoming",
  completed: "Completed",
}

const BOARD_DEFAULT_DUE_OFFSET_DAYS: Record<TaskDueState, number> = {
  overdue: -1,
  today: 0,
  upcoming: 2,
  completed: 0,
}

const CATEGORY_LABEL_TONES: Record<TaskCategory, LabelTone> = {
  callback: "blue",
  document_chase: "amber",
  compliance_renewal: "red",
  offer_chase: "amber",
  tenancy_admin: "green",
  general: "gray",
}

const BOARD_CHECKLIST_BY_CATEGORY: Record<TaskCategory, readonly string[]> = {
  callback: ["Review client & property history", "Place call and log outcome"],
  document_chase: ["Send written document request", "Verify file and attach to record"],
  compliance_renewal: ["Confirm access window", "Upload renewed certificate"],
  offer_chase: ["Verify buyer proof of funds", "Present position to vendor"],
  tenancy_admin: ["Serve tenancy notice documents", "Update tenancy schedule"],
  general: ["Confirm task brief", "Record completion note"],
}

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

const TASK_CATEGORIES: readonly TaskCategory[] = [
  "callback",
  "document_chase",
  "compliance_renewal",
  "offer_chase",
  "tenancy_admin",
  "general",
] as const

const TASK_PRIORITIES: readonly TaskPriority[] = ["urgent", "high", "normal", "low"] as const

const PRIORITY_FILTER_OPTIONS = [
  { value: "all", label: "All priorities" },
  { value: "urgent", label: "Urgent" },
  { value: "high", label: "High" },
  { value: "normal", label: "Normal" },
  { value: "low", label: "Low" },
] as const

const TERMINAL_FOLLOW_UP_OUTCOMES: readonly FollowUpOutcome[] = [
  "made_offer",
  "not_interested",
  "no_show",
] as const

const BOARD_LABELS: BoardLabel[] = TASK_CATEGORIES.map((category) => ({
  id: category,
  name: TASK_CATEGORY_META[category].label,
  tone: CATEGORY_LABEL_TONES[category],
}))

function isTaskDueState(value: string): value is TaskDueState {
  return value === "overdue" || value === "today" || value === "upcoming" || value === "completed"
}

function toBoardPriority(priority: TaskPriority): KanbanTaskPriority {
  if (priority === "normal") return "medium"
  return priority
}

function fromBoardPriority(priority: KanbanTaskPriority | undefined): TaskPriority {
  if (!priority || priority === "medium") return "normal"
  return priority
}

function buildDefaultBoardChecklist(task: TaskItem): BoardChecklistItem[] {
  const isDone = task.dueState === "completed"
  return BOARD_CHECKLIST_BY_CATEGORY[task.category].map((text, index) => ({
    id: `${task.id}-chk-${index + 1}`,
    text,
    done: isDone || index === 0,
  }))
}

function resolveBranchId(branchId: string): BranchId {
  if (branchId === "canary-wharf" || branchId === "kensington") {
    return branchId
  }
  return "mayfair"
}

function isTaskCategory(value: string | null): value is TaskCategory {
  return value !== null && TASK_CATEGORIES.some((item) => item === value)
}

function isTaskPriority(value: string | null): value is TaskPriority {
  return value !== null && TASK_PRIORITIES.some((item) => item === value)
}

function isFollowUpOutcome(value: string | null): value is FollowUpOutcome {
  return value !== null && FOLLOW_UP_OUTCOME_OPTIONS.some((item) => item === value)
}

function buildTaskColumns(params: {
  onSelect: (id: string) => void
  onOpenFullCase?: (id: string) => void
  onToggleComplete: (task: TaskItem) => void
  onSnooze: (task: TaskItem, days: number) => void
}): DataTableColumnDef<TaskItem>[] {
  const { onSelect, onOpenFullCase, onToggleComplete, onSnooze } = params
  return [
    {
      id: "done",
      header: "",
      cell: ({ row }) => {
        const task = row.original
        const checked = task.dueState === "completed"
        return (
          <div
            className="flex items-center justify-center"
            onClick={(event) => event.stopPropagation()}
          >
            <Checkbox
              aria-label={`Mark ${task.subject} ${checked ? "incomplete" : "complete"}`}
              checked={checked}
              onCheckedChange={() => onToggleComplete(task)}
            />
          </div>
        )
      },
    },
    {
      accessorKey: "subject",
      header: ({ column }) => <DataTableColumnHeader column={column} title="Task" />,
      cell: ({ row }) => {
        const task = row.original
        const isDone = task.dueState === "completed"
        return (
          <div className="flex min-w-60 flex-col">
            <span
              className={cn(
                "truncate font-medium text-sm",
                isDone ? "text-muted-foreground line-through" : "text-foreground",
              )}
            >
              {task.subject}
            </span>
            <div className="flex items-center gap-2">
              <Badge className="font-mono" size="sm" variant="outline">
                {task.reference}
              </Badge>
              <span className="truncate text-muted-foreground text-xs">
                {task.linkedRecordLabel}
              </span>
            </div>
          </div>
        )
      },
    },
    {
      accessorKey: "category",
      header: "Category",
      cell: ({ row }) => {
        const meta = TASK_CATEGORY_META[row.original.category]
        return <StatusPill label={meta.label} tone={meta.tone} />
      },
    },
    {
      accessorKey: "priority",
      header: ({ column }) => <DataTableColumnHeader column={column} title="Priority" />,
      cell: ({ row }) => {
        const meta = TASK_PRIORITY_META[row.original.priority]
        return <StatusDot label={meta.label} tone={meta.tone} />
      },
    },
    {
      accessorKey: "dueDateIso",
      header: ({ column }) => <DataTableColumnHeader column={column} title="Due" />,
      cell: ({ row }) => {
        const task = row.original
        const stateMeta = TASK_DUE_STATE_META[task.dueState]
        return (
          <div className="flex flex-col">
            <span className="font-medium text-foreground text-xs tabular-nums">
              {formatIsoDate(task.dueDateIso)}
            </span>
            <StatusDot label={stateMeta.label} tone={stateMeta.tone} />
          </div>
        )
      },
    },
    {
      id: "assignee",
      header: "Assignee",
      cell: ({ row }) => {
        const task = row.original
        return (
          <div className="flex items-center gap-2">
            <Avatar className="size-6">
              <AvatarFallback className="text-[10px]">{task.assignee.initials}</AvatarFallback>
            </Avatar>
            <div className="flex flex-col">
              <span className="text-foreground text-xs">{task.assignee.name}</span>
              <span className="text-muted-foreground text-[11px]">{task.branchName}</span>
            </div>
          </div>
        )
      },
    },
    {
      id: "actions",
      header: "",
      cell: ({ row }) => {
        const task = row.original
        return (
          <div className="flex items-center justify-end gap-1">
            <Button
              aria-label={`Quick peek ${task.subject}`}
              onClick={(event) => {
                event.stopPropagation()
                onSelect(task.id)
              }}
              size="icon-sm"
              variant="ghost"
            >
              <EyeIcon />
            </Button>
            <Menu>
              <MenuTrigger
                aria-label={`Actions for ${task.subject}`}
                onClick={(event) => event.stopPropagation()}
                render={<Button size="icon-sm" variant="ghost" />}
              >
                <EllipsisIcon />
              </MenuTrigger>
              <MenuPopup align="end" className="w-48">
                {onOpenFullCase && (
                  <MenuItem onClick={() => onOpenFullCase(task.id)}>
                    <ArrowUpRightIcon />
                    Open full case
                  </MenuItem>
                )}
                <MenuItem onClick={() => onSelect(task.id)}>
                  <EyeIcon />
                  Quick peek drawer
                </MenuItem>
                <MenuItem onClick={() => onToggleComplete(task)}>
                  {task.dueState === "completed" ? <RotateCcwIcon /> : <CheckCircle2Icon />}
                  {task.dueState === "completed" ? "Reopen task" : "Mark complete"}
                </MenuItem>
                {task.dueState !== "completed" && (
                  <>
                    <MenuSeparator />
                    <MenuItem onClick={() => onSnooze(task, SNOOZE_OFFSETS.shortDays)}>
                      <ClockIcon />
                      Snooze +{SNOOZE_OFFSETS.shortDays} days
                    </MenuItem>
                    <MenuItem onClick={() => onSnooze(task, SNOOZE_OFFSETS.weekDays)}>
                      <CalendarClockIcon />
                      Snooze +{SNOOZE_OFFSETS.weekDays} days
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

function buildFollowUpColumns(params: {
  onSelect: (id: string) => void
  onQuickOutcome: (item: EventFollowUpItem, outcome: FollowUpOutcome) => void
}): DataTableColumnDef<EventFollowUpItem>[] {
  const { onSelect, onQuickOutcome } = params
  return [
    {
      accessorKey: "eventType",
      header: "Event",
      cell: ({ row }) => {
        const item = row.original
        return (
          <div className="flex flex-col gap-1">
            <StatusPill label={item.eventType} tone={EVENT_KIND_TONE[item.eventType]} />
            <div className="flex items-center gap-2 text-muted-foreground text-[11px] tabular-nums">
              <span>{formatIsoDate(item.eventDateIso)}</span>
              <span className="font-mono">{item.reference}</span>
            </div>
          </div>
        )
      },
    },
    {
      accessorKey: "applicantName",
      header: ({ column }) => (
        <DataTableColumnHeader column={column} title="Applicant & Property" />
      ),
      cell: ({ row }) => {
        const item = row.original
        return (
          <div className="flex min-w-56 flex-col">
            <span className="truncate font-medium text-foreground text-sm">
              {item.applicantName}
            </span>
            <span className="truncate text-muted-foreground text-xs">{item.propertyAddress}</span>
          </div>
        )
      },
    },
    {
      accessorKey: "followUpDueDateIso",
      header: ({ column }) => <DataTableColumnHeader column={column} title="Follow-up Due" />,
      cell: ({ row }) => {
        const item = row.original
        const overdue =
          item.followUpDueDateIso < REFERENCE_TODAY_ISO &&
          !TERMINAL_FOLLOW_UP_OUTCOMES.includes(item.outcome)
        return (
          <div className="flex flex-col">
            <span className="font-medium text-foreground text-xs tabular-nums">
              {formatIsoDate(item.followUpDueDateIso)}
            </span>
            <StatusDot
              label={overdue ? "Overdue" : "Due"}
              tone={overdue ? "destructive" : "warning"}
            />
          </div>
        )
      },
    },
    {
      id: "negotiator",
      header: "Negotiator",
      cell: ({ row }) => {
        const item = row.original
        return (
          <div className="flex items-center gap-2">
            <Avatar className="size-6">
              <AvatarFallback className="text-[10px]">{item.negotiator.initials}</AvatarFallback>
            </Avatar>
            <span className="text-foreground text-xs">{item.negotiator.name}</span>
          </div>
        )
      },
    },
    {
      accessorKey: "outcome",
      header: "Outcome",
      cell: ({ row }) => {
        const item = row.original
        return (
          <div className="w-48" onClick={(event) => event.stopPropagation()}>
            <Select
              onValueChange={(value) => {
                if (isFollowUpOutcome(value)) {
                  onQuickOutcome(item, value)
                }
              }}
              value={item.outcome}
            >
              <SelectTrigger size="sm">
                <SelectValue>{FOLLOW_UP_OUTCOME_META[item.outcome].label}</SelectValue>
              </SelectTrigger>
              <SelectPopup>
                {FOLLOW_UP_OUTCOME_OPTIONS.map((option) => (
                  <SelectItem key={option} value={option}>
                    {FOLLOW_UP_OUTCOME_META[option].label}
                  </SelectItem>
                ))}
              </SelectPopup>
            </Select>
          </div>
        )
      },
    },
    {
      id: "actions",
      header: "",
      cell: ({ row }) => (
        <div className="flex items-center justify-end gap-1">
          <Button
            aria-label={`Quick peek ${row.original.applicantName}`}
            onClick={(event) => {
              event.stopPropagation()
              onSelect(row.original.id)
            }}
            size="icon-sm"
            variant="ghost"
          >
            <EyeIcon />
          </Button>
        </div>
      ),
    },
  ]
}

export function TasksScreen({
  branchId,
  onOpenProperty,
  onOpenTask,
}: TasksScreenProps): React.ReactElement {
  const navigate = useNavigate()
  const { tasks, setTasks, followUps, setFollowUps } = useAgencyWorkflows()
  const [viewMode, setViewMode] = useState<TasksViewMode>("board")
  const [boardRevision, setBoardRevision] = useState(0)
  const [boardChecklists, setBoardChecklists] = useState<Record<string, BoardChecklistItem[]>>({})
  const [activeTab, setActiveTab] = useState<string>("tasks")
  const [assigneeFilter, setAssigneeFilter] = useState<string>("all")
  const [priorityFilter, setPriorityFilter] = useState<string>("all")
  const [search, setSearch] = useState("")
  const [taskSorting, setTaskSorting] = useState<SortingState>([])
  const [followUpSorting, setFollowUpSorting] = useState<SortingState>([])
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null)
  const [selectedFollowUpId, setSelectedFollowUpId] = useState<string | null>(null)
  const [feedbackDraft, setFeedbackDraft] = useState("")
  const [outcomeDraft, setOutcomeDraft] = useState<FollowUpOutcome>("awaiting_follow_up")
  const [addOpen, setAddOpen] = useState(false)

  const [newSubject, setNewSubject] = useState("")
  const [newCategory, setNewCategory] = useState<TaskCategory>("callback")
  const [newPriority, setNewPriority] = useState<TaskPriority>("normal")
  const [newDueDate, setNewDueDate] = useState(REFERENCE_TODAY_ISO)
  const [newAssigneeName, setNewAssigneeName] = useState<string>(
    AGENCY_STAFF[0]?.name ?? "Charlotte Davies",
  )
  const [newPropertyId, setNewPropertyId] = useState<string>("none")
  const [newDescription, setNewDescription] = useState("")

  const scopedTasks = useMemo(() => {
    if (branchId === "all") return tasks
    return tasks.filter((task) => task.branchId === branchId)
  }, [branchId, tasks])

  const scopedFollowUps = useMemo(() => {
    if (branchId === "all") return followUps
    return followUps.filter((item) => item.branchId === branchId)
  }, [branchId, followUps])

  const counts = useMemo(() => {
    const openTasks = scopedTasks.filter((task) => task.dueState !== "completed")
    const overdue = openTasks.filter((task) => task.dueState === "overdue")
    const dueToday = openTasks.filter((task) => task.dueState === "today")
    const completed = scopedTasks.filter((task) => task.dueState === "completed")
    const outstandingFollowUps = scopedFollowUps.filter(
      (item) => !TERMINAL_FOLLOW_UP_OUTCOMES.includes(item.outcome),
    )
    return {
      openTasks: openTasks.length,
      overdue: overdue.length,
      dueToday: dueToday.length,
      completed: completed.length,
      followUps: scopedFollowUps.length,
      outstandingFollowUps: outstandingFollowUps.length,
    }
  }, [scopedFollowUps, scopedTasks])

  const filteredTasks = useMemo(() => {
    const query = search.trim().toLowerCase()
    return scopedTasks.filter((task) => {
      if (activeTab === "tasks" && task.dueState === "completed") return false
      if (activeTab === "overdue" && task.dueState !== "overdue") return false
      if (activeTab === "completed" && task.dueState !== "completed") return false
      if (assigneeFilter !== "all" && task.assignee.name !== assigneeFilter) return false
      if (priorityFilter !== "all" && task.priority !== priorityFilter) return false

      if (query.length > 0) {
        const haystack =
          `${task.subject} ${task.reference} ${task.linkedRecordLabel} ${task.assignee.name} ${task.description}`.toLowerCase()
        if (!haystack.includes(query)) return false
      }
      return true
    })
  }, [activeTab, assigneeFilter, priorityFilter, scopedTasks, search])

  const filteredFollowUps = useMemo(() => {
    const query = search.trim().toLowerCase()
    return scopedFollowUps.filter((item) => {
      if (assigneeFilter !== "all" && item.negotiator.name !== assigneeFilter) return false
      if (query.length > 0) {
        const haystack =
          `${item.applicantName} ${item.propertyAddress} ${item.reference} ${item.negotiator.name} ${item.feedbackNotes}`.toLowerCase()
        if (!haystack.includes(query)) return false
      }
      return true
    })
  }, [assigneeFilter, scopedFollowUps, search])

  const selectedTask = useMemo(
    () => tasks.find((task) => task.id === selectedTaskId) ?? null,
    [selectedTaskId, tasks],
  )

  const selectedFollowUp = useMemo(
    () => followUps.find((item) => item.id === selectedFollowUpId) ?? null,
    [followUps, selectedFollowUpId],
  )

  const openFollowUpDrawer = useCallback(
    (id: string) => {
      const found = followUps.find((item) => item.id === id)
      if (!found) return
      setSelectedTaskId(null)
      setSelectedFollowUpId(id)
      setOutcomeDraft(found.outcome)
      setFeedbackDraft(found.feedbackNotes)
    },
    [followUps],
  )

  const boardTasks = useMemo<BoardTask[]>(
    () =>
      scopedTasks.map((item) => ({
        id: item.id,
        title: item.subject,
        column: item.dueState,
        labels: [item.category],
        priority: toBoardPriority(item.priority),
        assignee: item.assignee.name,
        due: formatIsoDate(item.dueDateIso),
        description: item.description,
        checklist: boardChecklists[item.id] ?? buildDefaultBoardChecklist(item),
      })),
    [boardChecklists, scopedTasks],
  )

  const handleBoardTasksChange = useCallback(
    (nextBoardTasks: BoardTask[]) => {
      const existingById = new Map(tasks.map((item) => [item.id, item]))
      const movedAnnouncements: { subject: string; columnTitle: string }[] = []
      const createdRecords: TaskItem[] = []
      const updatedMap = new Map<string, TaskItem>()
      const nextChecklists: Record<string, BoardChecklistItem[]> = {}
      const assignedBranch = resolveBranchId(branchId)
      const defaultAssignee = AGENCY_STAFF[0] ?? { name: "Charlotte Davies", initials: "CD" }
      let nextRefIndex = TASK_REF_BASE + tasks.length

      for (const boardTask of nextBoardTasks) {
        if (boardTask.checklist) {
          nextChecklists[boardTask.id] = boardTask.checklist
        }

        const nextColumn: TaskDueState = isTaskDueState(boardTask.column)
          ? boardTask.column
          : "today"
        const firstValidCategory = boardTask.labels.find((label): label is TaskCategory =>
          isTaskCategory(label),
        )
        const existing = existingById.get(boardTask.id)

        if (existing) {
          const columnChanged = existing.dueState !== nextColumn
          const nextTitle = boardTask.title.trim() || existing.subject
          const nextDescription =
            boardTask.description !== undefined ? boardTask.description : existing.description
          const nextPriority = fromBoardPriority(boardTask.priority)
          const nextCategory = firstValidCategory ?? existing.category
          const nextCompletedAt =
            nextColumn === "completed"
              ? (existing.completedAt ?? REFERENCE_DATE_LABEL)
              : columnChanged
                ? null
                : existing.completedAt

          if (columnChanged) {
            movedAnnouncements.push({
              subject: nextTitle,
              columnTitle: BOARD_COLUMN_TITLES[nextColumn],
            })
          }

          updatedMap.set(existing.id, {
            ...existing,
            subject: nextTitle,
            description: nextDescription,
            priority: nextPriority,
            category: nextCategory,
            dueState: nextColumn,
            completedAt: nextCompletedAt,
          })
        } else {
          const nextRef = `TSK-${nextRefIndex}`
          nextRefIndex += 1
          const dueDateIso = addDaysToIso(
            REFERENCE_TODAY_ISO,
            BOARD_DEFAULT_DUE_OFFSET_DAYS[nextColumn],
          )
          const assignee =
            AGENCY_STAFF.find((member) => member.name === boardTask.assignee) ?? defaultAssignee
          const created: TaskItem = {
            id: boardTask.id,
            reference: nextRef,
            subject: boardTask.title.trim() || "Untitled task",
            category: firstValidCategory ?? "general",
            priority: fromBoardPriority(boardTask.priority),
            dueState: nextColumn,
            dueDateIso,
            assignee,
            branchId: assignedBranch,
            branchName: BRANCH_LABELS[assignedBranch],
            linkedPropertyId: null,
            linkedRecordLabel: "General branch queue",
            description: boardTask.description?.trim() || "Added directly from task board.",
            completedAt: nextColumn === "completed" ? REFERENCE_DATE_LABEL : null,
          }
          createdRecords.push(created)
        }
      }

      setBoardChecklists((current) => ({ ...current, ...nextChecklists }))
      setTasks((current) => {
        const mergedExisting = current.map((item) => updatedMap.get(item.id) ?? item)
        return createdRecords.length > 0 ? [...createdRecords, ...mergedExisting] : mergedExisting
      })

      for (const moved of movedAnnouncements) {
        toastManager.add({
          title: `Moved to ${moved.columnTitle}`,
          description: moved.subject,
          type: "success",
        })
      }

      for (const created of createdRecords) {
        toastManager.add({
          title: `Task ${created.reference} created`,
          description: `${created.subject} added to ${BOARD_COLUMN_TITLES[created.dueState]}.`,
          type: "success",
        })
      }
    },
    [branchId, setTasks, tasks],
  )

  const handleToggleComplete = useCallback(
    (task: TaskItem) => {
      const nextCompleted = task.dueState !== "completed"
      setTasks((current) =>
        current.map((item) =>
          item.id === task.id
            ? {
                ...item,
                dueState: computeDueState(item.dueDateIso, nextCompleted),
                completedAt: nextCompleted ? REFERENCE_DATE_LABEL : null,
              }
            : item,
        ),
      )
      setBoardRevision((current) => current + 1)
      toastManager.add({
        title: nextCompleted ? "Task completed" : "Task reopened",
        description: task.subject,
        type: "success",
      })
    },
    [setTasks],
  )

  const handleSnoozeTask = useCallback(
    (task: TaskItem, days: number) => {
      const nextIso = addDaysToIso(task.dueDateIso, days)
      setTasks((current) =>
        current.map((item) =>
          item.id === task.id
            ? {
                ...item,
                dueDateIso: nextIso,
                dueState: computeDueState(nextIso, item.dueState === "completed"),
              }
            : item,
        ),
      )
      setBoardRevision((current) => current + 1)
      toastManager.add({
        title: `Rescheduled +${days} days`,
        description: `${task.reference} now due ${formatIsoDate(nextIso)}.`,
        type: "success",
      })
    },
    [setTasks],
  )

  const handleReassignTask = (task: TaskItem, staffName: string) => {
    const member = AGENCY_STAFF.find((staff) => staff.name === staffName)
    if (!member) return
    setTasks((current) =>
      current.map((item) => (item.id === task.id ? { ...item, assignee: member } : item)),
    )
    setBoardRevision((current) => current + 1)
    toastManager.add({
      title: "Task reassigned",
      description: `${task.reference} assigned to ${member.name}.`,
      type: "success",
    })
  }

  const handleQuickFollowUpOutcome = useCallback(
    (item: EventFollowUpItem, outcome: FollowUpOutcome) => {
      setFollowUps((current) =>
        current.map((entry) =>
          entry.id === item.id ? { ...entry, outcome, updatedAt: REFERENCE_DATE_LABEL } : entry,
        ),
      )
      if (selectedFollowUpId === item.id) {
        setOutcomeDraft(outcome)
      }
      toastManager.add({
        title: "Follow-up outcome recorded",
        description: `${item.applicantName} set to ${FOLLOW_UP_OUTCOME_META[outcome].label}.`,
        type: "success",
      })
    },
    [selectedFollowUpId, setFollowUps],
  )

  const handleSaveFollowUpDetails = (event: React.FormEvent) => {
    event.preventDefault()
    if (!selectedFollowUp) return
    setFollowUps((current) =>
      current.map((entry) =>
        entry.id === selectedFollowUp.id
          ? {
              ...entry,
              outcome: outcomeDraft,
              feedbackNotes: feedbackDraft.trim(),
              updatedAt: REFERENCE_DATE_LABEL,
            }
          : entry,
      ),
    )
    toastManager.add({
      title: "Follow-up updated",
      description: `${selectedFollowUp.applicantName} marked as ${FOLLOW_UP_OUTCOME_META[outcomeDraft].label}.`,
      type: "success",
    })
  }

  const handleSnoozeFollowUp = (item: EventFollowUpItem, days: number) => {
    const nextIso = addDaysToIso(item.followUpDueDateIso, days)
    setFollowUps((current) =>
      current.map((entry) =>
        entry.id === item.id
          ? { ...entry, followUpDueDateIso: nextIso, updatedAt: REFERENCE_DATE_LABEL }
          : entry,
      ),
    )
    toastManager.add({
      title: `Follow-up snoozed +${days} days`,
      description: `Next follow-up due ${formatIsoDate(nextIso)}.`,
      type: "success",
    })
  }

  const handleCreateTask = (event: React.FormEvent) => {
    event.preventDefault()
    const trimmedSubject = newSubject.trim()
    if (!trimmedSubject) return

    const assignedBranch = resolveBranchId(branchId)
    const assignee = AGENCY_STAFF.find((member) => member.name === newAssigneeName) ?? {
      name: "Charlotte Davies",
      initials: "CD",
    }
    const propertyOpt = LINKABLE_PROPERTIES.find((item) => item.id === newPropertyId)
    const linkedPropertyId = newPropertyId === "none" ? null : newPropertyId
    const nextRef = `TSK-${TASK_REF_BASE + tasks.length}`

    const record: TaskItem = {
      id: `tsk-new-${Date.now()}`,
      reference: nextRef,
      subject: trimmedSubject,
      category: newCategory,
      priority: newPriority,
      dueState: computeDueState(newDueDate, false),
      dueDateIso: newDueDate,
      assignee,
      branchId: assignedBranch,
      branchName: BRANCH_LABELS[assignedBranch],
      linkedPropertyId,
      linkedRecordLabel:
        linkedPropertyId && propertyOpt ? propertyOpt.label : "General branch queue",
      description: newDescription.trim() || "No additional notes provided.",
      completedAt: null,
    }

    setTasks((current) => [record, ...current])
    setBoardRevision((current) => current + 1)
    toastManager.add({
      title: `Task ${nextRef} created`,
      description: `Assigned to ${assignee.name}, due ${formatIsoDate(newDueDate)}.`,
      type: "success",
    })
    setNewSubject("")
    setNewDescription("")
    setNewPropertyId("none")
    setAddOpen(false)
    setActiveTab("tasks")
    if (viewMode === "table") {
      setSelectedTaskId(record.id)
    }
  }

  const statItems: StatBandItem[] = [
    {
      id: "overdue",
      label: "Overdue tasks",
      value: counts.overdue,
      caption: "Requires immediate negotiator action",
      icon:
        counts.overdue > 0 ? <AlertCircleIcon className="size-4 text-destructive" /> : undefined,
      active: viewMode === "table" && activeTab === "overdue",
      onClick: () => {
        setViewMode("table")
        setActiveTab("overdue")
      },
    },
    {
      id: "due-today",
      label: "Due today",
      value: counts.dueToday,
      caption: `${counts.openTasks} open tasks in total`,
      active: viewMode === "table" && activeTab === "tasks",
      onClick: () => {
        setViewMode("table")
        setActiveTab("tasks")
      },
    },
    {
      id: "follow-ups",
      label: "Outstanding follow-ups",
      value: counts.outstandingFollowUps,
      caption: `${counts.followUps} recent valuations and appointments`,
      active: viewMode === "table" && activeTab === "follow_ups",
      onClick: () => {
        setViewMode("table")
        setActiveTab("follow_ups")
      },
    },
    {
      id: "completed",
      label: "Completed this week",
      value: counts.completed,
      caption: "Closed & audited diary actions",
      active: viewMode === "table" && activeTab === "completed",
      onClick: () => {
        setViewMode("table")
        setActiveTab("completed")
      },
    },
  ]

  const filterTabs: FilterTabOption[] = [
    { id: "tasks", label: "Tasks", count: counts.openTasks },
    { id: "follow_ups", label: "Event Follow-ups", count: counts.followUps },
    { id: "overdue", label: "Overdue", count: counts.overdue },
    { id: "completed", label: "Completed", count: counts.completed },
  ]

  const taskColumns = useMemo(
    () =>
      buildTaskColumns({
        onSelect: (id) => {
          setSelectedFollowUpId(null)
          setSelectedTaskId(id)
        },
        onOpenFullCase: onOpenTask,
        onToggleComplete: handleToggleComplete,
        onSnooze: handleSnoozeTask,
      }),
    [handleSnoozeTask, handleToggleComplete, onOpenTask],
  )

  const followUpColumns = useMemo(
    () =>
      buildFollowUpColumns({
        onSelect: openFollowUpDrawer,
        onQuickOutcome: handleQuickFollowUpOutcome,
      }),
    [handleQuickFollowUpOutcome, openFollowUpDrawer],
  )

  const activeFilterCount =
    (assigneeFilter !== "all" ? 1 : 0) +
    (activeTab !== "follow_ups" && priorityFilter !== "all" ? 1 : 0)

  const resetFilters = () => {
    setAssigneeFilter("all")
    setPriorityFilter("all")
    setSearch("")
  }

  return (
    <div className="flex h-full flex-col gap-5 p-6">
      <PageHeader
        actions={
          <>
            <SegmentedControl size="sm">
              <SegmentedControlItem
                aria-current={viewMode === "board" ? "page" : undefined}
                data-pressed={viewMode === "board" ? "" : undefined}
                onClick={() => {
                  setViewMode("board")
                  if (activeTab === "follow_ups") {
                    setActiveTab("tasks")
                  }
                }}
              >
                <KanbanIcon />
                Board
              </SegmentedControlItem>
              <SegmentedControlItem
                aria-current={viewMode === "table" ? "page" : undefined}
                data-pressed={viewMode === "table" ? "" : undefined}
                onClick={() => setViewMode("table")}
              >
                <TableIcon />
                Table
              </SegmentedControlItem>
            </SegmentedControl>
            <Button
              onClick={() => void navigate({ to: "/viewings", search: { tab: "follow" } })}
              size="sm"
              variant="outline"
            >
              <CalendarClockIcon />
              Viewing follow-ups
            </Button>
            <Button onClick={() => setAddOpen(true)} size="sm">
              <PlusIcon />
              New task
            </Button>
          </>
        }
        badge={
          <Badge size="sm" variant="secondary">
            {counts.openTasks + counts.outstandingFollowUps}
          </Badge>
        }
        description="Operational task queue and viewing, valuation, and appointment follow-ups across branches."
        title="Tasks & Follow-ups"
      />

      <StatBand ariaLabel="Tasks summary" items={statItems} />

      {viewMode === "board" ? (
        <div className="flex min-h-0 flex-1 flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-muted-foreground text-xs">
            <span>
              Drag cards across columns to update due status, or click any task to edit brief and
              checklist inline.
            </span>
            <Button
              onClick={() => {
                setViewMode("table")
                setActiveTab("follow_ups")
              }}
              size="xs"
              variant="outline"
            >
              <CalendarClockIcon />
              Event Follow-ups ({counts.followUps})
            </Button>
          </div>
          <KanbanBoard
            className="h-auto min-h-[580px] max-w-none flex-1"
            columns={BOARD_COLUMNS}
            key={`${branchId}-${boardRevision}`}
            labels={BOARD_LABELS}
            onTasksChange={handleBoardTasksChange}
            tasks={boardTasks}
          />
        </div>
      ) : (
        <>
          <FilterBar
            activeFilterCount={activeFilterCount}
            activeTab={activeTab}
            filters={
              <>
                <Menu>
                  <MenuTrigger
                    render={
                      <Button
                        size="sm"
                        variant={assigneeFilter !== "all" ? "secondary" : "outline"}
                      />
                    }
                  >
                    <UserIcon />
                    {assigneeFilter === "all" ? "All staff" : assigneeFilter}
                  </MenuTrigger>
                  <MenuPopup align="start" className="w-52">
                    <MenuGroup>
                      <MenuGroupLabel>Assigned negotiator</MenuGroupLabel>
                      <MenuRadioGroup onValueChange={setAssigneeFilter} value={assigneeFilter}>
                        <MenuRadioItem value="all">All staff</MenuRadioItem>
                        {AGENCY_STAFF.map((member) => (
                          <MenuRadioItem key={member.name} value={member.name}>
                            {member.name}
                          </MenuRadioItem>
                        ))}
                      </MenuRadioGroup>
                    </MenuGroup>
                  </MenuPopup>
                </Menu>

                {activeTab !== "follow_ups" && (
                  <Menu>
                    <MenuTrigger
                      render={
                        <Button
                          size="sm"
                          variant={priorityFilter !== "all" ? "secondary" : "outline"}
                        />
                      }
                    >
                      <FlagIcon />
                      {PRIORITY_FILTER_OPTIONS.find((item) => item.value === priorityFilter)
                        ?.label ?? "Priority"}
                    </MenuTrigger>
                    <MenuPopup align="start" className="w-44">
                      <MenuGroup>
                        <MenuGroupLabel>Task priority</MenuGroupLabel>
                        <MenuRadioGroup onValueChange={setPriorityFilter} value={priorityFilter}>
                          {PRIORITY_FILTER_OPTIONS.map((option) => (
                            <MenuRadioItem key={option.value} value={option.value}>
                              {option.label}
                            </MenuRadioItem>
                          ))}
                        </MenuRadioGroup>
                      </MenuGroup>
                    </MenuPopup>
                  </Menu>
                )}
              </>
            }
            onClearFilters={resetFilters}
            onSearchChange={setSearch}
            onTabChange={setActiveTab}
            search={search}
            searchPlaceholder={
              activeTab === "follow_ups"
                ? "Search applicant, property, feedback..."
                : "Search task subject, ref, property, assignee..."
            }
            tabs={filterTabs}
          />

          {activeTab === "follow_ups" ? (
            <DataTable
              activeRowId={selectedFollowUpId}
              columns={followUpColumns}
              data={filteredFollowUps}
              emptyState={{
                icon: <CalendarClockIcon />,
                title: "No event follow-ups match these filters",
                description: "Try clearing the active negotiator or search filter.",
                action: (
                  <Button onClick={resetFilters} size="sm" variant="outline">
                    Clear filters
                  </Button>
                ),
              }}
              fill
              getRowId={(row) => row.id}
              onRowClick={(row) => (onOpenTask ? onOpenTask(row.id) : openFollowUpDrawer(row.id))}
              onSortingChange={setFollowUpSorting}
              sorting={followUpSorting}
            />
          ) : (
            <DataTable
              activeRowId={selectedTaskId}
              columns={taskColumns}
              data={filteredTasks}
              emptyState={{
                icon: <CheckSquareIcon />,
                title: "No tasks match these filters",
                description: "Everything in this view is clear, or adjust your active filters.",
                action: (
                  <div className="flex items-center gap-2">
                    <Button onClick={resetFilters} size="sm" variant="outline">
                      Clear filters
                    </Button>
                    <Button onClick={() => setAddOpen(true)} size="sm">
                      <PlusIcon />
                      New task
                    </Button>
                  </div>
                ),
              }}
              fill
              getRowId={(row) => row.id}
              onRowClick={(row) => {
                if (onOpenTask) {
                  onOpenTask(row.id)
                  return
                }
                setSelectedFollowUpId(null)
                setSelectedTaskId(row.id)
              }}
              onSortingChange={setTaskSorting}
              sorting={taskSorting}
            />
          )}
        </>
      )}

      <RecordDrawer
        actions={
          selectedTask ? (
            <>
              {onOpenTask && (
                <Button
                  onClick={() => {
                    const id = selectedTask.id
                    setSelectedTaskId(null)
                    onOpenTask(id)
                  }}
                  size="sm"
                >
                  <ArrowUpRightIcon />
                  Open full case
                </Button>
              )}
              <Button
                onClick={() => handleToggleComplete(selectedTask)}
                size="sm"
                variant={onOpenTask ? "outline" : "default"}
              >
                {selectedTask.dueState === "completed" ? <RotateCcwIcon /> : <CheckCircle2Icon />}
                {selectedTask.dueState === "completed" ? "Reopen" : "Complete"}
              </Button>
              {selectedTask.dueState !== "completed" && (
                <>
                  <Button
                    onClick={() => handleSnoozeTask(selectedTask, SNOOZE_OFFSETS.shortDays)}
                    size="sm"
                    variant="outline"
                  >
                    <ClockIcon />+{SNOOZE_OFFSETS.shortDays} days
                  </Button>
                  <Button
                    onClick={() => handleSnoozeTask(selectedTask, SNOOZE_OFFSETS.weekDays)}
                    size="sm"
                    variant="outline"
                  >
                    <CalendarClockIcon />+{SNOOZE_OFFSETS.weekDays} days
                  </Button>
                </>
              )}
              {selectedTask.linkedPropertyId && (
                <Button
                  onClick={() => {
                    if (selectedTask.linkedPropertyId) {
                      onOpenProperty(selectedTask.linkedPropertyId)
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
          selectedTask ? (
            <>
              <StatusPill
                label={TASK_CATEGORY_META[selectedTask.category].label}
                tone={TASK_CATEGORY_META[selectedTask.category].tone}
              />
              <StatusPill
                label={TASK_PRIORITY_META[selectedTask.priority].label}
                tone={TASK_PRIORITY_META[selectedTask.priority].tone}
              />
              <StatusPill
                label={TASK_DUE_STATE_META[selectedTask.dueState].label}
                tone={TASK_DUE_STATE_META[selectedTask.dueState].tone}
              />
            </>
          ) : undefined
        }
        onOpenChange={(open) => {
          if (!open) setSelectedTaskId(null)
        }}
        open={selectedTask !== null}
        subtitle={
          selectedTask
            ? `${selectedTask.reference}, ${selectedTask.branchName}, due ${formatIsoDate(selectedTask.dueDateIso)}`
            : undefined
        }
        title={selectedTask?.subject ?? ""}
      >
        {selectedTask && (
          <>
            <RecordSection title="Task Details">
              <RecordMetaGrid
                items={[
                  { label: "Due date", value: formatIsoDate(selectedTask.dueDateIso) },
                  { label: "Branch", value: selectedTask.branchName },
                  { label: "Linked record", value: selectedTask.linkedRecordLabel },
                  {
                    label: "Completed",
                    value: selectedTask.completedAt ?? "Open",
                  },
                ]}
              />
            </RecordSection>

            <RecordSection title="Reassign Negotiator">
              <Select
                onValueChange={(value) => {
                  if (value) handleReassignTask(selectedTask, value)
                }}
                value={selectedTask.assignee.name}
              >
                <SelectTrigger>
                  <SelectValue>{selectedTask.assignee.name}</SelectValue>
                </SelectTrigger>
                <SelectPopup>
                  {AGENCY_STAFF.map((member) => (
                    <SelectItem key={member.name} value={member.name}>
                      {member.name}
                    </SelectItem>
                  ))}
                </SelectPopup>
              </Select>
            </RecordSection>

            <RecordSection title="Description">
              <div className="rounded-xl border bg-card p-3.5 text-foreground text-sm leading-relaxed">
                {selectedTask.description}
              </div>
            </RecordSection>
          </>
        )}
      </RecordDrawer>

      <RecordDrawer
        actions={
          selectedFollowUp ? (
            <>
              {onOpenTask && (
                <Button
                  onClick={() => {
                    const id = selectedFollowUp.id
                    setSelectedFollowUpId(null)
                    onOpenTask(id)
                  }}
                  size="sm"
                >
                  <ArrowUpRightIcon />
                  Open full case
                </Button>
              )}
              <Button
                onClick={() => onOpenProperty(selectedFollowUp.propertyId)}
                size="sm"
                variant="outline"
              >
                <Building2Icon />
                Open property
              </Button>
              <Button
                onClick={() => handleSnoozeFollowUp(selectedFollowUp, SNOOZE_OFFSETS.shortDays)}
                size="sm"
                variant="outline"
              >
                <ClockIcon />+{SNOOZE_OFFSETS.shortDays} days
              </Button>
              <Button
                onClick={() => handleSnoozeFollowUp(selectedFollowUp, SNOOZE_OFFSETS.weekDays)}
                size="sm"
                variant="outline"
              >
                <CalendarClockIcon />+{SNOOZE_OFFSETS.weekDays} days
              </Button>
            </>
          ) : undefined
        }
        badges={
          selectedFollowUp ? (
            <>
              <StatusPill
                label={selectedFollowUp.eventType}
                tone={EVENT_KIND_TONE[selectedFollowUp.eventType]}
              />
              <StatusPill
                label={FOLLOW_UP_OUTCOME_META[selectedFollowUp.outcome].label}
                tone={FOLLOW_UP_OUTCOME_META[selectedFollowUp.outcome].tone}
              />
            </>
          ) : undefined
        }
        onOpenChange={(open) => {
          if (!open) setSelectedFollowUpId(null)
        }}
        open={selectedFollowUp !== null}
        subtitle={
          selectedFollowUp
            ? `${selectedFollowUp.propertyAddress} (${selectedFollowUp.reference})`
            : undefined
        }
        title={selectedFollowUp?.applicantName ?? ""}
      >
        {selectedFollowUp && (
          <>
            <RecordSection title="Event Summary">
              <RecordMetaGrid
                items={[
                  { label: "Event type", value: selectedFollowUp.eventType },
                  { label: "Event date", value: formatIsoDate(selectedFollowUp.eventDateIso) },
                  {
                    label: "Follow-up due",
                    value: formatIsoDate(selectedFollowUp.followUpDueDateIso),
                  },
                  { label: "Negotiator", value: selectedFollowUp.negotiator.name },
                  { label: "Property", value: selectedFollowUp.propertyAddress },
                  { label: "Last updated", value: selectedFollowUp.updatedAt },
                ]}
              />
            </RecordSection>

            <RecordSection title="Record Follow-up Outcome">
              <form className="flex flex-col gap-3" onSubmit={handleSaveFollowUpDetails}>
                <Field>
                  <FieldLabel>Outcome</FieldLabel>
                  <Select
                    onValueChange={(value) => {
                      if (isFollowUpOutcome(value)) setOutcomeDraft(value)
                    }}
                    value={outcomeDraft}
                  >
                    <SelectTrigger>
                      <SelectValue>{FOLLOW_UP_OUTCOME_META[outcomeDraft].label}</SelectValue>
                    </SelectTrigger>
                    <SelectPopup>
                      {FOLLOW_UP_OUTCOME_OPTIONS.map((option) => (
                        <SelectItem key={option} value={option}>
                          {FOLLOW_UP_OUTCOME_META[option].label}
                        </SelectItem>
                      ))}
                    </SelectPopup>
                  </Select>
                </Field>
                <Field>
                  <FieldLabel>Vendor / Applicant feedback notes</FieldLabel>
                  <Textarea
                    onChange={(event) => setFeedbackDraft(event.target.value)}
                    placeholder="Record feedback or the next step..."
                    value={feedbackDraft}
                  />
                </Field>
                <div className="flex justify-end">
                  <Button size="sm" type="submit">
                    Save outcome & feedback
                  </Button>
                </div>
              </form>
            </RecordSection>
          </>
        )}
      </RecordDrawer>

      <Dialog onOpenChange={setAddOpen} open={addOpen}>
        <DialogPopup>
          <DialogHeader>
            <DialogTitle>New task</DialogTitle>
            <DialogDescription>
              Schedule a negotiator callback, compliance chase, or progression action.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCreateTask}>
            <DialogPanel className="flex flex-col gap-4">
              <Field>
                <FieldLabel>Subject</FieldLabel>
                <Input
                  onChange={(event) => setNewSubject(event.target.value)}
                  placeholder="e.g. Chase memorandum of sale sign-off"
                  required
                  value={newSubject}
                />
              </Field>

              <div className="grid grid-cols-3 gap-3">
                <Field>
                  <FieldLabel>Category</FieldLabel>
                  <Select
                    onValueChange={(value) => {
                      if (isTaskCategory(value)) setNewCategory(value)
                    }}
                    value={newCategory}
                  >
                    <SelectTrigger>
                      <SelectValue>{TASK_CATEGORY_META[newCategory].label}</SelectValue>
                    </SelectTrigger>
                    <SelectPopup>
                      {TASK_CATEGORIES.map((category) => (
                        <SelectItem key={category} value={category}>
                          {TASK_CATEGORY_META[category].label}
                        </SelectItem>
                      ))}
                    </SelectPopup>
                  </Select>
                </Field>
                <Field>
                  <FieldLabel>Priority</FieldLabel>
                  <Select
                    onValueChange={(value) => {
                      if (isTaskPriority(value)) setNewPriority(value)
                    }}
                    value={newPriority}
                  >
                    <SelectTrigger>
                      <SelectValue>{TASK_PRIORITY_META[newPriority].label}</SelectValue>
                    </SelectTrigger>
                    <SelectPopup>
                      {TASK_PRIORITIES.map((priority) => (
                        <SelectItem key={priority} value={priority}>
                          {TASK_PRIORITY_META[priority].label}
                        </SelectItem>
                      ))}
                    </SelectPopup>
                  </Select>
                </Field>
                <Field>
                  <FieldLabel>Due date</FieldLabel>
                  <Input
                    onChange={(event) => setNewDueDate(event.target.value)}
                    required
                    type="date"
                    value={newDueDate}
                  />
                </Field>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <Field>
                  <FieldLabel>Assignee</FieldLabel>
                  <Select
                    onValueChange={(value) => {
                      if (value) setNewAssigneeName(value)
                    }}
                    value={newAssigneeName}
                  >
                    <SelectTrigger>
                      <SelectValue>{newAssigneeName}</SelectValue>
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
              </div>

              <Field>
                <FieldLabel>Description</FieldLabel>
                <Textarea
                  onChange={(event) => setNewDescription(event.target.value)}
                  placeholder="Context, contact numbers, or documents required..."
                  value={newDescription}
                />
              </Field>
            </DialogPanel>
            <DialogFooter>
              <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
              <Button type="submit">Create task</Button>
            </DialogFooter>
          </form>
        </DialogPopup>
      </Dialog>
    </div>
  )
}
