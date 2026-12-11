import {
  AlertTriangleIcon,
  BellIcon,
  ExternalLinkIcon,
  MessageSquarePlusIcon,
  PlusIcon,
  SendIcon,
  ShieldAlertIcon,
  ShieldCheckIcon,
  UploadIcon,
  WrenchIcon,
} from "lucide-react"
import type React from "react"
import { useState } from "react"
import { Alert, AlertDescription, AlertTitle } from "@proply/ui/components/alert"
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
import { MiniSheet, type SheetColumn, type SheetRow } from "@proply/ui/components/mini-sheet"
import {
  RecordActivity,
  type RecordActivityEntry,
  RecordOverview,
  type RecordProperty,
} from "@proply/ui/components/record-overview"
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "@proply/ui/components/select"
import { StatBand, type StatBandItem } from "@proply/ui/components/stat-band"
import { StatusDot, StatusPill, type StatusTone } from "@proply/ui/components/status-dot"
import { Textarea } from "@proply/ui/components/textarea"
import { toastManager } from "@proply/ui/components/toast"
import {
  CERTIFICATE_TYPE_META,
  COMPLIANCE_STATUS_META,
  type ComplianceCertificateType,
  type ComplianceRecord,
  formatDaysRemaining,
} from "../data/compliance"
import {
  MAINTENANCE_CONFIG,
  type MaintenanceCategory,
  type MaintenanceIssueRecord,
  type MaintenanceUrgency,
} from "../data/maintenance"
import { useAgencyWorkflows } from "../state/agency-store"

type DetailTab = "overview" | "remedials" | "activity"

type RemedialSeverity =
  | "C1 / Immediate"
  | "C2 / 28-Day Statutory"
  | "Statutory Requirement"
  | "Advisory"

type ActivityKind =
  | "Landlord Reminder"
  | "Tenant Service Proof"
  | "Assessor Update"
  | "Compliance Audit Note"

interface RemedialActionItem {
  id: string
  title: string
  severity: RemedialSeverity
  deadline: string
  resolved: boolean
  linkedIssueId: string | null
  linkedIssueRef: string | null
}

const COMPLIANCE_DETAIL_CONFIG = {
  todayLabel: "10 Dec 2026",
  defaultRemedialDeadline: "30 Dec 2026",
  defaultSlaEmergency: "11 Dec 2026",
  defaultSlaUrgent: "15 Dec 2026",
  priorCycleCount: 2,
  defaultYearFallback: 2026,
  refOffsetStep: 1031,
  columnWidthCycle: 126,
  columnWidthRef: 168,
  columnWidthAssessor: 214,
  columnWidthDate: 124,
  columnWidthOutcome: 156,
} as const

const RENEWAL_CYCLE_BADGE: Record<ComplianceCertificateType, string> = {
  gas_safety: "12-month cycle",
  eicr: "5-year cycle",
  epc: "10-year cycle",
  deposit_protection: "30-day statutory",
  right_to_rent: "Per visa / tenancy",
  smoke_co: "12-month cycle",
  hmo_licence: "5-year cycle",
  landlord_insurance: "Annual",
}

const RENEWAL_CYCLE_YEARS: Record<ComplianceCertificateType, number> = {
  gas_safety: 1,
  eicr: 5,
  epc: 10,
  deposit_protection: 1,
  right_to_rent: 1,
  smoke_co: 1,
  hmo_licence: 5,
  landlord_insurance: 1,
}

const RENEWAL_HISTORY_COLUMNS: SheetColumn[] = [
  { key: "cycle", label: "Cycle", width: COMPLIANCE_DETAIL_CONFIG.columnWidthCycle },
  { key: "ref", label: "Certificate Ref", width: COMPLIANCE_DETAIL_CONFIG.columnWidthRef },
  {
    key: "assessor",
    label: "Assessor / Reg #",
    width: COMPLIANCE_DETAIL_CONFIG.columnWidthAssessor,
  },
  { key: "checkedDate", label: "Checked Date", width: COMPLIANCE_DETAIL_CONFIG.columnWidthDate },
  { key: "expiryDate", label: "Expiry Date", width: COMPLIANCE_DETAIL_CONFIG.columnWidthDate },
  { key: "outcome", label: "Outcome", width: COMPLIANCE_DETAIL_CONFIG.columnWidthOutcome },
]

const RENEWAL_EXPIRY_DATE: Record<ComplianceCertificateType, string> = {
  gas_safety: "10 Dec 2027",
  eicr: "10 Dec 2031",
  epc: "10 Dec 2036",
  deposit_protection: "10 Dec 2027",
  right_to_rent: "10 Dec 2027",
  smoke_co: "10 Dec 2027",
  hmo_licence: "10 Dec 2031",
  landlord_insurance: "10 Dec 2027",
}

const SEVERITY_TONE: Record<RemedialSeverity, StatusTone> = {
  "C1 / Immediate": "destructive",
  "C2 / 28-Day Statutory": "orange",
  "Statutory Requirement": "warning",
  Advisory: "info",
}

const SEVERITY_OPTIONS: readonly RemedialSeverity[] = [
  "C1 / Immediate",
  "C2 / 28-Day Statutory",
  "Statutory Requirement",
  "Advisory",
] as const

const ACTIVITY_KINDS: readonly ActivityKind[] = [
  "Landlord Reminder",
  "Tenant Service Proof",
  "Assessor Update",
  "Compliance Audit Note",
] as const

function isDetailTab(value: string): value is DetailTab {
  return value === "overview" || value === "remedials" || value === "activity"
}

function isRemedialSeverity(value: string): value is RemedialSeverity {
  return SEVERITY_OPTIONS.some((item) => item === value)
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

function categoryForCertificate(certType: ComplianceCertificateType): MaintenanceCategory {
  if (certType === "gas_safety") return "Heating & Hot Water"
  if (certType === "eicr") return "Electrical & Lighting"
  if (certType === "smoke_co") return "Security & Alarms"
  return "Roof & Exterior"
}

function buildInitialRemedials(record: ComplianceRecord): RemedialActionItem[] {
  if (record.certificateType === "eicr" && record.status === "remedial_required") {
    return [
      {
        id: "rem-eicr-1",
        title: "C2 kitchen ring circuit RCBO upgrade (28-day statutory EICR deadline)",
        severity: "C2 / 28-Day Statutory",
        deadline: record.expiryDate ?? COMPLIANCE_DETAIL_CONFIG.defaultRemedialDeadline,
        resolved: false,
        linkedIssueId: "mnt-03",
        linkedIssueRef: "WO-5203",
      },
    ]
  }
  if (record.certificateType === "smoke_co" && record.status === "remedial_required") {
    return [
      {
        id: "rem-co-1",
        title: "Install & test EN 50291 CO alarm in gas boiler utility cupboard",
        severity: "Statutory Requirement",
        deadline: record.expiryDate ?? "31 Dec 2026",
        resolved: false,
        linkedIssueId: null,
        linkedIssueRef: null,
      },
    ]
  }
  if (record.status === "expired") {
    return [
      {
        id: "rem-exp-1",
        title: `Complete overdue ${CERTIFICATE_TYPE_META[record.certificateType].label} renewal inspection`,
        severity: "C1 / Immediate",
        deadline: "Immediate",
        resolved: false,
        linkedIssueId: null,
        linkedIssueRef: null,
      },
    ]
  }
  if (record.status === "missing") {
    return [
      {
        id: "rem-mis-1",
        title: `Commission missing ${CERTIFICATE_TYPE_META[record.certificateType].label} prior to letting/marketing`,
        severity: "Statutory Requirement",
        deadline: "Before launch",
        resolved: false,
        linkedIssueId: null,
        linkedIssueRef: null,
      },
    ]
  }
  return []
}

function extractYearFromDate(value: string | null): number {
  if (!value) return COMPLIANCE_DETAIL_CONFIG.defaultYearFallback
  const match = value.match(/\b(\d{4})\b/)
  const parsed = match?.[1] ? Number(match[1]) : Number.NaN
  return Number.isFinite(parsed) ? parsed : COMPLIANCE_DETAIL_CONFIG.defaultYearFallback
}

function shiftDateByYears(value: string | null, yearsBack: number): string {
  if (!value) return "Not recorded"
  return value.replace(/\b(\d{4})\b/, (matchedYear) => String(Number(matchedYear) - yearsBack))
}

function buildPriorCertificateRef(record: ComplianceRecord, stepsBack: number): string {
  const shortCode = CERTIFICATE_TYPE_META[record.certificateType].shortLabel
    .replace(/[^A-Za-z0-9]/g, "")
    .toUpperCase()
  const baseYear = extractYearFromDate(record.lastCheckDate)
  const priorYear = baseYear - RENEWAL_CYCLE_YEARS[record.certificateType] * stepsBack
  const digitsMatch = record.certificateRef?.match(/(\d{4,6})$/)
  const baseSequence = digitsMatch?.[1]
    ? Number(digitsMatch[1])
    : COMPLIANCE_DETAIL_CONFIG.refOffsetStep * (stepsBack + 1)
  const shiftedSequence = Math.max(
    1000,
    baseSequence - COMPLIANCE_DETAIL_CONFIG.refOffsetStep * stepsBack,
  )
  return `${shortCode}-${priorYear}-${shiftedSequence}`
}

function buildInitialRenewalHistoryRows(record: ComplianceRecord): SheetRow[] {
  const statusMeta = COMPLIANCE_STATUS_META[record.status]
  const cycleYears = RENEWAL_CYCLE_YEARS[record.certificateType]
  const currentRow: SheetRow = {
    id: `${record.id}-cycle-current`,
    cycle: "Current Cycle",
    ref: record.certificateRef ?? "Pending upload",
    assessor: record.assessorName ?? "Not assigned",
    checkedDate: record.lastCheckDate ?? "Pending",
    expiryDate: record.expiryDate ?? "Required",
    outcome: statusMeta.label,
  }

  if (record.status === "missing") {
    return [
      currentRow,
      {
        id: `${record.id}-cycle-prev-1`,
        cycle: "Prior Cycle",
        ref: "None lodged",
        assessor: "Not recorded",
        checkedDate: "Not recorded",
        expiryDate: "Expired",
        outcome: "Missing from archive",
      },
    ]
  }

  const priorRows: SheetRow[] = []
  const currentCheckYear = extractYearFromDate(record.lastCheckDate)
  for (let step = 1; step <= COMPLIANCE_DETAIL_CONFIG.priorCycleCount; step += 1) {
    const yearsBack = cycleYears * step
    const cycleStartYear = currentCheckYear - yearsBack
    const cycleEndYear = cycleStartYear + cycleYears
    priorRows.push({
      id: `${record.id}-cycle-prev-${step}`,
      cycle: `${cycleStartYear}–${cycleEndYear}`,
      ref: buildPriorCertificateRef(record, step),
      assessor: record.assessorName ?? "Accredited UK Assessor",
      checkedDate: shiftDateByYears(record.lastCheckDate, yearsBack),
      expiryDate: shiftDateByYears(record.expiryDate, yearsBack),
      outcome: step === 1 ? "Satisfactory (Superseded)" : "Satisfactory (Archived)",
    })
  }

  return [currentRow, ...priorRows]
}

function computeNextUp(record: ComplianceRecord): { title: string; body: string } {
  if (record.status === "expired") {
    return {
      title: "Overdue — immediate action",
      body: `Commission renewal inspection and upload valid ${CERTIFICATE_TYPE_META[record.certificateType].shortLabel} immediately.`,
    }
  }
  if (record.status === "missing") {
    return {
      title: "Missing statutory document",
      body: "Obtain and record certificate before marketing or tenant check-in.",
    }
  }
  if (record.status === "remedial_required") {
    return {
      title: "Remedial works required",
      body: "Track statutory remedial items, raise linked maintenance works orders, and re-verify compliance.",
    }
  }
  if (record.status === "expiring_soon") {
    return {
      title: "Renewal window open",
      body: `Expires ${record.expiryDate ?? "soon"} (${formatDaysRemaining(record)}). Send landlord reminder and book renewal.`,
    }
  }
  if (!record.servedToTenantDate) {
    return {
      title: "Serve copy to tenant",
      body: "Certificate is valid on file. Serve copy to tenant and log proof of service.",
    }
  }
  return {
    title: "Compliant",
    body: `Valid until ${record.expiryDate ?? "next cycle"} and served to tenant on ${record.servedToTenantDate}.`,
  }
}

function ComplianceDetailContent({
  record,
  onBack,
  onOpenProperty,
  onOpenMaintenance,
}: {
  record: ComplianceRecord
  onBack: () => void
  onOpenProperty: (propertyId: string) => void
  onOpenMaintenance?: (issueId: string) => void
}): React.ReactElement {
  const { setComplianceRecords, maintenanceIssues, setMaintenanceIssues } = useAgencyWorkflows()

  const [tab, setTab] = useState<DetailTab>("overview")
  const [remedials, setRemedials] = useState<RemedialActionItem[]>(() =>
    buildInitialRemedials(record),
  )

  const [renewOpen, setRenewOpen] = useState(false)
  const [renewRef, setRenewRef] = useState(
    record.certificateRef ??
      `${CERTIFICATE_TYPE_META[record.certificateType].shortLabel.toUpperCase()}-2026-8410`,
  )
  const [renewAssessor, setRenewAssessor] = useState(record.assessorName ?? "")
  const [renewLastCheck, setRenewLastCheck] = useState<string>(COMPLIANCE_DETAIL_CONFIG.todayLabel)
  const [renewExpiry, setRenewExpiry] = useState<string>(
    RENEWAL_EXPIRY_DATE[record.certificateType],
  )
  const [renewNotes, setRenewNotes] = useState(record.notes)

  const [newRemedialTitle, setNewRemedialTitle] = useState("")
  const [newRemedialSeverity, setNewRemedialSeverity] =
    useState<RemedialSeverity>("C2 / 28-Day Statutory")
  const [newRemedialDeadline, setNewRemedialDeadline] = useState<string>(
    COMPLIANCE_DETAIL_CONFIG.defaultRemedialDeadline,
  )

  const [activityKind, setActivityKind] = useState<ActivityKind>("Landlord Reminder")
  const [activityText, setActivityText] = useState("")
  const [historyRows, setHistoryRows] = useState<SheetRow[]>(() =>
    buildInitialRenewalHistoryRows(record),
  )
  const [historySheetVersion, setHistorySheetVersion] = useState(0)

  const certMeta = CERTIFICATE_TYPE_META[record.certificateType]
  const statusMeta = COMPLIANCE_STATUS_META[record.status]
  const cycleBadgeLabel = RENEWAL_CYCLE_BADGE[record.certificateType]
  const nextUp = computeNextUp(record)
  const isOverdue = record.daysRemaining !== null && record.daysRemaining < 0
  const overviewStats: StatBandItem[] = [
    {
      id: "renewal-cycle",
      label: "Renewal cycle",
      value: cycleBadgeLabel,
      caption: certMeta.label,
    },
    {
      id: "validity-countdown",
      label: "Validity countdown",
      value: formatDaysRemaining(record),
      caption: statusMeta.label,
    },
    {
      id: "served-to-tenant",
      label: "Served to tenant",
      value: record.servedToTenantDate ?? "Not served",
      caption: record.servedToTenantDate ? "Proof of service logged" : "Awaiting delivery receipt",
    },
    {
      id: "next-due-date",
      label: "Next due date",
      value: record.expiryDate ?? "Required",
      caption: record.lastCheckDate ? `Last check ${record.lastCheckDate}` : "No check on file",
    },
  ]

  function updateRecord(updater: (current: ComplianceRecord) => ComplianceRecord): void {
    setComplianceRecords((previous) =>
      previous.map((item) => (item.id === record.id ? updater(item) : item)),
    )
  }

  function handleRecordRenewal(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault()
    const nextRef =
      renewRef.trim() ||
      `${certMeta.shortLabel.toUpperCase()}-2026-${Date.now().toString().slice(-4)}`
    const nextAssessor = renewAssessor.trim() || "Accredited UK Assessor"
    const nextCheck = renewLastCheck.trim() || COMPLIANCE_DETAIL_CONFIG.todayLabel
    const nextExpiry = renewExpiry.trim() || RENEWAL_EXPIRY_DATE[record.certificateType]

    updateRecord((current) => ({
      ...current,
      status: "valid",
      certificateRef: nextRef,
      assessorName: nextAssessor,
      lastCheckDate: nextCheck,
      expiryDate: nextExpiry,
      daysRemaining: certMeta.renewalDays,
      notes: renewNotes.trim() || current.notes,
      timeline: [
        {
          id: `ct-ren-${Date.now()}`,
          text: `${certMeta.label} renewed & certificate uploaded`,
          detail: `Ref ${nextRef} by ${nextAssessor}, valid until ${nextExpiry}`,
          when: "Just now",
        },
        ...current.timeline,
      ],
    }))
    setRemedials((previous) => previous.map((item) => ({ ...item, resolved: true })))
    setHistoryRows((previous) => [
      {
        id: `${record.id}-cycle-${Date.now()}`,
        cycle: "Current Cycle",
        ref: nextRef,
        assessor: nextAssessor,
        checkedDate: nextCheck,
        expiryDate: nextExpiry,
        outcome: "Valid",
      },
      ...previous.map((row) =>
        row.cycle === "Current Cycle"
          ? { ...row, cycle: "Prior Cycle", outcome: "Superseded" }
          : row,
      ),
    ])
    setHistorySheetVersion((version) => version + 1)
    setRenewOpen(false)
    showToast("Certificate renewed", `${certMeta.label} updated to Valid until ${nextExpiry}`)
  }

  function handleMarkServed(): void {
    updateRecord((current) => ({
      ...current,
      servedToTenantDate: COMPLIANCE_DETAIL_CONFIG.todayLabel,
      timeline: [
        {
          id: `ct-srv-${Date.now()}`,
          text: "Certificate served to tenant & proof of service recorded",
          detail: `${certMeta.label} dispatched on ${COMPLIANCE_DETAIL_CONFIG.todayLabel}`,
          when: "Just now",
        },
        ...current.timeline,
      ],
    }))
    showToast("Marked served to tenant", `Proof of service logged for ${record.propertyAddress}`)
  }

  function handleSendReminder(): void {
    updateRecord((current) => ({
      ...current,
      timeline: [
        {
          id: `ct-rem-${Date.now()}`,
          text: `Statutory renewal reminder sent to ${current.landlordOrTenant}`,
          detail: `${certMeta.label} (${formatDaysRemaining(current)})`,
          when: "Just now",
        },
        ...current.timeline,
      ],
    }))
    showToast(
      "Landlord reminder sent",
      `Notified ${record.landlordOrTenant} regarding ${certMeta.label}`,
      "info",
    )
  }

  function raiseLinkedMaintenanceIssue(
    title: string,
    severity: RemedialSeverity,
    remedialId?: string,
  ): void {
    const issueId = `mnt-cmp-${Date.now()}`
    const issueRef = `WO-${MAINTENANCE_CONFIG.referenceSeed + maintenanceIssues.length + 1}`
    const urgency: MaintenanceUrgency = severity === "C1 / Immediate" ? "emergency" : "urgent"
    const slaTargetDate =
      urgency === "emergency"
        ? COMPLIANCE_DETAIL_CONFIG.defaultSlaEmergency
        : COMPLIANCE_DETAIL_CONFIG.defaultSlaUrgent

    const createdIssue: MaintenanceIssueRecord = {
      id: issueId,
      reference: issueRef,
      title,
      description: `Raised from compliance file (${certMeta.label}, ${record.certificateRef ?? "Pending ref"}). ${record.notes}`,
      urgency,
      category: categoryForCertificate(record.certificateType),
      status: "reported",
      propertyId: record.propertyId,
      propertyReference: record.propertyReference,
      propertyAddress: record.propertyAddress,
      postcode: record.postcode,
      branchId: record.branchId,
      branchName: record.branchName,
      assignedUser: { name: "Charlotte Davies", initials: "CD" },
      tenantReporter: "Compliance Desk",
      landlordName: record.landlordOrTenant,
      landlordFloatPence: MAINTENANCE_CONFIG.defaultLandlordFloatPence,
      quotedCostPence: null,
      contractorName: null,
      contractorTrade: null,
      instructionType: "quote",
      tenantAccess: "entry_notice",
      slaTargetDate,
      scheduledDate: null,
      scheduledThisWeek: false,
      invoiceRef: null,
      costAllocation: "landlord",
      reportedAt: "Just now",
      timeline: [
        {
          id: `mt-cmp-${Date.now()}`,
          text: `Remedial maintenance raised from ${certMeta.shortLabel} compliance file`,
          detail: `${issueRef} (${severity}) for ${record.propertyAddress}`,
          when: "Just now",
        },
      ],
    }

    setMaintenanceIssues((previous) => [createdIssue, ...previous])
    if (remedialId) {
      setRemedials((previous) =>
        previous.map((item) =>
          item.id === remedialId
            ? { ...item, linkedIssueId: issueId, linkedIssueRef: issueRef }
            : item,
        ),
      )
    }
    updateRecord((current) => ({
      ...current,
      status: current.status === "valid" ? "remedial_required" : current.status,
      timeline: [
        {
          id: `ct-wo-${Date.now()}`,
          text: `Linked remedial works order ${issueRef} raised`,
          detail: title,
          when: "Just now",
        },
        ...current.timeline,
      ],
    }))
    showToast(
      "Remedial maintenance created",
      `${issueRef} logged for ${record.propertyAddress}`,
      "warning",
    )
    if (onOpenMaintenance) {
      onOpenMaintenance(issueId)
    }
  }

  function handleAddRemedial(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault()
    const trimmed = newRemedialTitle.trim()
    if (!trimmed) return
    const created: RemedialActionItem = {
      id: `rem-new-${Date.now()}`,
      title: trimmed,
      severity: newRemedialSeverity,
      deadline: newRemedialDeadline.trim() || COMPLIANCE_DETAIL_CONFIG.defaultRemedialDeadline,
      resolved: false,
      linkedIssueId: null,
      linkedIssueRef: null,
    }
    setRemedials((previous) => [created, ...previous])
    updateRecord((current) => ({
      ...current,
      status: current.status === "valid" ? "remedial_required" : current.status,
      timeline: [
        {
          id: `ct-rem-add-${Date.now()}`,
          text: `Remedial item logged: ${trimmed}`,
          detail: `${newRemedialSeverity}, due ${created.deadline}`,
          when: "Just now",
        },
        ...current.timeline,
      ],
    }))
    setNewRemedialTitle("")
    showToast("Remedial item added", `${newRemedialSeverity} due ${created.deadline}`)
  }

  function handleToggleRemedial(remedialId: string): void {
    const target = remedials.find((item) => item.id === remedialId)
    if (!target) return
    const nextResolved = !target.resolved
    setRemedials((previous) =>
      previous.map((item) => (item.id === remedialId ? { ...item, resolved: nextResolved } : item)),
    )
    updateRecord((current) => ({
      ...current,
      timeline: [
        {
          id: `ct-rem-tog-${Date.now()}`,
          text: `Remedial ${nextResolved ? "resolved" : "reopened"}: ${target.title}`,
          detail: target.severity,
          when: "Just now",
        },
        ...current.timeline,
      ],
    }))
  }

  function handleAddActivity(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault()
    const body = activityText.trim()
    if (!body) return
    updateRecord((current) => ({
      ...current,
      timeline: [
        {
          id: `ct-log-${Date.now()}`,
          text: `${activityKind}: ${body}`,
          detail: `${certMeta.label} for ${current.propertyAddress}`,
          when: "Just now",
        },
        ...current.timeline,
      ],
    }))
    setActivityText("")
    showToast("Audit note logged", `${activityKind} added to compliance timeline`)
  }

  const asideProperties: RecordProperty[] = [
    {
      label: "Certificate",
      value: <span className="font-medium text-foreground">{certMeta.label}</span>,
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
          onClick={() => onOpenProperty(record.propertyId)}
          type="button"
        >
          <span className="truncate">{record.propertyAddress}</span>
          <ExternalLinkIcon className="size-3 shrink-0 text-muted-foreground" />
        </button>
      ),
    },
    {
      label: "Party",
      value: <span className="truncate">{record.landlordOrTenant}</span>,
    },
    {
      label: "Expiry",
      value: (
        <div
          className={
            isOverdue
              ? "flex flex-wrap items-baseline gap-x-2 font-medium text-destructive tabular-nums"
              : "flex flex-wrap items-baseline gap-x-2 tabular-nums"
          }
        >
          <span>{record.expiryDate ?? "Required"}</span>
          <span className={isOverdue ? "text-xs" : "text-muted-foreground text-xs"}>
            {formatDaysRemaining(record)}
          </span>
        </div>
      ),
    },
    {
      label: "Served",
      value: record.servedToTenantDate ? (
        <StatusDot label={`Served ${record.servedToTenantDate}`} tone="success" />
      ) : (
        <StatusDot label="Not served" tone="warning" />
      ),
    },
    {
      label: "Branch",
      value: (
        <span className="inline-flex h-6 items-center rounded-md border px-2 text-xs">
          {record.branchName}
        </span>
      ),
    },
  ]

  const activityEntries: RecordActivityEntry[] = record.timeline.map((entry) => ({
    id: entry.id,
    who: "Compliance Desk",
    initials: "CD",
    tone: statusMeta.tone,
    text: entry.text,
    detail: entry.detail,
    time: entry.when,
  }))

  return (
    <>
      <RecordOverview
        actions={
          <>
            <Button onClick={() => setRenewOpen(true)} size="sm">
              <UploadIcon />
              Record Renewal / Upload
            </Button>
            <Button onClick={handleMarkServed} size="sm" variant="outline">
              <SendIcon />
              Mark Served to Tenant
            </Button>
            <Button onClick={handleSendReminder} size="sm" variant="outline">
              <BellIcon />
              Send Landlord Reminder
            </Button>
            <Button
              onClick={() =>
                raiseLinkedMaintenanceIssue(
                  `${certMeta.label} remedial works — ${record.propertyAddress}`,
                  record.status === "expired" ? "C1 / Immediate" : "C2 / 28-Day Statutory",
                )
              }
              size="sm"
              variant="outline"
            >
              <WrenchIcon />
              Raise Remedial Maintenance
            </Button>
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
          <div className="flex flex-wrap items-center gap-1.5">
            <StatusPill label={statusMeta.label} tone={statusMeta.tone} />
            <Badge size="sm" variant="secondary">
              {cycleBadgeLabel}
            </Badge>
          </div>
        }
        back={{ label: "Compliance", onClick: onBack }}
        badges={
          <>
            <StatusPill label={statusMeta.label} tone={statusMeta.tone} />
            <Badge size="sm" variant="secondary">
              {certMeta.label}
            </Badge>
            <Badge size="sm" variant="outline">
              {formatDaysRemaining(record)}
            </Badge>
            <Badge className="font-mono" size="sm" variant="outline">
              {record.propertyReference}
            </Badge>
            <span className="text-muted-foreground text-xs">{record.postcode}</span>
          </>
        }
        onTabChange={(id) => {
          if (isDetailTab(id)) {
            setTab(id)
          }
        }}
        properties={asideProperties}
        summary={`${record.propertyAddress} (${record.postcode}), ${record.landlordOrTenant}. Statutory renewal cycle: ${certMeta.renewalPeriodLabel}.`}
        tabs={[
          { id: "overview", label: "Overview" },
          { id: "remedials", label: "Remedials", count: remedials.length },
          { id: "activity", label: "Activity", count: record.timeline.length },
        ]}
        title={`${certMeta.label} — ${record.propertyAddress}`}
      >
        {(record.status === "expired" ||
          record.status === "missing" ||
          record.status === "remedial_required") && (
          <Alert variant={record.status === "remedial_required" ? "warning" : "error"}>
            {record.status === "remedial_required" ? <AlertTriangleIcon /> : <ShieldAlertIcon />}
            <AlertTitle>
              {record.status === "expired"
                ? "Statutory certificate expired"
                : record.status === "missing"
                  ? "Certificate missing from property file"
                  : "Statutory remedial action required"}
            </AlertTitle>
            <AlertDescription>{record.notes}</AlertDescription>
          </Alert>
        )}

        {tab === "overview" && (
          <>
            <StatBand ariaLabel="Statutory certificate summary" items={overviewStats} />

            <section className="flex flex-col gap-3 rounded-xl border bg-card p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-heading font-semibold text-sm text-foreground">
                  Current Certificate Details
                </h2>
                <Button onClick={() => setRenewOpen(true)} size="xs" variant="outline">
                  <UploadIcon />
                  Update Certificate
                </Button>
              </div>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                <div className="flex flex-col gap-0.5 rounded-lg border bg-background p-3">
                  <span className="text-muted-foreground text-xs">Certificate Ref</span>
                  <span className="font-medium text-sm tabular-nums">
                    {record.certificateRef ?? "Not uploaded"}
                  </span>
                </div>
                <div className="flex flex-col gap-0.5 rounded-lg border bg-background p-3">
                  <span className="text-muted-foreground text-xs">Assessor / Engineer #</span>
                  <span className="font-medium text-sm">
                    {record.assessorName ?? "Not assigned"}
                  </span>
                </div>
                <div className="flex flex-col gap-0.5 rounded-lg border bg-background p-3">
                  <span className="text-muted-foreground text-xs">Last Check Date</span>
                  <span className="font-medium text-sm tabular-nums">
                    {record.lastCheckDate ?? "—"}
                  </span>
                </div>
                <div className="flex flex-col gap-0.5 rounded-lg border bg-background p-3">
                  <span className="text-muted-foreground text-xs">Expiry / Due Date</span>
                  <span className="font-medium text-sm tabular-nums">
                    {record.expiryDate ?? "Required"}
                  </span>
                </div>
                <div className="flex flex-col gap-0.5 rounded-lg border bg-background p-3">
                  <span className="text-muted-foreground text-xs">Served to Tenant</span>
                  <span className="font-medium text-sm tabular-nums">
                    {record.servedToTenantDate ?? "Not yet served"}
                  </span>
                </div>
                <div className="flex flex-col gap-0.5 rounded-lg border bg-background p-3">
                  <span className="text-muted-foreground text-xs">Statutory Notes</span>
                  <span className="text-xs leading-relaxed text-foreground">{record.notes}</span>
                </div>
              </div>
            </section>

            <section className="flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-col">
                  <h2 className="font-heading font-semibold text-sm text-foreground">
                    Certificate Renewal History
                  </h2>
                  <p className="text-muted-foreground text-xs">
                    Current and prior statutory certificate cycles. Click any cell to inspect, copy,
                    or update historical register entries.
                  </p>
                </div>
                <Badge size="sm" variant="secondary">
                  {historyRows.length} {historyRows.length === 1 ? "cycle" : "cycles"}
                </Badge>
              </div>
              <MiniSheet
                className="max-w-none"
                columns={RENEWAL_HISTORY_COLUMNS}
                key={`${record.id}-${historySheetVersion}`}
                locale="en-GB"
                onRowsChange={setHistoryRows}
                rows={historyRows}
              />
            </section>
          </>
        )}

        {tab === "remedials" && (
          <div className="flex flex-col gap-5">
            <section className="flex flex-col gap-3 rounded-xl border bg-card p-4">
              <div className="flex flex-col">
                <h2 className="font-heading font-semibold text-sm text-foreground">
                  Add Statutory Remedial Item
                </h2>
                <p className="text-muted-foreground text-xs">
                  Log EICR C1/C2 observations, smoke/CO detector gaps, or EPC MEES upgrades.
                </p>
              </div>
              <form className="flex flex-col gap-3" onSubmit={handleAddRemedial}>
                <Field>
                  <FieldLabel>Remedial action description</FieldLabel>
                  <Input
                    onChange={(event) => setNewRemedialTitle(event.target.value)}
                    placeholder="e.g. Replace faulty bathroom pull-cord switch (EICR C2)"
                    required
                    value={newRemedialTitle}
                  />
                </Field>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <Field>
                    <FieldLabel>Severity / Code</FieldLabel>
                    <Select
                      onValueChange={(value) => {
                        if (value && isRemedialSeverity(value)) {
                          setNewRemedialSeverity(value)
                        }
                      }}
                      value={newRemedialSeverity}
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectPopup>
                        {SEVERITY_OPTIONS.map((option) => (
                          <SelectItem key={option} value={option}>
                            {option}
                          </SelectItem>
                        ))}
                      </SelectPopup>
                    </Select>
                  </Field>
                  <Field>
                    <FieldLabel>Statutory deadline</FieldLabel>
                    <Input
                      onChange={(event) => setNewRemedialDeadline(event.target.value)}
                      placeholder="30 Dec 2026"
                      value={newRemedialDeadline}
                    />
                  </Field>
                </div>
                <div className="flex justify-end">
                  <Button size="sm" type="submit">
                    <PlusIcon />
                    Add Remedial Item
                  </Button>
                </div>
              </form>
            </section>

            {remedials.length === 0 ? (
              <Empty className="rounded-xl border bg-card py-14">
                <EmptyMedia variant="icon">
                  <ShieldCheckIcon />
                </EmptyMedia>
                <EmptyHeader>
                  <EmptyTitle>No statutory remedials open</EmptyTitle>
                  <EmptyDescription>
                    Add a remedial action above if an inspection flags C1/C2 faults or compliance
                    gaps.
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
            ) : (
              <div className="flex flex-col divide-y rounded-xl border bg-card">
                {remedials.map((item) => (
                  <div
                    className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
                    key={item.id}
                  >
                    <label className="flex min-w-0 flex-1 cursor-pointer items-start gap-3">
                      <Checkbox
                        checked={item.resolved}
                        className="mt-0.5"
                        onCheckedChange={() => handleToggleRemedial(item.id)}
                      />
                      <div className="flex min-w-0 flex-1 flex-col gap-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={
                              item.resolved
                                ? "font-medium text-muted-foreground text-sm line-through"
                                : "font-medium text-foreground text-sm"
                            }
                          >
                            {item.title}
                          </span>
                          <StatusPill label={item.severity} tone={SEVERITY_TONE[item.severity]} />
                          {item.resolved && <StatusPill label="Resolved" tone="success" />}
                        </div>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-muted-foreground text-xs tabular-nums">
                          <span>Deadline: {item.deadline}</span>
                          {item.linkedIssueRef && (
                            <span className="font-mono text-[11px]">
                              Linked works order {item.linkedIssueRef}
                            </span>
                          )}
                        </div>
                      </div>
                    </label>
                    <div className="flex shrink-0 items-center gap-1.5">
                      {item.linkedIssueId && onOpenMaintenance ? (
                        <Button
                          onClick={() => {
                            if (item.linkedIssueId) {
                              onOpenMaintenance(item.linkedIssueId)
                            }
                          }}
                          size="xs"
                          variant="outline"
                        >
                          <ExternalLinkIcon />
                          Open {item.linkedIssueRef ?? "Works Order"}
                        </Button>
                      ) : (
                        <Button
                          onClick={() =>
                            raiseLinkedMaintenanceIssue(item.title, item.severity, item.id)
                          }
                          size="xs"
                          variant="outline"
                        >
                          <WrenchIcon />
                          Raise Linked Maintenance Issue
                        </Button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {tab === "activity" && (
          <div className="flex flex-col gap-5">
            <form
              className="flex flex-col gap-3 rounded-xl border bg-card p-4"
              onSubmit={handleAddActivity}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium text-foreground text-sm">
                  Log Reminder or Compliance Audit Entry
                </span>
                <div className="w-52">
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
                placeholder="Log landlord chase, engineer confirmation, or tenant proof-of-service details..."
                rows={3}
                value={activityText}
              />
              <div className="flex justify-end">
                <Button size="sm" type="submit">
                  <MessageSquarePlusIcon />
                  Log Audit Entry
                </Button>
              </div>
            </form>

            <RecordActivity
              empty="No compliance events logged yet."
              entries={activityEntries}
              title="Compliance Audit Trail"
            />
          </div>
        )}
      </RecordOverview>

      <Dialog onOpenChange={setRenewOpen} open={renewOpen}>
        <DialogPopup>
          <DialogHeader>
            <DialogTitle>Record Renewal / Upload Certificate</DialogTitle>
            <DialogDescription>
              Update {certMeta.label} details for {record.propertyAddress} and mark status as Valid.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleRecordRenewal}>
            <DialogPanel className="flex flex-col gap-4">
              <div className="grid grid-cols-2 gap-3">
                <Field>
                  <FieldLabel>Certificate / Licence Ref</FieldLabel>
                  <Input
                    onChange={(event) => setRenewRef(event.target.value)}
                    placeholder="e.g. CP12-GS-618290"
                    required
                    value={renewRef}
                  />
                </Field>
                <Field>
                  <FieldLabel>Assessor / Engineer</FieldLabel>
                  <Input
                    onChange={(event) => setRenewAssessor(event.target.value)}
                    placeholder="e.g. Gas Safe #612489"
                    value={renewAssessor}
                  />
                </Field>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <Field>
                  <FieldLabel>Inspection / Issue Date</FieldLabel>
                  <Input
                    onChange={(event) => setRenewLastCheck(event.target.value)}
                    required
                    value={renewLastCheck}
                  />
                </Field>
                <Field>
                  <FieldLabel>New Expiry Date</FieldLabel>
                  <Input
                    onChange={(event) => setRenewExpiry(event.target.value)}
                    required
                    value={renewExpiry}
                  />
                </Field>
              </div>
              <Field>
                <FieldLabel>Notes</FieldLabel>
                <Textarea
                  onChange={(event) => setRenewNotes(event.target.value)}
                  rows={3}
                  value={renewNotes}
                />
              </Field>
            </DialogPanel>
            <DialogFooter>
              <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
              <Button type="submit">Save & Mark Valid</Button>
            </DialogFooter>
          </form>
        </DialogPopup>
      </Dialog>
    </>
  )
}

export interface ComplianceDetailScreenProps {
  complianceId: string
  onBack: () => void
  onOpenProperty: (propertyId: string) => void
  onOpenMaintenance?: (issueId: string) => void
}

export function ComplianceDetailScreen({
  complianceId,
  onBack,
  onOpenProperty,
  onOpenMaintenance,
}: ComplianceDetailScreenProps): React.ReactElement {
  const { complianceRecords } = useAgencyWorkflows()
  const record = complianceRecords.find((item) => item.id === complianceId) ?? null

  if (!record) {
    return (
      <div className="p-6">
        <Empty className="rounded-2xl border bg-card py-20">
          <EmptyMedia variant="icon">
            <ShieldCheckIcon />
          </EmptyMedia>
          <EmptyHeader>
            <EmptyTitle>Compliance record not found</EmptyTitle>
            <EmptyDescription>
              The certificate file may have been removed or the link is out of date.
            </EmptyDescription>
          </EmptyHeader>
          <Button onClick={onBack} size="sm">
            Back to Compliance
          </Button>
        </Empty>
      </div>
    )
  }

  return (
    <ComplianceDetailContent
      key={record.id}
      onBack={onBack}
      onOpenMaintenance={onOpenMaintenance}
      onOpenProperty={onOpenProperty}
      record={record}
    />
  )
}
