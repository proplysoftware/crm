import {
  CheckCircle2Icon,
  ClockIcon,
  HeadphonesIcon,
  MailIcon,
  MessageCircleIcon,
  PhoneIncomingIcon,
  PhoneMissedIcon,
  PhoneOutgoingIcon,
  SparklesIcon,
  UserCheckIcon,
  UserPlusIcon,
} from "lucide-react"
import type React from "react"
import { useCallback, useMemo, useState } from "react"

import { Badge } from "@proply/ui/components/badge"
import { Button } from "@proply/ui/components/button"
import { Card, CardDescription, CardHeader, CardPanel, CardTitle } from "@proply/ui/components/card"
import {
  DataTable,
  type DataTableColumnDef,
  DataTableColumnHeader,
} from "@proply/ui/components/data-table"
import { DraftReview } from "@proply/ui/components/draft-review"
import {
  NotificationCentre,
  type NotificationItem,
} from "@proply/ui/components/notification-centre"
import { PageHeader } from "@proply/ui/components/page-header"
import { toastManager } from "@proply/ui/components/toast"
import { VoiceNote } from "@proply/ui/components/voice-note"

import {
  AGENCY_NOTIFICATIONS,
  COMMS_DRAFT_TEMPLATES,
  type DraftChannelId,
  INITIAL_VOIP_CALLS,
  type VoipCallRecord,
} from "../data/platform-hubs"

export interface CommsHubScreenProps {
  branchId?: string
}

interface ApprovalDecision {
  id: string
  actor: string
  target: string
  approved: boolean
}

function formatDuration(seconds: number): string {
  const mins = Math.floor(seconds / 60)
  const secs = seconds % 60
  return `${mins}:${String(secs).padStart(2, "0")}`
}

function buildCallColumns(
  onConvertMissedCall: (call: VoipCallRecord) => void,
): DataTableColumnDef<VoipCallRecord>[] {
  return [
    {
      accessorKey: "reference",
      header: ({ column }) => <DataTableColumnHeader column={column} title="Call Ref" />,
      cell: ({ row }) => {
        const item = row.original
        return (
          <div className="flex items-center gap-2">
            {item.direction === "inbound" && (
              <PhoneIncomingIcon className="size-3.5 text-success" />
            )}
            {item.direction === "outbound" && <PhoneOutgoingIcon className="size-3.5 text-info" />}
            {item.direction === "missed" && (
              <PhoneMissedIcon className="size-3.5 text-destructive" />
            )}
            <div className="flex flex-col">
              <span className="font-mono font-medium text-xs">{item.reference}</span>
              <span className="text-[11px] text-muted-foreground tabular-nums">
                {item.startedAt}
              </span>
            </div>
          </div>
        )
      },
    },
    {
      accessorKey: "callerName",
      header: ({ column }) => <DataTableColumnHeader column={column} title="Caller & Screen-Pop" />,
      cell: ({ row }) => {
        const item = row.original
        return (
          <div className="flex flex-col gap-0.5">
            <div className="flex items-center gap-1.5">
              <span className="font-medium text-sm">{item.callerName}</span>
              <Badge size="sm" variant={item.screenPopMatched ? "success" : "warning"}>
                {item.screenPopMatched ? "Matched" : "Unmatched"}
              </Badge>
            </div>
            <span className="text-muted-foreground text-xs">{item.phoneNumber}</span>
          </div>
        )
      },
    },
    {
      accessorKey: "propertyAddress",
      header: "Linked Property",
      cell: ({ row }) => (
        <div className="flex flex-col">
          <span className="text-sm">{row.original.propertyAddress}</span>
          <span className="text-muted-foreground text-xs">{row.original.branchName}</span>
        </div>
      ),
    },
    {
      accessorKey: "direction",
      header: "Direction",
      cell: ({ row }) => {
        const direction = row.original.direction
        const variant =
          direction === "missed" ? "error" : direction === "inbound" ? "success" : "info"
        return (
          <Badge className="capitalize" size="sm" variant={variant}>
            {direction}
          </Badge>
        )
      },
    },
    {
      accessorKey: "durationSec",
      header: ({ column }) => <DataTableColumnHeader column={column} title="Duration" />,
      cell: ({ row }) => (
        <span className="font-mono text-xs tabular-nums">
          {formatDuration(row.original.durationSec)}
        </span>
      ),
    },
    {
      id: "action",
      header: "Intake Action",
      enableSorting: false,
      cell: ({ row }) => {
        const item = row.original
        if (item.direction === "missed" && !item.enquiryConverted) {
          return (
            <Button
              onClick={(event) => {
                event.stopPropagation()
                onConvertMissedCall(item)
              }}
              size="xs"
              variant="outline"
            >
              <UserPlusIcon />
              Convert to enquiry
            </Button>
          )
        }
        if (item.enquiryConverted) {
          return (
            <Badge size="sm" variant="info">
              Enquiry logged
            </Badge>
          )
        }
        return <span className="text-muted-foreground text-xs">{item.handledBy}</span>
      },
    },
  ]
}

export function CommsHubScreen(_props: CommsHubScreenProps): React.ReactElement {
  const [calls, setCalls] = useState<VoipCallRecord[]>(INITIAL_VOIP_CALLS)
  const [selectedCallId, setSelectedCallId] = useState<string>(
    INITIAL_VOIP_CALLS[0]?.id ?? "call-01",
  )
  const [draftChannel, setDraftChannel] = useState<DraftChannelId>("whatsapp")
  const [decisions, setDecisions] = useState<ApprovalDecision[]>([])

  const selectedCall = calls.find((call) => call.id === selectedCallId) ?? calls[0]
  const activeDraft = COMMS_DRAFT_TEMPLATES[draftChannel]

  const missedUnconvertedCount = calls.filter(
    (call) => call.direction === "missed" && !call.enquiryConverted,
  ).length

  const handleConvertMissedCall = useCallback((call: VoipCallRecord) => {
    setCalls((current) =>
      current.map((item) =>
        item.id === call.id
          ? {
              ...item,
              enquiryConverted: true,
              handledBy: "Enquiry ENQ-2026-1198",
            }
          : item,
      ),
    )
    toastManager.add({
      title: "Missed call converted to enquiry",
      description: `${call.reference} queued in Module 4 lead intake with transcript attached.`,
      type: "success",
    })
  }, [])

  const handleNotificationDecision = useCallback((item: NotificationItem, approved: boolean) => {
    setDecisions((current) => [
      {
        id: `${item.id}-${Date.now()}`,
        actor: item.actor.name,
        target: item.target ?? item.action,
        approved,
      },
      ...current,
    ])
    toastManager.add({
      title: approved ? "Request approved" : "Request declined",
      description: `${item.target ?? item.actor.name} updated in activity timeline.`,
      type: approved ? "success" : "warning",
    })
  }, [])

  const handleSimulateScreenPop = () => {
    const firstMissed = calls.find((call) => call.direction === "missed")
    if (firstMissed) {
      setSelectedCallId(firstMissed.id)
    }
    toastManager.add({
      title: "VoIP caller screen-pop active",
      description: "Loaded caller record, AI call summary and word-synced transcript.",
      type: "info",
    })
  }

  const callColumns = useMemo(
    () => buildCallColumns(handleConvertMissedCall),
    [handleConvertMissedCall],
  )

  return (
    <div className="flex flex-col gap-6 p-6">
      <PageHeader
        actions={
          <div className="flex items-center gap-2">
            <Button onClick={handleSimulateScreenPop} size="sm" variant="outline">
              <HeadphonesIcon />
              Caller screen-pop
            </Button>
            <NotificationCentre
              notifications={AGENCY_NOTIFICATIONS}
              onRequest={handleNotificationDecision}
              onSettings={() =>
                toastManager.add({
                  title: "Notification routing",
                  description: "Branch escalations and WAL alerts route to assigned negotiators.",
                  type: "info",
                })
              }
            />
          </div>
        }
        badge={
          <div className="flex items-center gap-1.5">
            <Badge size="sm" variant="success">
              VoIP Online
            </Badge>
            <Badge size="sm" variant={missedUnconvertedCount > 0 ? "warning" : "secondary"}>
              {missedUnconvertedCount} missed awaiting intake
            </Badge>
          </div>
        }
        description="Unified VoIP call recordings with word-level AI transcripts, WhatsApp Business 24-hour window drafts and interactive approval notifications."
        title="Comms, VoIP & Notification Centre"
      />

      <div className="grid gap-6 xl:grid-cols-12">
        <Card className="xl:col-span-6">
          <CardHeader className="border-b">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle>VoIP Recording & Word-Synced Transcript</CardTitle>
                <CardDescription>
                  Click any word in the AI transcript to seek the recording or select another call
                  from the register below.
                </CardDescription>
              </div>
              {selectedCall && (
                <Badge size="sm" variant="outline">
                  {selectedCall.reference}
                </Badge>
              )}
            </div>
          </CardHeader>
          <CardPanel className="flex flex-col gap-4">
            {selectedCall && (
              <>
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-muted/30 p-3 text-xs">
                  <div className="flex items-center gap-2">
                    <UserCheckIcon className="size-4 text-primary" />
                    <div className="flex flex-col">
                      <span className="font-medium text-foreground">{selectedCall.callerName}</span>
                      <span className="text-muted-foreground">
                        {selectedCall.callerRole} at {selectedCall.propertyAddress}
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Badge
                      size="sm"
                      variant={selectedCall.screenPopMatched ? "success" : "warning"}
                    >
                      {selectedCall.screenPopMatched ? "Party Matched" : "New Caller"}
                    </Badge>
                    {selectedCall.direction === "missed" && !selectedCall.enquiryConverted && (
                      <Button
                        onClick={() => handleConvertMissedCall(selectedCall)}
                        size="xs"
                        variant="default"
                      >
                        <UserPlusIcon />
                        Create Enquiry
                      </Button>
                    )}
                  </div>
                </div>

                <VoiceNote
                  className="max-w-none"
                  defaultTranscriptOpen
                  duration={selectedCall.durationSec}
                  key={selectedCall.id}
                  sender={selectedCall.sender}
                  sentAt={selectedCall.startedAt}
                  transcript={selectedCall.transcript}
                  unplayed={false}
                />

                <div className="rounded-xl border bg-muted/20 p-3 text-xs">
                  <div className="flex items-center gap-1.5 font-medium text-foreground">
                    <SparklesIcon className="size-3.5 text-info" />
                    <span>AI Call Summary</span>
                  </div>
                  <p className="mt-1 text-muted-foreground leading-relaxed">
                    {selectedCall.aiSummary}
                  </p>
                </div>
              </>
            )}
          </CardPanel>
        </Card>

        <Card className="xl:col-span-6">
          <CardHeader className="border-b">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle>WhatsApp Business & Email Draft Review</CardTitle>
                <CardDescription>
                  Switch tone, edit copy inline and send with timed undo protection and 24-hour
                  session window compliance.
                </CardDescription>
              </div>
              <div className="flex items-center gap-1 rounded-lg bg-muted p-0.5">
                <Button
                  onClick={() => setDraftChannel("whatsapp")}
                  size="xs"
                  variant={draftChannel === "whatsapp" ? "secondary" : "ghost"}
                >
                  <MessageCircleIcon />
                  WhatsApp
                </Button>
                <Button
                  onClick={() => setDraftChannel("email")}
                  size="xs"
                  variant={draftChannel === "email" ? "secondary" : "ghost"}
                >
                  <MailIcon />
                  Email
                </Button>
              </div>
            </div>
          </CardHeader>
          <CardPanel className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-muted/30 px-3 py-2 text-xs">
              <div className="flex items-center gap-1.5 font-medium text-foreground">
                <ClockIcon className="size-3.5 text-success" />
                <span>{activeDraft.channelBadge}</span>
              </div>
              <Badge size="sm" variant="secondary">
                {activeDraft.templateCategory}
              </Badge>
            </div>

            <DraftReview
              attachment={activeDraft.attachment}
              bodies={activeDraft.bodies}
              className="max-w-none"
              key={activeDraft.id}
              onSend={(draft) =>
                toastManager.add({
                  title: `${activeDraft.label} dispatched`,
                  description: `Logged to ${draft.to.name} activity timeline.`,
                  type: "success",
                })
              }
              recipients={activeDraft.recipients}
              subject={activeDraft.subject}
              undoMs={5000}
            />

            {decisions.length > 0 && (
              <div className="flex flex-col gap-1.5 rounded-xl border bg-muted/20 p-3 text-xs">
                <span className="font-medium text-foreground">Recent Notification Approvals</span>
                {decisions.slice(0, 3).map((decision) => (
                  <div className="flex items-center justify-between gap-2" key={decision.id}>
                    <span className="flex items-center gap-1.5 text-muted-foreground">
                      <CheckCircle2Icon className="size-3.5 text-success" />
                      {decision.target}
                    </span>
                    <Badge size="sm" variant={decision.approved ? "success" : "warning"}>
                      {decision.approved ? "Approved" : "Declined"}
                    </Badge>
                  </div>
                ))}
              </div>
            )}
          </CardPanel>
        </Card>
      </div>

      <section aria-label="VoIP call register" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-heading font-semibold text-base tracking-tight">
              VoIP Call Register
            </h2>
            <p className="text-muted-foreground text-xs">
              Select any call row to load its recording and word-level AI transcript, or convert
              missed calls directly into enquiries.
            </p>
          </div>
          <Badge size="sm" variant="secondary">
            {calls.length} calls today
          </Badge>
        </div>

        <DataTable
          activeRowId={selectedCall?.id ?? null}
          columns={callColumns}
          data={calls}
          getRowId={(row) => row.id}
          onRowClick={(row) => setSelectedCallId(row.id)}
        />
      </section>
    </div>
  )
}
