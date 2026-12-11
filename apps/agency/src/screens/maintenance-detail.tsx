import {
  AlertTriangleIcon,
  CalendarCheckIcon,
  CheckCircle2Icon,
  ExternalLinkIcon,
  FileTextIcon,
  FlameIcon,
  HammerIcon,
  MessageSquarePlusIcon,
  ReceiptIcon,
  SendIcon,
  ShieldCheckIcon,
  WrenchIcon,
} from "lucide-react"
import type React from "react"
import { useState } from "react"
import { Alert, AlertDescription, AlertTitle } from "@proply/ui/components/alert"
import { Badge } from "@proply/ui/components/badge"
import { Button } from "@proply/ui/components/button"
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
  Menu,
  MenuGroup,
  MenuGroupLabel,
  MenuPopup,
  MenuRadioGroup,
  MenuRadioItem,
  MenuTrigger,
} from "@proply/ui/components/menu"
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
import { StatusDot, StatusPill } from "@proply/ui/components/status-dot"
import { Switch } from "@proply/ui/components/switch"
import { Textarea } from "@proply/ui/components/textarea"
import { toastManager } from "@proply/ui/components/toast"
import { INSURANCE_STATUS_META } from "../data/contractors"
import {
  COST_ALLOCATION_LABELS,
  type CostAllocation,
  exceedsLandlordFloat,
  INSTRUCTION_TYPE_LABELS,
  type InstructionType,
  MAINTENANCE_CONFIG,
  MAINTENANCE_STATUS_META,
  type MaintenanceIssueRecord,
  type MaintenanceStatus,
  type MaintenanceUrgency,
  TENANT_ACCESS_LABELS,
  type TenantAccessArrangement,
  URGENCY_META,
} from "../data/maintenance"
import { formatPence } from "../data/properties"
import { useAgencyWorkflows } from "../state/agency-store"

type DetailTab = "overview" | "works-order" | "invoicing" | "activity"

type ActivityKind = "Tenant update" | "Landlord update" | "Contractor note" | "Internal note"

const WORKFLOW_CONFIG = {
  percentFull: 100,
  percentInProgress: 50,
  vatRatePercent: 20,
  defaultScheduledSlot: "13 Dec 2026 at 09:30",
  todayLabel: "10 Dec 2026",
  slaByUrgency: {
    emergency: "11 Dec 2026",
    urgent: "15 Dec 2026",
    routine: "28 Dec 2026",
  } as const,
} as const

const MILESTONE_STEPS: readonly {
  id: string
  label: string
  statuses: readonly MaintenanceStatus[]
}[] = [
  { id: "reported", label: "Reported", statuses: ["reported"] },
  { id: "triaged", label: "Triaged", statuses: ["triaged", "awaiting_quote"] },
  { id: "approved", label: "Approved", statuses: ["awaiting_approval"] },
  { id: "instructed", label: "Instructed", statuses: ["instructed"] },
  { id: "scheduled", label: "Scheduled", statuses: ["scheduled"] },
  { id: "completed", label: "Completed", statuses: ["completed"] },
  { id: "closed", label: "Closed", statuses: ["closed"] },
] as const

const STATUS_PROGRESS: Record<MaintenanceStatus, number> = {
  reported: 14,
  triaged: 28,
  awaiting_quote: 36,
  awaiting_approval: 48,
  instructed: 62,
  scheduled: 76,
  completed: 90,
  closed: 100,
}

const URGENCY_OPTIONS: readonly MaintenanceUrgency[] = ["emergency", "urgent", "routine"] as const

const INSTRUCTION_OPTIONS: readonly InstructionType[] = ["direct", "quote"] as const

const ACCESS_OPTIONS: readonly TenantAccessArrangement[] = [
  "tenant_present",
  "office_keys",
  "entry_notice",
] as const

const COST_ALLOCATION_OPTIONS: readonly CostAllocation[] = [
  "landlord",
  "tenant_recharge",
  "agency",
] as const

const ACTIVITY_KINDS: readonly ActivityKind[] = [
  "Tenant update",
  "Landlord update",
  "Contractor note",
  "Internal note",
] as const

function isDetailTab(value: string): value is DetailTab {
  return (
    value === "overview" || value === "works-order" || value === "invoicing" || value === "activity"
  )
}

function isUrgency(value: string): value is MaintenanceUrgency {
  return URGENCY_OPTIONS.some((item) => item === value)
}

function isInstructionType(value: string): value is InstructionType {
  return INSTRUCTION_OPTIONS.some((item) => item === value)
}

function isTenantAccess(value: string): value is TenantAccessArrangement {
  return ACCESS_OPTIONS.some((item) => item === value)
}

function isCostAllocation(value: string): value is CostAllocation {
  return COST_ALLOCATION_OPTIONS.some((item) => item === value)
}

function isActivityKind(value: string): value is ActivityKind {
  return ACTIVITY_KINDS.some((item) => item === value)
}

function showToast(
  title: string,
  description?: string,
  type: "success" | "info" | "warning" | "error" = "success",
): void {
  toastManager.add({ title, description, type })
}

function currentMilestoneIndex(status: MaintenanceStatus): number {
  const index = MILESTONE_STEPS.findIndex((step) => step.statuses.includes(status))
  return index >= 0 ? index : 0
}

function buildMilestones(issue: MaintenanceIssueRecord): RecordMilestone[] {
  const activeIdx = currentMilestoneIndex(issue.status)
  return MILESTONE_STEPS.map((step, index) => {
    const isLast = index === MILESTONE_STEPS.length - 1
    const done =
      index < activeIdx || (index === activeIdx && isLast)
        ? WORKFLOW_CONFIG.percentFull
        : index === activeIdx
          ? WORKFLOW_CONFIG.percentInProgress
          : 0
    const date =
      step.id === "reported"
        ? issue.reportedAt
        : step.id === "scheduled" && issue.scheduledDate
          ? issue.scheduledDate
          : "—"
    return { id: step.id, name: step.label, date, done }
  })
}

function computeNextUp(issue: MaintenanceIssueRecord): { title: string; body: string } {
  if (issue.status === "reported") {
    return {
      title: "Triage required",
      body: `Confirm urgency SLA (${URGENCY_META[issue.urgency].slaLabel}), assign a panel contractor, and verify float.`,
    }
  }
  if (issue.status === "triaged") {
    return exceedsLandlordFloat(issue) || issue.instructionType === "quote"
      ? {
          title: "Quote required",
          body: `Request an itemised contractor quote before seeking ${issue.landlordName} approval.`,
        }
      : {
          title: "Ready to instruct",
          body: `Within ${formatPence(issue.landlordFloatPence)} float — issue direct works order.`,
        }
  }
  if (issue.status === "awaiting_quote") {
    return {
      title: "Awaiting quote",
      body: "Enter quoted cost on Works Order tab and submit for landlord approval if over float.",
    }
  }
  if (issue.status === "awaiting_approval") {
    return {
      title: "Landlord approval pending",
      body: `Follow up with ${issue.landlordName} to authorise spend above ${formatPence(issue.landlordFloatPence)} float.`,
    }
  }
  if (issue.status === "instructed") {
    return {
      title: "Schedule attendance",
      body: `Confirm access (${TENANT_ACCESS_LABELS[issue.tenantAccess]}) and attendance slot with ${issue.contractorName ?? "contractor"}.`,
    }
  }
  if (issue.status === "scheduled") {
    return {
      title: "Booked visit",
      body: `Scheduled ${issue.scheduledDate ?? "TBC"}. Mark completed once works are signed off.`,
    }
  }
  if (issue.status === "completed") {
    return {
      title: "Reconcile invoice",
      body: "Verify contractor invoice breakdown and post to property ledger to close the ticket.",
    }
  }
  return {
    title: "Closed",
    body: `Works completed and settled under ${issue.invoiceRef ?? "posted invoice"}.`,
  }
}

function MaintenanceDetailContent({
  issue,
  onBack,
  onOpenProperty,
  onOpenContractor,
}: {
  issue: MaintenanceIssueRecord
  onBack: () => void
  onOpenProperty: (propertyId: string) => void
  onOpenContractor?: (contractorId: string) => void
}): React.ReactElement {
  const { setMaintenanceIssues, contractors } = useAgencyWorkflows()

  const [tab, setTab] = useState<DetailTab>("overview")

  const matchedContractor =
    contractors.find(
      (item) =>
        issue.contractorName !== null &&
        item.companyName.toLowerCase() === issue.contractorName.toLowerCase(),
    ) ?? null

  const [selectedContractorId, setSelectedContractorId] = useState<string>(
    matchedContractor?.id ?? contractors[0]?.id ?? "",
  )
  const [quotePounds, setQuotePounds] = useState<string>(
    issue.quotedCostPence !== null
      ? String(Math.round(issue.quotedCostPence / MAINTENANCE_CONFIG.pencePerPound))
      : "",
  )
  const [quoteNotes, setQuoteNotes] = useState("")
  const [accessNotes, setAccessNotes] = useState("")
  const [scheduledSlot, setScheduledSlot] = useState<string>(
    issue.scheduledDate ?? WORKFLOW_CONFIG.defaultScheduledSlot,
  )

  const [invoiceRefInput, setInvoiceRefInput] = useState<string>(
    issue.invoiceRef ?? `INV-${issue.reference.replace("WO-", "")}`,
  )
  const [invoiceNetPounds, setInvoiceNetPounds] = useState<string>(
    issue.quotedCostPence !== null
      ? String(Math.round(issue.quotedCostPence / MAINTENANCE_CONFIG.pencePerPound))
      : "250",
  )
  const [includeVat, setIncludeVat] = useState(true)
  const [ledgerPosted, setLedgerPosted] = useState(issue.status === "closed")

  const [activityKind, setActivityKind] = useState<ActivityKind>("Tenant update")
  const [activityText, setActivityText] = useState("")

  const statusMeta = MAINTENANCE_STATUS_META[issue.status]
  const urgencyMeta = URGENCY_META[issue.urgency]
  const progress = STATUS_PROGRESS[issue.status]
  const milestones = buildMilestones(issue)
  const completedMilestones = milestones.filter(
    (item) => item.done === WORKFLOW_CONFIG.percentFull,
  ).length
  const overFloat = exceedsLandlordFloat(issue)
  const nextUp = computeNextUp(issue)

  const parsedNetPounds = Number(invoiceNetPounds.replaceAll(/[^0-9.]/g, "")) || 0
  const netPence = Math.round(parsedNetPounds * MAINTENANCE_CONFIG.pencePerPound)
  const vatPence = includeVat
    ? Math.round((netPence * WORKFLOW_CONFIG.vatRatePercent) / WORKFLOW_CONFIG.percentFull)
    : 0
  const grossPence = netPence + vatPence

  function updateIssue(updater: (current: MaintenanceIssueRecord) => MaintenanceIssueRecord): void {
    setMaintenanceIssues((previous) =>
      previous.map((item) => (item.id === issue.id ? updater(item) : item)),
    )
  }

  function transitionStatus(nextStatus: MaintenanceStatus, summary: string, detail?: string): void {
    updateIssue((current) => {
      const nextScheduledDate =
        nextStatus === "scheduled"
          ? (current.scheduledDate ??
            (scheduledSlot.trim() || WORKFLOW_CONFIG.defaultScheduledSlot))
          : current.scheduledDate
      const nextInvoiceRef =
        (nextStatus === "completed" || nextStatus === "closed") && !current.invoiceRef
          ? `INV-${current.reference.replace("WO-", "")}`
          : current.invoiceRef
      const fallbackContractor = contractors.find((item) => item.id === selectedContractorId)
      const nextContractorName =
        nextStatus === "instructed" && !current.contractorName
          ? (fallbackContractor?.companyName ?? "London Premier Property Services")
          : current.contractorName
      const nextContractorTrade =
        nextStatus === "instructed" && !current.contractorTrade
          ? (fallbackContractor?.trade ?? "Multi-trade Maintenance")
          : current.contractorTrade

      return {
        ...current,
        status: nextStatus,
        contractorName: nextContractorName,
        contractorTrade: nextContractorTrade,
        scheduledDate: nextScheduledDate,
        scheduledThisWeek: nextStatus === "scheduled" ? true : current.scheduledThisWeek,
        invoiceRef: nextInvoiceRef,
        timeline: [
          {
            id: `mt-tr-${Date.now()}`,
            text: summary,
            detail:
              detail ??
              `${MAINTENANCE_STATUS_META[current.status].label} → ${MAINTENANCE_STATUS_META[nextStatus].label}`,
            when: "Just now",
          },
          ...current.timeline,
        ],
      }
    })
    showToast(
      `${issue.reference} updated`,
      `Status moved to ${MAINTENANCE_STATUS_META[nextStatus].label}`,
    )
  }

  function handleChangeUrgency(nextUrgency: MaintenanceUrgency): void {
    const nextSla = WORKFLOW_CONFIG.slaByUrgency[nextUrgency]
    updateIssue((current) => ({
      ...current,
      urgency: nextUrgency,
      slaTargetDate: nextSla,
      timeline: [
        {
          id: `mt-urg-${Date.now()}`,
          text: `Urgency updated to ${URGENCY_META[nextUrgency].label}`,
          detail: `${URGENCY_META[nextUrgency].slaLabel} (SLA target ${nextSla})`,
          when: "Just now",
        },
        ...current.timeline,
      ],
    }))
    showToast(
      "Urgency updated",
      `${URGENCY_META[nextUrgency].label} (${URGENCY_META[nextUrgency].slaLabel})`,
      "info",
    )
  }

  function handleAssignContractor(): void {
    const chosen = contractors.find((item) => item.id === selectedContractorId)
    if (!chosen) return
    updateIssue((current) => ({
      ...current,
      contractorName: chosen.companyName,
      contractorTrade: chosen.trade,
      timeline: [
        {
          id: `mt-con-${Date.now()}`,
          text: `Assigned contractor: ${chosen.companyName}`,
          detail: `${chosen.trade} (${chosen.accreditationRef})`,
          when: "Just now",
        },
        ...current.timeline,
      ],
    }))
    showToast("Contractor assigned", `${chosen.companyName} (${chosen.trade})`)
  }

  function handleSaveQuote(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault()
    const parsed = Number(quotePounds.replaceAll(/[^0-9.]/g, ""))
    if (!parsed || parsed <= 0) return
    const nextQuotePence = Math.round(parsed * MAINTENANCE_CONFIG.pencePerPound)
    const exceeds = nextQuotePence > issue.landlordFloatPence
    updateIssue((current) => ({
      ...current,
      quotedCostPence: nextQuotePence,
      instructionType: exceeds ? "quote" : current.instructionType,
      timeline: [
        {
          id: `mt-q-${Date.now()}`,
          text: `Contractor quote saved: ${formatPence(nextQuotePence)}`,
          detail: quoteNotes.trim()
            ? quoteNotes.trim()
            : exceeds
              ? `Exceeds ${formatPence(current.landlordFloatPence)} landlord float by ${formatPence(nextQuotePence - current.landlordFloatPence)}`
              : `Within ${formatPence(current.landlordFloatPence)} landlord float`,
          when: "Just now",
        },
        ...current.timeline,
      ],
    }))
    setInvoiceNetPounds(String(parsed))
    setQuoteNotes("")
    showToast(
      exceeds ? "Quote saved — exceeds landlord float" : "Quote saved",
      exceeds
        ? `${formatPence(nextQuotePence)} requires written approval from ${issue.landlordName}`
        : `${formatPence(nextQuotePence)} is within pre-approved float`,
      exceeds ? "warning" : "success",
    )
  }

  function handleSaveAccessAndSchedule(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault()
    const nextSlot = scheduledSlot.trim() || null
    updateIssue((current) => ({
      ...current,
      scheduledDate: nextSlot,
      scheduledThisWeek: nextSlot !== null ? true : current.scheduledThisWeek,
      timeline: [
        {
          id: `mt-acc-${Date.now()}`,
          text: "Access & attendance schedule updated",
          detail: [TENANT_ACCESS_LABELS[current.tenantAccess], nextSlot, accessNotes.trim()]
            .filter(Boolean)
            .join(", "),
          when: "Just now",
        },
        ...current.timeline,
      ],
    }))
    showToast("Schedule updated", nextSlot ?? TENANT_ACCESS_LABELS[issue.tenantAccess])
  }

  function handleRecordInvoice(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault()
    const ref = invoiceRefInput.trim() || `INV-${issue.reference.replace("WO-", "")}`
    updateIssue((current) => ({
      ...current,
      invoiceRef: ref,
      quotedCostPence: grossPence > 0 ? grossPence : current.quotedCostPence,
      timeline: [
        {
          id: `mt-inv-${Date.now()}`,
          text: `Contractor invoice ${ref} recorded (${formatPence(grossPence)})`,
          detail: `Net ${formatPence(netPence)} + VAT ${formatPence(vatPence)}, allocated to ${COST_ALLOCATION_LABELS[current.costAllocation]}`,
          when: "Just now",
        },
        ...current.timeline,
      ],
    }))
    showToast("Invoice recorded", `${ref} (${formatPence(grossPence)} gross)`)
  }

  function handlePostToLedger(): void {
    const ref =
      invoiceRefInput.trim() || issue.invoiceRef || `INV-${issue.reference.replace("WO-", "")}`
    setLedgerPosted(true)
    updateIssue((current) => ({
      ...current,
      invoiceRef: ref,
      quotedCostPence: grossPence > 0 ? grossPence : current.quotedCostPence,
      status: "closed",
      timeline: [
        {
          id: `mt-led-${Date.now()}`,
          text: `Invoice ${ref} posted to property ledger & works order closed`,
          detail: `${formatPence(grossPence)} allocated to ${COST_ALLOCATION_LABELS[current.costAllocation]}`,
          when: "Just now",
        },
        ...current.timeline,
      ],
    }))
    showToast(
      "Posted to property ledger",
      `${ref} allocated to ${COST_ALLOCATION_LABELS[issue.costAllocation]} and ticket closed`,
    )
  }

  function handleAddActivity(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault()
    const body = activityText.trim()
    if (!body) return
    updateIssue((current) => ({
      ...current,
      timeline: [
        {
          id: `mt-log-${Date.now()}`,
          text: `${activityKind}: ${body}`,
          detail: `Logged by ${current.assignedUser.name}`,
          when: "Just now",
        },
        ...current.timeline,
      ],
    }))
    setActivityText("")
    showToast("Update posted", `${activityKind} added to ${issue.reference}`)
  }

  const asideProperties: RecordProperty[] = [
    {
      label: "Urgency",
      value: (
        <StatusPill
          label={`${urgencyMeta.label} (${urgencyMeta.slaLabel})`}
          tone={urgencyMeta.tone}
        />
      ),
    },
    {
      label: "Status",
      value: <StatusPill label={statusMeta.label} tone={statusMeta.tone} />,
    },
    {
      label: "Property",
      value: (
        <button
          className="inline-flex min-w-0 items-center gap-1 truncate text-left font-medium text-foreground hover:underline"
          onClick={() => onOpenProperty(issue.propertyId)}
          type="button"
        >
          <span className="truncate">{issue.propertyAddress}</span>
          <ExternalLinkIcon className="size-3 shrink-0 text-muted-foreground" />
        </button>
      ),
    },
    {
      label: "Reporter",
      value: <span className="truncate">{issue.tenantReporter}</span>,
    },
    {
      label: "Landlord",
      value: <span className="truncate">{issue.landlordName}</span>,
    },
    {
      label: "Float / Quote",
      value: (
        <span className="tabular-nums">
          {formatPence(issue.landlordFloatPence)} /{" "}
          <span className={overFloat ? "font-medium text-destructive" : "text-foreground"}>
            {issue.quotedCostPence !== null ? formatPence(issue.quotedCostPence) : "TBC"}
          </span>
        </span>
      ),
    },
    {
      label: "SLA Target",
      value: <span className="tabular-nums">{issue.slaTargetDate}</span>,
    },
    {
      label: "Contractor",
      value: issue.contractorName ? (
        matchedContractor && onOpenContractor ? (
          <button
            className="inline-flex min-w-0 items-center gap-1 truncate text-left font-medium text-foreground hover:underline"
            onClick={() => onOpenContractor(matchedContractor.id)}
            type="button"
          >
            <span className="truncate">{issue.contractorName}</span>
            <ExternalLinkIcon className="size-3 shrink-0 text-muted-foreground" />
          </button>
        ) : (
          <span className="truncate">{issue.contractorName}</span>
        )
      ) : (
        <StatusDot label="Unassigned" tone="neutral" />
      ),
    },
    {
      label: "Coordinator",
      value: (
        <>
          <RecordPerson initials={issue.assignedUser.initials} tone={statusMeta.tone} />
          <span className="truncate">{issue.assignedUser.name}</span>
        </>
      ),
    },
  ]

  const activityEntries: RecordActivityEntry[] = issue.timeline.map((entry) => ({
    id: entry.id,
    who: issue.assignedUser.name,
    initials: issue.assignedUser.initials,
    tone: statusMeta.tone,
    text: entry.text,
    detail: entry.detail,
    time: entry.when,
  }))

  return (
    <RecordOverview
      actions={
        <>
          {issue.status === "reported" && (
            <Button
              onClick={() =>
                transitionStatus(
                  "triaged",
                  "Issue triaged and SLA confirmed",
                  `${issue.category} (${urgencyMeta.slaLabel})`,
                )
              }
              size="sm"
            >
              <WrenchIcon />
              Triage Issue
            </Button>
          )}
          {issue.status === "triaged" && (
            <>
              <Button
                onClick={() =>
                  transitionStatus(
                    "awaiting_quote",
                    "Quote requested from panel contractor",
                    issue.contractorName ?? "Pending contractor confirmation",
                  )
                }
                size="sm"
                variant={overFloat || issue.instructionType === "quote" ? "default" : "outline"}
              >
                <FileTextIcon />
                Request Quote
              </Button>
              {!overFloat && (
                <Button
                  onClick={() =>
                    transitionStatus(
                      "instructed",
                      "Direct works order instructed within landlord float",
                      `Within ${formatPence(issue.landlordFloatPence)} float`,
                    )
                  }
                  size="sm"
                  variant={issue.instructionType === "direct" ? "default" : "outline"}
                >
                  <HammerIcon />
                  Instruct Directly
                </Button>
              )}
            </>
          )}
          {issue.status === "awaiting_quote" && (
            <Button
              onClick={() =>
                transitionStatus(
                  "awaiting_approval",
                  "Quote submitted for landlord expenditure approval",
                  issue.quotedCostPence !== null
                    ? `${formatPence(issue.quotedCostPence)} vs ${formatPence(issue.landlordFloatPence)} float`
                    : `Sent to ${issue.landlordName}`,
                )
              }
              size="sm"
            >
              <SendIcon />
              Submit for Landlord Approval
            </Button>
          )}
          {issue.status === "awaiting_approval" && (
            <Button
              onClick={() =>
                transitionStatus(
                  "instructed",
                  "Landlord approval recorded & contractor instructed",
                  `${issue.landlordName} approved expenditure`,
                )
              }
              size="sm"
            >
              <ShieldCheckIcon />
              Record Landlord Approval & Instruct
            </Button>
          )}
          {issue.status === "instructed" && (
            <Button
              onClick={() =>
                transitionStatus(
                  "scheduled",
                  "Attendance appointment scheduled with contractor",
                  `${scheduledSlot}, ${TENANT_ACCESS_LABELS[issue.tenantAccess]}`,
                )
              }
              size="sm"
            >
              <CalendarCheckIcon />
              Mark Scheduled
            </Button>
          )}
          {issue.status === "scheduled" && (
            <Button
              onClick={() =>
                transitionStatus(
                  "completed",
                  "Works completed & sign-off recorded",
                  "Awaiting final invoice posting to ledger",
                )
              }
              size="sm"
            >
              <CheckCircle2Icon />
              Mark Completed
            </Button>
          )}
          {issue.status === "completed" && (
            <Button onClick={handlePostToLedger} size="sm">
              <ReceiptIcon />
              Close & Post Invoice
            </Button>
          )}

          <Menu>
            <MenuTrigger render={<Button size="sm" variant="outline" />}>
              <FlameIcon />
              {urgencyMeta.label}
            </MenuTrigger>
            <MenuPopup align="end" className="w-48">
              <MenuGroup>
                <MenuGroupLabel>Urgency SLA</MenuGroupLabel>
                <MenuRadioGroup
                  onValueChange={(value) => {
                    if (isUrgency(value)) {
                      handleChangeUrgency(value)
                    }
                  }}
                  value={issue.urgency}
                >
                  {URGENCY_OPTIONS.map((option) => (
                    <MenuRadioItem key={option} value={option}>
                      {URGENCY_META[option].label} ({URGENCY_META[option].slaLabel})
                    </MenuRadioItem>
                  ))}
                </MenuRadioGroup>
              </MenuGroup>
            </MenuPopup>
          </Menu>
        </>
      }
      activeTab={tab}
      asideFooter={
        <>
          <div className="font-medium text-foreground">{nextUp.title}</div>
          {nextUp.body}
        </>
      }
      asideHeader={
        <div className="flex items-center gap-2 font-medium text-muted-foreground text-xs">
          <RecordProgressRing tone={statusMeta.tone} value={progress} />
          <span className="tabular-nums">{progress}% workflow complete</span>
        </div>
      }
      back={{ label: "Maintenance", onClick: onBack }}
      badges={
        <>
          <StatusPill label={statusMeta.label} tone={statusMeta.tone} />
          <StatusPill
            label={`${urgencyMeta.label} (${urgencyMeta.slaLabel})`}
            tone={urgencyMeta.tone}
          />
          <Badge size="sm" variant="secondary">
            {issue.category}
          </Badge>
          <Badge className="font-mono" size="sm" variant="outline">
            {issue.reference}
          </Badge>
          <span className="font-mono text-muted-foreground text-xs">{issue.propertyReference}</span>
        </>
      }
      onTabChange={(id) => {
        if (isDetailTab(id)) {
          setTab(id)
        }
      }}
      properties={asideProperties}
      summary={`${issue.propertyAddress} (${issue.postcode}). Reported ${issue.reportedAt} by ${issue.tenantReporter}.`}
      tabs={[
        { id: "overview", label: "Overview" },
        { id: "works-order", label: "Works Order & Access" },
        { id: "invoicing", label: "Invoicing & Ledger" },
        { id: "activity", label: "Activity", count: issue.timeline.length },
      ]}
      title={issue.title}
    >
      {tab === "overview" && (
        <>
          <RecordProgress
            meta={`${completedMilestones} of ${milestones.length} stages`}
            stats={[
              {
                label: "Quoted cost",
                value:
                  issue.quotedCostPence !== null ? formatPence(issue.quotedCostPence) : "Awaiting",
              },
              { label: "Landlord float", value: formatPence(issue.landlordFloatPence) },
              { label: "SLA target", value: issue.slaTargetDate },
              { label: "Allocation", value: COST_ALLOCATION_LABELS[issue.costAllocation] },
            ]}
            title="Works order progression"
            tone={statusMeta.tone}
            value={progress}
          />

          <section className="flex flex-col gap-3 rounded-xl border bg-card p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-heading font-semibold text-sm text-foreground">
                Landlord Spend Float Decision
              </h2>
              <StatusPill
                label={
                  overFloat ? "Exceeds Float (Approval Required)" : "Within Pre-Approved Float"
                }
                tone={overFloat ? "warning" : "success"}
              />
            </div>

            {overFloat ? (
              <Alert variant="warning">
                <AlertTriangleIcon />
                <AlertTitle>
                  Quote exceeds float by{" "}
                  {formatPence((issue.quotedCostPence ?? 0) - issue.landlordFloatPence)}
                </AlertTitle>
                <AlertDescription>
                  Quoted cost ({formatPence(issue.quotedCostPence ?? 0)}) exceeds{" "}
                  {issue.landlordName}&apos;s pre-approved limit (
                  {formatPence(issue.landlordFloatPence)}). Written landlord authorisation is
                  required before instruction.
                </AlertDescription>
              </Alert>
            ) : (
              <Alert variant="info">
                <ShieldCheckIcon />
                <AlertTitle>Direct instruction permitted</AlertTitle>
                <AlertDescription>
                  Estimated spend is within {issue.landlordName}&apos;s{" "}
                  {formatPence(issue.landlordFloatPence)} maintenance float under the management
                  terms.
                </AlertDescription>
              </Alert>
            )}

            <div className="flex flex-wrap items-center gap-2">
              {!overFloat &&
                (issue.status === "reported" ||
                  issue.status === "triaged" ||
                  issue.status === "awaiting_quote") && (
                  <Button
                    onClick={() =>
                      transitionStatus(
                        "instructed",
                        "Direct works order issued within landlord float",
                        `Approved under ${formatPence(issue.landlordFloatPence)} float`,
                      )
                    }
                    size="sm"
                  >
                    <HammerIcon />
                    Instruct Directly (Under Float)
                  </Button>
                )}
              {overFloat && issue.status !== "awaiting_approval" && issue.status !== "closed" && (
                <Button
                  onClick={() =>
                    transitionStatus(
                      "awaiting_approval",
                      "Landlord expenditure approval requested",
                      `Quote ${formatPence(issue.quotedCostPence ?? 0)} sent to ${issue.landlordName}`,
                    )
                  }
                  size="sm"
                  variant="outline"
                >
                  <SendIcon />
                  Request Landlord Approval
                </Button>
              )}
              {issue.status === "awaiting_approval" && (
                <Button
                  onClick={() =>
                    transitionStatus(
                      "instructed",
                      "Written landlord approval recorded & contractor instructed",
                      `${issue.landlordName} authorised ${formatPence(issue.quotedCostPence ?? 0)}`,
                    )
                  }
                  size="sm"
                >
                  <CheckCircle2Icon />
                  Record Landlord Approval & Instruct
                </Button>
              )}
            </div>
          </section>

          <section className="flex flex-col gap-2 rounded-xl border bg-card p-4">
            <h2 className="font-heading font-semibold text-sm text-foreground">Issue Brief</h2>
            <p className="text-foreground text-sm leading-relaxed">{issue.description}</p>
            <div className="mt-1 flex flex-wrap items-center gap-4 text-muted-foreground text-xs">
              <span>Reported: {issue.reportedAt}</span>
              <span>Access: {TENANT_ACCESS_LABELS[issue.tenantAccess]}</span>
              <span>Instruction: {INSTRUCTION_TYPE_LABELS[issue.instructionType]}</span>
            </div>
          </section>

          <RecordMilestones items={milestones} title="Workflow Milestones" tone={statusMeta.tone} />
        </>
      )}

      {tab === "works-order" && (
        <div className="flex flex-col gap-5">
          <section className="flex flex-col gap-4 rounded-xl border bg-card p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-col">
                <h2 className="font-heading font-semibold text-sm text-foreground">
                  Contractor Assignment & Instruction Type
                </h2>
                <p className="text-muted-foreground text-xs">
                  Select an approved UK trade contractor from the agency panel.
                </p>
              </div>
              {matchedContractor && onOpenContractor && (
                <Button
                  onClick={() => onOpenContractor(matchedContractor.id)}
                  size="xs"
                  variant="outline"
                >
                  <ExternalLinkIcon />
                  Open Contractor Profile
                </Button>
              )}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field>
                <FieldLabel>Panel Contractor</FieldLabel>
                <Select
                  onValueChange={(value) => {
                    if (value) setSelectedContractorId(value)
                  }}
                  value={selectedContractorId}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectPopup>
                    {contractors.map((contractor) => (
                      <SelectItem key={contractor.id} value={contractor.id}>
                        {contractor.companyName} ({contractor.trade})
                      </SelectItem>
                    ))}
                  </SelectPopup>
                </Select>
              </Field>

              <Field>
                <FieldLabel>Instruction Type</FieldLabel>
                <Select
                  onValueChange={(value) => {
                    if (value && isInstructionType(value)) {
                      updateIssue((current) => ({ ...current, instructionType: value }))
                    }
                  }}
                  value={issue.instructionType}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectPopup>
                    {INSTRUCTION_OPTIONS.map((option) => (
                      <SelectItem key={option} value={option}>
                        {INSTRUCTION_TYPE_LABELS[option]}
                      </SelectItem>
                    ))}
                  </SelectPopup>
                </Select>
              </Field>
            </div>

            {(() => {
              const preview = contractors.find((item) => item.id === selectedContractorId)
              if (!preview) return null
              const insMeta = INSURANCE_STATUS_META[preview.insuranceStatus]
              return (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-background px-3.5 py-2.5 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium text-foreground">{preview.companyName}</span>
                    <Badge size="sm" variant="secondary">
                      {preview.accreditationRef}
                    </Badge>
                    <StatusPill label={insMeta.label} tone={insMeta.tone} />
                    <span className="text-muted-foreground tabular-nums">
                      Call-out {formatPence(preview.callOutFeePence)}
                    </span>
                    <span className="text-muted-foreground">{preview.paymentTerms}</span>
                  </div>
                  <Button onClick={handleAssignContractor} size="xs">
                    Assign Contractor
                  </Button>
                </div>
              )
            })()}
          </section>

          <section className="flex flex-col gap-4 rounded-xl border bg-card p-4">
            <h2 className="font-heading font-semibold text-sm text-foreground">
              Quote Entry & Update
            </h2>
            <form className="flex flex-col gap-3" onSubmit={handleSaveQuote}>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field>
                  <FieldLabel>Quoted Cost (£)</FieldLabel>
                  <Input
                    onChange={(event) => setQuotePounds(event.target.value)}
                    placeholder="e.g. 420"
                    value={quotePounds}
                  />
                </Field>
                <Field>
                  <FieldLabel>Landlord Spend Float</FieldLabel>
                  <Input
                    disabled
                    value={`${formatPence(issue.landlordFloatPence)} (${issue.landlordName})`}
                  />
                </Field>
              </div>
              <Field>
                <FieldLabel>Scope / Quote Notes</FieldLabel>
                <Textarea
                  onChange={(event) => setQuoteNotes(event.target.value)}
                  placeholder="Parts breakdown, call-out fee, warranty, or alternative options..."
                  rows={2}
                  value={quoteNotes}
                />
              </Field>
              <div className="flex justify-end">
                <Button size="sm" type="submit">
                  Save Quote
                </Button>
              </div>
            </form>
          </section>

          <section className="flex flex-col gap-4 rounded-xl border bg-card p-4">
            <h2 className="font-heading font-semibold text-sm text-foreground">
              Tenant Access Arrangement & Attendance
            </h2>
            <form className="flex flex-col gap-3" onSubmit={handleSaveAccessAndSchedule}>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field>
                  <FieldLabel>Tenant Access Arrangement</FieldLabel>
                  <Select
                    onValueChange={(value) => {
                      if (value && isTenantAccess(value)) {
                        updateIssue((current) => ({ ...current, tenantAccess: value }))
                      }
                    }}
                    value={issue.tenantAccess}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectPopup>
                      {ACCESS_OPTIONS.map((option) => (
                        <SelectItem key={option} value={option}>
                          {TENANT_ACCESS_LABELS[option]}
                        </SelectItem>
                      ))}
                    </SelectPopup>
                  </Select>
                </Field>
                <Field>
                  <FieldLabel>Scheduled Appointment</FieldLabel>
                  <Input
                    onChange={(event) => setScheduledSlot(event.target.value)}
                    placeholder="e.g. 13 Dec 2026 at 09:30"
                    value={scheduledSlot}
                  />
                </Field>
              </div>
              <Field>
                <FieldLabel>Access Notes (keys, alarm code, concierge)</FieldLabel>
                <Input
                  onChange={(event) => setAccessNotes(event.target.value)}
                  placeholder="e.g. Collect key set #14 from Mayfair office or check in with concierge"
                  value={accessNotes}
                />
              </Field>
              <div className="flex justify-end">
                <Button size="sm" type="submit" variant="outline">
                  Save Access & Schedule
                </Button>
              </div>
            </form>
          </section>
        </div>
      )}

      {tab === "invoicing" && (
        <div className="flex flex-col gap-5">
          <section className="flex flex-col gap-4 rounded-xl border bg-card p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-col">
                <h2 className="font-heading font-semibold text-sm text-foreground">
                  Contractor Invoice & Cost Allocation
                </h2>
                <p className="text-muted-foreground text-xs">
                  Verify Net/VAT/Gross totals, assign cost allocation, and post to the property
                  ledger.
                </p>
              </div>
              <StatusPill
                label={
                  ledgerPosted
                    ? "Posted to Ledger"
                    : issue.invoiceRef
                      ? "Invoice Recorded"
                      : "Pending Invoice"
                }
                tone={ledgerPosted ? "success" : issue.invoiceRef ? "info" : "neutral"}
              />
            </div>

            <form className="flex flex-col gap-4" onSubmit={handleRecordInvoice}>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <Field>
                  <FieldLabel>Invoice Reference</FieldLabel>
                  <Input
                    onChange={(event) => setInvoiceRefInput(event.target.value)}
                    placeholder="e.g. INV-5201"
                    value={invoiceRefInput}
                  />
                </Field>
                <Field>
                  <FieldLabel>Net Amount (£)</FieldLabel>
                  <Input
                    onChange={(event) => setInvoiceNetPounds(event.target.value)}
                    placeholder="250"
                    value={invoiceNetPounds}
                  />
                </Field>
                <Field>
                  <FieldLabel>Cost Allocation</FieldLabel>
                  <Select
                    onValueChange={(value) => {
                      if (value && isCostAllocation(value)) {
                        updateIssue((current) => ({ ...current, costAllocation: value }))
                      }
                    }}
                    value={issue.costAllocation}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectPopup>
                      {COST_ALLOCATION_OPTIONS.map((option) => (
                        <SelectItem key={option} value={option}>
                          {COST_ALLOCATION_LABELS[option]}
                        </SelectItem>
                      ))}
                    </SelectPopup>
                  </Select>
                </Field>
              </div>

              <label className="flex cursor-pointer items-center gap-2 text-xs">
                <Switch
                  checked={includeVat}
                  onCheckedChange={(checked) => setIncludeVat(Boolean(checked))}
                />
                <span>Contractor VAT registered (add 20% UK VAT)</span>
              </label>

              <div className="grid grid-cols-3 gap-3">
                <div className="flex flex-col gap-0.5 rounded-lg border bg-background p-3">
                  <span className="text-muted-foreground text-xs">Net</span>
                  <span className="font-semibold text-sm tabular-nums">
                    {formatPence(netPence)}
                  </span>
                </div>
                <div className="flex flex-col gap-0.5 rounded-lg border bg-background p-3">
                  <span className="text-muted-foreground text-xs">
                    VAT ({includeVat ? "20%" : "0%"})
                  </span>
                  <span className="font-semibold text-sm tabular-nums">
                    {formatPence(vatPence)}
                  </span>
                </div>
                <div className="flex flex-col gap-0.5 rounded-lg border bg-background p-3">
                  <span className="text-muted-foreground text-xs">Gross Total</span>
                  <span className="font-semibold text-sm tabular-nums">
                    {formatPence(grossPence)}
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2">
                <Button size="sm" type="submit" variant="outline">
                  <FileTextIcon />
                  Record Invoice
                </Button>
                <Button onClick={handlePostToLedger} size="sm" type="button">
                  <ReceiptIcon />
                  Post to Property Ledger
                </Button>
              </div>
            </form>
          </section>
        </div>
      )}

      {tab === "activity" && (
        <div className="flex flex-col gap-5">
          <form
            className="flex flex-col gap-3 rounded-xl border bg-card p-4"
            onSubmit={handleAddActivity}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-medium text-foreground text-sm">Post Case Update</span>
              <div className="w-44">
                <Select
                  onValueChange={(value) => {
                    if (value && isActivityKind(value)) {
                      setActivityKind(value)
                    }
                  }}
                  value={activityKind}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectPopup>
                    {ACTIVITY_KINDS.map((kind) => (
                      <SelectItem key={kind} value={kind}>
                        {kind}
                      </SelectItem>
                    ))}
                  </SelectPopup>
                </Select>
              </div>
            </div>
            <Textarea
              onChange={(event) => setActivityText(event.target.value)}
              placeholder="Record tenant access confirmation, landlord response, or contractor site feedback..."
              rows={3}
              value={activityText}
            />
            <div className="flex justify-end">
              <Button size="sm" type="submit">
                <MessageSquarePlusIcon />
                Post Update
              </Button>
            </div>
          </form>

          <RecordActivity
            empty="No updates logged yet."
            entries={activityEntries}
            title="Works Order Timeline"
          />
        </div>
      )}
    </RecordOverview>
  )
}

export interface MaintenanceDetailScreenProps {
  issueId: string
  onBack: () => void
  onOpenProperty: (propertyId: string) => void
  onOpenContractor?: (contractorId: string) => void
}

export function MaintenanceDetailScreen({
  issueId,
  onBack,
  onOpenProperty,
  onOpenContractor,
}: MaintenanceDetailScreenProps): React.ReactElement {
  const { maintenanceIssues } = useAgencyWorkflows()
  const issue = maintenanceIssues.find((item) => item.id === issueId) ?? null

  if (!issue) {
    return (
      <div className="p-6">
        <Empty className="rounded-2xl border bg-card py-20">
          <EmptyMedia variant="icon">
            <WrenchIcon />
          </EmptyMedia>
          <EmptyHeader>
            <EmptyTitle>Maintenance issue not found</EmptyTitle>
            <EmptyDescription>
              The works order may have been removed or the link is out of date.
            </EmptyDescription>
          </EmptyHeader>
          <Button onClick={onBack} size="sm">
            Back to Maintenance
          </Button>
        </Empty>
      </div>
    )
  }

  return (
    <MaintenanceDetailContent
      issue={issue}
      key={issue.id}
      onBack={onBack}
      onOpenContractor={onOpenContractor}
      onOpenProperty={onOpenProperty}
    />
  )
}
