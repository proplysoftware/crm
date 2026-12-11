import type {
  ComplianceHold,
  Instruction,
  NominatedOfficerDecision,
  UserId,
  Verification,
} from "@proply/contracts/appraisal"
import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query"
import { useNavigate } from "@tanstack/react-router"
import { LockIcon, ShieldAlertIcon, ShieldCheckIcon } from "lucide-react"
import { useState } from "react"

import { Badge } from "@proply/ui/components/badge"
import { Button } from "@proply/ui/components/button"
import { DataTable, type DataTableColumnDef } from "@proply/ui/components/data-table"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@proply/ui/components/empty"
import { Field, FieldLabel } from "@proply/ui/components/field"
import { FilterBar } from "@proply/ui/components/filter-bar"
import {
  ActionDialog,
  type ActionDialogError,
} from "@proply/ui/components/instruction-action-dialog"
import { ErrorAlert } from "@proply/ui/components/instruction-error-alert"
import { PageHeader } from "@proply/ui/components/page-header"
import { RecordDrawer, RecordMetaGrid, RecordSection } from "@proply/ui/components/record-drawer"
import { SelectField } from "@proply/ui/components/settings-select-field"
import { Skeleton } from "@proply/ui/components/skeleton"
import { Spinner } from "@proply/ui/components/spinner"
import { StatusPill } from "@proply/ui/components/status-dot"
import { Textarea } from "@proply/ui/components/textarea"
import { toastManager } from "@proply/ui/components/toast"

import { rpc } from "../../lib/rpc"
import { instructionListQuery, verificationsQuery } from "../instructions/queries"
import { FORM_LIMITS } from "../instructions/shared/config"
import { describeError, isForbidden } from "../instructions/shared/errors"
import { formatDate, formatDateTime } from "../instructions/shared/format"
import {
  HOLD_STATUS_META,
  labelOptions,
  OFFICER_DECISION_LABELS,
  PROVIDER_LABELS,
  SANCTIONS_OUTCOME_LABELS,
  SUBJECT_ROLE_LABELS,
  VERIFICATION_STATUS_META,
} from "../instructions/shared/labels"
import { useStaffAccess } from "../instructions/shared/queries"

type HoldsTab = "active" | "sanctions" | "closed"

const TABS: ReadonlyArray<{ id: HoldsTab; label: string }> = [
  { id: "active", label: "Active holds" },
  { id: "sanctions", label: "Sanctions reviews" },
  { id: "closed", label: "Closed holds" },
]

const OPEN_INSTRUCTION_STATUSES = new Set<Instruction["status"]>([
  "draft",
  "contract_sent",
  "owner_checks",
  "pre_marketing",
  "active",
])

function isHoldsTab(value: string): value is HoldsTab {
  return TABS.some((tab) => tab.id === value)
}

function holdsQueryKey(tab: "active" | "closed") {
  return ["complianceHold", tab] as const
}

export function ComplianceHoldsScreen() {
  const { workspace, isNominatedOfficer } = useStaffAccess()
  if (!workspace) {
    return (
      <div className="flex items-center gap-2 p-6 text-muted-foreground text-sm">
        <Spinner className="size-4" />
        Loading
      </div>
    )
  }
  if (!isNominatedOfficer) return <ForbiddenState />
  return <OfficerHoldsScreen />
}

function ForbiddenState() {
  return (
    <div className="p-6">
      <Empty className="rounded-2xl border bg-card py-20">
        <EmptyMedia variant="icon">
          <LockIcon />
        </EmptyMedia>
        <EmptyHeader>
          <EmptyTitle>Nominated officer only</EmptyTitle>
          <EmptyDescription>
            Ask an admin if you need access. To raise a concern, use Report a concern on the
            instruction.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    </div>
  )
}

function OfficerHoldsScreen() {
  const [tab, setTab] = useState<HoldsTab>("active")
  return (
    <div className="flex flex-col gap-5 p-6">
      <PageHeader
        badge={
          <Badge size="sm" variant="warning">
            Restricted
          </Badge>
        }
        description="Internal reports, sanctions matches and decisions. Nothing here is shown to other staff or owners."
        title="Compliance holds"
      />
      <FilterBar
        activeTab={tab}
        onTabChange={(id) => {
          if (isHoldsTab(id)) setTab(id)
        }}
        tabs={TABS.map((item) => ({ id: item.id, label: item.label }))}
      />
      {tab === "sanctions" ? <SanctionsReviews /> : <HoldsTable key={tab} tab={tab} />}
    </div>
  )
}

function buildHoldColumns(
  referenceOf: (instructionId: string) => string,
  staffName: (userId: UserId) => string,
): DataTableColumnDef<ComplianceHold>[] {
  return [
    {
      id: "created",
      header: "Reported",
      accessorFn: (row) => row.createdAt,
      cell: ({ row }) => (
        <span className="tabular-nums">{formatDateTime(row.original.createdAt)}</span>
      ),
    },
    {
      id: "instruction",
      header: "Instruction",
      cell: ({ row }) => (
        <span className="font-mono text-xs">{referenceOf(row.original.instructionId)}</span>
      ),
    },
    {
      id: "reporter",
      header: "Reported by",
      cell: ({ row }) => staffName(row.original.reportedByUserId),
    },
    {
      id: "status",
      header: "Status",
      cell: ({ row }) => {
        const meta = HOLD_STATUS_META[row.original.status]
        return <StatusPill label={meta.label} tone={meta.tone} />
      },
    },
    {
      id: "decision",
      header: "Decision",
      cell: ({ row }) =>
        row.original.decision ? (
          <span className="whitespace-normal text-sm">
            {OFFICER_DECISION_LABELS[row.original.decision]}
          </span>
        ) : (
          <span className="text-muted-foreground">Not decided</span>
        ),
    },
  ]
}

function HoldsTable({ tab }: { tab: "active" | "closed" }) {
  const { staffName } = useStaffAccess()
  const [selected, setSelected] = useState<ComplianceHold | null>(null)
  const holds = useQuery({
    queryKey: holdsQueryKey(tab),
    queryFn: () =>
      rpc.agency((client) =>
        client.ComplianceListHolds(tab === "active" ? { status: "active" } : {}),
      ),
  })
  const instructions = useQuery(instructionListQuery)
  const referenceOf = (holdInstructionId: string) =>
    instructions.data?.find((item) => item.id === holdInstructionId)?.reference ?? "Instruction"

  const rows = (holds.data ?? []).filter((hold) =>
    tab === "active" ? hold.status === "active" : hold.status !== "active",
  )

  if (holds.isError) {
    if (isForbidden(holds.error)) return <ForbiddenState />
    const error = describeError(holds.error)
    return (
      <ErrorAlert
        message={error.message}
        onRetry={() => void holds.refetch()}
        title={error.title}
      />
    )
  }

  const columns = buildHoldColumns(referenceOf, staffName)

  return (
    <>
      <DataTable
        columns={columns}
        data={rows}
        emptyState={{
          icon: <ShieldCheckIcon />,
          title: tab === "active" ? "No active holds" : "No closed holds",
          description:
            tab === "active"
              ? "Reports from staff appear here."
              : "Released and declined holds appear here.",
        }}
        getRowId={(row) => row.id}
        loading={holds.isPending}
        onRowClick={setSelected}
      />
      <HoldDrawer
        hold={selected}
        instructionReference={selected ? referenceOf(selected.instructionId) : ""}
        onClose={() => setSelected(null)}
        onUpdated={setSelected}
      />
    </>
  )
}

function decisionsFor(hold: ComplianceHold): NominatedOfficerDecision[] {
  if (hold.status !== "active") return []
  if (hold.decision === "sar_filed_seek_consent") return ["consent_granted", "consent_refused"]
  return ["no_grounds", "sar_filed_seek_consent", "sar_filed_stop"]
}

function HoldDrawer({
  hold,
  instructionReference,
  onClose,
  onUpdated,
}: {
  hold: ComplianceHold | null
  instructionReference: string
  onClose: () => void
  onUpdated: (hold: ComplianceHold) => void
}) {
  const navigate = useNavigate()
  const { staffName } = useStaffAccess()
  return (
    <RecordDrawer
      actions={
        hold ? (
          <Button
            onClick={() =>
              void navigate({
                to: "/instructions/$instructionId",
                params: { instructionId: hold.instructionId },
              })
            }
            size="sm"
            variant="outline"
          >
            Open instruction
          </Button>
        ) : undefined
      }
      badges={
        hold ? (
          <StatusPill
            label={HOLD_STATUS_META[hold.status].label}
            tone={HOLD_STATUS_META[hold.status].tone}
          />
        ) : undefined
      }
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
      open={hold !== null}
      subtitle={hold ? `Reported ${formatDateTime(hold.createdAt)}` : undefined}
      title={instructionReference || "Compliance hold"}
    >
      {hold && (
        <>
          <RecordMetaGrid
            items={[
              { label: "Reported by", value: staffName(hold.reportedByUserId) },
              { label: "Consent requested", value: formatDateTime(hold.consentRequestedAt, "No") },
              {
                label: "Decision",
                value: hold.decision ? OFFICER_DECISION_LABELS[hold.decision] : "Not decided",
              },
              { label: "Closed", value: formatDateTime(hold.closedAt, "Open") },
            ]}
          />
          <RecordSection title="Report">
            <p className="whitespace-pre-wrap rounded-xl border bg-card p-3.5 text-sm">
              {hold.reportText}
            </p>
          </RecordSection>
          {hold.decisionNote && (
            <RecordSection title="Decision note">
              <p className="whitespace-pre-wrap rounded-xl border bg-card p-3.5 text-sm">
                {hold.decisionNote}
              </p>
            </RecordSection>
          )}
          <DecisionForm
            hold={hold}
            key={`${hold.id}-${hold.decision ?? "none"}`}
            onUpdated={onUpdated}
          />
          <RecordSection title="Checks on this instruction">
            <InstructionVerifications instructionId={hold.instructionId} />
          </RecordSection>
        </>
      )}
    </RecordDrawer>
  )
}

function DecisionForm({
  hold,
  onUpdated,
}: {
  hold: ComplianceHold
  onUpdated: (hold: ComplianceHold) => void
}) {
  const queryClient = useQueryClient()
  const options = decisionsFor(hold)
  const [decision, setDecision] = useState<NominatedOfficerDecision | null>(options[0] ?? null)
  const [note, setNote] = useState("")
  const [invalid, setInvalid] = useState(false)

  const decide = useMutation({
    mutationFn: (input: { decision: NominatedOfficerDecision; note: string }) =>
      rpc.agency((client) =>
        client.ComplianceDecide({ holdId: hold.id, decision: input.decision, note: input.note }),
      ),
    onSuccess: (next) => {
      toastManager.add({ title: "Decision recorded", type: "success" })
      void queryClient.invalidateQueries({ queryKey: ["complianceHold"] })
      void queryClient.invalidateQueries({ queryKey: ["instruction"] })
      onUpdated(next)
    },
  })

  if (options.length === 0 || decision === null) return null
  const error: ActionDialogError | null = invalid
    ? { title: "Add a note for the restricted record." }
    : decide.isError
      ? describeError(decide.error)
      : null

  return (
    <RecordSection title="Decision">
      <div className="flex flex-col gap-3 rounded-xl border bg-card p-3.5">
        <SelectField
          label="Decision"
          onValueChange={setDecision}
          options={labelOptions(OFFICER_DECISION_LABELS, options)}
          value={decision}
        />
        <Field>
          <FieldLabel>Note</FieldLabel>
          <Textarea
            maxLength={FORM_LIMITS.longText}
            onChange={(event) => setNote(event.target.value)}
            placeholder="Reasons, SAR reference, NCA contact"
            rows={4}
            value={note}
          />
        </Field>
        {error && <ErrorAlert items={error.items} message={error.message} title={error.title} />}
        <div className="flex justify-end">
          <Button
            loading={decide.isPending}
            onClick={() => {
              const text = note.trim()
              setInvalid(!text)
              if (text) decide.mutate({ decision, note: text })
            }}
            size="sm"
            variant={
              decision === "sar_filed_stop" || decision === "consent_refused"
                ? "destructive"
                : "default"
            }
          >
            Record decision
          </Button>
        </div>
      </div>
    </RecordSection>
  )
}

function InstructionVerifications({ instructionId }: { instructionId: Instruction["id"] }) {
  const verifications = useQuery(verificationsQuery(instructionId))
  const [reviewing, setReviewing] = useState<Verification | null>(null)

  if (verifications.isPending) return <Skeleton className="h-16 w-full" />
  if (verifications.isError) {
    const error = describeError(verifications.error)
    return <ErrorAlert message={error.message} title={error.title} />
  }
  if (verifications.data.length === 0) {
    return <p className="text-muted-foreground text-sm">No checks requested yet.</p>
  }
  return (
    <>
      <ul className="flex flex-col gap-2">
        {verifications.data.map((verification) => (
          <RestrictedVerificationRow
            key={verification.id}
            onReview={setReviewing}
            verification={verification}
          />
        ))}
      </ul>
      <SanctionsReviewDialog onClose={() => setReviewing(null)} verification={reviewing} />
    </>
  )
}

function RestrictedVerificationRow({
  verification,
  onReview,
}: {
  verification: Verification
  onReview: (verification: Verification) => void
}) {
  const [open, setOpen] = useState(false)
  const detail = useQuery({
    queryKey: ["verification", "detail", verification.id],
    queryFn: () =>
      rpc.agency((client) =>
        client.ComplianceGetVerificationDetail({ verificationId: verification.id }),
      ),
    enabled: open,
  })
  const meta = VERIFICATION_STATUS_META[verification.status]

  return (
    <li className="flex flex-col gap-2 rounded-xl border bg-card p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-medium text-sm">{verification.partyName}</span>
          <Badge size="sm" variant="secondary">
            {SUBJECT_ROLE_LABELS[verification.subjectRole]}
          </Badge>
          <StatusPill label={meta.label} tone={meta.tone} />
          {verification.pepFlag && (
            <Badge size="sm" variant="warning">
              PEP
            </Badge>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          {verification.status === "sanctions_review" && (
            <Button onClick={() => onReview(verification)} size="xs">
              Review match
            </Button>
          )}
          <Button onClick={() => setOpen((current) => !current)} size="xs" variant="ghost">
            {open ? "Hide detail" : "Restricted detail"}
          </Button>
        </div>
      </div>
      {open &&
        (detail.isPending ? (
          <Skeleton className="h-10 w-full" />
        ) : detail.isError ? (
          <ErrorAlert message={describeError(detail.error).message} title="Could not load detail" />
        ) : (
          <RecordMetaGrid
            items={[
              { label: "Sanctions", value: SANCTIONS_OUTCOME_LABELS[detail.data.sanctions] },
              { label: "Provider", value: PROVIDER_LABELS[verification.provider] },
              { label: "Report file", value: detail.data.reportDocumentName ?? "None" },
              { label: "Completed", value: formatDate(verification.completedAt, "Not yet") },
              ...(detail.data.providerSummary
                ? [{ label: "Summary", value: detail.data.providerSummary }]
                : []),
            ]}
          />
        ))}
    </li>
  )
}

function buildSanctionsColumns(
  referenceOf: (instructionId: Verification["instructionId"]) => string,
  onReview: (verification: Verification) => void,
): DataTableColumnDef<Verification>[] {
  return [
    {
      id: "person",
      header: "Person",
      cell: ({ row }) => (
        <div className="flex flex-col">
          <span className="font-medium">{row.original.partyName}</span>
          <span className="text-muted-foreground text-xs">
            {SUBJECT_ROLE_LABELS[row.original.subjectRole]}
          </span>
        </div>
      ),
    },
    {
      id: "instruction",
      header: "Instruction",
      cell: ({ row }) => (
        <span className="font-mono text-xs">{referenceOf(row.original.instructionId)}</span>
      ),
    },
    {
      id: "provider",
      header: "Provider",
      cell: ({ row }) => PROVIDER_LABELS[row.original.provider],
    },
    {
      id: "created",
      header: "Requested",
      cell: ({ row }) => <span className="tabular-nums">{formatDate(row.original.createdAt)}</span>,
    },
    {
      id: "actions",
      header: "",
      cell: ({ row }) => (
        <div className="flex justify-end">
          <Button onClick={() => onReview(row.original)} size="xs">
            Review match
          </Button>
        </div>
      ),
    },
  ]
}

function SanctionsReviews() {
  const instructions = useQuery(instructionListQuery)
  const open = (instructions.data ?? []).filter((item) =>
    OPEN_INSTRUCTION_STATUSES.has(item.status),
  )
  const lists = useQueries({
    queries: open.map((item) => verificationsQuery(item.id)),
  })
  const [reviewing, setReviewing] = useState<Verification | null>(null)

  const loading = instructions.isPending || lists.some((item) => item.isPending)
  const failure = instructions.error ?? lists.find((item) => item.isError)?.error ?? null
  const rows = lists
    .flatMap((item) => item.data ?? [])
    .filter((verification) => verification.status === "sanctions_review")
  const referenceOf = (id: Verification["instructionId"]) =>
    open.find((item) => item.id === id)?.reference ?? "Instruction"

  if (failure) {
    if (isForbidden(failure)) return <ForbiddenState />
    const error = describeError(failure)
    return (
      <ErrorAlert
        message={error.message}
        onRetry={() => void instructions.refetch()}
        title={error.title}
      />
    )
  }

  const columns = buildSanctionsColumns(referenceOf, setReviewing)

  return (
    <>
      <DataTable
        columns={columns}
        data={rows}
        emptyState={{
          icon: <ShieldAlertIcon />,
          title: "No possible matches",
          description: "Checks with a possible sanctions match appear here.",
        }}
        getRowId={(row) => row.id}
        loading={loading}
      />
      <SanctionsReviewDialog onClose={() => setReviewing(null)} verification={reviewing} />
    </>
  )
}

type MatchOutcome = "false_positive" | "confirmed"

const MATCH_OUTCOME_LABELS: Record<MatchOutcome, string> = {
  false_positive: "False positive, clear the check",
  confirmed: "Confirmed match, stop all dealing",
}

function SanctionsReviewDialog({
  verification,
  onClose,
}: {
  verification: Verification | null
  onClose: () => void
}) {
  const queryClient = useQueryClient()
  const [outcome, setOutcome] = useState<MatchOutcome>("false_positive")
  const [note, setNote] = useState("")
  const [invalid, setInvalid] = useState(false)

  const detail = useQuery({
    queryKey: ["verification", "detail", verification?.id ?? "none"],
    queryFn: () =>
      verification
        ? rpc.agency((client) =>
            client.ComplianceGetVerificationDetail({ verificationId: verification.id }),
          )
        : Promise.resolve(null),
    enabled: verification !== null,
  })

  const review = useMutation({
    mutationFn: (input: { verification: Verification; confirmed: boolean; note: string }) =>
      rpc.agency((client) =>
        client.ComplianceReviewSanctions({
          verificationId: input.verification.id,
          confirmed: input.confirmed,
          note: input.note,
        }),
      ),
    onSuccess: () => {
      toastManager.add({ title: "Review recorded", type: "success" })
      void queryClient.invalidateQueries({ queryKey: ["verification"] })
      void queryClient.invalidateQueries({ queryKey: ["instruction"] })
      setNote("")
      onClose()
    },
  })

  return (
    <ActionDialog
      description={
        outcome === "confirmed"
          ? "The instruction is declined. Report to OFSI and freeze any funds held. Never tell the owner why."
          : "The check continues as clear."
      }
      destructive={outcome === "confirmed"}
      error={
        invalid
          ? { title: "Record how you reached this decision." }
          : review.isError
            ? describeError(review.error)
            : null
      }
      onOpenChange={(open) => {
        if (!open) {
          review.reset()
          onClose()
        }
      }}
      onSubmit={() => {
        const text = note.trim()
        setInvalid(!text)
        if (text && verification) {
          review.mutate({ verification, confirmed: outcome === "confirmed", note: text })
        }
      }}
      open={verification !== null}
      pending={review.isPending}
      submitLabel="Record review"
      title={verification ? `Sanctions review: ${verification.partyName}` : "Sanctions review"}
    >
      {detail.data && (
        <RecordMetaGrid
          items={[
            { label: "Screening", value: SANCTIONS_OUTCOME_LABELS[detail.data.sanctions] },
            { label: "Report file", value: detail.data.reportDocumentName ?? "None" },
            ...(detail.data.providerSummary
              ? [{ label: "Summary", value: detail.data.providerSummary }]
              : []),
          ]}
        />
      )}
      {detail.isError && (
        <ErrorAlert message={describeError(detail.error).message} title="Could not load detail" />
      )}
      <SelectField
        label="Outcome"
        onValueChange={setOutcome}
        options={labelOptions(MATCH_OUTCOME_LABELS, ["false_positive", "confirmed"])}
        value={outcome}
      />
      <Field>
        <FieldLabel>Note</FieldLabel>
        <Textarea
          maxLength={FORM_LIMITS.longText}
          onChange={(event) => setNote(event.target.value)}
          placeholder="Identifiers compared, lists checked, OFSI reference"
          rows={4}
          value={note}
        />
      </Field>
    </ActionDialog>
  )
}
