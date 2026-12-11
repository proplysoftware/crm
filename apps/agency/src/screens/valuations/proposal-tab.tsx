import { useMutation, useQueryClient } from "@tanstack/react-query"
import type { Effect } from "effect"
import {
  BanIcon,
  CheckIcon,
  CopyIcon,
  SaveIcon,
  SendIcon,
  ShieldCheckIcon,
  Undo2Icon,
} from "lucide-react"
import type React from "react"
import { useState } from "react"

import type { AgencyClient } from "@proply/client/rpc"
import {
  DeliveryChannel,
  type ReportLegContent,
  type ReportMode,
  type Valuation,
  type ValuationReportVersion,
  type Workspace,
} from "@proply/contracts/appraisal"
import { Alert, AlertDescription, AlertTitle } from "@proply/ui/components/alert"
import { AppraisalOptionSelect } from "@proply/ui/components/appraisal-option-select"
import { Badge } from "@proply/ui/components/badge"
import { Button } from "@proply/ui/components/button"
import {
  Card,
  CardAction,
  CardDescription,
  CardHeader,
  CardPanel,
  CardTitle,
} from "@proply/ui/components/card"
import { Checkbox } from "@proply/ui/components/checkbox"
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
import { Input } from "@proply/ui/components/input"
import { Skeleton } from "@proply/ui/components/skeleton"
import { StatBand } from "@proply/ui/components/stat-band"
import { StatusPill } from "@proply/ui/components/status-dot"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@proply/ui/components/table"
import { Textarea } from "@proply/ui/components/textarea"

import { rpc } from "../../lib/rpc"
import { VALUATION_EVIDENCE, VALUATION_LINKS, VALUATION_TEXT } from "./config"
import { type ErrorSummary, summariseError, toastError, toastSuccess } from "./errors"
import {
  formatDate,
  formatDateTime,
  formatFee,
  formatPence,
  formatPenceRange,
  formatYield,
} from "./format"
import { copyText } from "./hooks"
import {
  DELIVERY_CHANNEL_LABELS,
  LEG_KIND_LABELS,
  OWNER_RESPONSE_META,
  PRICE_QUALIFIER_LABELS,
  RENT_FREQUENCY_LABELS,
  REPORT_MODE_LABELS,
  REPORT_STATUS_META,
  RISK_CODE_LABELS,
  SALES_AGENCY_TYPE_LABELS,
  SERVICE_LEVEL_LABELS,
  VAT_LABELS,
} from "./labels"
import { useReports, valuationKeys } from "./queries"

const WORKING_STATUSES = new Set(["draft", "pending_approval", "approved"])

function proposalLink(token: string): string {
  return `${VALUATION_LINKS.residentOrigin}${VALUATION_LINKS.proposalPath}${token}`
}

function modeOptions(valuation: Valuation): ReportMode[] {
  const sales = valuation.salesLeg !== null && valuation.salesLeg.legStatus !== "cancelled"
  const lettings = valuation.lettingsLeg !== null && valuation.lettingsLeg.legStatus !== "cancelled"
  const modes: ReportMode[] = []
  if (sales) modes.push("sales")
  if (lettings) modes.push("lettings")
  if (sales && lettings) modes.push("separate", "combined")
  return modes
}

function canApprove(workspace: Workspace | undefined): boolean {
  if (!workspace) return false
  return (
    workspace.me.role === "manager" ||
    workspace.me.role === "admin" ||
    workspace.me.permissions.includes("approve_proposals")
  )
}

function useReportAction<Input>(
  valuation: Valuation,
  run: (client: AgencyClient, input: Input) => Effect.Effect<ValuationReportVersion, unknown>,
  successTitle: string,
  onProblem: (problem: ErrorSummary | null) => void,
) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: Input) => rpc.agency((client) => run(client, input)),
    onSuccess: () => {
      onProblem(null)
      void queryClient.invalidateQueries({ queryKey: valuationKeys.reports(valuation.id) })
      void queryClient.invalidateQueries({ queryKey: valuationKeys.detail(valuation.id) })
      void queryClient.invalidateQueries({ queryKey: valuationKeys.lists })
      toastSuccess(successTitle)
    },
    onError: (error) => {
      onProblem(summariseError(error))
      toastError(error)
    },
  })
}

function LegPreview({ leg }: { leg: ReportLegContent }): React.ReactElement {
  const rentPeriod = leg.rentFrequency ? RENT_FREQUENCY_LABELS[leg.rentFrequency].toLowerCase() : ""
  const figure =
    leg.kind === "sales"
      ? formatPence(leg.recommendedAmountPence)
      : `${formatPence(leg.recommendedAmountPence)} ${rentPeriod}`
  const sales = leg.salesTerms
  const lettings = leg.lettingsTerms
  return (
    <section className="flex flex-col gap-3 rounded-xl border bg-background p-4">
      <h4 className="font-heading font-semibold">{LEG_KIND_LABELS[leg.kind]}</h4>
      {leg.introMessage && (
        <p className="whitespace-pre-line text-pretty text-sm">{leg.introMessage}</p>
      )}
      <div className="flex flex-col gap-0.5">
        <span className="text-muted-foreground text-xs">Our recommendation</span>
        <span className="font-semibold text-xl tabular-nums">{figure}</span>
        <span className="text-muted-foreground text-sm">
          Range {formatPenceRange(leg.lowAmountPence, leg.highAmountPence)}
          {leg.priceQualifier && leg.priceQualifier !== "none"
            ? `, ${PRICE_QUALIFIER_LABELS[leg.priceQualifier]}`
            : ""}
        </span>
      </div>
      {leg.comparables.length > 0 && (
        <div className="flex flex-col gap-1">
          <span className="text-muted-foreground text-xs">The evidence</span>
          <ul className="flex flex-col divide-y rounded-lg border text-sm">
            {leg.comparables.slice(0, VALUATION_EVIDENCE.maxReportComparables).map((item) => (
              <li className="flex items-center justify-between gap-3 px-3 py-2" key={item.id}>
                <span className="min-w-0 truncate">{item.address}</span>
                <span className="shrink-0 tabular-nums">
                  {formatPence(item.amountPence + item.adjustmentPence)}
                  <span className="ms-2 text-muted-foreground text-xs">
                    {formatDate(item.transactedOn)}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {leg.beforeYouCanLet.length > 0 && (
        <div className="flex flex-col gap-1">
          <span className="text-muted-foreground text-xs">Before you can let</span>
          <ul className="flex flex-col gap-1 text-sm">
            {leg.beforeYouCanLet.map((item) => (
              <li key={item.item}>
                <span className="font-medium">{item.item}</span>
                <span className="block text-muted-foreground text-xs">{item.action}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {sales && (
        <p className="text-sm">
          {sales.agencyType ? SALES_AGENCY_TYPE_LABELS[sales.agencyType] : "Agency type to confirm"}
          , fee {formatFee(sales.feeType, sales.feeValue, VAT_LABELS[sales.vatType])}
          {sales.soleSellingRights ? ", sole selling rights" : ""}
        </p>
      )}
      {lettings && (
        <p className="text-sm">
          {lettings.proposedServiceLevel
            ? SERVICE_LEVEL_LABELS[lettings.proposedServiceLevel]
            : "Service to confirm"}
          , fee{" "}
          {formatFee(
            lettings.managementFeeType,
            lettings.managementFeeValue,
            VAT_LABELS[lettings.vatType],
            RENT_FREQUENCY_LABELS[lettings.rentFrequency],
          )}
        </p>
      )}
      {leg.ownerResponse && (
        <div className="flex flex-col gap-1 rounded-lg bg-muted/50 p-3">
          <StatusPill
            label={OWNER_RESPONSE_META[leg.ownerResponse].label}
            tone={OWNER_RESPONSE_META[leg.ownerResponse].tone}
          />
          {leg.ownerResponseMessage && <p className="text-sm">{leg.ownerResponseMessage}</p>}
          {leg.ownerRespondedAt && (
            <span className="text-muted-foreground text-xs">
              {formatDateTime(leg.ownerRespondedAt)}
            </span>
          )}
        </div>
      )}
    </section>
  )
}

function ProposalPreview({
  version,
  marketingPlanCopy,
}: {
  version: ValuationReportVersion
  marketingPlanCopy: string
}): React.ReactElement {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Preview</CardTitle>
        <CardDescription>
          Version {version.versionNumber}, {REPORT_MODE_LABELS[version.mode].toLowerCase()}. Figures
          update when you save the legs and a new draft.
        </CardDescription>
      </CardHeader>
      <CardPanel className="flex flex-col gap-4 rounded-b-2xl bg-muted/30">
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {version.legs.map((leg) => (
            <LegPreview key={leg.kind} leg={leg} />
          ))}
        </div>
        {version.sellVsLet && (
          <section className="flex flex-col gap-3 rounded-xl border bg-background p-4">
            <h4 className="font-heading font-semibold">Sell or let</h4>
            <StatBand
              ariaLabel="Sell or let"
              items={[
                {
                  id: "net",
                  label: "Net sale proceeds",
                  value: formatPence(version.sellVsLet.netSaleProceedsPence),
                },
                {
                  id: "rent",
                  label: "Annual rent",
                  value: formatPence(version.sellVsLet.annualRentPence),
                },
                {
                  id: "netRent",
                  label: "Annual rent after fees",
                  value: formatPence(version.sellVsLet.annualNetRentPence),
                },
                {
                  id: "yield",
                  label: "Yield",
                  value: `${formatYield(version.sellVsLet.grossYieldBps)} gross`,
                  caption: `${formatYield(version.sellVsLet.netYieldBps)} net`,
                },
              ]}
            />
          </section>
        )}
        {marketingPlanCopy.trim().length > 0 && (
          <section className="flex flex-col gap-2 rounded-xl border bg-background p-4">
            <h4 className="font-heading font-semibold">How we will market it</h4>
            <p className="whitespace-pre-line text-pretty text-sm">{marketingPlanCopy}</p>
          </section>
        )}
        {version.attributions.length > 0 && (
          <ul className="flex flex-col gap-0.5 text-muted-foreground text-xs">
            {version.attributions.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        )}
      </CardPanel>
    </Card>
  )
}

function PublishDialog({
  version,
  valuation,
  onClose,
  onProblem,
}: {
  version: ValuationReportVersion
  valuation: Valuation
  onClose: () => void
  onProblem: (problem: ErrorSummary | null) => void
}): React.ReactElement {
  const [channels, setChannels] = useState<DeliveryChannel[]>(["copy_link"])
  const publish = useReportAction(
    valuation,
    (client, input: DeliveryChannel[]) =>
      client.ReportPublish({ reportVersionId: version.id, channels: input }),
    "Proposal published",
    onProblem,
  )
  return (
    <Dialog
      onOpenChange={(next) => {
        if (!next) onClose()
      }}
      open
    >
      <DialogPopup>
        <DialogHeader>
          <DialogTitle>Publish proposal</DialogTitle>
          <DialogDescription>
            Creates the owner link. An earlier published version redirects to this one.
          </DialogDescription>
        </DialogHeader>
        <DialogPanel className="flex flex-col gap-2">
          {DeliveryChannel.literals.map((channel) => (
            <label
              className="flex min-h-10 items-center gap-2 rounded-lg border px-3 text-sm"
              key={channel}
            >
              <Checkbox
                checked={channels.includes(channel)}
                onCheckedChange={(checked) =>
                  setChannels((current) =>
                    checked === true
                      ? [...current.filter((item) => item !== channel), channel]
                      : current.filter((item) => item !== channel),
                  )
                }
              />
              {DELIVERY_CHANNEL_LABELS[channel]}
            </label>
          ))}
          <p className="text-muted-foreground text-xs">
            Email and text only go out when those services are set up.
          </p>
        </DialogPanel>
        <DialogFooter>
          <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
          <Button
            disabled={publish.isPending || channels.length === 0}
            onClick={() => publish.mutate(channels, { onSuccess: onClose, onError: onClose })}
          >
            <SendIcon />
            Publish
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  )
}

function ReasonDialog({
  title,
  description,
  label,
  submitLabel,
  long,
  onSubmit,
  onClose,
  pending,
}: {
  title: string
  description: string
  label: string
  submitLabel: string
  long: boolean
  onSubmit: (reason: string) => void
  onClose: () => void
  pending: boolean
}): React.ReactElement {
  const [reason, setReason] = useState("")
  return (
    <Dialog
      onOpenChange={(next) => {
        if (!next) onClose()
      }}
      open
    >
      <DialogPopup>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <DialogPanel>
          <Field>
            <FieldLabel>{label}</FieldLabel>
            {long ? (
              <Textarea
                maxLength={VALUATION_TEXT.longMax}
                onChange={(event) => setReason(event.target.value)}
                value={reason}
              />
            ) : (
              <Input
                maxLength={VALUATION_TEXT.shortMax}
                onChange={(event) => setReason(event.target.value)}
                value={reason}
              />
            )}
          </Field>
        </DialogPanel>
        <DialogFooter>
          <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
          <Button
            disabled={pending || reason.trim().length === 0}
            onClick={() => onSubmit(reason.trim())}
          >
            {submitLabel}
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  )
}

function VersionHistory({
  versions,
}: {
  versions: ReadonlyArray<ValuationReportVersion>
}): React.ReactElement {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Version history</CardTitle>
        <CardDescription>
          Published versions never change. Owners answer on the version they saw.
        </CardDescription>
      </CardHeader>
      <CardPanel>
        {versions.length === 0 ? (
          <p className="text-muted-foreground text-sm">No versions yet.</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Version</TableHead>
                <TableHead>Mode</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Published</TableHead>
                <TableHead>Views</TableHead>
                <TableHead>Responses</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {versions.map((version) => (
                <TableRow key={version.id}>
                  <TableCell className="tabular-nums">{version.versionNumber}</TableCell>
                  <TableCell>{REPORT_MODE_LABELS[version.mode]}</TableCell>
                  <TableCell>
                    <StatusPill
                      label={REPORT_STATUS_META[version.status].label}
                      tone={REPORT_STATUS_META[version.status].tone}
                    />
                  </TableCell>
                  <TableCell className="tabular-nums">
                    {version.publishedAt ? formatDateTime(version.publishedAt) : ""}
                  </TableCell>
                  <TableCell className="tabular-nums">{version.viewCount}</TableCell>
                  <TableCell>
                    <div className="flex flex-wrap gap-1">
                      {version.legs
                        .filter((leg) => leg.ownerResponse !== null)
                        .map((leg) =>
                          leg.ownerResponse ? (
                            <Badge key={leg.kind} variant="outline">
                              {LEG_KIND_LABELS[leg.kind]}:{" "}
                              {OWNER_RESPONSE_META[leg.ownerResponse].label}
                            </Badge>
                          ) : null,
                        )}
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardPanel>
    </Card>
  )
}

function PublishedCard({
  version,
  onRevoke,
}: {
  version: ValuationReportVersion
  onRevoke: () => void
}): React.ReactElement {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Live proposal</CardTitle>
        <CardDescription>
          Version {version.versionNumber}
          {version.publishedAt ? `, published ${formatDateTime(version.publishedAt)}` : ""}
        </CardDescription>
        <CardAction>
          <StatusPill
            label={REPORT_STATUS_META[version.status].label}
            tone={REPORT_STATUS_META[version.status].tone}
          />
        </CardAction>
      </CardHeader>
      <CardPanel className="flex flex-col gap-4">
        <StatBand
          ariaLabel="Proposal views"
          items={[
            { id: "views", label: "Views", value: version.viewCount },
            {
              id: "first",
              label: "First opened",
              value: version.proposalOpenedAt
                ? formatDateTime(version.proposalOpenedAt)
                : "Not yet",
            },
            {
              id: "last",
              label: "Last opened",
              value: version.lastViewedAt ? formatDateTime(version.lastViewedAt) : "Not yet",
            },
          ]}
        />
        <div className="flex flex-col gap-2">
          {version.legs.map((leg) => (
            <div
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2"
              key={leg.kind}
            >
              <span className="text-sm">{LEG_KIND_LABELS[leg.kind]}</span>
              {leg.ownerResponse ? (
                <span className="flex flex-col items-end gap-0.5">
                  <StatusPill
                    label={OWNER_RESPONSE_META[leg.ownerResponse].label}
                    tone={OWNER_RESPONSE_META[leg.ownerResponse].tone}
                  />
                  {leg.ownerResponseMessage && (
                    <span className="text-muted-foreground text-xs">
                      {leg.ownerResponseMessage}
                    </span>
                  )}
                </span>
              ) : (
                <span className="text-muted-foreground text-xs">No response yet</span>
              )}
            </div>
          ))}
        </div>
        <div className="flex flex-wrap gap-2">
          {version.token && (
            <Button
              onClick={() => {
                const token = version.token
                if (token === null) return
                void copyText(proposalLink(token)).then((copied) =>
                  copied
                    ? toastSuccess("Proposal link copied")
                    : toastError(new Error("Copy failed. Select the link and copy it.")),
                )
              }}
              size="sm"
              variant="outline"
            >
              <CopyIcon />
              Copy link
            </Button>
          )}
          <Button onClick={onRevoke} size="sm" variant="destructive-outline">
            <BanIcon />
            Revoke
          </Button>
        </div>
      </CardPanel>
    </Card>
  )
}

export function ProposalTab({
  valuation,
  workspace,
}: {
  valuation: Valuation
  workspace: Workspace | undefined
}): React.ReactElement {
  const reports = useReports(valuation.id)
  const versions = (reports.data ?? []).toSorted((a, b) => b.versionNumber - a.versionNumber)
  const working = versions.find((version) => WORKING_STATUSES.has(version.status)) ?? null
  const published = versions.find((version) => version.status === "published") ?? null
  const modes = modeOptions(valuation)
  const [modeChoice, setModeChoice] = useState<ReportMode | null>(null)
  const [copyChoice, setCopyChoice] = useState<string | null>(null)
  const [problem, setProblem] = useState<ErrorSummary | null>(null)
  const [dialog, setDialog] = useState<"publish" | "return" | "revoke" | null>(null)

  const mode = modeChoice ?? working?.mode ?? modes[0] ?? null
  const marketingPlanCopy =
    copyChoice ?? working?.marketingPlanCopy ?? published?.marketingPlanCopy ?? ""

  const saveDraft = useReportAction(
    valuation,
    (client, input: { mode: ReportMode; copy: string }) =>
      client.ReportSaveDraft({
        valuationId: valuation.id,
        mode: input.mode,
        ...(input.copy.trim().length > 0 ? { marketingPlanCopy: input.copy } : {}),
      }),
    "Draft saved",
    setProblem,
  )
  const requestApproval = useReportAction(
    valuation,
    (client, id: ValuationReportVersion["id"]) =>
      client.ReportRequestApproval({ reportVersionId: id }),
    "Approval requested",
    setProblem,
  )
  const approve = useReportAction(
    valuation,
    (client, id: ValuationReportVersion["id"]) => client.ReportApprove({ reportVersionId: id }),
    "Proposal approved",
    setProblem,
  )
  const returnDraft = useReportAction(
    valuation,
    (client, input: { id: ValuationReportVersion["id"]; comment: string }) =>
      client.ReportReturn({ reportVersionId: input.id, comment: input.comment }),
    "Returned to the valuer",
    setProblem,
  )
  const revoke = useReportAction(
    valuation,
    (client, input: { id: ValuationReportVersion["id"]; reason: string }) =>
      client.ReportRevoke({ reportVersionId: input.id, reason: input.reason }),
    "Proposal revoked",
    setProblem,
  )

  if (reports.isPending) return <Skeleton className="h-64 w-full rounded-xl" />
  if (reports.isError) {
    const summary = summariseError(reports.error)
    return (
      <Alert variant="error">
        <AlertTitle>{summary.title}</AlertTitle>
        <AlertDescription>{summary.description}</AlertDescription>
      </Alert>
    )
  }

  const approver = canApprove(workspace)
  const preview = working ?? published

  return (
    <div className="flex flex-col gap-5">
      {problem && (
        <Alert variant="error">
          <AlertTitle>{problem.title}</AlertTitle>
          <AlertDescription>
            <p>{problem.description}</p>
            {problem.details.length > 0 && (
              <ul className="list-disc ps-4">
                {problem.details.map((detail) => (
                  <li key={detail}>{detail}</li>
                ))}
              </ul>
            )}
          </AlertDescription>
        </Alert>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Proposal</CardTitle>
          <CardDescription>
            Save a draft after changing figures. Publishing creates a new fixed version.
          </CardDescription>
          {working && (
            <CardAction>
              <StatusPill
                label={REPORT_STATUS_META[working.status].label}
                tone={REPORT_STATUS_META[working.status].tone}
              />
            </CardAction>
          )}
        </CardHeader>
        <CardPanel className="flex flex-col gap-4">
          <Field>
            <FieldLabel>Report mode</FieldLabel>
            <AppraisalOptionSelect
              aria-label="Report mode"
              onValueChange={setModeChoice}
              options={modes.map((value) => ({ value, label: REPORT_MODE_LABELS[value] }))}
              placeholder="No legs to report"
              value={mode}
            />
          </Field>
          <Field>
            <FieldLabel>How we will market or manage it</FieldLabel>
            <Textarea
              maxLength={VALUATION_TEXT.longMax}
              onChange={(event) => setCopyChoice(event.target.value)}
              placeholder="Leave blank to use the brand template"
              value={marketingPlanCopy}
            />
          </Field>

          {working && working.riskCodes.length > 0 && (
            <Alert variant="warning">
              <ShieldCheckIcon />
              <AlertTitle>Needs manager approval</AlertTitle>
              <AlertDescription>
                <ul className="list-disc ps-4">
                  {working.riskCodes.map((code) => (
                    <li key={code}>{RISK_CODE_LABELS[code]}</li>
                  ))}
                </ul>
              </AlertDescription>
            </Alert>
          )}
          {working?.returnComment && working.status === "draft" && (
            <Alert variant="info">
              <AlertTitle>Returned by manager</AlertTitle>
              <AlertDescription>{working.returnComment}</AlertDescription>
            </Alert>
          )}

          <div className="flex flex-wrap gap-2">
            <Button
              disabled={mode === null || saveDraft.isPending}
              onClick={() => {
                if (mode) saveDraft.mutate({ mode, copy: marketingPlanCopy })
              }}
              size="sm"
              variant={working ? "outline" : "default"}
            >
              <SaveIcon />
              {working ? "Save new draft" : "Create draft"}
            </Button>
            {working?.status === "draft" && (
              <Button
                disabled={requestApproval.isPending}
                onClick={() => requestApproval.mutate(working.id)}
                size="sm"
                variant="outline"
              >
                <ShieldCheckIcon />
                Request approval
              </Button>
            )}
            {working?.status === "pending_approval" && approver && (
              <>
                <Button
                  disabled={approve.isPending}
                  onClick={() => approve.mutate(working.id)}
                  size="sm"
                >
                  <CheckIcon />
                  Approve
                </Button>
                <Button onClick={() => setDialog("return")} size="sm" variant="outline">
                  <Undo2Icon />
                  Return
                </Button>
              </>
            )}
            {working?.status === "pending_approval" && !approver && (
              <span className="self-center text-muted-foreground text-sm">
                Waiting for a manager to approve.
              </span>
            )}
            {(working?.status === "draft" || working?.status === "approved") && (
              <Button onClick={() => setDialog("publish")} size="sm">
                <SendIcon />
                Publish
              </Button>
            )}
          </div>
        </CardPanel>
      </Card>

      {published && <PublishedCard onRevoke={() => setDialog("revoke")} version={published} />}

      {preview ? (
        <ProposalPreview marketingPlanCopy={marketingPlanCopy} version={preview} />
      ) : (
        <p className="text-muted-foreground text-sm">Create a draft to see the preview.</p>
      )}

      <VersionHistory versions={versions} />

      {dialog === "publish" && working && (
        <PublishDialog
          onClose={() => setDialog(null)}
          onProblem={setProblem}
          valuation={valuation}
          version={working}
        />
      )}
      {dialog === "return" && working && (
        <ReasonDialog
          description="The valuer sees your comment on the draft."
          label="Comment"
          long
          onClose={() => setDialog(null)}
          onSubmit={(comment) =>
            returnDraft.mutate({ id: working.id, comment }, { onSuccess: () => setDialog(null) })
          }
          pending={returnDraft.isPending}
          submitLabel="Return draft"
          title="Return to valuer"
        />
      )}
      {dialog === "revoke" && published && (
        <ReasonDialog
          description="The owner link will show branch contact details only."
          label="Reason"
          long={false}
          onClose={() => setDialog(null)}
          onSubmit={(reason) =>
            revoke.mutate({ id: published.id, reason }, { onSuccess: () => setDialog(null) })
          }
          pending={revoke.isPending}
          submitLabel="Revoke"
          title="Revoke proposal"
        />
      )}
    </div>
  )
}
