import { useMutation, useQueryClient } from "@tanstack/react-query"
import { BanIcon, CopyIcon, FileTextIcon, MailIcon, RefreshCwIcon, SendIcon } from "lucide-react"
import type React from "react"
import { useState } from "react"

import { DeliveryChannel, type PreValuationPack, type Valuation } from "@proply/contracts/appraisal"
import { Alert, AlertDescription, AlertTitle } from "@proply/ui/components/alert"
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
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@proply/ui/components/empty"
import { Field, FieldLabel } from "@proply/ui/components/field"
import { Input } from "@proply/ui/components/input"
import { Skeleton } from "@proply/ui/components/skeleton"
import { StatBand } from "@proply/ui/components/stat-band"
import { StatusPill } from "@proply/ui/components/status-dot"

import { rpc } from "../../lib/rpc"
import { VALUATION_LINKS, VALUATION_TEXT } from "./config"
import { type ErrorSummary, summariseError, toastError, toastSuccess } from "./errors"
import { formatDateTime } from "./format"
import { copyText } from "./hooks"
import { DELIVERY_CHANNEL_LABELS, PACK_BLOCK_LABELS, PACK_STATUS_META } from "./labels"
import { QuestionnaireAnswers } from "./questionnaire-answers"
import { useInvalidateValuation, usePack, useRebookRequests, valuationKeys } from "./queries"

function packLink(token: string): string {
  return `${VALUATION_LINKS.residentOrigin}${VALUATION_LINKS.packPath}${token}`
}

function defaultChannels(valuation: Valuation): DeliveryChannel[] {
  const channels: DeliveryChannel[] = []
  if (valuation.owners.some((owner) => owner.email)) channels.push("email")
  if (valuation.owners.some((owner) => owner.phone)) channels.push("sms")
  return channels.length > 0 ? channels : ["copy_link"]
}

function usePackMutations(valuation: Valuation, onDone: () => void) {
  const queryClient = useQueryClient()
  const invalidate = useInvalidateValuation(valuation.id)
  const settle = (pack: PreValuationPack, title: string) => {
    queryClient.setQueryData(valuationKeys.pack(valuation.id), pack)
    invalidate()
    toastSuccess(title)
    onDone()
  }
  const send = useMutation({
    mutationFn: (input: { channels: DeliveryChannel[]; refreshData: boolean }) =>
      rpc.agency((client) => client.PackSend({ valuationId: valuation.id, ...input })),
    onSuccess: (pack, input) => settle(pack, input.refreshData ? "Pack refreshed" : "Pack sent"),
    onError: (error) => toastError(error, "Could not send the pack"),
  })
  const revoke = useMutation({
    mutationFn: (reason: string) =>
      rpc.agency((client) => client.PackRevoke({ valuationId: valuation.id, reason })),
    onSuccess: (pack) => settle(pack, "Pack link revoked"),
    onError: (error) => toastError(error, "Could not revoke the pack"),
  })
  return { send, revoke }
}

function SendPackDialog({
  valuation,
  refreshData,
  onClose,
}: {
  valuation: Valuation
  refreshData: boolean
  onClose: () => void
}): React.ReactElement {
  const [channels, setChannels] = useState<DeliveryChannel[]>(() => defaultChannels(valuation))
  const [problem, setProblem] = useState<ErrorSummary | null>(null)
  const { send } = usePackMutations(valuation, onClose)
  return (
    <Dialog
      onOpenChange={(next) => {
        if (!next) onClose()
      }}
      open
    >
      <DialogPopup>
        <DialogHeader>
          <DialogTitle>{refreshData ? "Refresh pack data" : "Send pre-valuation pack"}</DialogTitle>
          <DialogDescription>
            {refreshData
              ? "Creates a new version with current data. The old link redirects to it."
              : "The pack introduces your valuer and asks the owner a few questions before the visit."}
          </DialogDescription>
        </DialogHeader>
        <DialogPanel className="flex flex-col gap-3">
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 font-medium text-sm">Send by</legend>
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
          </fieldset>
          <p className="text-muted-foreground text-xs">
            Email and text only go out when those services are set up. Otherwise copy the link and
            send it yourself.
          </p>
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
        </DialogPanel>
        <DialogFooter>
          <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
          <Button
            disabled={send.isPending || channels.length === 0}
            onClick={() =>
              send.mutate(
                { channels, refreshData },
                { onError: (error) => setProblem(summariseError(error)) },
              )
            }
          >
            <SendIcon />
            {send.isPending ? "Sending" : refreshData ? "Refresh" : "Send pack"}
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  )
}

function RevokePackDialog({
  valuation,
  onClose,
}: {
  valuation: Valuation
  onClose: () => void
}): React.ReactElement {
  const [reason, setReason] = useState("")
  const { revoke } = usePackMutations(valuation, onClose)
  return (
    <Dialog
      onOpenChange={(next) => {
        if (!next) onClose()
      }}
      open
    >
      <DialogPopup>
        <DialogHeader>
          <DialogTitle>Revoke pack link</DialogTitle>
          <DialogDescription>The owner will see branch contact details only.</DialogDescription>
        </DialogHeader>
        <DialogPanel>
          <Field>
            <FieldLabel>Reason</FieldLabel>
            <Input
              maxLength={VALUATION_TEXT.shortMax}
              onChange={(event) => setReason(event.target.value)}
              value={reason}
            />
          </Field>
        </DialogPanel>
        <DialogFooter>
          <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
          <Button
            disabled={revoke.isPending || reason.trim().length === 0}
            onClick={() => revoke.mutate(reason.trim())}
            variant="destructive"
          >
            Revoke
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  )
}

function Engagement({ pack }: { pack: PreValuationPack }): React.ReactElement {
  const blocks = pack.snapshot.blocks
  const read = new Set(pack.sectionsViewed)
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Engagement</CardTitle>
        <CardDescription>What the owner has opened and read.</CardDescription>
      </CardHeader>
      <CardPanel className="flex flex-col gap-4">
        <StatBand
          ariaLabel="Pack engagement"
          items={[
            { id: "opens", label: "Opens", value: pack.viewCount },
            {
              id: "first",
              label: "First opened",
              value: pack.firstViewedAt ? formatDateTime(pack.firstViewedAt) : "Not yet",
            },
            {
              id: "last",
              label: "Last opened",
              value: pack.lastViewedAt ? formatDateTime(pack.lastViewedAt) : "Not yet",
            },
            {
              id: "sections",
              label: "Sections read",
              value: `${blocks.filter((block) => read.has(block)).length} of ${blocks.length}`,
              meter: {
                filled: blocks.filter((block) => read.has(block)).length,
                total: Math.max(1, blocks.length),
                tone: "info",
              },
            },
          ]}
        />
        <div className="flex flex-wrap gap-1.5">
          {blocks.map((block) => (
            <Badge key={block} variant={read.has(block) ? "success" : "outline"}>
              {PACK_BLOCK_LABELS[block]}
            </Badge>
          ))}
        </div>
      </CardPanel>
    </Card>
  )
}

function RebookRequests({ valuation }: { valuation: Valuation }): React.ReactElement | null {
  const requests = useRebookRequests(valuation.id)
  const items = requests.data ?? []
  if (items.length === 0) return null
  return (
    <Alert variant="info">
      <AlertTitle>The owner asked for a new time</AlertTitle>
      <AlertDescription>
        <ul className="flex flex-col gap-1.5">
          {items.map((item) => (
            <li key={item.task.id}>
              <span className="font-medium text-foreground">{item.task.title}</span>
              {item.task.detail && <span className="block">{item.task.detail}</span>}
            </li>
          ))}
        </ul>
      </AlertDescription>
    </Alert>
  )
}

export function PackTab({ valuation }: { valuation: Valuation }): React.ReactElement {
  const pack = usePack(valuation.id)
  const [dialog, setDialog] = useState<"send" | "refresh" | "revoke" | null>(null)
  const provisional = valuation.appointmentStatus === "provisional"
  const closed =
    valuation.appointmentStatus === "cancelled" || valuation.appointmentStatus === "completed"

  if (pack.isPending) return <Skeleton className="h-48 w-full rounded-xl" />
  if (pack.isError) {
    const summary = summariseError(pack.error)
    return (
      <Alert variant="error">
        <AlertTitle>{summary.title}</AlertTitle>
        <AlertDescription>{summary.description}</AlertDescription>
      </Alert>
    )
  }

  const current = pack.data
  const sendDisabledReason = provisional
    ? "Confirm the appointment before sending the pack."
    : closed
      ? "The appointment is closed."
      : null

  return (
    <div className="flex flex-col gap-5">
      <RebookRequests valuation={valuation} />
      {current === null ? (
        <Empty className="rounded-2xl border bg-card py-14">
          <EmptyMedia variant="icon">
            <FileTextIcon />
          </EmptyMedia>
          <EmptyHeader>
            <EmptyTitle>No pack sent yet</EmptyTitle>
            <EmptyDescription>
              {sendDisabledReason ?? "Send the owner a pack before the visit."}
            </EmptyDescription>
          </EmptyHeader>
          <Button
            disabled={sendDisabledReason !== null}
            onClick={() => setDialog("send")}
            size="sm"
          >
            <MailIcon />
            Send pack
          </Button>
        </Empty>
      ) : (
        <>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Pre-valuation pack</CardTitle>
              <CardDescription>
                Version {current.version}
                {current.sentAt ? `, sent ${formatDateTime(current.sentAt)}` : ""}
                {current.expiresAt ? `. Link expires ${formatDateTime(current.expiresAt)}` : ""}
              </CardDescription>
              <CardAction>
                <StatusPill
                  label={PACK_STATUS_META[current.status].label}
                  tone={PACK_STATUS_META[current.status].tone}
                />
              </CardAction>
            </CardHeader>
            <CardPanel className="flex flex-col gap-3">
              <div className="flex flex-wrap gap-1.5">
                {current.channels.map((channel) => (
                  <Badge key={channel} variant="secondary">
                    {DELIVERY_CHANNEL_LABELS[channel]}
                  </Badge>
                ))}
              </div>
              {current.revokedReason && (
                <p className="text-muted-foreground text-sm">Revoked: {current.revokedReason}</p>
              )}
              <div className="flex flex-wrap gap-2">
                {(current.status === "draft" ||
                  current.status === "revoked" ||
                  current.status === "superseded") && (
                  <Button
                    disabled={sendDisabledReason !== null}
                    onClick={() => setDialog("send")}
                    size="sm"
                  >
                    <SendIcon />
                    Send pack
                  </Button>
                )}
                {current.status !== "revoked" && (
                  <Button
                    onClick={() => {
                      void copyText(packLink(current.token)).then((copied) =>
                        copied
                          ? toastSuccess("Pack link copied")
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
                {current.status !== "revoked" && (
                  <Button
                    disabled={sendDisabledReason !== null}
                    onClick={() => setDialog("refresh")}
                    size="sm"
                    variant="outline"
                  >
                    <RefreshCwIcon />
                    Refresh data
                  </Button>
                )}
                {current.status !== "revoked" && (
                  <Button
                    onClick={() => setDialog("revoke")}
                    size="sm"
                    variant="destructive-outline"
                  >
                    <BanIcon />
                    Revoke
                  </Button>
                )}
              </div>
            </CardPanel>
          </Card>

          <Engagement pack={current} />

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Owner answers</CardTitle>
              <CardDescription>
                {current.questionnaireCompletedAt
                  ? `Completed ${formatDateTime(current.questionnaireCompletedAt)}`
                  : "The owner has not answered yet."}
              </CardDescription>
            </CardHeader>
            {current.questionnaire && (
              <CardPanel>
                <QuestionnaireAnswers answers={current.questionnaire} />
              </CardPanel>
            )}
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Uploads</CardTitle>
              <CardDescription>
                Saved to the property vault as internal until reviewed.
              </CardDescription>
            </CardHeader>
            <CardPanel>
              {current.uploadedDocumentNames.length === 0 ? (
                <p className="text-muted-foreground text-sm">No documents uploaded.</p>
              ) : (
                <ul className="flex flex-col divide-y rounded-lg border">
                  {current.uploadedDocumentNames.map((name) => (
                    <li className="flex items-center gap-2 px-3 py-2 text-sm" key={name}>
                      <FileTextIcon className="size-4 text-muted-foreground" />
                      {name}
                    </li>
                  ))}
                </ul>
              )}
            </CardPanel>
          </Card>
        </>
      )}

      {dialog === "send" && (
        <SendPackDialog onClose={() => setDialog(null)} refreshData={false} valuation={valuation} />
      )}
      {dialog === "refresh" && (
        <SendPackDialog onClose={() => setDialog(null)} refreshData valuation={valuation} />
      )}
      {dialog === "revoke" && (
        <RevokePackDialog onClose={() => setDialog(null)} valuation={valuation} />
      )}
    </div>
  )
}
