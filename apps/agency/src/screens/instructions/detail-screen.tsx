import type { Instruction } from "@proply/contracts/appraisal"
import { useMutation, useQuery } from "@tanstack/react-query"
import { BanIcon, FileSignatureIcon, MessageSquareWarningIcon } from "lucide-react"
import { useState } from "react"

import { Badge } from "@proply/ui/components/badge"
import { Button } from "@proply/ui/components/button"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@proply/ui/components/empty"
import { Field, FieldDescription, FieldLabel } from "@proply/ui/components/field"
import { ActionDialog } from "@proply/ui/components/instruction-action-dialog"
import { ErrorAlert } from "@proply/ui/components/instruction-error-alert"
import { RecordOverview } from "@proply/ui/components/record-overview"
import { Skeleton } from "@proply/ui/components/skeleton"
import { StatusPill } from "@proply/ui/components/status-dot"
import { Textarea } from "@proply/ui/components/textarea"
import { toastManager } from "@proply/ui/components/toast"

import { rpc } from "../../lib/rpc"
import {
  ComplianceHoldBanner,
  ContractPanel,
  InstructionStatusTrack,
  isTerminal,
  RevokeDialog,
} from "./contract-panel"
import { ListingPanel } from "./listing-panel"
import { OwnerChecksPanel } from "./owner-checks-panel"
import { instructionQuery, linkedValuationQuery } from "./queries"
import { FORM_LIMITS } from "./shared/config"
import { describeError } from "./shared/errors"
import { formatDate, formatDateTime } from "./shared/format"
import { INSTRUCTION_KIND_LABELS, INSTRUCTION_STATUS_META } from "./shared/labels"
import { useOpenValuation } from "./shared/navigation"
import { parseInstructionId } from "./shared/parse"
import { useStaffAccess } from "./shared/queries"

type DetailTab = "overview" | "checks" | "listing"

const TABS: ReadonlyArray<{ id: DetailTab; label: string }> = [
  { id: "overview", label: "Overview" },
  { id: "checks", label: "Owner checks" },
  { id: "listing", label: "Listing" },
]

function isDetailTab(value: string): value is DetailTab {
  return TABS.some((tab) => tab.id === value)
}

export interface InstructionDetailScreenProps {
  instructionId: string
  onBack: () => void
}

export function InstructionDetailScreen({ instructionId, onBack }: InstructionDetailScreenProps) {
  const parsed = parseInstructionId(instructionId)
  if (!parsed.ok) return <NotFound onBack={onBack} />
  return <InstructionDetailLoader instructionId={parsed.value} onBack={onBack} />
}

function NotFound({ onBack }: { onBack: () => void }) {
  return (
    <div className="p-6">
      <Empty className="rounded-2xl border bg-card py-20">
        <EmptyMedia variant="icon">
          <FileSignatureIcon />
        </EmptyMedia>
        <EmptyHeader>
          <EmptyTitle>Instruction not found</EmptyTitle>
          <EmptyDescription>It may have been removed or the link is wrong.</EmptyDescription>
        </EmptyHeader>
        <Button onClick={onBack} size="sm">
          Back to instructions
        </Button>
      </Empty>
    </div>
  )
}

function InstructionDetailLoader({
  instructionId,
  onBack,
}: {
  instructionId: Instruction["id"]
  onBack: () => void
}) {
  const instruction = useQuery(instructionQuery(instructionId))

  if (instruction.isPending) {
    return (
      <div className="flex flex-col gap-4 p-6">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    )
  }

  if (instruction.isError) {
    const error = describeError(instruction.error)
    if (error.kind === "NotFound") return <NotFound onBack={onBack} />
    return (
      <div className="p-6">
        <ErrorAlert
          message={error.message}
          onRetry={() => void instruction.refetch()}
          title={error.title}
        />
      </div>
    )
  }

  return <InstructionDetail instruction={instruction.data} onBack={onBack} />
}

function InstructionDetail({
  instruction,
  onBack,
}: {
  instruction: Instruction
  onBack: () => void
}) {
  const [tab, setTab] = useState<DetailTab>("overview")
  const [revokeOpen, setRevokeOpen] = useState(false)
  const [concernOpen, setConcernOpen] = useState(false)
  const { workspace } = useStaffAccess()
  const openValuation = useOpenValuation()
  const valuation = useQuery(linkedValuationQuery(instruction.valuationId))

  const status = INSTRUCTION_STATUS_META[instruction.status]
  const address = valuation.data?.property.address ?? null
  const title = address ? `${address.line1}, ${address.postcode}` : instruction.reference
  const branch = workspace?.branches.find((item) => item.id === instruction.branchId)?.name
  const terminal = isTerminal(instruction)

  return (
    <>
      <RecordOverview
        actions={
          <>
            <Button onClick={() => setConcernOpen(true)} size="sm" variant="outline">
              <MessageSquareWarningIcon />
              Report a concern
            </Button>
            {!terminal && (
              <Button onClick={() => setRevokeOpen(true)} size="sm" variant="destructive-outline">
                <BanIcon />
                Revoke
              </Button>
            )}
          </>
        }
        activeTab={tab}
        back={{ label: "Instructions", onClick: onBack }}
        badges={
          <>
            <StatusPill label={status.label} tone={status.tone} />
            <Badge size="sm" variant="secondary">
              {INSTRUCTION_KIND_LABELS[instruction.kind]}
            </Badge>
            <Badge className="font-mono" size="sm" variant="outline">
              {instruction.reference}
            </Badge>
            {instruction.complianceHoldActive && (
              <Badge size="sm" variant="warning">
                Compliance hold
              </Badge>
            )}
          </>
        }
        onTabChange={(id) => {
          if (isDetailTab(id)) setTab(id)
        }}
        properties={[
          {
            label: "Reference",
            value: <span className="font-mono text-xs">{instruction.reference}</span>,
          },
          { label: "Branch", value: branch ?? "Branch" },
          { label: "Created", value: formatDate(instruction.createdAt) },
          { label: "Signed", value: formatDateTime(instruction.signedAt, "Not yet") },
          {
            label: "Cooling-off",
            value: formatDate(instruction.coolingOffEndsAt, "Not applicable"),
          },
          {
            label: "Owner checks",
            value: formatDate(instruction.ownerComplianceClearedAt, "Not cleared"),
          },
          ...(instruction.valuationId
            ? [
                {
                  label: "Valuation",
                  value: (
                    <Button
                      className="-ms-2"
                      onClick={() => {
                        if (instruction.valuationId) openValuation(instruction.valuationId)
                      }}
                      size="xs"
                      variant="ghost"
                    >
                      {valuation.data?.reference ?? "Open"}
                    </Button>
                  ),
                },
              ]
            : []),
        ]}
        summary={
          valuation.data
            ? valuation.data.owners.map((owner) => owner.displayName).join(", ")
            : undefined
        }
        tabs={TABS.map((item) => ({ id: item.id, label: item.label }))}
        title={title}
      >
        {instruction.complianceHoldActive && <ComplianceHoldBanner />}
        {tab === "overview" && (
          <>
            <InstructionStatusTrack instruction={instruction} />
            <ContractPanel instruction={instruction} />
          </>
        )}
        {tab === "checks" && <OwnerChecksPanel instruction={instruction} />}
        {tab === "listing" && <ListingPanel instruction={instruction} />}
      </RecordOverview>

      <RevokeDialog instruction={instruction} onOpenChange={setRevokeOpen} open={revokeOpen} />
      <ReportConcernDialog
        instruction={instruction}
        onOpenChange={setConcernOpen}
        open={concernOpen}
      />
    </>
  )
}

function ReportConcernDialog({
  instruction,
  open,
  onOpenChange,
}: {
  instruction: Instruction
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const [text, setText] = useState("")
  const [invalid, setInvalid] = useState(false)

  const report = useMutation({
    mutationFn: (reportText: string) =>
      rpc.agency((client) =>
        client.ComplianceReportSuspicion({ instructionId: instruction.id, reportText }),
      ),
    onSuccess: () => {
      toastManager.add({
        title: "Sent to your nominated officer",
        description: "Do not discuss it with the owner.",
        type: "success",
      })
      setText("")
      onOpenChange(false)
    },
  })

  return (
    <ActionDialog
      description="Only the nominated officer sees this report. Do not tell the owner or anyone outside the agency."
      error={
        invalid
          ? { title: "Describe what concerns you." }
          : report.isError
            ? describeError(report.error)
            : null
      }
      onOpenChange={(next) => {
        if (!next) report.reset()
        onOpenChange(next)
      }}
      onSubmit={() => {
        const reportText = text.trim()
        setInvalid(!reportText)
        if (reportText) report.mutate(reportText)
      }}
      open={open}
      pending={report.isPending}
      submitLabel="Send report"
      title="Report a concern"
    >
      <Field>
        <FieldLabel>What happened</FieldLabel>
        <Textarea
          maxLength={FORM_LIMITS.longText}
          onChange={(event) => setText(event.target.value)}
          placeholder="What you saw or heard, when, and who was involved"
          rows={6}
          value={text}
        />
        <FieldDescription>Facts only. You can report at any stage.</FieldDescription>
      </Field>
    </ActionDialog>
  )
}
