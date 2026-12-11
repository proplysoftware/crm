import {
  ArrowUpRightIcon,
  Building2Icon,
  CalendarClockIcon,
  CalendarPlusIcon,
  CheckCircle2Icon,
  CheckSquareIcon,
  ClockIcon,
  MessageSquarePlusIcon,
  PlusIcon,
  RotateCcwIcon,
  SaveIcon,
  UserCheckIcon,
} from "lucide-react"
import type React from "react"
import { useMemo, useState } from "react"
import { Badge } from "@proply/ui/components/badge"
import { Button } from "@proply/ui/components/button"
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
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@proply/ui/components/empty"
import { Field, FieldLabel } from "@proply/ui/components/field"
import { Input } from "@proply/ui/components/input"
import {
  RecordActivity,
  type RecordActivityEntry,
  RecordOverview,
  RecordPerson,
  type RecordProperty,
} from "@proply/ui/components/record-overview"
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "@proply/ui/components/select"
import { StatusPill, type StatusTone } from "@proply/ui/components/status-dot"
import {
  type Task as CardTask,
  type TaskPriority as CardTaskPriority,
  TaskCard,
  type TaskCardAction,
  type TaskPerson,
  type TaskTone,
} from "@proply/ui/components/task-card"
import { Textarea } from "@proply/ui/components/textarea"
import { toastManager } from "@proply/ui/components/toast"
import { TooltipProvider } from "@proply/ui/components/tooltip"
import { cn } from "@proply/ui/lib/utils"
import { AGENCY_STAFF } from "../data/people"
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
  type TaskItem,
  type TaskPriority,
} from "../data/tasks"
import { useAgencyWorkflows } from "../state/agency-store"

export interface TaskDetailScreenProps {
  taskId: string
  onBack: () => void
  onOpenProperty: (propertyId: string) => void
}

type TaskDetailTab = "overview" | "activity"

interface ChecklistStep {
  id: string
  label: string
  done: boolean
}

const TASK_DETAIL_CONFIG = {
  todayLabel: "09 Dec 2026",
  duplicateRefBase: 350,
  tooltipDelayMs: 300,
  localNoonHour: 12,
} as const

const STAFF_TONES: readonly TaskTone[] = ["violet", "sky", "emerald", "amber", "rose"] as const

const TASK_CARD_PEOPLE: TaskPerson[] = AGENCY_STAFF.map((member, index) => ({
  id: member.name,
  name: member.name,
  initials: member.initials,
  tone: STAFF_TONES[index % STAFF_TONES.length] ?? "slate",
}))

const CATEGORY_CARD_TONES: Record<TaskCategory, TaskTone> = {
  callback: "sky",
  document_chase: "amber",
  compliance_renewal: "rose",
  offer_chase: "violet",
  tenancy_admin: "emerald",
  general: "slate",
}

const TASK_PRIORITIES: readonly TaskPriority[] = ["urgent", "high", "normal", "low"] as const

const TERMINAL_OUTCOMES: readonly FollowUpOutcome[] = [
  "made_offer",
  "not_interested",
  "no_show",
] as const

const DEFAULT_CHECKLIST_BY_CATEGORY: Record<TaskCategory, readonly string[]> = {
  callback: [
    "Review linked property and client history",
    "Place outbound call and confirm key preferences",
    "Log call outcome and diarise follow-up",
  ],
  document_chase: [
    "Verify outstanding compliance or legal items",
    "Send written chase with upload link to client",
    "Check received file and attach to property record",
  ],
  compliance_renewal: [
    "Check certificate expiry and statutory notice window",
    "Instruct accredited contractor and confirm access",
    "Upload renewed certificate and issue copy to tenant",
  ],
  offer_chase: [
    "Verify buyer funding and proof of deposit",
    "Confirm chain position and solicitor instruction",
    "Present formal position to vendor",
  ],
  tenancy_admin: [
    "Confirm tenancy clauses and statutory notice dates",
    "Serve documentation to landlord and tenant",
    "Update deposit and rent schedule records",
  ],
  general: [
    "Confirm scope and linked record details",
    "Coordinate with assigned branch negotiator",
    "Record completion summary",
  ],
}

function isTaskDetailTab(value: string): value is TaskDetailTab {
  return value === "overview" || value === "activity"
}

function isTaskPriority(value: string | null): value is TaskPriority {
  return value !== null && TASK_PRIORITIES.some((item) => item === value)
}

function buildInitialChecklist(task: TaskItem): ChecklistStep[] {
  const isDone = task.dueState === "completed"
  return DEFAULT_CHECKLIST_BY_CATEGORY[task.category].map((label, index) => ({
    id: `${task.id}-step-${index + 1}`,
    label,
    done: isDone || index === 0,
  }))
}

function buildInitialTaskActivity(task: TaskItem): RecordActivityEntry[] {
  const entries: RecordActivityEntry[] = []
  if (task.completedAt) {
    entries.push({
      id: `tact-done-${task.id}`,
      who: task.assignee.name,
      initials: task.assignee.initials,
      tone: "success",
      text: "marked task complete",
      detail: task.linkedRecordLabel,
      time: task.completedAt,
    })
  }
  entries.push({
    id: `tact-created-${task.id}`,
    who: task.assignee.name,
    initials: task.assignee.initials,
    tone: TASK_CATEGORY_META[task.category].tone,
    text: `opened ${task.reference} (${TASK_CATEGORY_META[task.category].label})`,
    detail: `Due ${formatIsoDate(task.dueDateIso)} for ${task.linkedRecordLabel}`,
    time: formatIsoDate(task.dueDateIso),
  })
  return entries
}

function parseIsoToLocalDate(iso: string): Date {
  const parts = iso.split("-").map((segment) => Number.parseInt(segment, 10))
  const year = parts[0] ?? 2026
  const month = parts[1] ?? 12
  const day = parts[2] ?? 9
  return new Date(year, month - 1, day, TASK_DETAIL_CONFIG.localNoonHour, 0, 0)
}

function formatLocalDateToIso(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, "0")
  const day = String(date.getDate()).padStart(2, "0")
  return `${year}-${month}-${day}`
}

function toCardPriority(priority: TaskPriority): CardTaskPriority {
  if (priority === "normal") return "medium"
  return priority
}

const REFERENCE_TODAY_DATE = parseIsoToLocalDate(REFERENCE_TODAY_ISO)

function TaskItemDetailView({
  task,
  onBack,
  onOpenProperty,
}: {
  task: TaskItem
  onBack: () => void
  onOpenProperty: (propertyId: string) => void
}): React.ReactElement {
  const { tasks, setTasks } = useAgencyWorkflows()
  const [tab, setTab] = useState<TaskDetailTab>("overview")
  const [cardRevision, setCardRevision] = useState(0)
  const [checklist, setChecklist] = useState<ChecklistStep[]>(() => buildInitialChecklist(task))
  const [newStepLabel, setNewStepLabel] = useState("")
  const [activity, setActivity] = useState<RecordActivityEntry[]>(() =>
    buildInitialTaskActivity(task),
  )
  const [noteDraft, setNoteDraft] = useState("")

  const [descriptionDraft, setDescriptionDraft] = useState(task.description)
  const [priorityDraft, setPriorityDraft] = useState<TaskPriority>(task.priority)
  const [assigneeDraft, setAssigneeDraft] = useState(task.assignee.name)
  const [dueDateDraft, setDueDateDraft] = useState(task.dueDateIso)
  const [reassignOpen, setReassignOpen] = useState(false)
  const [reassignTarget, setReassignTarget] = useState(task.assignee.name)

  const dueMeta = TASK_DUE_STATE_META[task.dueState]
  const priorityMeta = TASK_PRIORITY_META[task.priority]
  const categoryMeta = TASK_CATEGORY_META[task.category]
  const isCompleted = task.dueState === "completed"

  const taskCardModel = useMemo<CardTask>(
    () => ({
      id: task.reference,
      title: task.subject,
      priority: toCardPriority(task.priority),
      labels: [{ name: categoryMeta.label, tone: CATEGORY_CARD_TONES[task.category] }],
      assignees: [task.assignee.name],
      checklist: checklist.map((step) => ({
        id: step.id,
        text: step.label,
        done: step.done,
      })),
      due: parseIsoToLocalDate(task.dueDateIso),
      comments: activity.length,
    }),
    [
      activity.length,
      categoryMeta.label,
      checklist,
      task.assignee.name,
      task.category,
      task.dueDateIso,
      task.priority,
      task.reference,
      task.subject,
    ],
  )

  function updateTask(updater: (current: TaskItem) => TaskItem): void {
    setTasks((list) => list.map((item) => (item.id === task.id ? updater(item) : item)))
  }

  function appendActivity(text: string, detail?: string, tone?: StatusTone): void {
    setActivity((current) => [
      {
        id: `tact-${Date.now()}`,
        who: task.assignee.name,
        initials: task.assignee.initials,
        tone: tone ?? categoryMeta.tone,
        text,
        detail,
        time: "Just now",
      },
      ...current,
    ])
  }

  function handleToggleComplete(): void {
    const nextCompleted = !isCompleted
    updateTask((current) => ({
      ...current,
      dueState: computeDueState(current.dueDateIso, nextCompleted),
      completedAt: nextCompleted ? TASK_DETAIL_CONFIG.todayLabel : null,
    }))
    if (nextCompleted) {
      setChecklist((current) => current.map((step) => ({ ...step, done: true })))
    }
    setCardRevision((current) => current + 1)
    appendActivity(
      nextCompleted ? "marked task complete" : "reopened task",
      task.linkedRecordLabel,
      nextCompleted ? "success" : "warning",
    )
    toastManager.add({
      title: nextCompleted ? "Task completed" : "Task reopened",
      description: task.subject,
      type: "success",
    })
  }

  function handleSnooze(days: number): void {
    const nextIso = addDaysToIso(task.dueDateIso, days)
    updateTask((current) => ({
      ...current,
      dueDateIso: nextIso,
      dueState: computeDueState(nextIso, current.dueState === "completed"),
    }))
    setDueDateDraft(nextIso)
    setCardRevision((current) => current + 1)
    appendActivity(`snoozed due date by +${days} days`, `Now due ${formatIsoDate(nextIso)}`)
    toastManager.add({
      title: `Snoozed +${days} days`,
      description: `${task.reference} now due ${formatIsoDate(nextIso)}.`,
      type: "success",
    })
  }

  function handleConfirmReassign(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault()
    const member = AGENCY_STAFF.find((staff) => staff.name === reassignTarget)
    if (!member) return
    updateTask((current) => ({ ...current, assignee: member }))
    setAssigneeDraft(member.name)
    setCardRevision((current) => current + 1)
    appendActivity(`reassigned task to ${member.name}`)
    toastManager.add({
      title: "Task reassigned",
      description: `${task.reference} assigned to ${member.name}.`,
      type: "success",
    })
    setReassignOpen(false)
  }

  function handleSaveBrief(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault()
    const member = AGENCY_STAFF.find((staff) => staff.name === assigneeDraft) ?? task.assignee
    updateTask((current) => ({
      ...current,
      description: descriptionDraft.trim() || current.description,
      priority: priorityDraft,
      assignee: member,
      dueDateIso: dueDateDraft || current.dueDateIso,
      dueState: computeDueState(
        dueDateDraft || current.dueDateIso,
        current.dueState === "completed",
      ),
    }))
    setCardRevision((current) => current + 1)
    appendActivity(
      "updated task brief and schedule",
      `${TASK_PRIORITY_META[priorityDraft].label} priority, due ${formatIsoDate(dueDateDraft)}`,
    )
    toastManager.add({
      title: "Task details saved",
      description: `${task.reference} updated.`,
      type: "success",
    })
  }

  function handleAddChecklistStep(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault()
    const trimmed = newStepLabel.trim()
    if (!trimmed) return
    setChecklist((current) => [
      ...current,
      { id: `step-${Date.now()}`, label: trimmed, done: false },
    ])
    setNewStepLabel("")
    setCardRevision((current) => current + 1)
  }

  function handleTaskCardChange(updated: CardTask): void {
    if (updated.checklist) {
      const nextSteps: ChecklistStep[] = updated.checklist.map((item) => ({
        id: item.id,
        label: item.text,
        done: item.done,
      }))
      setChecklist(nextSteps)
    }

    let nextAssignee = task.assignee
    if (updated.assignees && updated.assignees.length > 0) {
      const addedOrLatest =
        updated.assignees.find((name) => name !== task.assignee.name) ?? updated.assignees[0]
      const matched = AGENCY_STAFF.find((member) => member.name === addedOrLatest)
      if (matched && matched.name !== task.assignee.name) {
        nextAssignee = matched
        setAssigneeDraft(matched.name)
        appendActivity(`reassigned task to ${matched.name}`)
        toastManager.add({
          title: "Assignee updated",
          description: `${task.reference} assigned to ${matched.name}.`,
          type: "success",
        })
      }
    }

    let nextDueDateIso = task.dueDateIso
    if (updated.due instanceof Date && !Number.isNaN(updated.due.getTime())) {
      const iso = formatLocalDateToIso(updated.due)
      if (iso !== task.dueDateIso) {
        nextDueDateIso = iso
        setDueDateDraft(iso)
        appendActivity("rescheduled task due date", `Now due ${formatIsoDate(iso)}`)
        toastManager.add({
          title: "Due date updated",
          description: `${task.reference} due ${formatIsoDate(iso)}.`,
          type: "success",
        })
      }
    }

    if (nextAssignee.name !== task.assignee.name || nextDueDateIso !== task.dueDateIso) {
      updateTask((current) => ({
        ...current,
        assignee: nextAssignee,
        dueDateIso: nextDueDateIso,
        dueState: computeDueState(nextDueDateIso, current.dueState === "completed"),
      }))
    }
  }

  function handleTaskCardAction(action: TaskCardAction): void {
    if (action === "copy-link") {
      toastManager.add({
        title: "Task link copied",
        description: `${task.reference} copied to clipboard.`,
        type: "success",
      })
      return
    }

    if (action === "duplicate") {
      const duplicateRef = `TSK-${TASK_DETAIL_CONFIG.duplicateRefBase + tasks.length}`
      const copyRecord: TaskItem = {
        ...task,
        id: `tsk-dup-${Date.now()}`,
        reference: duplicateRef,
        subject: `${task.subject} (Copy)`,
        dueState: computeDueState(task.dueDateIso, false),
        completedAt: null,
      }
      setTasks((current) => [copyRecord, ...current])
      appendActivity(`duplicated task as ${duplicateRef}`)
      toastManager.add({
        title: `Task ${duplicateRef} created`,
        description: `Duplicated from ${task.reference}.`,
        type: "success",
      })
      return
    }

    if (action === "archive") {
      updateTask((current) => ({
        ...current,
        dueState: "completed",
        completedAt: TASK_DETAIL_CONFIG.todayLabel,
      }))
      appendActivity("archived task", task.linkedRecordLabel, "success")
      toastManager.add({
        title: "Task archived",
        description: `${task.reference} marked complete and archived.`,
        type: "success",
      })
      return
    }

    if (action === "restore") {
      updateTask((current) => ({
        ...current,
        dueState: computeDueState(current.dueDateIso, false),
        completedAt: null,
      }))
      appendActivity("restored task from archive", task.linkedRecordLabel, "warning")
      toastManager.add({
        title: "Task restored",
        description: `${task.reference} returned to active queue.`,
        type: "success",
      })
    }
  }

  function handleAddNote(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault()
    const trimmed = noteDraft.trim()
    if (!trimmed) return
    appendActivity("added a task note", trimmed)
    setNoteDraft("")
    toastManager.add({
      title: "Note logged",
      description: `Added to ${task.reference} timeline.`,
      type: "success",
    })
  }

  const asideProperties: RecordProperty[] = [
    { label: "Due state", value: <StatusPill label={dueMeta.label} tone={dueMeta.tone} /> },
    {
      label: "Priority",
      value: <StatusPill label={priorityMeta.label} tone={priorityMeta.tone} />,
    },
    {
      label: "Category",
      value: <StatusPill label={categoryMeta.label} tone={categoryMeta.tone} />,
    },
    {
      label: "Assignee",
      value: (
        <>
          <RecordPerson initials={task.assignee.initials} tone={categoryMeta.tone} />
          <span className="truncate">{task.assignee.name}</span>
        </>
      ),
    },
    {
      label: "Due date",
      value: <span className="tabular-nums text-xs">{formatIsoDate(task.dueDateIso)}</span>,
    },
    {
      label: "Property",
      value: task.linkedPropertyId ? (
        <Button
          className="h-auto px-0 text-xs"
          onClick={() => {
            if (task.linkedPropertyId) onOpenProperty(task.linkedPropertyId)
          }}
          size="xs"
          variant="link"
        >
          <span className="truncate">{task.linkedRecordLabel}</span>
          <ArrowUpRightIcon className="size-3 shrink-0" />
        </Button>
      ) : (
        <span className="truncate text-muted-foreground text-xs">{task.linkedRecordLabel}</span>
      ),
    },
    {
      label: "Branch",
      value: (
        <span className="inline-flex h-6 items-center rounded-md border px-2 text-xs">
          {task.branchName}
        </span>
      ),
    },
  ]

  return (
    <>
      <RecordOverview
        actions={
          <>
            <Button onClick={handleToggleComplete} size="sm">
              {isCompleted ? <RotateCcwIcon /> : <CheckCircle2Icon />}
              {isCompleted ? "Reopen Task" : "Mark Complete"}
            </Button>
            {!isCompleted && (
              <>
                <Button
                  onClick={() => handleSnooze(SNOOZE_OFFSETS.shortDays)}
                  size="sm"
                  variant="outline"
                >
                  <ClockIcon />
                  Snooze +{SNOOZE_OFFSETS.shortDays} Days
                </Button>
                <Button
                  onClick={() => handleSnooze(SNOOZE_OFFSETS.weekDays)}
                  size="sm"
                  variant="outline"
                >
                  <CalendarClockIcon />
                  Snooze +{SNOOZE_OFFSETS.weekDays} Days
                </Button>
              </>
            )}
            <Button
              onClick={() => {
                setReassignTarget(task.assignee.name)
                setReassignOpen(true)
              }}
              size="sm"
              variant="outline"
            >
              <UserCheckIcon />
              Reassign
            </Button>
          </>
        }
        activeTab={tab}
        asideFooter={
          isCompleted ? (
            <>
              <div className="font-medium text-foreground">Completed</div>
              Closed on {task.completedAt ?? TASK_DETAIL_CONFIG.todayLabel} by {task.assignee.name}.
            </>
          ) : (
            <>
              <div className="font-medium text-foreground">
                {task.dueState === "overdue" ? "Overdue action" : "Next up"}
              </div>
              {task.assignee.name} to complete {task.reference} by {formatIsoDate(task.dueDateIso)}.
            </>
          )
        }
        asideHeader={
          <div className="flex flex-wrap items-center gap-1.5">
            <StatusPill label={dueMeta.label} tone={dueMeta.tone} />
            <StatusPill label={priorityMeta.label} tone={priorityMeta.tone} />
          </div>
        }
        back={{ label: "Tasks & Follow-ups", onClick: onBack }}
        badges={
          <>
            <StatusPill label={dueMeta.label} tone={dueMeta.tone} />
            <StatusPill label={priorityMeta.label} tone={priorityMeta.tone} />
            <StatusPill label={categoryMeta.label} tone={categoryMeta.tone} />
            <Badge className="font-mono" size="sm" variant="outline">
              {task.reference}
            </Badge>
            <span className="text-muted-foreground text-xs">{task.branchName}</span>
          </>
        }
        onTabChange={(id) => {
          if (isTaskDetailTab(id)) {
            setTab(id)
          }
        }}
        properties={asideProperties}
        summary={task.linkedRecordLabel}
        tabs={[
          { id: "overview", label: "Overview" },
          { id: "activity", label: "Activity", count: activity.length },
        ]}
        title={task.subject}
      >
        {tab === "overview" && (
          <>
            <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
              <div className="flex flex-col gap-3">
                <TooltipProvider delay={TASK_DETAIL_CONFIG.tooltipDelayMs}>
                  <TaskCard
                    className="max-w-none"
                    defaultExpanded
                    key={`${task.id}-${cardRevision}`}
                    now={REFERENCE_TODAY_DATE}
                    onAction={handleTaskCardAction}
                    onChange={handleTaskCardChange}
                    people={TASK_CARD_PEOPLE}
                    task={taskCardModel}
                  />
                </TooltipProvider>

                <form className="flex gap-2" onSubmit={handleAddChecklistStep}>
                  <Input
                    onChange={(event) => setNewStepLabel(event.target.value)}
                    placeholder="Add a checklist step..."
                    size="sm"
                    value={newStepLabel}
                  />
                  <Button
                    disabled={newStepLabel.trim().length === 0}
                    size="sm"
                    type="submit"
                    variant="outline"
                  >
                    <PlusIcon />
                    Add step
                  </Button>
                </form>
              </div>

              <section className="flex flex-col gap-4 rounded-2xl border bg-card p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted">
                      <Building2Icon className="size-4 text-muted-foreground" />
                    </div>
                    <div className="flex min-w-0 flex-col">
                      <span className="text-muted-foreground text-xs">Linked record</span>
                      <span className="truncate font-medium text-foreground text-sm">
                        {task.linkedRecordLabel}
                      </span>
                      <span className="text-muted-foreground text-xs">{task.branchName}</span>
                    </div>
                  </div>
                  {task.linkedPropertyId && (
                    <Button
                      onClick={() => {
                        if (task.linkedPropertyId) onOpenProperty(task.linkedPropertyId)
                      }}
                      size="xs"
                      variant="outline"
                    >
                      Open property
                      <ArrowUpRightIcon />
                    </Button>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-3 border-t pt-3 text-xs">
                  <div className="flex flex-col gap-0.5">
                    <span className="text-muted-foreground">Due date</span>
                    <span className="font-medium text-foreground tabular-nums">
                      {formatIsoDate(task.dueDateIso)}
                    </span>
                  </div>
                  <div className="flex flex-col gap-0.5">
                    <span className="text-muted-foreground">Status</span>
                    <span className="font-medium text-foreground">{dueMeta.label}</span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 border-t pt-3">
                  <Button onClick={handleToggleComplete} size="xs">
                    {isCompleted ? <RotateCcwIcon /> : <CheckCircle2Icon />}
                    {isCompleted ? "Reopen" : "Complete"}
                  </Button>
                  {!isCompleted && (
                    <>
                      <Button
                        onClick={() => handleSnooze(SNOOZE_OFFSETS.shortDays)}
                        size="xs"
                        variant="outline"
                      >
                        <ClockIcon />+{SNOOZE_OFFSETS.shortDays} days
                      </Button>
                      <Button
                        onClick={() => handleSnooze(SNOOZE_OFFSETS.weekDays)}
                        size="xs"
                        variant="outline"
                      >
                        <CalendarClockIcon />+{SNOOZE_OFFSETS.weekDays} days
                      </Button>
                    </>
                  )}
                  <Button
                    onClick={() => {
                      setReassignTarget(task.assignee.name)
                      setReassignOpen(true)
                    }}
                    size="xs"
                    variant="outline"
                  >
                    <UserCheckIcon />
                    Reassign
                  </Button>
                </div>
              </section>
            </div>

            <section className="flex flex-col gap-3 rounded-xl border bg-card p-4">
              <h2 className="font-heading font-semibold text-sm text-foreground">
                Task Brief & Scheduling
              </h2>
              <form className="flex flex-col gap-4" onSubmit={handleSaveBrief}>
                <Field>
                  <FieldLabel>Description & instructions</FieldLabel>
                  <Textarea
                    onChange={(event) => setDescriptionDraft(event.target.value)}
                    value={descriptionDraft}
                  />
                </Field>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <Field>
                    <FieldLabel>Priority</FieldLabel>
                    <Select
                      onValueChange={(value) => {
                        if (isTaskPriority(value)) setPriorityDraft(value)
                      }}
                      value={priorityDraft}
                    >
                      <SelectTrigger size="sm">
                        <SelectValue>{TASK_PRIORITY_META[priorityDraft].label}</SelectValue>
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
                    <FieldLabel>Assignee</FieldLabel>
                    <Select
                      onValueChange={(value) => {
                        if (value) setAssigneeDraft(value)
                      }}
                      value={assigneeDraft}
                    >
                      <SelectTrigger size="sm">
                        <SelectValue>{assigneeDraft}</SelectValue>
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
                    <FieldLabel>Due date</FieldLabel>
                    <Input
                      onChange={(event) => setDueDateDraft(event.target.value)}
                      size="sm"
                      type="date"
                      value={dueDateDraft}
                    />
                  </Field>
                </div>

                <div className="flex justify-end">
                  <Button size="sm" type="submit">
                    <SaveIcon />
                    Save Changes
                  </Button>
                </div>
              </form>
            </section>
          </>
        )}

        {tab === "activity" && (
          <div className="flex flex-col gap-6">
            <section className="flex flex-col gap-3 rounded-xl border bg-card p-4">
              <h2 className="font-heading font-semibold text-sm text-foreground">Add Task Note</h2>
              <form className="flex flex-col gap-3" onSubmit={handleAddNote}>
                <Textarea
                  onChange={(event) => setNoteDraft(event.target.value)}
                  placeholder="Record progress updates, client messages, or handovers..."
                  value={noteDraft}
                />
                <div className="flex justify-end">
                  <Button disabled={noteDraft.trim().length === 0} size="sm" type="submit">
                    <MessageSquarePlusIcon />
                    Add note
                  </Button>
                </div>
              </form>
            </section>

            <RecordActivity
              empty="No activity logged yet."
              entries={activity}
              title="Task Activity Timeline"
            />
          </div>
        )}
      </RecordOverview>

      <Dialog onOpenChange={setReassignOpen} open={reassignOpen}>
        <DialogPopup>
          <DialogHeader>
            <DialogTitle>Reassign task</DialogTitle>
            <DialogDescription>
              Transfer {task.reference} to another negotiator or property manager.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleConfirmReassign}>
            <DialogPanel className="flex flex-col gap-4">
              <Field>
                <FieldLabel>Assigned staff member</FieldLabel>
                <Select
                  onValueChange={(value) => {
                    if (value) setReassignTarget(value)
                  }}
                  value={reassignTarget}
                >
                  <SelectTrigger>
                    <SelectValue>{reassignTarget}</SelectValue>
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
            </DialogPanel>
            <DialogFooter>
              <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
              <Button type="submit">Confirm reassignment</Button>
            </DialogFooter>
          </form>
        </DialogPopup>
      </Dialog>
    </>
  )
}

function FollowUpItemDetailView({
  followUp,
  onBack,
  onOpenProperty,
}: {
  followUp: EventFollowUpItem
  onBack: () => void
  onOpenProperty: (propertyId: string) => void
}): React.ReactElement {
  const { setFollowUps } = useAgencyWorkflows()
  const [tab, setTab] = useState<TaskDetailTab>("overview")
  const [outcomeDraft, setOutcomeDraft] = useState<FollowUpOutcome>(followUp.outcome)
  const [feedbackDraft, setFeedbackDraft] = useState(followUp.feedbackNotes)
  const [noteDraft, setNoteDraft] = useState("")
  const [activity, setActivity] = useState<RecordActivityEntry[]>(() => [
    {
      id: `fuact-init-${followUp.id}`,
      who: followUp.negotiator.name,
      initials: followUp.negotiator.initials,
      tone: EVENT_KIND_TONE[followUp.eventType],
      text: `logged ${followUp.eventType.toLowerCase()} with ${followUp.applicantName}`,
      detail: `Current outcome: ${FOLLOW_UP_OUTCOME_META[followUp.outcome].label} at ${followUp.propertyAddress}`,
      time: followUp.updatedAt,
    },
  ])

  const outcomeMeta = FOLLOW_UP_OUTCOME_META[followUp.outcome]
  const eventTone = EVENT_KIND_TONE[followUp.eventType]

  function updateFollowUp(updater: (current: EventFollowUpItem) => EventFollowUpItem): void {
    setFollowUps((list) => list.map((item) => (item.id === followUp.id ? updater(item) : item)))
  }

  function appendActivity(text: string, detail?: string, tone?: StatusTone): void {
    setActivity((current) => [
      {
        id: `fuact-${Date.now()}`,
        who: followUp.negotiator.name,
        initials: followUp.negotiator.initials,
        tone: tone ?? eventTone,
        text,
        detail,
        time: "Just now",
      },
      ...current,
    ])
  }

  function handleSaveOutcomeAndFeedback(): void {
    const trimmedNotes = feedbackDraft.trim()
    updateFollowUp((current) => ({
      ...current,
      outcome: outcomeDraft,
      feedbackNotes: trimmedNotes,
      updatedAt: TASK_DETAIL_CONFIG.todayLabel,
    }))
    appendActivity(
      `recorded outcome "${FOLLOW_UP_OUTCOME_META[outcomeDraft].label}"`,
      trimmedNotes || followUp.propertyAddress,
      FOLLOW_UP_OUTCOME_META[outcomeDraft].tone,
    )
    toastManager.add({
      title: "Outcome & feedback saved",
      description: `${followUp.applicantName} set to ${FOLLOW_UP_OUTCOME_META[outcomeDraft].label}.`,
      type: "success",
    })
  }

  function handleReschedulePlusTwoDays(): void {
    const nextIso = addDaysToIso(followUp.followUpDueDateIso, SNOOZE_OFFSETS.shortDays)
    updateFollowUp((current) => ({
      ...current,
      followUpDueDateIso: nextIso,
      updatedAt: TASK_DETAIL_CONFIG.todayLabel,
    }))
    appendActivity(
      `rescheduled follow-up by +${SNOOZE_OFFSETS.shortDays} days`,
      `Next follow-up due ${formatIsoDate(nextIso)}`,
    )
    toastManager.add({
      title: `Rescheduled +${SNOOZE_OFFSETS.shortDays} days`,
      description: `Follow-up now due ${formatIsoDate(nextIso)}.`,
      type: "success",
    })
  }

  function handleBookFurtherViewing(): void {
    setOutcomeDraft("further_viewing")
    updateFollowUp((current) => ({
      ...current,
      outcome: "further_viewing",
      updatedAt: TASK_DETAIL_CONFIG.todayLabel,
    }))
    appendActivity(
      `requested a further viewing for ${followUp.applicantName}`,
      followUp.propertyAddress,
      "info",
    )
    toastManager.add({
      title: "Further viewing logged",
      description: `Diary slot request recorded for ${followUp.applicantName} at ${followUp.propertyAddress}.`,
      type: "success",
    })
  }

  function handleAddNote(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault()
    const trimmed = noteDraft.trim()
    if (!trimmed) return
    appendActivity("logged follow-up note", trimmed)
    setNoteDraft("")
    toastManager.add({
      title: "Follow-up note saved",
      description: `Added to ${followUp.reference} timeline.`,
      type: "success",
    })
  }

  const asideProperties: RecordProperty[] = [
    { label: "Event type", value: <StatusPill label={followUp.eventType} tone={eventTone} /> },
    { label: "Outcome", value: <StatusPill label={outcomeMeta.label} tone={outcomeMeta.tone} /> },
    {
      label: "Client",
      value: <span className="truncate font-medium text-xs">{followUp.applicantName}</span>,
    },
    {
      label: "Property",
      value: (
        <Button
          className="h-auto px-0 text-xs"
          onClick={() => onOpenProperty(followUp.propertyId)}
          size="xs"
          variant="link"
        >
          <span className="truncate">{followUp.propertyAddress}</span>
          <ArrowUpRightIcon className="size-3 shrink-0" />
        </Button>
      ),
    },
    {
      label: "Negotiator",
      value: (
        <>
          <RecordPerson initials={followUp.negotiator.initials} tone={eventTone} />
          <span className="truncate">{followUp.negotiator.name}</span>
        </>
      ),
    },
    {
      label: "Event date",
      value: <span className="tabular-nums text-xs">{formatIsoDate(followUp.eventDateIso)}</span>,
    },
    {
      label: "Follow-up due",
      value: (
        <span className="tabular-nums text-xs">{formatIsoDate(followUp.followUpDueDateIso)}</span>
      ),
    },
  ]

  return (
    <RecordOverview
      actions={
        <>
          <Button onClick={handleSaveOutcomeAndFeedback} size="sm">
            <SaveIcon />
            Save Outcome & Feedback
          </Button>
          <Button onClick={handleReschedulePlusTwoDays} size="sm" variant="outline">
            <ClockIcon />
            Reschedule Follow-up +2d
          </Button>
          <Button onClick={handleBookFurtherViewing} size="sm" variant="outline">
            <CalendarPlusIcon />
            Book Further Viewing
          </Button>
        </>
      }
      activeTab={tab}
      asideFooter={
        <>
          <div className="font-medium text-foreground">Next up</div>
          {TERMINAL_OUTCOMES.includes(followUp.outcome)
            ? `Outcome closed as ${outcomeMeta.label}. Share feedback summary with the owner.`
            : `Capture structured feedback from ${followUp.applicantName} by ${formatIsoDate(followUp.followUpDueDateIso)}.`}
        </>
      }
      asideHeader={
        <div className="flex flex-wrap items-center gap-1.5">
          <StatusPill label={followUp.eventType} tone={eventTone} />
          <StatusPill label={outcomeMeta.label} tone={outcomeMeta.tone} />
        </div>
      }
      back={{ label: "Tasks & Follow-ups", onClick: onBack }}
      badges={
        <>
          <StatusPill label={followUp.eventType} tone={eventTone} />
          <StatusPill label={outcomeMeta.label} tone={outcomeMeta.tone} />
          <Badge className="font-mono" size="sm" variant="outline">
            {followUp.reference}
          </Badge>
          <span className="text-muted-foreground text-xs">{followUp.branchName}</span>
        </>
      }
      onTabChange={(id) => {
        if (isTaskDetailTab(id)) {
          setTab(id)
        }
      }}
      properties={asideProperties}
      summary={`${followUp.eventType} on ${formatIsoDate(followUp.eventDateIso)} at ${followUp.propertyAddress} with ${followUp.negotiator.name}.`}
      tabs={[
        { id: "overview", label: "Outcome & Feedback" },
        { id: "activity", label: "Activity", count: activity.length },
      ]}
      title={`${followUp.eventType} Follow-up for ${followUp.applicantName}`}
    >
      {tab === "overview" && (
        <>
          <section className="grid grid-cols-2 gap-3 rounded-xl border bg-card p-4 sm:grid-cols-4">
            <div className="flex flex-col gap-0.5">
              <span className="text-muted-foreground text-xs">Event date</span>
              <span className="font-medium text-foreground text-sm tabular-nums">
                {formatIsoDate(followUp.eventDateIso)}
              </span>
            </div>
            <div className="flex flex-col gap-0.5">
              <span className="text-muted-foreground text-xs">Follow-up due</span>
              <span className="font-medium text-foreground text-sm tabular-nums">
                {formatIsoDate(followUp.followUpDueDateIso)}
              </span>
            </div>
            <div className="flex flex-col gap-0.5">
              <span className="text-muted-foreground text-xs">Negotiator</span>
              <span className="truncate font-medium text-foreground text-sm">
                {followUp.negotiator.name}
              </span>
            </div>
            <div className="flex flex-col gap-0.5">
              <span className="text-muted-foreground text-xs">Current outcome</span>
              <div className="pt-0.5">
                <StatusPill
                  label={FOLLOW_UP_OUTCOME_META[outcomeDraft].label}
                  tone={FOLLOW_UP_OUTCOME_META[outcomeDraft].tone}
                />
              </div>
            </div>
          </section>

          <section className="flex flex-col gap-4 rounded-xl border bg-card p-4">
            <div className="flex flex-col gap-1">
              <h2 className="font-heading font-semibold text-sm text-foreground">
                UK Event Follow-up Outcome (11-Value Standard)
              </h2>
              <p className="text-muted-foreground text-xs">
                Select the applicant or client position and save structured feedback for the
                vendor/landlord report.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {FOLLOW_UP_OUTCOME_OPTIONS.map((option) => {
                const meta = FOLLOW_UP_OUTCOME_META[option]
                const active = outcomeDraft === option
                return (
                  <button
                    className={cn(
                      "flex cursor-pointer items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left text-xs transition-colors",
                      active
                        ? "border-foreground bg-accent font-medium text-foreground"
                        : "bg-background text-muted-foreground hover:bg-accent/50 hover:text-foreground",
                    )}
                    key={option}
                    onClick={() => setOutcomeDraft(option)}
                    type="button"
                  >
                    <span className="truncate">{meta.label}</span>
                    {active && <CheckCircle2Icon className="size-3.5 shrink-0 text-foreground" />}
                  </button>
                )
              })}
            </div>

            <Field>
              <FieldLabel>
                {followUp.eventType === "Valuation"
                  ? "Vendor Valuation Feedback & Fee Discussion"
                  : "Applicant Viewing Feedback & Next Steps"}
              </FieldLabel>
              <Textarea
                onChange={(event) => setFeedbackDraft(event.target.value)}
                placeholder="Record comments on price, layout, condition, chain status, or next viewing..."
                value={feedbackDraft}
              />
            </Field>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
              <span className="text-muted-foreground text-xs">
                Selected outcome:{" "}
                <strong className="font-medium text-foreground">
                  {FOLLOW_UP_OUTCOME_META[outcomeDraft].label}
                </strong>
              </span>
              <Button onClick={handleSaveOutcomeAndFeedback} size="sm">
                <SaveIcon />
                Save Outcome & Feedback
              </Button>
            </div>
          </section>
        </>
      )}

      {tab === "activity" && (
        <div className="flex flex-col gap-6">
          <section className="flex flex-col gap-3 rounded-xl border bg-card p-4">
            <h2 className="font-heading font-semibold text-sm text-foreground">
              Add Follow-up Note
            </h2>
            <form className="flex flex-col gap-3" onSubmit={handleAddNote}>
              <Textarea
                onChange={(event) => setNoteDraft(event.target.value)}
                placeholder="Log vendor feedback call, voicemail left, or second-viewing availability..."
                value={noteDraft}
              />
              <div className="flex justify-end">
                <Button disabled={noteDraft.trim().length === 0} size="sm" type="submit">
                  <MessageSquarePlusIcon />
                  Add note
                </Button>
              </div>
            </form>
          </section>

          <RecordActivity
            empty="No follow-up activity logged yet."
            entries={activity}
            title="Follow-up Activity Timeline"
          />
        </div>
      )}
    </RecordOverview>
  )
}

export function TaskDetailScreen({
  taskId,
  onBack,
  onOpenProperty,
}: TaskDetailScreenProps): React.ReactElement {
  const { tasks, followUps } = useAgencyWorkflows()
  const task = tasks.find((item) => item.id === taskId) ?? null
  const followUp = followUps.find((item) => item.id === taskId) ?? null

  if (task) {
    return (
      <TaskItemDetailView
        key={task.id}
        onBack={onBack}
        onOpenProperty={onOpenProperty}
        task={task}
      />
    )
  }

  if (followUp) {
    return (
      <FollowUpItemDetailView
        followUp={followUp}
        key={followUp.id}
        onBack={onBack}
        onOpenProperty={onOpenProperty}
      />
    )
  }

  return (
    <div className="p-6">
      <Empty className="rounded-2xl border bg-card py-20">
        <EmptyMedia variant="icon">
          <CheckSquareIcon />
        </EmptyMedia>
        <EmptyHeader>
          <EmptyTitle>Task or follow-up not found</EmptyTitle>
          <EmptyDescription>
            This item may have been removed or the reference link is out of date.
          </EmptyDescription>
        </EmptyHeader>
        <Button onClick={onBack} size="sm">
          Back to Tasks & Follow-ups
        </Button>
      </Empty>
    </div>
  )
}
