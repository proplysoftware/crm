import type { BranchId, QueueItem, Task, UserId } from "@proply/contracts/appraisal"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useNavigate } from "@tanstack/react-router"
import { Schema } from "effect"
import {
  AlarmClockIcon,
  CircleCheckIcon,
  ExternalLinkIcon,
  FileSignatureIcon,
  InboxIcon,
  ScaleIcon,
} from "lucide-react"
import { useState } from "react"

import { Badge } from "@proply/ui/components/badge"
import { Button } from "@proply/ui/components/button"
import { DataTable, type DataTableColumnDef } from "@proply/ui/components/data-table"
import { Field, FieldLabel } from "@proply/ui/components/field"
import { FilterBar } from "@proply/ui/components/filter-bar"
import { ActionDialog } from "@proply/ui/components/instruction-action-dialog"
import { ErrorAlert } from "@proply/ui/components/instruction-error-alert"
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "@proply/ui/components/menu"
import { PageHeader } from "@proply/ui/components/page-header"
import { SelectField } from "@proply/ui/components/settings-select-field"
import { Switch } from "@proply/ui/components/switch"
import { Textarea } from "@proply/ui/components/textarea"
import { toastManager } from "@proply/ui/components/toast"

import { rpc } from "../../lib/rpc"
import { FORM_LIMITS, QUEUE_SNOOZE_OPTIONS } from "../instructions/shared/config"
import { describeError } from "../instructions/shared/errors"
import { describeDue, formatDate } from "../instructions/shared/format"
import { TASK_KIND_LABELS } from "../instructions/shared/labels"
import { useOpenValuation } from "../instructions/shared/navigation"
import { isoDateTimeFrom, parseBranchId } from "../instructions/shared/parse"
import { useStaffAccess } from "../instructions/shared/queries"
import { ApprovalReviewDialog } from "./approval-review"

export const QueueTab = Schema.Literals(["follow_ups", "approvals", "reapproach", "rebook"])
export type QueueTab = typeof QueueTab.Type
export const isQueueTab = Schema.is(QueueTab)
export const DEFAULT_QUEUE: QueueTab = "follow_ups"

const QUEUE_META: Record<QueueTab, { label: string; empty: string }> = {
  follow_ups: {
    label: "Follow-ups",
    empty: "No proposal follow-ups, owner replies or promises due.",
  },
  approvals: {
    label: "Approvals",
    empty: "No proposals waiting for a manager.",
  },
  reapproach: {
    label: "Re-approach",
    empty: "No deferred legs, lock-ins ending or competitor signals due.",
  },
  rebook: {
    label: "Rebook",
    empty: "No missed or cancelled visits waiting for a new time.",
  },
}

const QUEUE_ORDER: ReadonlyArray<QueueTab> = ["follow_ups", "approvals", "reapproach", "rebook"]

const ALL_BRANCHES = "all"

export interface AppraisalQueuesScreenProps {
  queue: QueueTab
  onQueueChange: (queue: QueueTab) => void
}

export function AppraisalQueuesScreen({ queue, onQueueChange }: AppraisalQueuesScreenProps) {
  const { workspace, me, staffName } = useStaffAccess()
  const [branch, setBranch] = useState<string>(ALL_BRANCHES)
  const [mineOnly, setMineOnly] = useState(false)
  const [search, setSearch] = useState("")
  const [completing, setCompleting] = useState<Task | null>(null)
  const [reviewing, setReviewing] = useState<QueueItem | null>(null)

  const branchFilter = branch === ALL_BRANCHES ? null : parseBranchId(branch)
  const branchId: BranchId | null = branchFilter?.ok ? branchFilter.value : null
  const assigneeUserId: UserId | null = mineOnly && me ? me.userId : null

  const items = useQuery({
    queryKey: ["tasks", queue, branchId, assigneeUserId],
    queryFn: () =>
      rpc.agency((client) =>
        client.QueueList({
          queue,
          ...(branchId ? { branchId } : {}),
          ...(assigneeUserId ? { assigneeUserId } : {}),
        }),
      ),
  })

  const term = search.trim().toLowerCase()
  const rows = (items.data ?? []).filter((item) => {
    if (!term) return true
    const address = item.valuation
      ? `${item.valuation.property.address.line1} ${item.valuation.property.address.postcode} ${item.valuation.reference}`
      : ""
    return `${item.task.title} ${item.task.detail ?? ""} ${address}`.toLowerCase().includes(term)
  })

  const columns = useQueueColumns({
    queue,
    staffName,
    onComplete: setCompleting,
    onReview: setReviewing,
  })

  const branchOptions = [
    { value: ALL_BRANCHES, label: "All branches" },
    ...(workspace?.branches ?? []).map((item) => ({ value: item.id, label: item.name })),
  ]

  const loadError = items.isError ? describeError(items.error) : null

  return (
    <div className="flex flex-col gap-5 p-6">
      <PageHeader
        description="Work due on valuations: follow-ups, approvals, re-approach and rebooking."
        title="Appraisal queues"
      />

      <FilterBar
        activeTab={queue}
        filters={
          <>
            <SelectField
              className="w-44"
              hideLabel
              label="Branch"
              onValueChange={setBranch}
              options={branchOptions}
              size="sm"
              value={branch}
            />
            <Field className="flex-row items-center gap-2">
              <Switch checked={mineOnly} disabled={!me} onCheckedChange={setMineOnly} />
              <FieldLabel>Assigned to me</FieldLabel>
            </Field>
          </>
        }
        onSearchChange={setSearch}
        onTabChange={(id) => {
          if (isQueueTab(id)) onQueueChange(id)
        }}
        search={search}
        searchPlaceholder="Search tasks or addresses"
        tabs={QUEUE_ORDER.map((id) => ({
          id,
          label: QUEUE_META[id].label,
          count: id === queue && items.data ? items.data.length : undefined,
        }))}
      />

      {loadError ? (
        <ErrorAlert
          message={loadError.message}
          onRetry={() => void items.refetch()}
          title={loadError.title}
        />
      ) : (
        <DataTable
          columns={columns}
          data={rows}
          emptyState={{
            icon: <InboxIcon />,
            title: "Queue is clear",
            description: QUEUE_META[queue].empty,
          }}
          getRowId={(row) => row.task.id}
          loading={items.isPending}
        />
      )}

      <CompleteTaskDialog onClose={() => setCompleting(null)} task={completing} />
      <ApprovalReviewDialog
        onOpenChange={(open) => {
          if (!open) setReviewing(null)
        }}
        open={reviewing !== null}
        title={reviewing ? reviewTitle(reviewing) : ""}
        valuationId={reviewing?.task.valuationId ?? reviewing?.valuation?.id ?? null}
      />
    </div>
  )
}

function reviewTitle(item: QueueItem): string {
  if (!item.valuation) return item.task.title
  const { address } = item.valuation.property
  return `${address.line1}, ${address.postcode}`
}

function useQueueColumns({
  queue,
  staffName,
  onComplete,
  onReview,
}: {
  queue: QueueTab
  staffName: (userId: UserId | null) => string
  onComplete: (task: Task) => void
  onReview: (item: QueueItem) => void
}): DataTableColumnDef<QueueItem>[] {
  const navigate = useNavigate()
  const openValuation = useOpenValuation()
  const queryClient = useQueryClient()
  const [now] = useState(() => new Date())

  const snooze = useMutation({
    mutationFn: async (input: { task: Task; ms: number }) => {
      const until = isoDateTimeFrom(new Date(Date.now() + input.ms))
      if (!until.ok) throw new Error("Could not work out the snooze time.")
      return rpc.agency((client) =>
        client.TaskSnooze({ taskId: input.task.id, until: until.value }),
      )
    },
    onSuccess: (task) => {
      toastManager.add({
        title: "Task snoozed",
        description: `Back on ${formatDate(task.dueAt)}`,
        type: "success",
      })
      void queryClient.invalidateQueries({ queryKey: ["tasks"] })
    },
    onError: (error) => {
      const view = describeError(error)
      toastManager.add({ title: view.title, description: view.message, type: "error" })
    },
  })

  return [
    {
      id: "task",
      header: "Task",
      cell: ({ row }) => {
        const { task } = row.original
        return (
          <div className="flex min-w-0 max-w-md flex-col gap-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-medium">{task.title}</span>
              {task.urgent && (
                <Badge size="sm" variant="error">
                  Urgent
                </Badge>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge size="sm" variant="secondary">
                {TASK_KIND_LABELS[task.kind]}
              </Badge>
              {task.legKind && (
                <Badge size="sm" variant="outline">
                  {task.legKind === "sales" ? "Sales leg" : "Lettings leg"}
                </Badge>
              )}
            </div>
            {task.detail && (
              <p className="line-clamp-2 whitespace-normal text-muted-foreground text-xs">
                {task.detail}
              </p>
            )}
          </div>
        )
      },
    },
    {
      id: "property",
      header: "Property",
      cell: ({ row }) => {
        const { valuation } = row.original
        if (!valuation) return <span className="text-muted-foreground">Not linked</span>
        return (
          <div className="flex flex-col">
            <span>{valuation.property.address.line1}</span>
            <span className="text-muted-foreground text-xs">
              {valuation.property.address.postcode}
            </span>
          </div>
        )
      },
    },
    {
      id: "due",
      header: "Due",
      accessorFn: (row) => row.task.dueAt,
      cell: ({ row }) => {
        const due = describeDue(row.original.task.dueAt, now)
        return (
          <span
            className={due.overdue ? "font-medium text-destructive-foreground" : "tabular-nums"}
          >
            {due.label}
          </span>
        )
      },
    },
    {
      id: "assignee",
      header: "Assignee",
      cell: ({ row }) => staffName(row.original.task.assigneeUserId),
    },
    {
      id: "actions",
      header: "",
      cell: ({ row }) => {
        const item = row.original
        const { task } = item
        const valuationId = task.valuationId ?? item.valuation?.id ?? null
        return (
          <div className="flex items-center justify-end gap-1.5">
            {queue === "approvals" && task.kind === "approval_request" ? (
              <Button onClick={() => onReview(item)} size="xs">
                <ScaleIcon />
                Review
              </Button>
            ) : (
              <Button onClick={() => onComplete(task)} size="xs" variant="outline">
                <CircleCheckIcon />
                Done
              </Button>
            )}
            <Menu>
              <MenuTrigger
                render={
                  <Button aria-label={`Snooze ${task.title}`} size="icon-xs" variant="ghost" />
                }
              >
                <AlarmClockIcon />
              </MenuTrigger>
              <MenuPopup align="end" className="w-44">
                {QUEUE_SNOOZE_OPTIONS.map((option) => (
                  <MenuItem key={option.id} onClick={() => snooze.mutate({ task, ms: option.ms })}>
                    {option.label}
                  </MenuItem>
                ))}
              </MenuPopup>
            </Menu>
            {valuationId && (
              <Button
                aria-label="Open valuation"
                onClick={() => openValuation(valuationId)}
                size="icon-xs"
                variant="ghost"
              >
                <ExternalLinkIcon />
              </Button>
            )}
            {task.instructionId && (
              <Button
                aria-label="Open instruction"
                onClick={() => {
                  const instructionId = task.instructionId
                  if (instructionId) {
                    void navigate({
                      to: "/instructions/$instructionId",
                      params: { instructionId },
                    })
                  }
                }}
                size="icon-xs"
                variant="ghost"
              >
                <FileSignatureIcon />
              </Button>
            )}
          </div>
        )
      },
    },
  ]
}

function CompleteTaskDialog({ task, onClose }: { task: Task | null; onClose: () => void }) {
  const queryClient = useQueryClient()
  const [note, setNote] = useState("")

  const complete = useMutation({
    mutationFn: (input: { task: Task; note: string }) =>
      rpc.agency((client) =>
        client.TaskComplete({
          taskId: input.task.id,
          ...(input.note ? { note: input.note } : {}),
        }),
      ),
    onSuccess: () => {
      toastManager.add({ title: "Task done", type: "success" })
      void queryClient.invalidateQueries({ queryKey: ["tasks"] })
      setNote("")
      onClose()
    },
  })

  const error = complete.isError ? describeError(complete.error) : null

  return (
    <ActionDialog
      description={task?.title}
      error={error}
      onOpenChange={(open) => {
        if (!open) {
          complete.reset()
          onClose()
        }
      }}
      onSubmit={() => {
        if (task) complete.mutate({ task, note: note.trim() })
      }}
      open={task !== null}
      pending={complete.isPending}
      submitLabel="Mark done"
      title="Complete task"
    >
      <Field>
        <FieldLabel>Note</FieldLabel>
        <Textarea
          maxLength={FORM_LIMITS.longText}
          onChange={(event) => setNote(event.target.value)}
          placeholder="Optional. What happened?"
          rows={3}
          value={note}
        />
      </Field>
    </ActionDialog>
  )
}
