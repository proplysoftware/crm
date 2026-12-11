import {
  AlertTriangleIcon,
  ArrowUpRightIcon,
  CheckCircle2Icon,
  ClockIcon,
  FileTextIcon,
  MessageSquarePlusIcon,
  PlusIcon,
  SaveIcon,
  ScaleIcon,
  SendIcon,
  ShieldAlertIcon,
} from "lucide-react"
import type React from "react"
import { useState } from "react"
import { Badge } from "@proply/ui/components/badge"
import { Button } from "@proply/ui/components/button"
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
import {
  RecordActivity,
  type RecordActivityEntry,
  type RecordMilestone,
  RecordMilestones,
  RecordOverview,
  RecordPerson,
  RecordProgress,
  RecordProgressRing,
  type RecordProperty,
} from "@proply/ui/components/record-overview"
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "@proply/ui/components/select"
import { StatusPill } from "@proply/ui/components/status-dot"
import { Switch } from "@proply/ui/components/switch"
import { Textarea } from "@proply/ui/components/textarea"
import { toastManager } from "@proply/ui/components/toast"
import { cn } from "@proply/ui/lib/utils"
import {
  COMPLAINT_SEVERITY_META,
  COMPLAINT_STAGE_META,
  type ComplaintRecord,
  type ComplaintStage,
  SLA_STATUS_META,
  TPO_SLA_STANDARDS,
} from "../data/complaints"
import { AGENCY_STAFF } from "../data/people"
import { useAgencyWorkflows } from "../state/agency-store"

export interface ComplaintDetailScreenProps {
  complaintId: string
  onBack: () => void
  onOpenProperty: (propertyId: string) => void
}

type ComplaintDetailTab = "overview" | "investigation" | "redress" | "activity"
type InvestigationNoteType =
  | "Complainant contact"
  | "Staff statement"
  | "Ombudsman correspondence"
  | "Internal review"

interface EvidenceItem {
  id: string
  title: string
  reference: string
  verified: boolean
}

const COMPLAINT_DETAIL_CONFIG = {
  percentComplete: 100,
  percentInProgress: 50,
  percentPending: 0,
  unknownDate: "—",
} as const

const STAGE_ORDER: readonly ComplaintStage[] = [
  "logged",
  "acknowledged",
  "investigating",
  "stage_1_issued",
  "stage_2_review",
  "final_viewpoint",
  "ombudsman_referred",
  "resolved",
] as const

const INVESTIGATION_NOTE_TYPES: readonly InvestigationNoteType[] = [
  "Complainant contact",
  "Staff statement",
  "Ombudsman correspondence",
  "Internal review",
] as const

const STAGE_ADVANCE_ACTION: Partial<
  Record<ComplaintStage, { label: string; nextStage: ComplaintStage; detail: string }>
> = {
  logged: {
    label: "Send 3-Day Acknowledgement",
    nextStage: "acknowledged",
    detail: "Written acknowledgement issued within 3 working days with copy of TPO/PRS procedure.",
  },
  acknowledged: {
    label: "Start Investigation",
    nextStage: "investigating",
    detail: "Formal file audit and staff interviews commenced ahead of 15-working-day Stage 1 SLA.",
  },
  investigating: {
    label: "Issue Stage 1 Response",
    nextStage: "stage_1_issued",
    detail: "Stage 1 written investigation response and findings issued to complainant.",
  },
  stage_1_issued: {
    label: "Escalate to Stage 2 Review",
    nextStage: "stage_2_review",
    detail: "Escalated to Stage 2 Director / senior review following complainant reply.",
  },
  stage_2_review: {
    label: "Issue 8-Week Final Viewpoint",
    nextStage: "final_viewpoint",
    detail:
      "Final Viewpoint (deadlock) letter issued advising 12-month referral right to TPO / PRS.",
  },
  ombudsman_referred: {
    label: "Mark Resolved",
    nextStage: "resolved",
    detail: "Ombudsman adjudication concluded and complaint file closed.",
  },
}

function isComplaintDetailTab(value: string): value is ComplaintDetailTab {
  return (
    value === "overview" || value === "investigation" || value === "redress" || value === "activity"
  )
}

function isInvestigationNoteType(value: string): value is InvestigationNoteType {
  return INVESTIGATION_NOTE_TYPES.some((item) => item === value)
}

function isEscalationTargetStage(
  value: string | null,
): value is "stage_2_review" | "final_viewpoint" | "ombudsman_referred" {
  return value === "stage_2_review" || value === "final_viewpoint" || value === "ombudsman_referred"
}

function initialsOf(name: string): string {
  return name
    .split(" ")
    .filter((part) => /^[A-Za-z]/.test(part))
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("")
}

function stageIndex(stage: ComplaintStage): number {
  return STAGE_ORDER.indexOf(stage)
}

function computeRedressProgress(stage: ComplaintStage): number {
  const index = stageIndex(stage)
  return Math.round(((index + 1) / STAGE_ORDER.length) * COMPLAINT_DETAIL_CONFIG.percentComplete)
}

function buildMilestones(complaint: ComplaintRecord): RecordMilestone[] {
  const idx = stageIndex(complaint.stage)
  const definitions: { id: string; name: string; minIdx: number; doneIdx: number; date: string }[] =
    [
      {
        id: "logged",
        name: "Logged",
        minIdx: 0,
        doneIdx: 1,
        date: complaint.receivedDate,
      },
      {
        id: "acknowledged",
        name: `Acknowledged (${TPO_SLA_STANDARDS.ackWorkingDays} working days)`,
        minIdx: 1,
        doneIdx: 2,
        date: complaint.ackDueDate,
      },
      {
        id: "investigating",
        name: "Investigating",
        minIdx: 2,
        doneIdx: 3,
        date: COMPLAINT_DETAIL_CONFIG.unknownDate,
      },
      {
        id: "stage_1_issued",
        name: `Stage 1 Issued (${TPO_SLA_STANDARDS.stage1WorkingDays} working days)`,
        minIdx: 3,
        doneIdx: 4,
        date: complaint.stage1DueDate,
      },
      {
        id: "final_viewpoint",
        name: `Stage 2 / Final Viewpoint (${TPO_SLA_STANDARDS.finalViewpointWeeks} weeks)`,
        minIdx: 4,
        doneIdx: 7,
        date: complaint.finalViewpointDueDate,
      },
      {
        id: "resolved",
        name: "Resolved & Closed",
        minIdx: 7,
        doneIdx: 7,
        date: complaint.stage === "resolved" ? "Closed" : COMPLAINT_DETAIL_CONFIG.unknownDate,
      },
    ]

  return definitions.map((step) => {
    const done =
      idx >= step.doneIdx
        ? COMPLAINT_DETAIL_CONFIG.percentComplete
        : idx >= step.minIdx
          ? COMPLAINT_DETAIL_CONFIG.percentInProgress
          : COMPLAINT_DETAIL_CONFIG.percentPending
    return {
      id: step.id,
      name: step.name,
      date: step.date,
      done,
    }
  })
}

function buildInitialEvidence(complaint: ComplaintRecord): EvidenceItem[] {
  const stageIdx = stageIndex(complaint.stage)
  return [
    {
      id: `${complaint.id}-ev-1`,
      title: `Original ${complaint.channel.toLowerCase()} complaint & correspondence`,
      reference: `${complaint.reference}-DOC-01`,
      verified: true,
    },
    {
      id: `${complaint.id}-ev-2`,
      title: "Branch call log & negotiator activity audit",
      reference: `${complaint.reference}-AUD-02`,
      verified: stageIdx >= 2,
    },
    {
      id: `${complaint.id}-ev-3`,
      title: "Signed terms of business / tenancy agreement clause review",
      reference: `${complaint.reference}-TOB-03`,
      verified: stageIdx >= 3,
    },
  ]
}

function buildAsideProperties(
  complaint: ComplaintRecord,
  onOpenProperty: (propertyId: string) => void,
): RecordProperty[] {
  const stageMeta = COMPLAINT_STAGE_META[complaint.stage]
  const severityMeta = COMPLAINT_SEVERITY_META[complaint.severity]
  const slaMeta = SLA_STATUS_META[complaint.slaStatus]
  return [
    {
      label: "Reference",
      value: <span className="font-medium tabular-nums text-xs">{complaint.reference}</span>,
    },
    { label: "Stage", value: <StatusPill label={stageMeta.label} tone={stageMeta.tone} /> },
    {
      label: "Severity",
      value: <StatusPill label={severityMeta.label} tone={severityMeta.tone} />,
    },
    { label: "SLA Status", value: <StatusPill label={slaMeta.label} tone={slaMeta.tone} /> },
    {
      label: "Complainant",
      value: (
        <span className="truncate text-xs">
          {complaint.complainantName} ({complaint.complainantRole})
        </span>
      ),
    },
    {
      label: "Property",
      value:
        complaint.propertyId && complaint.propertyAddress ? (
          <Button
            className="h-auto px-0 text-xs"
            onClick={() => {
              if (complaint.propertyId) onOpenProperty(complaint.propertyId)
            }}
            size="xs"
            variant="link"
          >
            <span className="truncate">{complaint.propertyAddress}</span>
            <ArrowUpRightIcon className="size-3 shrink-0" />
          </Button>
        ) : (
          <span className="text-muted-foreground text-xs">None</span>
        ),
    },
    {
      label: "Handler",
      value: (
        <>
          <RecordPerson initials={complaint.owner.initials} tone={stageMeta.tone} />
          <span className="truncate">{complaint.owner.name}</span>
        </>
      ),
    },
    {
      label: "Branch",
      value: (
        <span className="inline-flex h-6 items-center rounded-md border px-2 text-xs">
          {complaint.branchName}
        </span>
      ),
    },
    {
      label: "Ombudsman",
      value: (
        <span className="truncate tabular-nums text-xs">
          {complaint.ombudsmanRef ?? "Not referred"}
        </span>
      ),
    },
  ]
}

function buildNextUpCallout(complaint: ComplaintRecord): { heading: string; body: string } {
  if (complaint.stage === "resolved") {
    return {
      heading: "Case closed",
      body: "Resolution confirmed and full TPO / PRS audit trail retained.",
    }
  }
  if (complaint.stage === "logged") {
    return {
      heading: "3-working-day SLA",
      body: `Send formal written acknowledgement by ${complaint.ackDueDate} with copy of complaints procedure.`,
    }
  }
  if (complaint.stage === "acknowledged" || complaint.stage === "investigating") {
    return {
      heading: "15-working-day SLA",
      body: `Issue Stage 1 written response by ${complaint.stage1DueDate} (${complaint.owner.name}).`,
    }
  }
  if (complaint.stage === "ombudsman_referred") {
    return {
      heading: "Ombudsman adjudication",
      body: `Active referral ${complaint.ombudsmanRef ?? "pending case ID"}. Maintain full evidence bundle.`,
    }
  }
  return {
    heading: "8-week statutory deadline",
    body: `Issue Final Viewpoint letter by ${complaint.finalViewpointDueDate} to remain compliant with TPO / PRS rules.`,
  }
}

function buildActivityEntries(complaint: ComplaintRecord): RecordActivityEntry[] {
  const tone = COMPLAINT_STAGE_META[complaint.stage].tone
  return complaint.timeline.map((entry) => ({
    id: entry.id,
    who: entry.actor,
    initials: initialsOf(entry.actor),
    tone,
    text: entry.summary,
    detail: entry.detail,
    time: entry.when,
  }))
}

function appendTimeline(
  current: ComplaintRecord,
  summary: string,
  detail: string,
  actor?: string,
): ComplaintRecord {
  return {
    ...current,
    timeline: [
      {
        id: `ct-${Date.now()}`,
        actor: actor ?? current.owner.name,
        summary,
        detail,
        when: "Just now",
      },
      ...current.timeline,
    ],
  }
}

function ComplaintDetailContent({
  complaint,
  onBack,
  onOpenProperty,
}: {
  complaint: ComplaintRecord
  onBack: () => void
  onOpenProperty: (propertyId: string) => void
}): React.ReactElement {
  const { setComplaints } = useAgencyWorkflows()
  const [tab, setTab] = useState<ComplaintDetailTab>("overview")
  const [rootCauseDraft, setRootCauseDraft] = useState(complaint.rootCause)
  const [evidenceItems, setEvidenceItems] = useState<EvidenceItem[]>(() =>
    buildInitialEvidence(complaint),
  )
  const [newEvidenceTitle, setNewEvidenceTitle] = useState("")
  const [newEvidenceRef, setNewEvidenceRef] = useState("")

  const [apologyIssued, setApologyIssued] = useState(
    complaint.redressOffered.toLowerCase().includes("apolog"),
  )
  const [goodwillPounds, setGoodwillPounds] = useState("")
  const [feeWaiverPounds, setFeeWaiverPounds] = useState("")
  const [remedialCommitment, setRemedialCommitment] = useState(
    complaint.redressOffered === "None yet" ? "" : complaint.redressOffered,
  )
  const [ombudsmanRefDraft, setOmbudsmanRefDraft] = useState(complaint.ombudsmanRef ?? "")

  const [escalateDialogOpen, setEscalateDialogOpen] = useState(false)
  const [escalateTargetStage, setEscalateTargetStage] = useState<
    "stage_2_review" | "final_viewpoint" | "ombudsman_referred"
  >(complaint.stage === "final_viewpoint" ? "ombudsman_referred" : "stage_2_review")
  const [escalateOmbudsmanRef, setEscalateOmbudsmanRef] = useState(complaint.ombudsmanRef ?? "")
  const [escalateNote, setEscalateNote] = useState("")

  const [noteType, setNoteType] = useState<InvestigationNoteType>("Complainant contact")
  const [noteDraft, setNoteDraft] = useState("")

  const stageMeta = COMPLAINT_STAGE_META[complaint.stage]
  const severityMeta = COMPLAINT_SEVERITY_META[complaint.severity]
  const slaMeta = SLA_STATUS_META[complaint.slaStatus]
  const progress = computeRedressProgress(complaint.stage)
  const milestones = buildMilestones(complaint)
  const activity = buildActivityEntries(complaint)
  const nextUp = buildNextUpCallout(complaint)
  const primaryAdvance = STAGE_ADVANCE_ACTION[complaint.stage]
  const currentIdx = stageIndex(complaint.stage)

  function updateComplaint(updater: (current: ComplaintRecord) => ComplaintRecord): void {
    setComplaints((list) => list.map((item) => (item.id === complaint.id ? updater(item) : item)))
  }

  function handleAdvanceStage(nextStage: ComplaintStage, detail: string): void {
    const nextMeta = COMPLAINT_STAGE_META[nextStage]
    updateComplaint((current) =>
      appendTimeline(
        {
          ...current,
          stage: nextStage,
          slaStatus: nextStage === "resolved" ? "met" : current.slaStatus,
        },
        `Moved to ${nextMeta.label}`,
        detail,
      ),
    )
    toastManager.add({
      title: `${complaint.reference} updated`,
      description: `Stage advanced to ${nextMeta.label}.`,
      type: "success",
    })
  }

  function handlePrimaryAction(): void {
    if (complaint.stage === "final_viewpoint") {
      setEscalateTargetStage("ombudsman_referred")
      setEscalateOmbudsmanRef(complaint.ombudsmanRef ?? "")
      setEscalateDialogOpen(true)
      return
    }
    if (primaryAdvance) {
      handleAdvanceStage(primaryAdvance.nextStage, primaryAdvance.detail)
    }
  }

  function handleSubmitEscalation(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault()
    const nextMeta = COMPLAINT_STAGE_META[escalateTargetStage]
    const trimmedRef = escalateOmbudsmanRef.trim() || null
    const detailText =
      escalateNote.trim() ||
      (trimmedRef
        ? `Escalated to ${nextMeta.label} under reference ${trimmedRef}.`
        : `Escalated to ${nextMeta.label}.`)
    updateComplaint((current) =>
      appendTimeline(
        {
          ...current,
          stage: escalateTargetStage,
          ombudsmanRef: trimmedRef ?? current.ombudsmanRef,
        },
        `Escalated to ${nextMeta.label}`,
        detailText,
      ),
    )
    if (trimmedRef) {
      setOmbudsmanRefDraft(trimmedRef)
    }
    toastManager.add({
      title: `Case updated to ${nextMeta.label}`,
      description: trimmedRef ? `Ombudsman ref ${trimmedRef} recorded.` : complaint.reference,
      type: "success",
    })
    setEscalateNote("")
    setEscalateDialogOpen(false)
  }

  function handleSaveRootCause(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault()
    const trimmed = rootCauseDraft.trim()
    if (!trimmed) return
    updateComplaint((current) =>
      appendTimeline(
        {
          ...current,
          rootCause: trimmed,
        },
        "Root cause analysis updated",
        trimmed,
      ),
    )
    toastManager.add({
      title: "Root cause saved",
      description: `Updated investigation record on ${complaint.reference}.`,
      type: "success",
    })
  }

  function handleChangeHandler(staffName: string): void {
    const member = AGENCY_STAFF.find((staff) => staff.name === staffName)
    if (!member) return
    updateComplaint((current) =>
      appendTimeline(
        {
          ...current,
          owner: member,
        },
        `Complaint handler reassigned to ${member.name}`,
        `Transferred formal ownership on ${complaint.reference}.`,
      ),
    )
    toastManager.add({
      title: "Handler reassigned",
      description: `${complaint.reference} now owned by ${member.name}.`,
      type: "success",
    })
  }

  function handleAddEvidence(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault()
    const title = newEvidenceTitle.trim()
    if (!title) return
    const ref = newEvidenceRef.trim() || `${complaint.reference}-EV-0${evidenceItems.length + 1}`
    setEvidenceItems((current) => [
      ...current,
      { id: `ev-${Date.now()}`, title, reference: ref, verified: false },
    ])
    setNewEvidenceTitle("")
    setNewEvidenceRef("")
    toastManager.add({
      title: "Evidence item logged",
      description: `${ref} added to investigation checklist.`,
      type: "success",
    })
  }

  function formatRedressSummary(): string {
    const parts: string[] = []
    if (apologyIssued) parts.push("Formal written apology issued")
    const goodwill = Number(goodwillPounds.replaceAll(/[^0-9]/g, ""))
    if (goodwill > 0) parts.push(`£${goodwill} goodwill payment`)
    const waiver = Number(feeWaiverPounds.replaceAll(/[^0-9]/g, ""))
    if (waiver > 0) parts.push(`£${waiver} fee waiver`)
    if (remedialCommitment.trim().length > 0) parts.push(remedialCommitment.trim())
    return parts.length > 0 ? parts.join(", ") : "None yet"
  }

  function handleSaveRedress(closeCase: boolean): void {
    const redressText = formatRedressSummary()
    const trimmedRef = ombudsmanRefDraft.trim() || null
    updateComplaint((current) =>
      appendTimeline(
        {
          ...current,
          redressOffered: redressText,
          ombudsmanRef: trimmedRef,
          stage: closeCase ? "resolved" : current.stage,
          slaStatus: closeCase ? "met" : current.slaStatus,
        },
        closeCase ? "Redress finalised and complaint closed" : "Redress offer updated",
        redressText,
      ),
    )
    toastManager.add({
      title: closeCase ? "Complaint resolved & closed" : "Redress offer saved",
      description: redressText,
      type: "success",
    })
  }

  function handleAddInvestigationNote(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault()
    const trimmed = noteDraft.trim()
    if (!trimmed) return
    updateComplaint((current) => appendTimeline(current, noteType, trimmed))
    setNoteDraft("")
    toastManager.add({
      title: `${noteType} logged`,
      description: `Added to immutable audit trail on ${complaint.reference}.`,
      type: "success",
    })
  }

  return (
    <>
      <RecordOverview
        actions={
          <>
            {complaint.stage !== "resolved" && (
              <Button onClick={handlePrimaryAction} size="sm">
                {complaint.stage === "logged" && <SendIcon />}
                {complaint.stage === "acknowledged" && <FileTextIcon />}
                {complaint.stage === "investigating" && <FileTextIcon />}
                {complaint.stage === "stage_1_issued" && <ShieldAlertIcon />}
                {complaint.stage === "stage_2_review" && <ScaleIcon />}
                {complaint.stage === "final_viewpoint" && <ScaleIcon />}
                {complaint.stage === "ombudsman_referred" && <CheckCircle2Icon />}
                {complaint.stage === "final_viewpoint"
                  ? "Log Ombudsman Referral"
                  : (primaryAdvance?.label ?? "Advance Stage")}
              </Button>
            )}
            {complaint.stage !== "resolved" && (
              <Button
                onClick={() => {
                  setEscalateTargetStage(
                    complaint.stage === "stage_2_review" ? "final_viewpoint" : "ombudsman_referred",
                  )
                  setEscalateOmbudsmanRef(complaint.ombudsmanRef ?? "")
                  setEscalateDialogOpen(true)
                }}
                size="sm"
                variant="outline"
              >
                <AlertTriangleIcon />
                Escalate / Ombudsman Ref
              </Button>
            )}
            {complaint.stage !== "resolved" && complaint.stage !== "ombudsman_referred" && (
              <Button
                onClick={() =>
                  handleAdvanceStage(
                    "resolved",
                    "Complaint resolved and written closure confirmation recorded.",
                  )
                }
                size="sm"
                variant="outline"
              >
                <CheckCircle2Icon />
                Mark Resolved
              </Button>
            )}
          </>
        }
        activeTab={tab}
        asideFooter={
          <>
            <div className="font-medium text-foreground">{nextUp.heading}</div>
            {nextUp.body}
          </>
        }
        asideHeader={
          <div className="flex items-center gap-2 font-medium text-muted-foreground text-xs">
            <RecordProgressRing tone={stageMeta.tone} value={progress} />
            <span className="tabular-nums">{progress}% redress progress</span>
          </div>
        }
        back={{ label: "Complaints Register", onClick: onBack }}
        badges={
          <>
            <StatusPill label={stageMeta.label} tone={stageMeta.tone} />
            <StatusPill label={`${severityMeta.label} severity`} tone={severityMeta.tone} />
            <StatusPill label={slaMeta.label} tone={slaMeta.tone} />
            {complaint.ombudsmanRef && (
              <Badge size="sm" variant="secondary">
                {complaint.ombudsmanRef}
              </Badge>
            )}
          </>
        }
        onTabChange={(id) => {
          if (isComplaintDetailTab(id)) {
            setTab(id)
          }
        }}
        properties={buildAsideProperties(complaint, onOpenProperty)}
        summary={`${complaint.complainantName} (${complaint.complainantRole}), received ${complaint.receivedDate} via ${complaint.channel}${complaint.propertyAddress ? ` for ${complaint.propertyAddress}` : ""}`}
        tabs={[
          { id: "overview", label: "Overview" },
          { id: "investigation", label: "Investigation", count: evidenceItems.length },
          { id: "redress", label: "Redress & Resolution" },
          { id: "activity", label: "Audit Log", count: complaint.timeline.length },
        ]}
        title={`${complaint.category} (${complaint.reference})`}
      >
        {tab === "overview" && (
          <>
            <RecordProgress
              meta={`Received ${complaint.receivedDate}`}
              stats={[
                { label: "Stage", value: stageMeta.label },
                { label: "Severity", value: severityMeta.label },
                { label: "SLA", value: slaMeta.label },
                { label: "Channel", value: complaint.channel },
              ]}
              title="TPO / Property Redress Scheme progression"
              tone={stageMeta.tone}
              value={progress}
            />

            <section className="flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <h2 className="font-medium">TPO / PRS Statutory SLA Clock</h2>
                <StatusPill label={slaMeta.label} tone={slaMeta.tone} />
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                <div className="flex flex-col gap-1 rounded-xl border bg-card p-3.5">
                  <span className="text-muted-foreground text-xs">Received</span>
                  <span className="font-heading font-semibold text-sm text-foreground tabular-nums">
                    {complaint.receivedDate}
                  </span>
                  <span className="text-muted-foreground text-[11px]">Via {complaint.channel}</span>
                </div>
                <div className="flex flex-col gap-1 rounded-xl border bg-card p-3.5">
                  <span className="text-muted-foreground text-xs">
                    Acknowledgement ({TPO_SLA_STANDARDS.ackWorkingDays}d)
                  </span>
                  <span className="font-heading font-semibold text-sm text-foreground tabular-nums">
                    {complaint.ackDueDate}
                  </span>
                  <span className="text-muted-foreground text-[11px]">
                    {currentIdx >= 1 ? "Completed" : "Statutory deadline"}
                  </span>
                </div>
                <div className="flex flex-col gap-1 rounded-xl border bg-card p-3.5">
                  <span className="text-muted-foreground text-xs">
                    Stage 1 ({TPO_SLA_STANDARDS.stage1WorkingDays} working days)
                  </span>
                  <span className="font-heading font-semibold text-sm text-foreground tabular-nums">
                    {complaint.stage1DueDate}
                  </span>
                  <span className="text-muted-foreground text-[11px]">
                    {currentIdx >= 3 ? "Issued" : "Written response due"}
                  </span>
                </div>
                <div className="flex flex-col gap-1 rounded-xl border bg-card p-3.5">
                  <span className="text-muted-foreground text-xs">
                    Final Viewpoint ({TPO_SLA_STANDARDS.finalViewpointWeeks} weeks)
                  </span>
                  <span className="font-heading font-semibold text-sm text-foreground tabular-nums">
                    {complaint.finalViewpointDueDate}
                  </span>
                  <span className="text-muted-foreground text-[11px]">
                    {currentIdx >= 5 ? "Issued / Closed" : "Deadlock deadline"}
                  </span>
                </div>
              </div>
            </section>

            <RecordMilestones
              items={milestones}
              title="Statutory Redress Milestones"
              tone={stageMeta.tone}
            />

            <section className="flex flex-col gap-3 rounded-xl border bg-card p-4">
              <h2 className="font-heading font-semibold text-sm text-foreground">
                Complaint Summary & Root Cause
              </h2>
              <div className="flex flex-col gap-3 text-sm">
                <div className="flex flex-col gap-1">
                  <span className="text-muted-foreground text-xs">Summary of complaint</span>
                  <p className="text-foreground leading-relaxed">{complaint.summary}</p>
                </div>
                <div className="grid grid-cols-1 gap-3 border-t pt-3 sm:grid-cols-2">
                  <div className="flex flex-col gap-1">
                    <span className="text-muted-foreground text-xs">Root cause</span>
                    <p className="text-foreground text-xs leading-relaxed">{complaint.rootCause}</p>
                  </div>
                  <div className="flex flex-col gap-1">
                    <span className="text-muted-foreground text-xs">
                      Redress / resolution offered
                    </span>
                    <p className="text-foreground text-xs leading-relaxed">
                      {complaint.redressOffered}
                    </p>
                  </div>
                </div>
              </div>
            </section>
          </>
        )}

        {tab === "investigation" && (
          <div className="flex flex-col gap-6">
            <section className="flex flex-col gap-4 rounded-xl border bg-card p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-heading font-semibold text-sm text-foreground">
                  Root Cause & Handler Assignment
                </h2>
                <div className="w-52">
                  <Select
                    onValueChange={(value) => {
                      if (value) handleChangeHandler(value)
                    }}
                    value={complaint.owner.name}
                  >
                    <SelectTrigger size="sm">
                      <SelectValue>{complaint.owner.name}</SelectValue>
                    </SelectTrigger>
                    <SelectPopup>
                      {AGENCY_STAFF.map((member) => (
                        <SelectItem key={member.name} value={member.name}>
                          {member.name}
                        </SelectItem>
                      ))}
                    </SelectPopup>
                  </Select>
                </div>
              </div>
              <form className="flex flex-col gap-3" onSubmit={handleSaveRootCause}>
                <Field>
                  <FieldLabel>Investigation root cause summary</FieldLabel>
                  <Textarea
                    onChange={(event) => setRootCauseDraft(event.target.value)}
                    placeholder="Document root cause, process gap, and branch accountability..."
                    value={rootCauseDraft}
                  />
                </Field>
                <div className="flex justify-end">
                  <Button size="sm" type="submit">
                    <SaveIcon />
                    Save Root Cause
                  </Button>
                </div>
              </form>
            </section>

            <section className="flex flex-col gap-3 rounded-xl border bg-card p-4">
              <div className="flex items-center justify-between">
                <div className="flex flex-col">
                  <h2 className="font-heading font-semibold text-sm text-foreground">
                    Evidence & Findings Checklist
                  </h2>
                  <p className="text-muted-foreground text-xs">
                    Verify documents and witness statements for Stage 1, Stage 2, or TPO bundle
                    submission.
                  </p>
                </div>
                <Badge size="sm" variant="secondary">
                  {evidenceItems.filter((item) => item.verified).length}/{evidenceItems.length}{" "}
                  verified
                </Badge>
              </div>

              <div className="divide-y rounded-lg border">
                {evidenceItems.map((item) => (
                  <label
                    className="flex cursor-pointer items-center justify-between gap-3 px-3.5 py-2.5 text-sm"
                    key={item.id}
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <Checkbox
                        checked={item.verified}
                        onCheckedChange={(checked) => {
                          setEvidenceItems((current) =>
                            current.map((entry) =>
                              entry.id === item.id
                                ? { ...entry, verified: Boolean(checked) }
                                : entry,
                            ),
                          )
                        }}
                      />
                      <span
                        className={cn(
                          "truncate",
                          item.verified ? "text-muted-foreground" : "text-foreground",
                        )}
                      >
                        {item.title}
                      </span>
                    </div>
                    <Badge size="sm" variant="secondary">
                      {item.reference}
                    </Badge>
                  </label>
                ))}
              </div>

              <form
                className="grid grid-cols-1 gap-2 pt-1 sm:grid-cols-[1fr_160px_auto]"
                onSubmit={handleAddEvidence}
              >
                <Input
                  onChange={(event) => setNewEvidenceTitle(event.target.value)}
                  placeholder="Add finding or evidence description..."
                  size="sm"
                  value={newEvidenceTitle}
                />
                <Input
                  onChange={(event) => setNewEvidenceRef(event.target.value)}
                  placeholder="Doc ref (optional)"
                  size="sm"
                  value={newEvidenceRef}
                />
                <Button
                  disabled={newEvidenceTitle.trim().length === 0}
                  size="sm"
                  type="submit"
                  variant="outline"
                >
                  <PlusIcon />
                  Add evidence
                </Button>
              </form>
            </section>
          </div>
        )}

        {tab === "redress" && (
          <section className="flex flex-col gap-5 rounded-xl border bg-card p-5">
            <div className="flex flex-col gap-1">
              <h2 className="font-heading font-semibold text-sm text-foreground">
                Redress & Resolution Offer Desk
              </h2>
              <p className="text-muted-foreground text-xs">
                Record formal apologies, goodwill payments, fee waivers, remedial commitments, and
                Ombudsman case references.
              </p>
            </div>

            <div className="flex items-center justify-between gap-4 rounded-lg border bg-muted/30 px-4 py-3">
              <div className="flex flex-col">
                <span className="font-medium text-foreground text-sm">
                  Formal written apology issued
                </span>
                <span className="text-muted-foreground text-xs">
                  Confirm written apology has been issued to {complaint.complainantName}.
                </span>
              </div>
              <Switch
                aria-label="Apology issued"
                checked={apologyIssued}
                onCheckedChange={setApologyIssued}
              />
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field>
                <FieldLabel>Goodwill payment (£)</FieldLabel>
                <Input
                  onChange={(event) => setGoodwillPounds(event.target.value)}
                  placeholder="0"
                  type="number"
                  value={goodwillPounds}
                />
              </Field>
              <Field>
                <FieldLabel>Agency fee waiver / credit (£)</FieldLabel>
                <Input
                  onChange={(event) => setFeeWaiverPounds(event.target.value)}
                  placeholder="0"
                  type="number"
                  value={feeWaiverPounds}
                />
              </Field>
            </div>

            <Field>
              <FieldLabel>Remedial work or service commitment</FieldLabel>
              <Textarea
                onChange={(event) => setRemedialCommitment(event.target.value)}
                placeholder="Outline corrective actions, contractor attendance commitments, or fee credit schedule..."
                value={remedialCommitment}
              />
            </Field>

            <Field>
              <FieldLabel>Ombudsman referral case ID (TPO / PRS)</FieldLabel>
              <Input
                onChange={(event) => setOmbudsmanRefDraft(event.target.value)}
                placeholder="e.g. TPO-2026-44918 or PRS-2026-10294"
                value={ombudsmanRefDraft}
              />
            </Field>

            <div className="flex flex-wrap items-center justify-end gap-2 border-t pt-4">
              <Button onClick={() => handleSaveRedress(false)} size="sm" variant="outline">
                <SaveIcon />
                Save Redress Offer
              </Button>
              <Button onClick={() => handleSaveRedress(true)} size="sm">
                <CheckCircle2Icon />
                Save Redress & Close Complaint
              </Button>
            </div>
          </section>
        )}

        {tab === "activity" && (
          <div className="flex flex-col gap-6">
            <section className="flex flex-col gap-3 rounded-xl border bg-card p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <ClockIcon className="size-4 text-muted-foreground" />
                  <h2 className="font-heading font-semibold text-sm text-foreground">
                    Investigation Audit Entry
                  </h2>
                </div>
                <div className="flex flex-wrap items-center gap-1">
                  {INVESTIGATION_NOTE_TYPES.map((type) => (
                    <Button
                      key={type}
                      onClick={() => {
                        if (isInvestigationNoteType(type)) {
                          setNoteType(type)
                        }
                      }}
                      size="xs"
                      variant={noteType === type ? "secondary" : "ghost"}
                    >
                      {type}
                    </Button>
                  ))}
                </div>
              </div>
              <form className="flex flex-col gap-3" onSubmit={handleAddInvestigationNote}>
                <Textarea
                  onChange={(event) => setNoteDraft(event.target.value)}
                  placeholder={`Record immutable ${noteType.toLowerCase()} note for TPO / PRS audit file...`}
                  value={noteDraft}
                />
                <div className="flex justify-end">
                  <Button disabled={noteDraft.trim().length === 0} size="sm" type="submit">
                    <MessageSquarePlusIcon />
                    Record {noteType}
                  </Button>
                </div>
              </form>
            </section>

            <RecordActivity
              empty="No investigation entries logged yet."
              entries={activity}
              title="Immutable Complaint Audit Trail"
            />
          </div>
        )}
      </RecordOverview>

      <Dialog onOpenChange={setEscalateDialogOpen} open={escalateDialogOpen}>
        <DialogPopup>
          <DialogHeader>
            <DialogTitle>Escalate complaint / Log Ombudsman reference</DialogTitle>
            <DialogDescription>
              Advance {complaint.reference} to Director review, Final Viewpoint, or formal TPO /
              Property Redress Scheme referral.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSubmitEscalation}>
            <DialogPanel className="flex flex-col gap-4">
              <Field>
                <FieldLabel>Target stage</FieldLabel>
                <Select
                  onValueChange={(value) => {
                    if (isEscalationTargetStage(value)) {
                      setEscalateTargetStage(value)
                    }
                  }}
                  value={escalateTargetStage}
                >
                  <SelectTrigger>
                    <SelectValue>{COMPLAINT_STAGE_META[escalateTargetStage].label}</SelectValue>
                  </SelectTrigger>
                  <SelectPopup>
                    <SelectItem value="stage_2_review">Stage 2 Review</SelectItem>
                    <SelectItem value="final_viewpoint">Final Viewpoint</SelectItem>
                    <SelectItem value="ombudsman_referred">Ombudsman Referred</SelectItem>
                  </SelectPopup>
                </Select>
              </Field>
              <Field>
                <FieldLabel>Ombudsman case reference (TPO / PRS)</FieldLabel>
                <Input
                  onChange={(event) => setEscalateOmbudsmanRef(event.target.value)}
                  placeholder="e.g. TPO-2026-44918"
                  value={escalateOmbudsmanRef}
                />
              </Field>
              <Field>
                <FieldLabel>Escalation summary</FieldLabel>
                <Textarea
                  onChange={(event) => setEscalateNote(event.target.value)}
                  placeholder="Record reason for escalation, deadlock letter date, or TPO submission details..."
                  value={escalateNote}
                />
              </Field>
            </DialogPanel>
            <DialogFooter>
              <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
              <Button type="submit">Record escalation</Button>
            </DialogFooter>
          </form>
        </DialogPopup>
      </Dialog>
    </>
  )
}

export function ComplaintDetailScreen({
  complaintId,
  onBack,
  onOpenProperty,
}: ComplaintDetailScreenProps): React.ReactElement {
  const { complaints } = useAgencyWorkflows()
  const complaint = complaints.find((item) => item.id === complaintId) ?? null

  if (!complaint) {
    return (
      <div className="p-6">
        <Empty className="rounded-2xl border bg-card py-20">
          <EmptyMedia variant="icon">
            <ScaleIcon />
          </EmptyMedia>
          <EmptyHeader>
            <EmptyTitle>Complaint not found</EmptyTitle>
            <EmptyDescription>
              This formal complaint file may have been removed or the link is out of date.
            </EmptyDescription>
          </EmptyHeader>
          <Button onClick={onBack} size="sm">
            Back to Complaints Register
          </Button>
        </Empty>
      </div>
    )
  }

  return (
    <ComplaintDetailContent
      complaint={complaint}
      key={complaint.id}
      onBack={onBack}
      onOpenProperty={onOpenProperty}
    />
  )
}
