import {
  ArrowUpRightIcon,
  BriefcaseIcon,
  CheckCircle2Icon,
  ClipboardPlusIcon,
  GlobeIcon,
  LockIcon,
  MailIcon,
  MapPinIcon,
  MessageSquarePlusIcon,
  PhoneIcon,
  PoundSterlingIcon,
  ShieldAlertIcon,
  ShieldCheckIcon,
  StarIcon,
  WrenchIcon,
} from "lucide-react"
import type React from "react"
import { useState } from "react"
import { Badge } from "@proply/ui/components/badge"
import { Button } from "@proply/ui/components/button"
import { ConfirmDialog } from "@proply/ui/components/confirm-dialog"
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
import { StatusPill, type StatusTone } from "@proply/ui/components/status-dot"
import { Textarea } from "@proply/ui/components/textarea"
import { toastManager } from "@proply/ui/components/toast"
import { cn } from "@proply/ui/lib/utils"
import {
  type ContractorJob,
  type ContractorJobStatus,
  type ContractorRecord,
  INSURANCE_STATUS_META,
} from "../data/contractors"
import { formatPence, INITIAL_PROPERTIES } from "../data/properties"
import { useAgencyWorkflows } from "../state/agency-store"

export interface ContractorDetailScreenProps {
  contractorId: string
  onBack: () => void
  onOpenProperty: (propertyId: string) => void
}

type ContractorDetailTab = "overview" | "jobs" | "compliance" | "ledger" | "activity"
type WorksOrderStage = "Quoted" | "Instructed" | "Scheduled" | "Completed" | "Invoiced" | "Paid"
type SupplierNoteChannel = "Call" | "Email" | "Site Note" | "Accounts"

interface JobStageOverride {
  jobId: string
  stage: WorksOrderStage
}

const CONTRACTOR_DETAIL_CONFIG = {
  todayLabel: "09 Dec 2026",
  worksOrderRefBase: 8870,
  recentJobsSnapshotLimit: 3,
  defaultRenewedExpiry: "09 Dec 2027",
  pencePerPound: 100,
  vatMultiplier: 1.2,
  defaultJobHoursMultiplier: 2,
  primaryInvoiceShareRatio: 0.6,
  invoiceSequenceOffset: 101,
  minLedgerColumnsWidthRef: 124,
  minLedgerColumnsWidthProperty: 184,
  minLedgerColumnsWidthSummary: 236,
  minLedgerColumnsWidthCurrency: 104,
  minLedgerColumnsWidthStatus: 108,
} as const

const GBP_CURRENCY_FORMAT: Intl.NumberFormatOptions = {
  style: "currency",
  currency: "GBP",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
}

const LEDGER_SHEET_COLUMNS: SheetColumn[] = [
  { key: "ref", label: "Invoice / Job", width: CONTRACTOR_DETAIL_CONFIG.minLedgerColumnsWidthRef },
  {
    key: "property",
    label: "Property",
    width: CONTRACTOR_DETAIL_CONFIG.minLedgerColumnsWidthProperty,
  },
  {
    key: "summary",
    label: "Work Summary",
    width: CONTRACTOR_DETAIL_CONFIG.minLedgerColumnsWidthSummary,
  },
  {
    key: "net",
    label: "Net",
    type: "number",
    format: GBP_CURRENCY_FORMAT,
    width: CONTRACTOR_DETAIL_CONFIG.minLedgerColumnsWidthCurrency,
  },
  {
    key: "vat",
    label: "VAT 20%",
    type: "number",
    format: GBP_CURRENCY_FORMAT,
    width: CONTRACTOR_DETAIL_CONFIG.minLedgerColumnsWidthCurrency,
  },
  {
    key: "gross",
    label: "Gross",
    type: "number",
    format: GBP_CURRENCY_FORMAT,
    width: CONTRACTOR_DETAIL_CONFIG.minLedgerColumnsWidthCurrency,
  },
  {
    key: "status",
    label: "Status",
    width: CONTRACTOR_DETAIL_CONFIG.minLedgerColumnsWidthStatus,
  },
]

const WORKS_ORDER_STAGES: readonly WorksOrderStage[] = [
  "Quoted",
  "Instructed",
  "Scheduled",
  "Completed",
  "Invoiced",
  "Paid",
] as const

const WORKS_ORDER_STAGE_TONE: Record<WorksOrderStage, StatusTone> = {
  Quoted: "neutral",
  Instructed: "warning",
  Scheduled: "info",
  Completed: "teal",
  Invoiced: "violet",
  Paid: "success",
}

const SUPPLIER_NOTE_CHANNELS: readonly SupplierNoteChannel[] = [
  "Call",
  "Email",
  "Site Note",
  "Accounts",
] as const

function isContractorDetailTab(value: string): value is ContractorDetailTab {
  return (
    value === "overview" ||
    value === "jobs" ||
    value === "compliance" ||
    value === "ledger" ||
    value === "activity"
  )
}

function isWorksOrderStage(value: string | null): value is WorksOrderStage {
  return value !== null && WORKS_ORDER_STAGES.some((stage) => stage === value)
}

function isSupplierNoteChannel(value: string): value is SupplierNoteChannel {
  return SUPPLIER_NOTE_CHANNELS.some((channel) => channel === value)
}

function defaultStageFromJobStatus(status: ContractorJobStatus): WorksOrderStage {
  if (status === "Open") return "Instructed"
  if (status === "Scheduled") return "Scheduled"
  if (status === "Invoiced") return "Invoiced"
  return "Completed"
}

function mapStageToJobStatus(stage: WorksOrderStage): ContractorJobStatus {
  if (stage === "Quoted" || stage === "Instructed") return "Open"
  if (stage === "Scheduled") return "Scheduled"
  if (stage === "Invoiced") return "Invoiced"
  return "Completed"
}

function isStageActive(stage: WorksOrderStage): boolean {
  return stage === "Quoted" || stage === "Instructed" || stage === "Scheduled"
}

function resolvePropertyIdByAddress(address: string): string | null {
  const match = INITIAL_PROPERTIES.find(
    (prop) => prop.displayAddress.toLowerCase() === address.toLowerCase(),
  )
  return match?.id ?? null
}

function splitGrossPence(
  grossPence: number,
  vatRegistered: boolean,
): { net: number; vat: number; gross: number } {
  const safeGrossPence = Math.max(0, Math.round(grossPence))
  const netPence = vatRegistered
    ? Math.round(safeGrossPence / CONTRACTOR_DETAIL_CONFIG.vatMultiplier)
    : safeGrossPence
  const vatPence = safeGrossPence - netPence
  return {
    net: netPence / CONTRACTOR_DETAIL_CONFIG.pencePerPound,
    vat: vatPence / CONTRACTOR_DETAIL_CONFIG.pencePerPound,
    gross: safeGrossPence / CONTRACTOR_DETAIL_CONFIG.pencePerPound,
  }
}

function estimateJobGrossPence(contractor: ContractorRecord): number {
  const basePence =
    contractor.callOutFeePence > 0
      ? contractor.callOutFeePence + contractor.hourlyRatePence
      : contractor.hourlyRatePence * CONTRACTOR_DETAIL_CONFIG.defaultJobHoursMultiplier
  return contractor.vatRegistered
    ? Math.round(basePence * CONTRACTOR_DETAIL_CONFIG.vatMultiplier)
    : basePence
}

function allocateUnpaidPenceShares(totalPence: number, count: number): number[] {
  if (count <= 0) return []
  if (count === 1) return [totalPence]
  if (count === 2) {
    const first = Math.round(totalPence * CONTRACTOR_DETAIL_CONFIG.primaryInvoiceShareRatio)
    return [first, totalPence - first]
  }
  const baseShare = Math.floor(totalPence / count)
  const shares: number[] = []
  let allocated = 0
  for (let index = 0; index < count; index += 1) {
    if (index === count - 1) {
      shares.push(totalPence - allocated)
    } else {
      shares.push(baseShare)
      allocated += baseShare
    }
  }
  return shares
}

function isUnpaidLedgerStatus(value: unknown): boolean {
  if (typeof value !== "string") return false
  const normalized = value.trim().toLowerCase()
  return normalized === "unpaid" || normalized === "invoiced" || normalized === "overdue"
}

function extractRowGrossPence(row: SheetRow): number {
  const gross = row.gross
  if (typeof gross === "number" && Number.isFinite(gross)) {
    return Math.max(0, Math.round(gross * CONTRACTOR_DETAIL_CONFIG.pencePerPound))
  }
  const net = typeof row.net === "number" && Number.isFinite(row.net) ? row.net : 0
  const vat = typeof row.vat === "number" && Number.isFinite(row.vat) ? row.vat : 0
  return Math.max(0, Math.round((net + vat) * CONTRACTOR_DETAIL_CONFIG.pencePerPound))
}

function computeUnpaidSummaryFromRows(rows: readonly SheetRow[]): {
  unpaidBalancePence: number
  unpaidInvoicesCount: number
} {
  let unpaidBalancePence = 0
  let unpaidInvoicesCount = 0
  for (const row of rows) {
    if (isUnpaidLedgerStatus(row.status)) {
      unpaidInvoicesCount += 1
      unpaidBalancePence += extractRowGrossPence(row)
    }
  }
  return { unpaidBalancePence, unpaidInvoicesCount }
}

function buildInitialLedgerRows(contractor: ContractorRecord): SheetRow[] {
  const invoicedJobs = contractor.recentJobs.filter((job) => job.status === "Invoiced")
  const hasUnpaidBalance = contractor.unpaidBalancePence > 0
  const unpaidSlotsCount = hasUnpaidBalance
    ? Math.max(invoicedJobs.length, Math.max(1, contractor.unpaidInvoicesCount))
    : 0
  const unpaidShares = allocateUnpaidPenceShares(contractor.unpaidBalancePence, unpaidSlotsCount)
  let nextUnpaidShareIndex = 0

  const jobRows: SheetRow[] = contractor.recentJobs.map((job) => {
    if (job.status === "Invoiced" && hasUnpaidBalance) {
      const sharePence = unpaidShares[nextUnpaidShareIndex] ?? 0
      nextUnpaidShareIndex += 1
      const amounts = splitGrossPence(sharePence, contractor.vatRegistered)
      return {
        id: job.id,
        ref: job.reference,
        property: job.propertyAddress,
        summary: job.summary,
        net: amounts.net,
        vat: amounts.vat,
        gross: amounts.gross,
        status: "Unpaid",
      }
    }
    const estimatedAmounts = splitGrossPence(
      estimateJobGrossPence(contractor),
      contractor.vatRegistered,
    )
    const statusLabel =
      job.status === "Completed" || job.status === "Invoiced"
        ? "Paid"
        : job.status === "Scheduled"
          ? "Scheduled"
          : "Quoted"
    return {
      id: job.id,
      ref: job.reference,
      property: job.propertyAddress,
      summary: job.summary,
      net: estimatedAmounts.net,
      vat: estimatedAmounts.vat,
      gross: estimatedAmounts.gross,
      status: statusLabel,
    }
  })

  const extraUnpaidRows: SheetRow[] = []
  const refDigits = contractor.reference.replace(/[^0-9]/g, "") || "200"
  const fallbackProperty =
    contractor.recentJobs[0]?.propertyAddress ??
    INITIAL_PROPERTIES[0]?.displayAddress ??
    "Managed portfolio property"

  while (nextUnpaidShareIndex < unpaidShares.length) {
    const sharePence = unpaidShares[nextUnpaidShareIndex] ?? 0
    const sequenceNumber = CONTRACTOR_DETAIL_CONFIG.invoiceSequenceOffset + nextUnpaidShareIndex
    const amounts = splitGrossPence(sharePence, contractor.vatRegistered)
    extraUnpaidRows.push({
      id: `inv-${contractor.id}-${nextUnpaidShareIndex + 1}`,
      ref: `INV-${refDigits}-${sequenceNumber}`,
      property: fallbackProperty,
      summary: `${contractor.trade} completed works invoice (${contractor.paymentTerms})`,
      net: amounts.net,
      vat: amounts.vat,
      gross: amounts.gross,
      status: "Unpaid",
    })
    nextUnpaidShareIndex += 1
  }

  return [...extraUnpaidRows, ...jobRows]
}

function buildInitialSupplierActivity(contractor: ContractorRecord): RecordActivityEntry[] {
  const entries: RecordActivityEntry[] = contractor.recentJobs.map((job) => ({
    id: `act-${job.id}`,
    who: contractor.contactName,
    initials: contractor.initials,
    tone: contractor.accentTone,
    text: `assigned ${job.reference} at ${job.propertyAddress}`,
    detail: `${job.summary} (Status: ${job.status})`,
    time: job.raisedAt,
  }))
  entries.push({
    id: `act-pli-${contractor.id}`,
    who: "Compliance Desk",
    initials: "CD",
    tone: INSURANCE_STATUS_META[contractor.insuranceStatus].tone,
    text: `recorded ${contractor.accreditationBody} (${contractor.accreditationRef})`,
    detail: `Public Liability Insurance expiry: ${contractor.insuranceExpiry}`,
    time: "On file",
  })
  return entries
}

function buildAsideProperties(contractor: ContractorRecord): RecordProperty[] {
  return [
    {
      label: "Trade",
      value: <StatusPill label={contractor.trade} tone={contractor.accentTone} />,
    },
    {
      label: "Visibility",
      value: (
        <span className="inline-flex items-center gap-1.5 text-foreground text-xs">
          {contractor.visibility === "public" ? (
            <GlobeIcon className="size-3.5 text-muted-foreground" />
          ) : (
            <LockIcon className="size-3.5 text-muted-foreground" />
          )}
          {contractor.visibility === "public" ? "Agency-wide" : "My Contacts"}
        </span>
      ),
    },
    {
      label: "Preferred",
      value: (
        <StatusPill
          label={contractor.preferred ? "Preferred supplier" : "Standard"}
          tone={contractor.preferred ? "warning" : "neutral"}
        />
      ),
    },
    {
      label: "Rates",
      value: (
        <span className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 tabular-nums text-xs">
          <span>
            {contractor.callOutFeePence > 0
              ? `${formatPence(contractor.callOutFeePence)} call-out`
              : "No call-out"}
          </span>
          <span>{formatPence(contractor.hourlyRatePence)}/hr</span>
        </span>
      ),
    },
    {
      label: "Terms",
      value: <span className="text-xs">{contractor.paymentTerms}</span>,
    },
    {
      label: "VAT",
      value: (
        <span className="text-xs">
          {contractor.vatRegistered ? "VAT registered (20%)" : "Non-VAT"}
        </span>
      ),
    },
    {
      label: "Unpaid",
      value: (
        <span className="font-medium tabular-nums text-xs">
          {contractor.unpaidBalancePence > 0
            ? `${formatPence(contractor.unpaidBalancePence)} (${contractor.unpaidInvoicesCount} inv)`
            : "£0 settled"}
        </span>
      ),
    },
  ]
}

function buildNextUpContent(contractor: ContractorRecord): { heading: string; body: string } {
  if (contractor.insuranceStatus === "expired") {
    return {
      heading: "Compliance block",
      body: `Public Liability Insurance expired on ${contractor.insuranceExpiry}. Record renewed certificate before issuing new works orders.`,
    }
  }
  if (contractor.insuranceStatus === "expiring_soon") {
    return {
      heading: "Renewal due soon",
      body: `PLI certificate expires on ${contractor.insuranceExpiry}. Request updated policy schedule from ${contractor.contactName}.`,
    }
  }
  if (contractor.unpaidBalancePence > 0) {
    return {
      heading: "Ledger action",
      body: `${formatPence(contractor.unpaidBalancePence)} outstanding across ${contractor.unpaidInvoicesCount} invoice${contractor.unpaidInvoicesCount === 1 ? "" : "s"} on ${contractor.paymentTerms} terms.`,
    }
  }
  return {
    heading: "Approved supplier",
    body: `Accreditations and PLI valid through ${contractor.insuranceExpiry}. Ready for priority dispatch.`,
  }
}

function ContractorDetailContent({
  contractor,
  onBack,
  onOpenProperty,
}: {
  contractor: ContractorRecord
  onBack: () => void
  onOpenProperty: (propertyId: string) => void
}): React.ReactElement {
  const { setContractors } = useAgencyWorkflows()
  const [tab, setTab] = useState<ContractorDetailTab>("overview")
  const [stageOverrides, setStageOverrides] = useState<JobStageOverride[]>([])
  const [activityLog, setActivityLog] = useState<RecordActivityEntry[]>(() =>
    buildInitialSupplierActivity(contractor),
  )

  const [woDialogOpen, setWoDialogOpen] = useState(false)
  const [woPropertyId, setWoPropertyId] = useState<string>(INITIAL_PROPERTIES[0]?.id ?? "prop-01")
  const [woSummary, setWoSummary] = useState("")
  const [woInitialStage, setWoInitialStage] = useState<WorksOrderStage>("Instructed")

  const [settleConfirmOpen, setSettleConfirmOpen] = useState(false)
  const [renewDialogOpen, setRenewDialogOpen] = useState(false)
  const [renewBody, setRenewBody] = useState(contractor.accreditationBody)
  const [renewRef, setRenewRef] = useState(contractor.accreditationRef)
  const [renewExpiry, setRenewExpiry] = useState<string>(
    CONTRACTOR_DETAIL_CONFIG.defaultRenewedExpiry,
  )

  const [noteChannel, setNoteChannel] = useState<SupplierNoteChannel>("Call")
  const [noteDraft, setNoteDraft] = useState("")
  const [ledgerRows, setLedgerRows] = useState<SheetRow[]>(() => buildInitialLedgerRows(contractor))
  const [ledgerSheetVersion, setLedgerSheetVersion] = useState(0)

  const nextUp = buildNextUpContent(contractor)
  const pliMeta = INSURANCE_STATUS_META[contractor.insuranceStatus]
  const overviewStats: StatBandItem[] = [
    {
      id: "active-works-orders",
      label: "Active works orders",
      value: contractor.activeWorksOrders,
      caption: `${contractor.recentJobs.length} tracked on file`,
      onClick: () => setTab("jobs"),
    },
    {
      id: "unpaid-ledger",
      label: "Unpaid ledger",
      value: contractor.unpaidBalancePence > 0 ? formatPence(contractor.unpaidBalancePence) : "£0",
      caption: `${contractor.unpaidInvoicesCount} open invoice${contractor.unpaidInvoicesCount === 1 ? "" : "s"}`,
      onClick: () => setTab("ledger"),
    },
    {
      id: "rates",
      label: "Call-out / Hourly",
      value:
        contractor.callOutFeePence > 0
          ? `${formatPence(contractor.callOutFeePence)} / ${formatPence(contractor.hourlyRatePence)}`
          : `£0 / ${formatPence(contractor.hourlyRatePence)}`,
      caption: `${contractor.paymentTerms} (${contractor.vatRegistered ? "VAT 20%" : "Non-VAT"})`,
    },
    {
      id: "pli-expiry",
      label: "PLI expiry",
      value: contractor.insuranceExpiry,
      caption: pliMeta.label,
      onClick: () => setTab("compliance"),
    },
  ]

  function handleLedgerRowsChange(nextRows: SheetRow[]): void {
    setLedgerRows(nextRows)
    const { unpaidBalancePence, unpaidInvoicesCount } = computeUnpaidSummaryFromRows(nextRows)
    updateContractor((current) => ({
      ...current,
      unpaidBalancePence,
      unpaidInvoicesCount,
    }))
  }

  function resolveJobStage(job: ContractorJob): WorksOrderStage {
    const override = stageOverrides.find((item) => item.jobId === job.id)
    return override ? override.stage : defaultStageFromJobStatus(job.status)
  }

  function updateContractor(updater: (current: ContractorRecord) => ContractorRecord): void {
    setContractors((list) => list.map((item) => (item.id === contractor.id ? updater(item) : item)))
  }

  function appendActivity(text: string, detail?: string): void {
    setActivityLog((current) => [
      {
        id: `act-${Date.now()}`,
        who: "Charlotte Davies",
        initials: "CD",
        tone: contractor.accentTone,
        text,
        detail,
        time: "Just now",
      },
      ...current,
    ])
  }

  function handleTogglePreferred(): void {
    const nextPreferred = !contractor.preferred
    updateContractor((current) => ({ ...current, preferred: nextPreferred }))
    appendActivity(
      nextPreferred ? "marked contractor as Preferred supplier" : "removed Preferred status",
    )
    toastManager.add({
      title: nextPreferred ? "Marked as preferred" : "Removed from preferred",
      description: contractor.companyName,
      type: "success",
    })
  }

  function handleToggleVisibility(): void {
    const nextVisibility = contractor.visibility === "public" ? "private" : "public"
    updateContractor((current) => ({ ...current, visibility: nextVisibility }))
    appendActivity(
      nextVisibility === "public"
        ? "shared supplier to Agency-wide directory"
        : "restricted supplier to My Contacts",
    )
    toastManager.add({
      title: nextVisibility === "public" ? "Shared Agency-wide" : "Moved to My Contacts",
      description: contractor.companyName,
      type: "success",
    })
  }

  function handleRaiseWorksOrder(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault()
    const trimmedSummary = woSummary.trim()
    if (!trimmedSummary) return
    const property = INITIAL_PROPERTIES.find((item) => item.id === woPropertyId)
    const propertyAddress = property?.displayAddress ?? "14 Mount Street, Mayfair"
    const jobRef = `WO-${CONTRACTOR_DETAIL_CONFIG.worksOrderRefBase + contractor.recentJobs.length}`
    const jobId = `cj-new-${Date.now()}`
    const nextJob: ContractorJob = {
      id: jobId,
      reference: jobRef,
      propertyAddress,
      summary: trimmedSummary,
      status: mapStageToJobStatus(woInitialStage),
      raisedAt: CONTRACTOR_DETAIL_CONFIG.todayLabel,
    }
    setStageOverrides((current) => [
      ...current.filter((item) => item.jobId !== jobId),
      { jobId, stage: woInitialStage },
    ])
    const estimatedAmounts = splitGrossPence(
      estimateJobGrossPence(contractor),
      contractor.vatRegistered,
    )
    setLedgerRows((current) => [
      {
        id: jobId,
        ref: jobRef,
        property: propertyAddress,
        summary: trimmedSummary,
        net: estimatedAmounts.net,
        vat: estimatedAmounts.vat,
        gross: estimatedAmounts.gross,
        status: woInitialStage,
      },
      ...current,
    ])
    setLedgerSheetVersion((version) => version + 1)
    updateContractor((current) => ({
      ...current,
      activeWorksOrders: current.activeWorksOrders + 1,
      recentJobs: [nextJob, ...current.recentJobs],
    }))
    appendActivity(`raised works order ${jobRef}`, `${trimmedSummary} at ${propertyAddress}`)
    toastManager.add({
      title: `Works order ${jobRef} raised`,
      description: `Instructed ${contractor.companyName} for ${propertyAddress}.`,
      type: "success",
    })
    setWoSummary("")
    setWoDialogOpen(false)
  }

  function handleAdvanceJobStage(job: ContractorJob, nextStage: WorksOrderStage): void {
    const prevStage = resolveJobStage(job)
    const wasActive = isStageActive(prevStage)
    const nowActive = isStageActive(nextStage)
    const activeDelta = nowActive === wasActive ? 0 : nowActive ? 1 : -1

    setStageOverrides((current) => [
      ...current.filter((item) => item.jobId !== job.id),
      { jobId: job.id, stage: nextStage },
    ])
    updateContractor((current) => ({
      ...current,
      activeWorksOrders: Math.max(0, current.activeWorksOrders + activeDelta),
      recentJobs: current.recentJobs.map((item) =>
        item.id === job.id ? { ...item, status: mapStageToJobStatus(nextStage) } : item,
      ),
    }))
    appendActivity(`moved ${job.reference} to ${nextStage}`, job.propertyAddress)
    toastManager.add({
      title: `${job.reference} updated`,
      description: `Stage set to ${nextStage}.`,
      type: "success",
    })
  }

  function handleConfirmSettleAll(): void {
    const settledAmount = formatPence(contractor.unpaidBalancePence)
    const count = contractor.unpaidInvoicesCount
    const invoicedIds = contractor.recentJobs
      .filter((job) => resolveJobStage(job) === "Invoiced")
      .map((job) => job.id)
    setStageOverrides((current) => [
      ...current.filter((item) => !invoicedIds.includes(item.jobId)),
      ...invoicedIds.map((jobId) => ({ jobId, stage: "Paid" as const })),
    ])
    setLedgerRows((current) =>
      current.map((row) => (isUnpaidLedgerStatus(row.status) ? { ...row, status: "Paid" } : row)),
    )
    setLedgerSheetVersion((version) => version + 1)
    updateContractor((current) => ({
      ...current,
      unpaidInvoicesCount: 0,
      unpaidBalancePence: 0,
      recentJobs: current.recentJobs.map((job) =>
        job.status === "Invoiced" ? { ...job, status: "Completed" } : job,
      ),
    }))
    appendActivity(
      `settled ${settledAmount} across ${count} unpaid invoice${count === 1 ? "" : "s"}`,
      `Payment cleared under ${contractor.paymentTerms} terms`,
    )
    toastManager.add({
      title: "Unpaid invoices settled",
      description: `Recorded BACS settlement of ${settledAmount} for ${contractor.companyName}.`,
      type: "success",
    })
  }

  function handleSettleSingleJobInvoice(job: ContractorJob): void {
    const nextRows = ledgerRows.map((row) => (row.id === job.id ? { ...row, status: "Paid" } : row))
    const { unpaidBalancePence, unpaidInvoicesCount } = computeUnpaidSummaryFromRows(nextRows)

    setLedgerRows(nextRows)
    setLedgerSheetVersion((version) => version + 1)
    setStageOverrides((current) => [
      ...current.filter((item) => item.jobId !== job.id),
      { jobId: job.id, stage: "Paid" },
    ])
    updateContractor((current) => ({
      ...current,
      unpaidInvoicesCount,
      unpaidBalancePence,
      recentJobs: current.recentJobs.map((item) =>
        item.id === job.id ? { ...item, status: "Completed" } : item,
      ),
    }))
    appendActivity(`marked invoice paid for ${job.reference}`, job.propertyAddress)
    toastManager.add({
      title: `Invoice settled for ${job.reference}`,
      description: `${contractor.companyName} ledger updated.`,
      type: "success",
    })
  }

  function handleRecordRenewedCompliance(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault()
    const trimmedExpiry = renewExpiry.trim()
    if (!trimmedExpiry) return
    const nextBody = renewBody.trim() || contractor.accreditationBody
    const nextRef = renewRef.trim() || contractor.accreditationRef

    updateContractor((current) => ({
      ...current,
      accreditationBody: nextBody,
      accreditationRef: nextRef,
      insuranceExpiry: trimmedExpiry,
      insuranceStatus: "valid",
    }))
    appendActivity(
      "recorded renewed PLI & accreditation certificate",
      `${nextBody} (${nextRef}), PLI valid until ${trimmedExpiry}`,
    )
    toastManager.add({
      title: "Compliance renewed",
      description: `PLI expiry updated to ${trimmedExpiry} and marked Valid.`,
      type: "success",
    })
    setRenewDialogOpen(false)
  }

  function handleAddNote(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault()
    const trimmed = noteDraft.trim()
    if (!trimmed) return
    appendActivity(`[${noteChannel}] ${trimmed}`)
    setNoteDraft("")
    toastManager.add({
      title: `${noteChannel} logged`,
      description: `Saved to ${contractor.companyName} activity timeline.`,
      type: "success",
    })
  }

  return (
    <>
      <RecordOverview
        actions={
          <>
            <Button onClick={() => setWoDialogOpen(true)} size="sm">
              <ClipboardPlusIcon />
              Raise Works Order
            </Button>
            <Button onClick={handleTogglePreferred} size="sm" variant="outline">
              <StarIcon className={cn(contractor.preferred && "fill-amber-400 text-amber-500")} />
              {contractor.preferred ? "Preferred" : "Mark Preferred"}
            </Button>
            {contractor.unpaidBalancePence > 0 && (
              <Button onClick={() => setSettleConfirmOpen(true)} size="sm" variant="outline">
                <PoundSterlingIcon />
                Settle Unpaid Invoices
              </Button>
            )}
            <Button onClick={handleToggleVisibility} size="sm" variant="outline">
              {contractor.visibility === "public" ? <LockIcon /> : <GlobeIcon />}
              {contractor.visibility === "public" ? "My Contacts" : "Make Public"}
            </Button>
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
          <div className="flex flex-wrap items-center gap-1.5">
            <StatusPill
              label={contractor.preferred ? "Preferred" : "Approved"}
              tone={contractor.preferred ? "warning" : "info"}
            />
            <StatusPill label={pliMeta.label} tone={pliMeta.tone} />
          </div>
        }
        back={{ label: "Contractors", onClick: onBack }}
        badges={
          <>
            <StatusPill label={contractor.trade} tone={contractor.accentTone} />
            <StatusPill label={pliMeta.label} tone={pliMeta.tone} />
            {contractor.preferred && <StatusPill label="Preferred" tone="warning" />}
            <StatusPill
              label={contractor.visibility === "public" ? "Agency-wide" : "My Contacts"}
              tone="neutral"
            />
            <Badge className="font-mono" size="sm" variant="outline">
              {contractor.reference}
            </Badge>
            <span className="text-muted-foreground text-xs">{contractor.branchName}</span>
          </>
        }
        onTabChange={(id) => {
          if (isContractorDetailTab(id)) {
            setTab(id)
          }
        }}
        properties={buildAsideProperties(contractor)}
        summary={`${contractor.trade} (${contractor.accreditationRef}), primary contact ${contractor.contactName}, covering ${contractor.coverageAreas.join(", ")}`}
        tabs={[
          { id: "overview", label: "Overview" },
          { id: "jobs", label: "Works Orders", count: contractor.recentJobs.length },
          { id: "compliance", label: "Compliance" },
          { id: "ledger", label: "Ledger", count: contractor.unpaidInvoicesCount },
          { id: "activity", label: "Activity", count: activityLog.length },
        ]}
        title={contractor.companyName}
      >
        {tab === "overview" && (
          <>
            <StatBand ariaLabel="Supplier account summary" items={overviewStats} />

            <section className="flex flex-col gap-3">
              <h2 className="font-medium">Supplier Profile & Coverage</h2>
              <div className="grid grid-cols-1 gap-4 rounded-xl border bg-card p-4 sm:grid-cols-2">
                <div className="flex flex-col gap-1">
                  <span className="text-muted-foreground text-xs">Primary Contact</span>
                  <span className="font-medium text-foreground text-sm">
                    {contractor.contactName}
                  </span>
                </div>
                <div className="flex flex-col gap-1">
                  <span className="text-muted-foreground text-xs">Telephone</span>
                  <span className="inline-flex items-center gap-1.5 text-foreground text-sm tabular-nums">
                    <PhoneIcon className="size-3.5 text-muted-foreground" />
                    {contractor.phone}
                  </span>
                </div>
                <div className="flex flex-col gap-1">
                  <span className="text-muted-foreground text-xs">Dispatch / Accounts Email</span>
                  <span className="inline-flex items-center gap-1.5 text-foreground text-sm">
                    <MailIcon className="size-3.5 text-muted-foreground" />
                    {contractor.email}
                  </span>
                </div>
                <div className="flex flex-col gap-1">
                  <span className="text-muted-foreground text-xs">Home Branch</span>
                  <span className="text-foreground text-sm">{contractor.branchName}</span>
                </div>
                <div className="flex flex-col gap-2 sm:col-span-2">
                  <span className="inline-flex items-center gap-1.5 text-muted-foreground text-xs">
                    <MapPinIcon className="size-3.5" />
                    Coverage Postcodes
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {contractor.coverageAreas.map((area) => (
                      <Badge key={area} size="sm" variant="secondary">
                        {area}
                      </Badge>
                    ))}
                  </div>
                </div>
              </div>
            </section>

            <section className="flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <h2 className="font-medium">Recent Works Orders</h2>
                <Button onClick={() => setTab("jobs")} size="xs" variant="outline">
                  Manage all jobs
                </Button>
              </div>
              {contractor.recentJobs.length === 0 ? (
                <div className="rounded-xl border bg-card p-4 text-muted-foreground text-xs">
                  No works orders logged for this contractor yet.
                </div>
              ) : (
                <div className="divide-y rounded-xl border bg-card">
                  {contractor.recentJobs
                    .slice(0, CONTRACTOR_DETAIL_CONFIG.recentJobsSnapshotLimit)
                    .map((job) => {
                      const stage = resolveJobStage(job)
                      const propertyId = resolvePropertyIdByAddress(job.propertyAddress)
                      return (
                        <div
                          className="flex flex-col gap-1.5 p-4 sm:flex-row sm:items-center sm:justify-between"
                          key={job.id}
                        >
                          <div className="flex min-w-0 flex-col gap-0.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-medium text-foreground text-sm">
                                {job.reference}
                              </span>
                              {propertyId ? (
                                <button
                                  className="inline-flex items-center gap-1 text-foreground text-xs underline-offset-4 hover:underline"
                                  onClick={() => onOpenProperty(propertyId)}
                                  type="button"
                                >
                                  {job.propertyAddress}
                                  <ArrowUpRightIcon className="size-3 text-muted-foreground" />
                                </button>
                              ) : (
                                <span className="text-muted-foreground text-xs">
                                  {job.propertyAddress}
                                </span>
                              )}
                            </div>
                            <p className="text-muted-foreground text-xs">{job.summary}</p>
                          </div>
                          <div className="flex shrink-0 items-center gap-2">
                            <StatusPill label={stage} tone={WORKS_ORDER_STAGE_TONE[stage]} />
                            <span className="text-muted-foreground text-xs tabular-nums">
                              {job.raisedAt}
                            </span>
                          </div>
                        </div>
                      )
                    })}
                </div>
              )}
            </section>
          </>
        )}

        {tab === "jobs" && (
          <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-col">
                <h2 className="font-heading font-semibold text-sm text-foreground">
                  Active & Completed Works Orders
                </h2>
                <p className="text-muted-foreground text-xs">
                  Advance supplier jobs from Quoted through Instructed, Scheduled, Completed,
                  Invoiced, and Paid.
                </p>
              </div>
              <Button onClick={() => setWoDialogOpen(true)} size="sm">
                <ClipboardPlusIcon />
                Raise Works Order
              </Button>
            </div>

            {contractor.recentJobs.length === 0 ? (
              <Empty className="rounded-xl border bg-card py-14">
                <EmptyMedia variant="icon">
                  <BriefcaseIcon />
                </EmptyMedia>
                <EmptyHeader>
                  <EmptyTitle>No works orders yet</EmptyTitle>
                  <EmptyDescription>
                    Issue a new works order to instruct {contractor.companyName}.
                  </EmptyDescription>
                </EmptyHeader>
                <Button onClick={() => setWoDialogOpen(true)} size="sm">
                  <ClipboardPlusIcon />
                  Raise Works Order
                </Button>
              </Empty>
            ) : (
              <div className="divide-y rounded-xl border bg-card">
                {contractor.recentJobs.map((job) => {
                  const stage = resolveJobStage(job)
                  const propertyId = resolvePropertyIdByAddress(job.propertyAddress)
                  return (
                    <div
                      className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
                      key={job.id}
                    >
                      <div className="flex min-w-0 flex-1 flex-col gap-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-medium text-foreground text-sm">
                            {job.reference}
                          </span>
                          <StatusPill label={stage} tone={WORKS_ORDER_STAGE_TONE[stage]} />
                          <span className="text-muted-foreground text-xs tabular-nums">
                            Raised {job.raisedAt}
                          </span>
                        </div>
                        {propertyId ? (
                          <button
                            className="inline-flex w-fit items-center gap-1 font-medium text-foreground text-xs underline-offset-4 hover:underline"
                            onClick={() => onOpenProperty(propertyId)}
                            type="button"
                          >
                            {job.propertyAddress}
                            <ArrowUpRightIcon className="size-3 text-muted-foreground" />
                          </button>
                        ) : (
                          <span className="text-foreground text-xs">{job.propertyAddress}</span>
                        )}
                        <p className="text-muted-foreground text-xs leading-relaxed">
                          {job.summary}
                        </p>
                      </div>

                      <div className="w-44 shrink-0">
                        <Select
                          onValueChange={(value) => {
                            if (isWorksOrderStage(value)) {
                              handleAdvanceJobStage(job, value)
                            }
                          }}
                          value={stage}
                        >
                          <SelectTrigger size="sm">
                            <SelectValue>{stage}</SelectValue>
                          </SelectTrigger>
                          <SelectPopup>
                            {WORKS_ORDER_STAGES.map((option) => (
                              <SelectItem key={option} value={option}>
                                {option}
                              </SelectItem>
                            ))}
                          </SelectPopup>
                        </Select>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        )}

        {tab === "compliance" && (
          <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-col">
                <h2 className="font-heading font-semibold text-sm text-foreground">
                  Accreditations & Public Liability Insurance Desk
                </h2>
                <p className="text-muted-foreground text-xs">
                  Verify statutory trade registrations (Gas Safe, NICEIC, SRA, RICS) and PLI policy
                  cover before dispatch.
                </p>
              </div>
              <Button onClick={() => setRenewDialogOpen(true)} size="sm">
                <ShieldCheckIcon />
                Record Renewed Insurance / Accreditation
              </Button>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="flex flex-col gap-3 rounded-xl border bg-card p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex flex-col">
                    <span className="text-muted-foreground text-xs">Trade Accreditation</span>
                    <span className="font-heading font-semibold text-base text-foreground">
                      {contractor.accreditationRef}
                    </span>
                  </div>
                  <Badge size="sm" variant="secondary">
                    {contractor.accreditationBody}
                  </Badge>
                </div>
                <p className="text-muted-foreground text-xs leading-relaxed">
                  Registered under {contractor.accreditationBody} for {contractor.trade} works
                  across {contractor.coverageAreas.join(", ")}.
                </p>
              </div>

              <div className="flex flex-col gap-3 rounded-xl border bg-card p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    {contractor.insuranceStatus === "valid" ? (
                      <ShieldCheckIcon className="size-5 shrink-0 text-success" />
                    ) : (
                      <ShieldAlertIcon className="size-5 shrink-0 text-destructive" />
                    )}
                    <div className="flex flex-col">
                      <span className="text-muted-foreground text-xs">
                        Public Liability Insurance (PLI)
                      </span>
                      <span className="font-heading font-semibold text-base text-foreground tabular-nums">
                        Expires {contractor.insuranceExpiry}
                      </span>
                    </div>
                  </div>
                  <StatusPill label={pliMeta.label} tone={pliMeta.tone} />
                </div>
                <div className="flex items-center justify-between border-t pt-3">
                  <span className="text-muted-foreground text-xs">
                    {contractor.insuranceStatus === "valid"
                      ? "Policy verified for managed portfolio works"
                      : "Policy requires renewal documentation"}
                  </span>
                  <Button onClick={() => setRenewDialogOpen(true)} size="xs" variant="outline">
                    Update certificate
                  </Button>
                </div>
              </div>
            </div>
          </div>
        )}

        {tab === "ledger" && (
          <div className="flex flex-col gap-5">
            <div className="flex flex-col gap-4 rounded-xl border bg-card p-5 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-col gap-1">
                <span className="text-muted-foreground text-xs">Unpaid Supplier Balance</span>
                <span className="font-heading font-semibold text-2xl text-foreground tabular-nums">
                  {formatPence(contractor.unpaidBalancePence)}
                </span>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-muted-foreground text-xs">
                  <span>
                    {contractor.unpaidInvoicesCount} open invoice
                    {contractor.unpaidInvoicesCount === 1 ? "" : "s"}
                  </span>
                  <span>{contractor.paymentTerms}</span>
                  <span>
                    {contractor.vatRegistered ? "VAT registered (20%)" : "Exempt / Non-VAT"}
                  </span>
                </div>
              </div>
              <Button
                disabled={contractor.unpaidBalancePence === 0}
                onClick={() => setSettleConfirmOpen(true)}
                size="sm"
              >
                <CheckCircle2Icon />
                Settle Unpaid Invoices
              </Button>
            </div>

            <section className="flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-col">
                  <h2 className="font-heading font-semibold text-sm text-foreground">
                    Contractor Invoice & Job Ledger
                  </h2>
                  <p className="text-muted-foreground text-xs">
                    Edit amounts or update status (Unpaid / Paid) inline to reconcile unpaid
                    supplier totals live.
                  </p>
                </div>
                <Badge size="sm" variant="secondary">
                  {ledgerRows.length} {ledgerRows.length === 1 ? "entry" : "entries"}
                </Badge>
              </div>
              <MiniSheet
                className="max-w-none"
                columns={LEDGER_SHEET_COLUMNS}
                key={`${contractor.id}-${ledgerSheetVersion}`}
                locale="en-GB"
                onRowsChange={handleLedgerRowsChange}
                rows={ledgerRows}
              />
            </section>

            {contractor.recentJobs.some(
              (job) => resolveJobStage(job) === "Invoiced" || resolveJobStage(job) === "Paid",
            ) && (
              <section className="flex flex-col gap-3">
                <h2 className="font-heading font-semibold text-sm text-foreground">
                  Quick Settlement Actions
                </h2>
                <div className="divide-y rounded-xl border bg-card">
                  {contractor.recentJobs
                    .filter(
                      (job) =>
                        resolveJobStage(job) === "Invoiced" || resolveJobStage(job) === "Paid",
                    )
                    .map((job) => {
                      const stage = resolveJobStage(job)
                      return (
                        <div
                          className="flex flex-col gap-2 p-4 sm:flex-row sm:items-center sm:justify-between"
                          key={job.id}
                        >
                          <div className="flex flex-col gap-0.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <Badge className="font-mono" size="sm" variant="outline">
                                {job.reference}
                              </Badge>
                              <span className="font-medium text-foreground text-sm">
                                {job.propertyAddress}
                              </span>
                              <StatusPill label={stage} tone={WORKS_ORDER_STAGE_TONE[stage]} />
                            </div>
                            <span className="text-muted-foreground text-xs">{job.summary}</span>
                          </div>
                          {stage === "Invoiced" && (
                            <Button
                              onClick={() => handleSettleSingleJobInvoice(job)}
                              size="xs"
                              variant="outline"
                            >
                              <PoundSterlingIcon />
                              Settle Invoice
                            </Button>
                          )}
                        </div>
                      )
                    })}
                </div>
              </section>
            )}
          </div>
        )}

        {tab === "activity" && (
          <div className="flex flex-col gap-6">
            <section className="flex flex-col gap-3 rounded-xl border bg-card p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-heading font-semibold text-sm text-foreground">
                  Log Supplier Communication
                </h2>
                <div className="flex flex-wrap items-center gap-1">
                  {SUPPLIER_NOTE_CHANNELS.map((channel) => (
                    <Button
                      key={channel}
                      onClick={() => {
                        if (isSupplierNoteChannel(channel)) {
                          setNoteChannel(channel)
                        }
                      }}
                      size="xs"
                      variant={noteChannel === channel ? "secondary" : "ghost"}
                    >
                      {channel}
                    </Button>
                  ))}
                </div>
              </div>
              <form className="flex flex-col gap-3" onSubmit={handleAddNote}>
                <Textarea
                  onChange={(event) => setNoteDraft(event.target.value)}
                  placeholder={`Log ${noteChannel.toLowerCase()} note, rate card agreement, or invoice query...`}
                  value={noteDraft}
                />
                <div className="flex justify-end">
                  <Button disabled={noteDraft.trim().length === 0} size="sm" type="submit">
                    <MessageSquarePlusIcon />
                    Log {noteChannel}
                  </Button>
                </div>
              </form>
            </section>

            <RecordActivity
              empty="No supplier activity recorded yet."
              entries={activityLog}
              title="Supplier Activity & Audit Log"
            />
          </div>
        )}
      </RecordOverview>

      <Dialog onOpenChange={setWoDialogOpen} open={woDialogOpen}>
        <DialogPopup>
          <DialogHeader>
            <DialogTitle>Raise works order</DialogTitle>
            <DialogDescription>
              Instruct {contractor.companyName} and add a tracked job to their works ledger.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleRaiseWorksOrder}>
            <DialogPanel className="flex flex-col gap-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field>
                  <FieldLabel>Property</FieldLabel>
                  <Select
                    onValueChange={(value) => {
                      if (value) setWoPropertyId(value)
                    }}
                    value={woPropertyId}
                  >
                    <SelectTrigger>
                      <SelectValue>
                        {INITIAL_PROPERTIES.find((item) => item.id === woPropertyId)
                          ?.displayAddress ?? "Select property"}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectPopup>
                      {INITIAL_PROPERTIES.map((prop) => (
                        <SelectItem key={prop.id} value={prop.id}>
                          <span className="flex items-center gap-2">
                            <span className="font-mono text-muted-foreground text-xs">
                              {prop.reference}
                            </span>
                            <span>{prop.displayAddress}</span>
                          </span>
                        </SelectItem>
                      ))}
                    </SelectPopup>
                  </Select>
                </Field>
                <Field>
                  <FieldLabel>Initial stage</FieldLabel>
                  <Select
                    onValueChange={(value) => {
                      if (isWorksOrderStage(value)) {
                        setWoInitialStage(value)
                      }
                    }}
                    value={woInitialStage}
                  >
                    <SelectTrigger>
                      <SelectValue>{woInitialStage}</SelectValue>
                    </SelectTrigger>
                    <SelectPopup>
                      <SelectItem value="Quoted">Quoted</SelectItem>
                      <SelectItem value="Instructed">Instructed</SelectItem>
                      <SelectItem value="Scheduled">Scheduled</SelectItem>
                    </SelectPopup>
                  </Select>
                </Field>
              </div>
              <Field>
                <FieldLabel>Instruction summary</FieldLabel>
                <Textarea
                  onChange={(event) => setWoSummary(event.target.value)}
                  placeholder="Describe the repair, safety inspection, or certificate required..."
                  required
                  value={woSummary}
                />
              </Field>
            </DialogPanel>
            <DialogFooter>
              <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
              <Button type="submit">Issue works order</Button>
            </DialogFooter>
          </form>
        </DialogPopup>
      </Dialog>

      <Dialog onOpenChange={setRenewDialogOpen} open={renewDialogOpen}>
        <DialogPopup>
          <DialogHeader>
            <DialogTitle>Record renewed insurance & accreditation</DialogTitle>
            <DialogDescription>
              Update Public Liability Insurance expiry and trade registration for{" "}
              {contractor.companyName}.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleRecordRenewedCompliance}>
            <DialogPanel className="flex flex-col gap-4">
              <div className="grid grid-cols-2 gap-3">
                <Field>
                  <FieldLabel>Accreditation body</FieldLabel>
                  <Input
                    onChange={(event) => setRenewBody(event.target.value)}
                    required
                    value={renewBody}
                  />
                </Field>
                <Field>
                  <FieldLabel>Registration / Licence ref</FieldLabel>
                  <Input
                    onChange={(event) => setRenewRef(event.target.value)}
                    required
                    value={renewRef}
                  />
                </Field>
              </div>
              <Field>
                <FieldLabel>Renewed PLI expiry date</FieldLabel>
                <Input
                  onChange={(event) => setRenewExpiry(event.target.value)}
                  placeholder="09 Dec 2027"
                  required
                  value={renewExpiry}
                />
              </Field>
            </DialogPanel>
            <DialogFooter>
              <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
              <Button type="submit">Save renewed compliance</Button>
            </DialogFooter>
          </form>
        </DialogPopup>
      </Dialog>

      <ConfirmDialog
        confirmLabel="Confirm settlement"
        description={`Record BACS payment of ${formatPence(contractor.unpaidBalancePence)} across ${contractor.unpaidInvoicesCount} unpaid invoice${contractor.unpaidInvoicesCount === 1 ? "" : "s"} for ${contractor.companyName}?`}
        onConfirm={handleConfirmSettleAll}
        onOpenChange={setSettleConfirmOpen}
        open={settleConfirmOpen}
        title="Settle unpaid contractor invoices?"
      />
    </>
  )
}

export function ContractorDetailScreen({
  contractorId,
  onBack,
  onOpenProperty,
}: ContractorDetailScreenProps): React.ReactElement {
  const { contractors } = useAgencyWorkflows()
  const contractor = contractors.find((item) => item.id === contractorId) ?? null

  if (!contractor) {
    return (
      <div className="p-6">
        <Empty className="rounded-2xl border bg-card py-20">
          <EmptyMedia variant="icon">
            <WrenchIcon />
          </EmptyMedia>
          <EmptyHeader>
            <EmptyTitle>Contractor not found</EmptyTitle>
            <EmptyDescription>
              This supplier record may have been removed or the link is out of date.
            </EmptyDescription>
          </EmptyHeader>
          <Button onClick={onBack} size="sm">
            Back to Contractors
          </Button>
        </Empty>
      </div>
    )
  }

  return (
    <ContractorDetailContent
      contractor={contractor}
      key={contractor.id}
      onBack={onBack}
      onOpenProperty={onOpenProperty}
    />
  )
}
