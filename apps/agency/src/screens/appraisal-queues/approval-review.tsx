import type {
  ReportLegContent,
  ValuationId,
  ValuationReportVersion,
} from "@proply/contracts/appraisal"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useState } from "react"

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
import { Field, FieldDescription, FieldLabel } from "@proply/ui/components/field"
import { ErrorAlert } from "@proply/ui/components/instruction-error-alert"
import { SettingsFact } from "@proply/ui/components/settings-section"
import { Spinner } from "@proply/ui/components/spinner"
import { Textarea } from "@proply/ui/components/textarea"
import { toastManager } from "@proply/ui/components/toast"

import { rpc } from "../../lib/rpc"
import { FORM_LIMITS } from "../instructions/shared/config"
import { describeError } from "../instructions/shared/errors"
import { formatDateTime, formatPence } from "../instructions/shared/format"
import {
  INSTRUCTION_KIND_LABELS,
  REPORT_STATUS_LABELS,
  RISK_CODE_LABELS,
} from "../instructions/shared/labels"
import { useStaffAccess } from "../instructions/shared/queries"

function reportVersionsQueryKey(valuationId: ValuationId) {
  return ["reportVersions", valuationId] as const
}

export interface ApprovalReviewDialogProps {
  valuationId: ValuationId | null
  title: string
  open: boolean
  onOpenChange: (open: boolean) => void
}

export function ApprovalReviewDialog({
  valuationId,
  title,
  open,
  onOpenChange,
}: ApprovalReviewDialogProps) {
  return (
    <Dialog onOpenChange={onOpenChange} open={open}>
      <DialogPopup className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Review proposal</DialogTitle>
          <DialogDescription>{title}</DialogDescription>
        </DialogHeader>
        {valuationId ? (
          <ApprovalReviewBody onDone={() => onOpenChange(false)} valuationId={valuationId} />
        ) : (
          <DialogPanel>
            <ErrorAlert title="This task is not linked to a valuation" variant="warning" />
          </DialogPanel>
        )}
      </DialogPopup>
    </Dialog>
  )
}

function ApprovalReviewBody({
  valuationId,
  onDone,
}: {
  valuationId: ValuationId
  onDone: () => void
}) {
  const queryClient = useQueryClient()
  const { canApprove, staffName, me } = useStaffAccess()
  const [comment, setComment] = useState("")
  const [commentMissing, setCommentMissing] = useState(false)

  const versions = useQuery({
    queryKey: reportVersionsQueryKey(valuationId),
    queryFn: () => rpc.agency((client) => client.ReportListVersions({ valuationId })),
  })

  const pending = versions.data?.find((version) => version.status === "pending_approval") ?? null

  const settle = async (message: string) => {
    toastManager.add({ title: message, type: "success" })
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["tasks"] }),
      queryClient.invalidateQueries({ queryKey: reportVersionsQueryKey(valuationId) }),
    ])
    onDone()
  }

  const approve = useMutation({
    mutationFn: (version: ValuationReportVersion) =>
      rpc.agency((client) => client.ReportApprove({ reportVersionId: version.id })),
    onSuccess: () => settle("Proposal approved"),
  })

  const returnToAuthor = useMutation({
    mutationFn: (input: { version: ValuationReportVersion; comment: string }) =>
      rpc.agency((client) =>
        client.ReportReturn({ reportVersionId: input.version.id, comment: input.comment }),
      ),
    onSuccess: () => settle("Proposal returned with your comment"),
  })

  if (versions.isPending) {
    return (
      <DialogPanel>
        <div className="flex items-center gap-2 py-6 text-muted-foreground text-sm">
          <Spinner className="size-4" />
          Loading proposal
        </div>
      </DialogPanel>
    )
  }

  if (versions.isError) {
    const error = describeError(versions.error)
    return (
      <DialogPanel>
        <ErrorAlert
          message={error.message}
          onRetry={() => void versions.refetch()}
          title={error.title}
        />
      </DialogPanel>
    )
  }

  if (!pending) {
    const latest = versions.data[0]
    return (
      <>
        <DialogPanel>
          <ErrorAlert
            message={
              latest
                ? `The latest version is ${REPORT_STATUS_LABELS[latest.status].toLowerCase()}.`
                : "No proposal has been drafted yet."
            }
            title="Nothing waiting for approval"
            variant="default"
          />
        </DialogPanel>
        <DialogFooter>
          <DialogClose render={<Button variant="outline" />}>Close</DialogClose>
        </DialogFooter>
      </>
    )
  }

  const isAuthor = me?.userId === pending.authorUserId
  const mutationError = approve.error ?? returnToAuthor.error
  const error = mutationError ? describeError(mutationError) : null
  const busy = approve.isPending || returnToAuthor.isPending

  return (
    <>
      <DialogPanel className="flex flex-col gap-4">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <SettingsFact label="Version" value={pending.versionNumber} />
          <SettingsFact label="Prepared by" value={staffName(pending.authorUserId)} />
          <SettingsFact label="Created" value={formatDateTime(pending.createdAt)} />
        </div>

        <section className="flex flex-col gap-2">
          <h3 className="font-medium text-sm">Why approval is needed</h3>
          {pending.riskCodes.length === 0 ? (
            <p className="text-muted-foreground text-sm">
              Branch rule requires approval for every proposal.
            </p>
          ) : (
            <ul className="flex flex-col gap-1.5">
              {pending.riskCodes.map((code) => (
                <li className="flex items-start gap-2 text-sm" key={code}>
                  <Badge className="mt-0.5" size="sm" variant="warning">
                    Risk
                  </Badge>
                  {RISK_CODE_LABELS[code]}
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="flex flex-col gap-2">
          <h3 className="font-medium text-sm">Figures</h3>
          <ul className="divide-y rounded-xl border bg-card">
            {pending.legs.map((leg) => (
              <LegSummary key={leg.kind} leg={leg} />
            ))}
          </ul>
        </section>

        <Field>
          <FieldLabel>Comment</FieldLabel>
          <Textarea
            maxLength={FORM_LIMITS.longText}
            onChange={(event) => {
              setComment(event.target.value)
              setCommentMissing(false)
            }}
            placeholder="Required when returning the proposal"
            rows={3}
            value={comment}
          />
          {commentMissing && (
            <FieldDescription className="text-destructive-foreground">
              Add a comment so the valuer knows what to change.
            </FieldDescription>
          )}
        </Field>

        {!canApprove && (
          <ErrorAlert title="Only managers can approve or return proposals" variant="default" />
        )}
        {canApprove && isAuthor && (
          <ErrorAlert
            message="You prepared this proposal. The branch may not allow self-approval."
            title="You are the author"
            variant="warning"
          />
        )}
        {error && <ErrorAlert items={error.items} message={error.message} title={error.title} />}
      </DialogPanel>
      <DialogFooter>
        <DialogClose render={<Button variant="ghost" />}>Cancel</DialogClose>
        <Button
          disabled={!canApprove || busy}
          loading={returnToAuthor.isPending}
          onClick={() => {
            const trimmed = comment.trim()
            if (!trimmed) {
              setCommentMissing(true)
              return
            }
            returnToAuthor.mutate({ version: pending, comment: trimmed })
          }}
          variant="outline"
        >
          Return to valuer
        </Button>
        <Button
          disabled={!canApprove || busy}
          loading={approve.isPending}
          onClick={() => approve.mutate(pending)}
        >
          Approve
        </Button>
      </DialogFooter>
    </>
  )
}

function LegSummary({ leg }: { leg: ReportLegContent }) {
  const range =
    leg.lowAmountPence !== null && leg.highAmountPence !== null
      ? `${formatPence(leg.lowAmountPence)} to ${formatPence(leg.highAmountPence)}`
      : "No range"
  const fee = leg.salesTerms
    ? leg.salesTerms.feeValue !== null
      ? leg.salesTerms.feeType === "percentage"
        ? `${leg.salesTerms.feeValue}% fee`
        : `${formatPence(leg.salesTerms.feeValue)} fee`
      : "No fee set"
    : leg.lettingsTerms && leg.lettingsTerms.managementFeeValue !== null
      ? leg.lettingsTerms.managementFeeType === "percentage"
        ? `${leg.lettingsTerms.managementFeeValue}% management fee`
        : `${formatPence(leg.lettingsTerms.managementFeeValue)} management fee`
      : "No fee set"
  return (
    <li className="grid grid-cols-2 gap-x-4 gap-y-1 px-4 py-3 text-sm sm:grid-cols-4">
      <span className="font-medium">{INSTRUCTION_KIND_LABELS[leg.kind]}</span>
      <span className="tabular-nums">{formatPence(leg.recommendedAmountPence)}</span>
      <span className="text-muted-foreground tabular-nums">{range}</span>
      <span className="text-muted-foreground">
        {leg.comparables.length} comparables, {fee}
      </span>
    </li>
  )
}
