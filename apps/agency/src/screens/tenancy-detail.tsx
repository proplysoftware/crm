import {
  AlertTriangleIcon,
  CalendarClockIcon,
  CheckCircle2Icon,
  ExternalLinkIcon,
  KeyRoundIcon,
  MessageSquarePlusIcon,
  PlusIcon,
  PoundSterlingIcon,
  RefreshCwIcon,
  ShieldCheckIcon,
  Trash2Icon,
  UserPlusIcon,
  XCircleIcon,
} from "lucide-react"
import type React from "react"
import { useState } from "react"
import { Alert, AlertDescription, AlertTitle } from "@proply/ui/components/alert"
import { Badge } from "@proply/ui/components/badge"
import { Button } from "@proply/ui/components/button"
import { Checkbox } from "@proply/ui/components/checkbox"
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
import {
  RecordActivity,
  type RecordActivityEntry,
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
import { Textarea } from "@proply/ui/components/textarea"
import { toastManager } from "@proply/ui/components/toast"
import { formatPence } from "../data/properties"
import {
  calculateFiveWeekDepositCapPence,
  type MoveInChecklistKey,
  TENANCY_CONFIG,
  TENANCY_STATUS_META,
  type TenancyRecord,
} from "../data/tenancies"
import { useAgencyWorkflows } from "../state/agency-store"

type DetailTab = "overview" | "parties" | "ledger" | "renewal" | "activity"

type NoticeKind =
  | "Section 21 (2 months)"
  | "Section 8 (Arrears / Breach)"
  | "Tenant Notice (1 month)"

type PaymentMethod = "Faster Payments" | "Standing Order" | "Direct Debit" | "Bank Transfer"

type ActivityKind = "Note" | "Inspection" | "Arrears Chase" | "Landlord Update"

interface CheckoutChecklistItem {
  id: string
  label: string
  completed: boolean
}

const TENANCY_DETAIL_CONFIG = {
  todayLabel: "10 Dec 2026",
  defaultVacateDate: "10 Feb 2027",
  extensionMonths: 12,
  extensionDays: 365,
  percentFull: 100,
  noticeDaysRemaining: 60,
} as const

const NOTICE_KINDS: readonly NoticeKind[] = [
  "Section 21 (2 months)",
  "Section 8 (Arrears / Breach)",
  "Tenant Notice (1 month)",
] as const

const PAYMENT_METHODS: readonly PaymentMethod[] = [
  "Faster Payments",
  "Standing Order",
  "Direct Debit",
  "Bank Transfer",
] as const

const ACTIVITY_KINDS: readonly ActivityKind[] = [
  "Note",
  "Inspection",
  "Arrears Chase",
  "Landlord Update",
] as const

const DEFAULT_CHECKOUT_ITEMS: readonly { id: string; label: string }[] = [
  { id: "co-inv", label: "Independent check-out inventory inspection booked" },
  { id: "co-meters", label: "Final utility meter readings & council tax notification" },
  { id: "co-keys", label: "All sets of keys, fobs, and permits returned" },
  { id: "co-deductions", label: "Dilapidations & deposit deductions agreed in writing" },
  { id: "co-release", label: "Deposit scheme release instructed (within 10 days)" },
] as const

function isDetailTab(value: string): value is DetailTab {
  return (
    value === "overview" ||
    value === "parties" ||
    value === "ledger" ||
    value === "renewal" ||
    value === "activity"
  )
}

function isNoticeKind(value: string): value is NoticeKind {
  return NOTICE_KINDS.some((item) => item === value)
}

function isPaymentMethod(value: string): value is PaymentMethod {
  return PAYMENT_METHODS.some((item) => item === value)
}

function isActivityKind(value: string): value is ActivityKind {
  return ACTIVITY_KINDS.some((item) => item === value)
}

function showToast(
  title: string,
  description?: string,
  type: "success" | "error" | "info" | "warning" = "success",
): void {
  toastManager.add({ title, description, type })
}

function computeProgress(tenancy: TenancyRecord): number {
  const doneCount = tenancy.checklist.filter((item) => item.completed).length
  const total = Math.max(1, tenancy.checklist.length)
  if (tenancy.status === "open") {
    return Math.round((doneCount / total) * TENANCY_DETAIL_CONFIG.percentFull)
  }
  if (tenancy.status === "terminated") {
    return TENANCY_DETAIL_CONFIG.percentFull
  }
  return Math.round((doneCount / total) * TENANCY_DETAIL_CONFIG.percentFull)
}

function computeNextUp(tenancy: TenancyRecord): { title: string; body: string } {
  if (tenancy.tenantBalancePence !== 0) {
    return {
      title: "Arrears action required",
      body: `Reconcile ${formatPence(tenancy.tenantBalancePence)} outstanding balance via Record Rent Payment before termination.`,
    }
  }
  if (tenancy.status === "open") {
    const remaining = tenancy.checklist.filter((item) => !item.completed).length
    return {
      title: "Pre-move-in checklist",
      body:
        remaining > 0
          ? `${remaining} move-in item${remaining === 1 ? "" : "s"} remaining before key handover and activation.`
          : "All move-in checks complete. Activate tenancy to start the rent schedule.",
    }
  }
  if (tenancy.status === "renewing") {
    return {
      title: "Renewal in progress",
      body: `Confirm fixed-term extension or roll onto Assured Periodic before ${tenancy.endDate}.`,
    }
  }
  if (tenancy.status === "notice_served") {
    return {
      title: "Check-out workflow",
      body: `Complete check-out inventory and deposit reconciliation ahead of ${tenancy.endDate}.`,
    }
  }
  if (tenancy.status === "terminated") {
    return {
      title: "Closed",
      body: "Tenancy terminated with £0 balance and deposit release queued.",
    }
  }
  return {
    title: "Active management",
    body: `${tenancy.serviceLevel}, with next review ahead of ${tenancy.endDate}.`,
  }
}

function TenancyDetailContent({
  tenancy,
  onBack,
  onOpenProperty,
}: {
  tenancy: TenancyRecord
  onBack: () => void
  onOpenProperty: (propertyId: string) => void
}): React.ReactElement {
  const { setTenancies } = useAgencyWorkflows()

  const [tab, setTab] = useState<DetailTab>("overview")
  const [terminateConfirmOpen, setTerminateConfirmOpen] = useState(false)
  const [highlightPaymentCta, setHighlightPaymentCta] = useState(false)

  const [addTenantOpen, setAddTenantOpen] = useState(false)
  const [newCoTenantName, setNewCoTenantName] = useState("")

  const [paymentDialogOpen, setPaymentDialogOpen] = useState(false)
  const [paymentAmountPounds, setPaymentAmountPounds] = useState(() =>
    String(
      Math.round(
        (tenancy.tenantBalancePence > 0 ? tenancy.tenantBalancePence : tenancy.rentPence) /
          TENANCY_CONFIG.pencePerPound,
      ),
    ),
  )
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("Faster Payments")
  const [paymentReference, setPaymentReference] = useState("")

  const [noticeDialogOpen, setNoticeDialogOpen] = useState(false)
  const [noticeKind, setNoticeKind] = useState<NoticeKind>("Section 21 (2 months)")
  const [noticeServedDate, setNoticeServedDate] = useState<string>(TENANCY_DETAIL_CONFIG.todayLabel)
  const [vacateDate, setVacateDate] = useState<string>(TENANCY_DETAIL_CONFIG.defaultVacateDate)

  const [checkoutItems, setCheckoutItems] = useState<CheckoutChecklistItem[]>(() =>
    DEFAULT_CHECKOUT_ITEMS.map((item) => ({
      ...item,
      completed: tenancy.status === "terminated",
    })),
  )

  const [activityKind, setActivityKind] = useState<ActivityKind>("Note")
  const [activityText, setActivityText] = useState("")

  const statusMeta = TENANCY_STATUS_META[tenancy.status]
  const progress = computeProgress(tenancy)
  const checklistDone = tenancy.checklist.filter((item) => item.completed).length
  const depositCapPence = calculateFiveWeekDepositCapPence(tenancy.rentPence)
  const withinDepositCap = tenancy.depositPence <= depositCapPence
  const managementFeePence = Math.round(
    (tenancy.rentPence * tenancy.managementFeePercent) / TENANCY_DETAIL_CONFIG.percentFull,
  )
  const netLandlordRentPence = tenancy.rentPence - managementFeePence
  const checkoutDone = checkoutItems.filter((item) => item.completed).length
  const nextUp = computeNextUp(tenancy)

  function updateTenancy(updater: (current: TenancyRecord) => TenancyRecord): void {
    setTenancies((previous) =>
      previous.map((item) => (item.id === tenancy.id ? updater(item) : item)),
    )
  }

  function handleActivate(): void {
    updateTenancy((current) => ({
      ...current,
      status: "active",
      checklist: current.checklist.map((item) => ({ ...item, completed: true })),
      timeline: [
        {
          id: `tt-act-${Date.now()}`,
          text: "Tenancy activated & keys handed over",
          detail: `${current.propertyAddress}, rent schedule commenced`,
          when: "Just now",
        },
        ...current.timeline,
      ],
    }))
    showToast("Tenancy activated", `${tenancy.reference} is now Active`)
  }

  function handleStartRenewal(): void {
    updateTenancy((current) => ({
      ...current,
      status: "renewing",
      timeline: [
        {
          id: `tt-ren-${Date.now()}`,
          text: "Renewal negotiation started",
          detail: `Renewal terms issued ahead of ${current.endDate}`,
          when: "Just now",
        },
        ...current.timeline,
      ],
    }))
    setTab("renewal")
    showToast("Renewal started", `${tenancy.reference} moved to Renewing`)
  }

  function handleRequestTerminate(): void {
    if (tenancy.tenantBalancePence !== 0) {
      setHighlightPaymentCta(true)
      setTab("ledger")
      showToast(
        "Termination blocked — open tenant balance",
        `${tenancy.reference} has ${formatPence(tenancy.tenantBalancePence)} outstanding. Use Record Rent Payment to clear the balance to £0 first.`,
        "error",
      )
      return
    }
    setTerminateConfirmOpen(true)
  }

  function handleConfirmTerminate(): void {
    if (tenancy.tenantBalancePence !== 0) {
      showToast(
        "Termination blocked — open tenant balance",
        `Clear ${formatPence(tenancy.tenantBalancePence)} before terminating.`,
        "error",
      )
      return
    }
    updateTenancy((current) => ({
      ...current,
      status: "terminated",
      daysToExpiry: null,
      timeline: [
        {
          id: `tt-term-${Date.now()}`,
          text: "Tenancy terminated & closed",
          detail: "Ledger balance confirmed at £0; deposit return instructed",
          when: "Just now",
        },
        ...current.timeline,
      ],
    }))
    setCheckoutItems((previous) => previous.map((item) => ({ ...item, completed: true })))
    showToast("Tenancy terminated", `${tenancy.reference} closed cleanly`)
  }

  function handleToggleMoveInItem(key: MoveInChecklistKey): void {
    const target = tenancy.checklist.find((item) => item.key === key)
    if (!target) return
    const nextCompleted = !target.completed
    updateTenancy((current) => ({
      ...current,
      checklist: current.checklist.map((item) =>
        item.key === key ? { ...item, completed: nextCompleted } : item,
      ),
      timeline: [
        {
          id: `tt-chk-${Date.now()}`,
          text: `${target.label} marked ${nextCompleted ? "complete" : "incomplete"}`,
          detail: `${current.reference} move-in checklist`,
          when: "Just now",
        },
        ...current.timeline,
      ],
    }))
  }

  function handleAddCoTenant(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault()
    const trimmed = newCoTenantName.trim()
    if (!trimmed) return
    updateTenancy((current) => ({
      ...current,
      coTenants: [...current.coTenants, trimmed],
      timeline: [
        {
          id: `tt-co-add-${Date.now()}`,
          text: `Co-tenant added: ${trimmed}`,
          detail: "Added to tenancy agreement schedule",
          when: "Just now",
        },
        ...current.timeline,
      ],
    }))
    setNewCoTenantName("")
    setAddTenantOpen(false)
    showToast("Co-tenant added", `${trimmed} added to ${tenancy.reference}`)
  }

  function handleRemoveCoTenant(name: string): void {
    updateTenancy((current) => ({
      ...current,
      coTenants: current.coTenants.filter((item) => item !== name),
      timeline: [
        {
          id: `tt-co-rem-${Date.now()}`,
          text: `Co-tenant removed: ${name}`,
          detail: "Removed from tenancy schedule via deed of variation",
          when: "Just now",
        },
        ...current.timeline,
      ],
    }))
    showToast("Co-tenant removed", name, "info")
  }

  function handleBlockedLeadTenantRemoval(): void {
    showToast(
      "Lead tenant cannot be removed",
      `${tenancy.leadTenant} is the primary AST signatory and deposit lead tenant. Reassign or execute a deed of assignment first.`,
      "error",
    )
  }

  function handleMarkPrescribedInfoServed(): void {
    updateTenancy((current) => ({
      ...current,
      prescribedInfoServedDate: TENANCY_DETAIL_CONFIG.todayLabel,
      checklist: current.checklist.map((item) =>
        item.key === "deposit_protected" ? { ...item, completed: true } : item,
      ),
      timeline: [
        {
          id: `tt-pi-${Date.now()}`,
          text: "Deposit Prescribed Information served to tenant",
          detail: `${current.depositScheme} (${current.depositSchemeRef})`,
          when: "Just now",
        },
        ...current.timeline,
      ],
    }))
    showToast("Prescribed Information served", `${tenancy.depositScheme} certificate & PI logged`)
  }

  function openPaymentDialog(): void {
    const suggestedPounds =
      tenancy.tenantBalancePence > 0
        ? Math.round(tenancy.tenantBalancePence / TENANCY_CONFIG.pencePerPound)
        : Math.round(tenancy.rentPence / TENANCY_CONFIG.pencePerPound)
    setPaymentAmountPounds(String(suggestedPounds))
    setPaymentReference("")
    setPaymentDialogOpen(true)
  }

  function handleRecordPayment(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault()
    const parsedPounds = Number(paymentAmountPounds.replaceAll(/[^0-9.]/g, ""))
    if (!parsedPounds || parsedPounds <= 0) return
    const paidPence = Math.round(parsedPounds * TENANCY_CONFIG.pencePerPound)
    const nextBalance = Math.max(0, tenancy.tenantBalancePence - paidPence)
    const refText = paymentReference.trim() || `${paymentMethod} receipt`

    updateTenancy((current) => ({
      ...current,
      tenantBalancePence: Math.max(0, current.tenantBalancePence - paidPence),
      timeline: [
        {
          id: `tt-pay-${Date.now()}`,
          text: `Rent payment recorded: ${formatPence(paidPence)}`,
          detail: `${refText}, remaining balance ${formatPence(nextBalance)}`,
          when: "Just now",
        },
        ...current.timeline,
      ],
    }))
    setHighlightPaymentCta(false)
    setPaymentDialogOpen(false)
    showToast(
      nextBalance === 0 ? "Payment recorded — ledger clear" : "Rent payment recorded",
      nextBalance === 0
        ? `${formatPence(paidPence)} received. Balance is £0 and tenancy termination is unblocked.`
        : `${formatPence(paidPence)} received. Remaining balance: ${formatPence(nextBalance)}.`,
    )
  }

  function handleExtendFixedTerm(): void {
    updateTenancy((current) => ({
      ...current,
      status: "active",
      tenure: current.tenure === "Assured Periodic" ? "AST" : current.tenure,
      fixedTermMonths: current.fixedTermMonths + TENANCY_DETAIL_CONFIG.extensionMonths,
      endDate: "31 Dec 2028",
      daysToExpiry: (current.daysToExpiry ?? 0) + TENANCY_DETAIL_CONFIG.extensionDays,
      timeline: [
        {
          id: `tt-ext-${Date.now()}`,
          text: `Fixed term extended by +${TENANCY_DETAIL_CONFIG.extensionMonths} months`,
          detail: "Renewal addendum issued (new end date 31 Dec 2028)",
          when: "Just now",
        },
        ...current.timeline,
      ],
    }))
    showToast("Fixed term extended", `${tenancy.reference} extended by 12 months`)
  }

  function handleRollPeriodic(): void {
    updateTenancy((current) => ({
      ...current,
      status: "active",
      tenure: "Assured Periodic",
      breakClauseDate: null,
      timeline: [
        {
          id: `tt-per-${Date.now()}`,
          text: "Tenancy rolled onto Statutory Assured Periodic",
          detail: "Monthly rolling terms active after fixed-term expiry",
          when: "Just now",
        },
        ...current.timeline,
      ],
    }))
    showToast("Rolled to periodic", `${tenancy.reference} is now an Assured Periodic tenancy`)
  }

  function handleServeNoticeSubmit(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault()
    const targetVacate = vacateDate.trim() || TENANCY_DETAIL_CONFIG.defaultVacateDate
    const servedOn = noticeServedDate.trim() || TENANCY_DETAIL_CONFIG.todayLabel
    updateTenancy((current) => ({
      ...current,
      status: "notice_served",
      endDate: targetVacate,
      daysToExpiry: TENANCY_DETAIL_CONFIG.noticeDaysRemaining,
      timeline: [
        {
          id: `tt-not-${Date.now()}`,
          text: `${noticeKind} served`,
          detail: `Served ${servedOn}, target vacate date ${targetVacate}`,
          when: "Just now",
        },
        ...current.timeline,
      ],
    }))
    setNoticeDialogOpen(false)
    showToast("Notice served", `${noticeKind} logged with vacate date ${targetVacate}`, "warning")
  }

  function handleAddActivity(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault()
    const body = activityText.trim()
    if (!body) return
    updateTenancy((current) => ({
      ...current,
      timeline: [
        {
          id: `tt-log-${Date.now()}`,
          text: `${activityKind}: ${body}`,
          detail: `Logged by ${current.assignedUser.name}`,
          when: "Just now",
        },
        ...current.timeline,
      ],
    }))
    setActivityText("")
    showToast("Activity logged", `${activityKind} added to ${tenancy.reference}`)
  }

  const asideProperties: RecordProperty[] = [
    {
      label: "Status",
      value: <StatusPill label={statusMeta.label} tone={statusMeta.tone} />,
    },
    {
      label: "Property",
      value: (
        <button
          className="inline-flex min-w-0 items-center gap-1 truncate text-left font-medium text-foreground hover:underline"
          onClick={() => onOpenProperty(tenancy.propertyId)}
          type="button"
        >
          <span className="truncate">{tenancy.propertyAddress}</span>
          <ExternalLinkIcon className="size-3 shrink-0 text-muted-foreground" />
        </button>
      ),
    },
    {
      label: "Landlord",
      value: <span className="truncate">{tenancy.landlordName}</span>,
    },
    {
      label: "Lead Tenant",
      value: <span className="truncate">{tenancy.leadTenant}</span>,
    },
    {
      label: "Rent",
      value: <span className="tabular-nums">{formatPence(tenancy.rentPence)} pcm</span>,
    },
    {
      label: "Deposit",
      value: (
        <div className="flex items-center gap-x-2 tabular-nums">
          <span>{formatPence(tenancy.depositPence)}</span>
          <span className="text-muted-foreground text-xs">{tenancy.depositScheme}</span>
        </div>
      ),
    },
    {
      label: "Service",
      value: <span>{tenancy.serviceLevel}</span>,
    },
    {
      label: "Term",
      value: (
        <div className="flex items-center gap-x-2 tabular-nums">
          <span>{tenancy.fixedTermMonths}m</span>
          <span className="text-muted-foreground text-xs">ends {tenancy.endDate}</span>
        </div>
      ),
    },
    {
      label: "Balance",
      value:
        tenancy.tenantBalancePence === 0 ? (
          <StatusDot label="Clear (£0)" tone="success" />
        ) : (
          <StatusPill
            label={`${formatPence(tenancy.tenantBalancePence)} arrears`}
            tone="destructive"
          />
        ),
    },
    {
      label: "Manager",
      value: (
        <>
          <RecordPerson initials={tenancy.assignedUser.initials} tone={statusMeta.tone} />
          <span className="truncate">{tenancy.assignedUser.name}</span>
        </>
      ),
    },
  ]

  const activityEntries: RecordActivityEntry[] = tenancy.timeline.map((entry) => ({
    id: entry.id,
    who: tenancy.assignedUser.name,
    initials: tenancy.assignedUser.initials,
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
            {tenancy.status === "open" && (
              <Button onClick={handleActivate} size="sm">
                <CheckCircle2Icon />
                Activate Tenancy
              </Button>
            )}
            {tenancy.status === "active" && (
              <Button onClick={handleStartRenewal} size="sm">
                <RefreshCwIcon />
                Start Renewal
              </Button>
            )}
            {(tenancy.status === "active" || tenancy.status === "renewing") && (
              <Button onClick={() => setNoticeDialogOpen(true)} size="sm" variant="outline">
                <CalendarClockIcon />
                Serve Notice
              </Button>
            )}
            {tenancy.status !== "terminated" && (
              <Button onClick={handleRequestTerminate} size="sm" variant="destructive-outline">
                <XCircleIcon />
                Terminate Tenancy
              </Button>
            )}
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
            <span className="tabular-nums">{progress}% checklist complete</span>
          </div>
        }
        back={{ label: "Tenancies", onClick: onBack }}
        badges={
          <>
            <StatusPill label={statusMeta.label} tone={statusMeta.tone} />
            <Badge size="sm" variant="secondary">
              {tenancy.tenure}
            </Badge>
            <Badge size="sm" variant="outline">
              {tenancy.serviceLevel}
            </Badge>
            {tenancy.tenantBalancePence !== 0 && (
              <StatusPill
                label={`${formatPence(tenancy.tenantBalancePence)} arrears`}
                tone="destructive"
              />
            )}
            <Badge className="font-mono" size="sm" variant="outline">
              {tenancy.reference}
            </Badge>
            <span className="text-muted-foreground text-xs">{tenancy.postcode}</span>
          </>
        }
        onTabChange={(id) => {
          if (isDetailTab(id)) {
            setTab(id)
          }
        }}
        properties={asideProperties}
        summary={`Lead tenant: ${tenancy.leadTenant}${tenancy.coTenants.length > 0 ? ` (+${tenancy.coTenants.length} co-tenant${tenancy.coTenants.length === 1 ? "" : "s"})` : ""}, landlord: ${tenancy.landlordName}, ${tenancy.branchName}.`}
        tabs={[
          { id: "overview", label: "Overview" },
          { id: "parties", label: "Parties & Deposit", count: 1 + tenancy.coTenants.length },
          { id: "ledger", label: "Rent & Ledger" },
          { id: "renewal", label: "Renewal & Notice" },
          { id: "activity", label: "Activity", count: tenancy.timeline.length },
        ]}
        title={tenancy.propertyAddress}
      >
        {tenancy.tenantBalancePence !== 0 && (
          <Alert variant="error">
            <AlertTriangleIcon />
            <AlertTitle>
              Tenant ledger arrears: {formatPence(tenancy.tenantBalancePence)}
            </AlertTitle>
            <AlertDescription>
              <span>
                Tenancy termination is blocked until the tenant ledger balance is reconciled to £0.
              </span>
              <div>
                <Button
                  onClick={openPaymentDialog}
                  size="xs"
                  variant={highlightPaymentCta ? "destructive" : "outline"}
                >
                  <PoundSterlingIcon />
                  Record Rent Payment
                </Button>
              </div>
            </AlertDescription>
          </Alert>
        )}

        {tab === "overview" && (
          <>
            <RecordProgress
              meta={`${checklistDone} of ${tenancy.checklist.length} move-in items`}
              stats={[
                { label: "Rent", value: `${formatPence(tenancy.rentPence)} pcm` },
                {
                  label: "Management fee",
                  value:
                    tenancy.managementFeePercent > 0
                      ? `${tenancy.managementFeePercent}% (${formatPence(managementFeePence)})`
                      : "Let Only",
                },
                {
                  label: "Deposit",
                  value: `${formatPence(tenancy.depositPence)} (${tenancy.depositScheme})`,
                },
                {
                  label: "Expiry",
                  value:
                    tenancy.daysToExpiry !== null
                      ? `${tenancy.endDate} (${tenancy.daysToExpiry}d)`
                      : tenancy.endDate,
                },
              ]}
              title="Move-in & lifecycle readiness"
              tone={statusMeta.tone}
              value={progress}
            />

            <section className="flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-heading font-semibold text-sm text-foreground">
                  Move-In Checklist
                </h2>
                <Badge size="sm" variant="secondary">
                  {checklistDone}/{tenancy.checklist.length} complete
                </Badge>
              </div>
              <div className="flex flex-col divide-y rounded-xl border bg-card">
                {tenancy.checklist.map((item) => (
                  <label
                    className="flex cursor-pointer items-center justify-between gap-3 px-4 py-3 text-sm"
                    key={item.key}
                  >
                    <div className="flex items-center gap-3">
                      <Checkbox
                        checked={item.completed}
                        onCheckedChange={() => handleToggleMoveInItem(item.key)}
                      />
                      <span
                        className={
                          item.completed ? "text-muted-foreground line-through" : "text-foreground"
                        }
                      >
                        {item.label}
                      </span>
                    </div>
                    <StatusDot
                      label={item.completed ? "Done" : "Pending"}
                      tone={item.completed ? "success" : "neutral"}
                    />
                  </label>
                ))}
              </div>
            </section>

            <section className="flex flex-col gap-3 rounded-xl border bg-card p-4">
              <h2 className="font-heading font-semibold text-sm text-foreground">
                Key Dates & Management Terms
              </h2>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                <div className="flex flex-col gap-0.5 rounded-lg border bg-background p-3">
                  <span className="text-muted-foreground text-xs">Commencement Date</span>
                  <span className="font-medium text-sm tabular-nums">{tenancy.startDate}</span>
                </div>
                <div className="flex flex-col gap-0.5 rounded-lg border bg-background p-3">
                  <span className="text-muted-foreground text-xs">Term End Date</span>
                  <span className="font-medium text-sm tabular-nums">{tenancy.endDate}</span>
                </div>
                <div className="flex flex-col gap-0.5 rounded-lg border bg-background p-3">
                  <span className="text-muted-foreground text-xs">Break Clause</span>
                  <span className="font-medium text-sm tabular-nums">
                    {tenancy.breakClauseDate ?? "None"}
                  </span>
                </div>
                <div className="flex flex-col gap-0.5 rounded-lg border bg-background p-3">
                  <span className="text-muted-foreground text-xs">Fixed Term</span>
                  <span className="font-medium text-sm tabular-nums">
                    {tenancy.fixedTermMonths} months ({tenancy.tenure})
                  </span>
                </div>
                <div className="flex flex-col gap-0.5 rounded-lg border bg-background p-3">
                  <span className="text-muted-foreground text-xs">Service Level</span>
                  <span className="font-medium text-sm">{tenancy.serviceLevel}</span>
                </div>
                <div className="flex flex-col gap-0.5 rounded-lg border bg-background p-3">
                  <span className="text-muted-foreground text-xs">Property Ref</span>
                  <button
                    className="inline-flex items-center gap-1 text-left font-medium text-sm hover:underline"
                    onClick={() => onOpenProperty(tenancy.propertyId)}
                    type="button"
                  >
                    {tenancy.propertyReference}
                    <ExternalLinkIcon className="size-3 text-muted-foreground" />
                  </button>
                </div>
              </div>
            </section>
          </>
        )}

        {tab === "parties" && (
          <div className="flex flex-col gap-5">
            <section className="flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-col">
                  <h2 className="font-heading font-semibold text-sm text-foreground">
                    Tenants & Permitted Occupiers
                  </h2>
                  <p className="text-muted-foreground text-xs">
                    Joint & several signatories. The Lead Tenant cannot be removed directly.
                  </p>
                </div>
                <Button onClick={() => setAddTenantOpen(true)} size="sm">
                  <UserPlusIcon />
                  Add Co-tenant
                </Button>
              </div>

              <div className="flex flex-col divide-y rounded-xl border bg-card">
                <div className="flex items-center justify-between gap-3 p-4">
                  <div className="flex items-center gap-2.5">
                    <span className="font-medium text-foreground text-sm">
                      {tenancy.leadTenant}
                    </span>
                    <StatusPill label="Lead Tenant" tone="info" />
                    <Badge size="sm" variant="secondary">
                      Deposit Lead
                    </Badge>
                  </div>
                  <Button onClick={handleBlockedLeadTenantRemoval} size="xs" variant="ghost">
                    <Trash2Icon />
                    Protected
                  </Button>
                </div>

                {tenancy.coTenants.map((coTenant) => (
                  <div className="flex items-center justify-between gap-3 p-4" key={coTenant}>
                    <div className="flex items-center gap-2.5">
                      <span className="font-medium text-foreground text-sm">{coTenant}</span>
                      <Badge size="sm" variant="outline">
                        Co-tenant
                      </Badge>
                    </div>
                    <Button
                      onClick={() => handleRemoveCoTenant(coTenant)}
                      size="xs"
                      variant="ghost"
                    >
                      <Trash2Icon />
                      Remove
                    </Button>
                  </div>
                ))}

                {tenancy.coTenants.length === 0 && (
                  <div className="px-4 py-3 text-muted-foreground text-xs">
                    No additional co-tenants listed on this tenancy agreement.
                  </div>
                )}
              </div>
            </section>

            <section className="flex flex-col gap-2 rounded-xl border bg-card p-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-heading font-semibold text-sm text-foreground">Guarantor</h2>
                <StatusDot
                  label={tenancy.guarantor ? "Deed on file" : "Not required"}
                  tone={tenancy.guarantor ? "success" : "neutral"}
                />
              </div>
              <p className="text-muted-foreground text-xs">
                {tenancy.guarantor
                  ? `${tenancy.guarantor} — liable for rent and tenancy obligations.`
                  : "Tenancy met UK 30x affordability benchmark without a guarantor."}
              </p>
            </section>

            <section className="flex flex-col gap-3 rounded-xl border bg-card p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-col">
                  <h2 className="font-heading font-semibold text-sm text-foreground">
                    Deposit Protection & Prescribed Information
                  </h2>
                  <p className="text-muted-foreground text-xs">
                    Tenant Fees Act 2019 statutory 5-week cap and 30-day Prescribed Information
                    service requirement.
                  </p>
                </div>
                {!tenancy.prescribedInfoServedDate && (
                  <Button onClick={handleMarkPrescribedInfoServed} size="sm">
                    <ShieldCheckIcon />
                    Mark Prescribed Info Served
                  </Button>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="flex flex-col gap-0.5 rounded-lg border bg-background p-3">
                  <span className="text-muted-foreground text-xs">Deposit Held</span>
                  <span className="font-semibold text-sm tabular-nums">
                    {formatPence(tenancy.depositPence)}
                  </span>
                </div>
                <div className="flex flex-col gap-0.5 rounded-lg border bg-background p-3">
                  <span className="text-muted-foreground text-xs">5-Week Statutory Cap</span>
                  <span className="font-semibold text-sm tabular-nums">
                    {formatPence(depositCapPence)}
                  </span>
                </div>
                <div className="flex flex-col gap-0.5 rounded-lg border bg-background p-3">
                  <span className="text-muted-foreground text-xs">Approved Scheme</span>
                  <div className="flex flex-col">
                    <span className="font-semibold text-sm">{tenancy.depositScheme}</span>
                    <span className="font-mono text-muted-foreground text-xs tabular-nums">
                      {tenancy.depositSchemeRef}
                    </span>
                  </div>
                </div>
                <div className="flex flex-col gap-0.5 rounded-lg border bg-background p-3">
                  <span className="text-muted-foreground text-xs">Prescribed Info</span>
                  <div className="pt-0.5">
                    {tenancy.prescribedInfoServedDate ? (
                      <StatusDot
                        label={`Served ${tenancy.prescribedInfoServedDate}`}
                        tone="success"
                      />
                    ) : (
                      <StatusPill label="Pending service" tone="warning" />
                    )}
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between border-t pt-3 text-xs">
                <StatusPill
                  label={withinDepositCap ? "Compliant with 5-week cap" : "Exceeds 5-week cap"}
                  tone={withinDepositCap ? "success" : "destructive"}
                />
                <span className="text-muted-foreground">
                  Protected under {tenancy.depositScheme} custodial/insured rules
                </span>
              </div>
            </section>
          </div>
        )}

        {tab === "ledger" && (
          <div className="flex flex-col gap-5">
            <section className="flex flex-col gap-4 rounded-xl border bg-card p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-col">
                  <h2 className="font-heading font-semibold text-sm text-foreground">
                    Rent Schedule & Client Account Summary
                  </h2>
                  <p className="text-muted-foreground text-xs">
                    Monthly rent collection, management commission, and tenant arrears balance.
                  </p>
                </div>
                <Button
                  onClick={openPaymentDialog}
                  size="sm"
                  variant={highlightPaymentCta ? "destructive" : "default"}
                >
                  <PoundSterlingIcon />
                  Record Rent Payment
                </Button>
              </div>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="flex flex-col gap-0.5 rounded-lg border bg-background p-3">
                  <span className="text-muted-foreground text-xs">Monthly Rent</span>
                  <span className="font-semibold text-sm tabular-nums">
                    {formatPence(tenancy.rentPence)} pcm
                  </span>
                </div>
                <div className="flex flex-col gap-0.5 rounded-lg border bg-background p-3">
                  <span className="text-muted-foreground text-xs">
                    Agency Fee ({tenancy.managementFeePercent}%)
                  </span>
                  <span className="font-semibold text-sm tabular-nums">
                    {formatPence(managementFeePence)}
                  </span>
                </div>
                <div className="flex flex-col gap-0.5 rounded-lg border bg-background p-3">
                  <span className="text-muted-foreground text-xs">Net to Landlord</span>
                  <span className="font-semibold text-sm tabular-nums">
                    {formatPence(netLandlordRentPence)}
                  </span>
                </div>
                <div className="flex flex-col gap-0.5 rounded-lg border bg-background p-3">
                  <span className="text-muted-foreground text-xs">Tenant Ledger Balance</span>
                  <div className="pt-0.5">
                    {tenancy.tenantBalancePence === 0 ? (
                      <StatusDot label="Clear (£0)" tone="success" />
                    ) : (
                      <StatusPill
                        label={`${formatPence(tenancy.tenantBalancePence)} arrears`}
                        tone="destructive"
                      />
                    )}
                  </div>
                </div>
              </div>
            </section>

            <RecordActivity
              empty="No rent ledger events recorded yet."
              entries={activityEntries}
              title="Ledger & Payment History"
            />
          </div>
        )}

        {tab === "renewal" && (
          <div className="flex flex-col gap-5">
            <section className="flex flex-col gap-4 rounded-xl border bg-card p-4">
              <div className="flex flex-col">
                <h2 className="font-heading font-semibold text-sm text-foreground">
                  Renewal & Notice Management Desk
                </h2>
                <p className="text-muted-foreground text-xs">
                  Extend the fixed term, roll onto a statutory periodic tenancy, or serve formal
                  notice.
                </p>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="flex flex-col justify-between gap-3 rounded-lg border bg-background p-3.5">
                  <div className="flex flex-col gap-1">
                    <span className="font-medium text-foreground text-sm">
                      Extend Fixed Term (+12m)
                    </span>
                    <span className="text-muted-foreground text-xs">
                      Issue a 12-month renewal addendum and update term expiry dates.
                    </span>
                  </div>
                  <Button
                    disabled={tenancy.status === "terminated"}
                    onClick={handleExtendFixedTerm}
                    size="xs"
                    variant="outline"
                  >
                    <RefreshCwIcon />
                    Extend +12 Months
                  </Button>
                </div>

                <div className="flex flex-col justify-between gap-3 rounded-lg border bg-background p-3.5">
                  <div className="flex flex-col gap-1">
                    <span className="font-medium text-foreground text-sm">
                      Roll onto Periodic Tenancy
                    </span>
                    <span className="text-muted-foreground text-xs">
                      Convert agreement to monthly Assured Periodic terms after fixed term.
                    </span>
                  </div>
                  <Button
                    disabled={tenancy.status === "terminated"}
                    onClick={handleRollPeriodic}
                    size="xs"
                    variant="outline"
                  >
                    <CheckCircle2Icon />
                    Roll to Periodic
                  </Button>
                </div>

                <div className="flex flex-col justify-between gap-3 rounded-lg border bg-background p-3.5">
                  <div className="flex flex-col gap-1">
                    <span className="font-medium text-foreground text-sm">
                      Serve Section 21 / 8 / Tenant Notice
                    </span>
                    <span className="text-muted-foreground text-xs">
                      Log formal statutory notice date, vacate date, and open check-out tracking.
                    </span>
                  </div>
                  <Button
                    disabled={tenancy.status === "terminated"}
                    onClick={() => setNoticeDialogOpen(true)}
                    size="xs"
                    variant="outline"
                  >
                    <CalendarClockIcon />
                    Serve Notice
                  </Button>
                </div>
              </div>
            </section>

            <section className="flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-heading font-semibold text-sm text-foreground">
                  Check-Out & Deposit Return Checklist
                </h2>
                <Badge size="sm" variant="secondary">
                  {checkoutDone}/{checkoutItems.length} complete
                </Badge>
              </div>
              <div className="flex flex-col divide-y rounded-xl border bg-card">
                {checkoutItems.map((item) => (
                  <label
                    className="flex cursor-pointer items-center justify-between gap-3 px-4 py-3 text-sm"
                    key={item.id}
                  >
                    <div className="flex items-center gap-3">
                      <Checkbox
                        checked={item.completed}
                        onCheckedChange={() =>
                          setCheckoutItems((previous) =>
                            previous.map((row) =>
                              row.id === item.id ? { ...row, completed: !row.completed } : row,
                            ),
                          )
                        }
                      />
                      <span
                        className={
                          item.completed ? "text-muted-foreground line-through" : "text-foreground"
                        }
                      >
                        {item.label}
                      </span>
                    </div>
                    <StatusDot
                      label={item.completed ? "Done" : "Pending"}
                      tone={item.completed ? "success" : "neutral"}
                    />
                  </label>
                ))}
              </div>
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
                <span className="font-medium text-foreground text-sm">
                  Log Note, Inspection, or Arrears Chase
                </span>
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
                placeholder="Log mid-term inspection findings, arrears chase details, or tenant communication..."
                rows={3}
                value={activityText}
              />
              <div className="flex justify-end">
                <Button size="sm" type="submit">
                  <MessageSquarePlusIcon />
                  Add to Timeline
                </Button>
              </div>
            </form>

            <RecordActivity
              empty="No tenancy activity recorded yet."
              entries={activityEntries}
              title="Tenancy Audit Log"
            />
          </div>
        )}
      </RecordOverview>

      <ConfirmDialog
        confirmLabel="Terminate tenancy"
        description={`Terminate ${tenancy.reference} (${tenancy.propertyAddress})? Tenant ledger is £0 and deposit release will be queued.`}
        destructive
        onConfirm={handleConfirmTerminate}
        onOpenChange={setTerminateConfirmOpen}
        open={terminateConfirmOpen}
        title="Terminate tenancy?"
      />

      <Dialog onOpenChange={setAddTenantOpen} open={addTenantOpen}>
        <DialogPopup>
          <DialogHeader>
            <DialogTitle>Add Co-tenant</DialogTitle>
            <DialogDescription>
              Add a joint signatory or permitted occupier to {tenancy.reference}.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleAddCoTenant}>
            <DialogPanel className="flex flex-col gap-4">
              <Field>
                <FieldLabel>Full name</FieldLabel>
                <Input
                  onChange={(event) => setNewCoTenantName(event.target.value)}
                  placeholder="e.g. Eleanor Grant"
                  required
                  value={newCoTenantName}
                />
              </Field>
            </DialogPanel>
            <DialogFooter>
              <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
              <Button type="submit">
                <PlusIcon />
                Add Co-tenant
              </Button>
            </DialogFooter>
          </form>
        </DialogPopup>
      </Dialog>

      <Dialog onOpenChange={setPaymentDialogOpen} open={paymentDialogOpen}>
        <DialogPopup>
          <DialogHeader>
            <DialogTitle>Record Rent Payment</DialogTitle>
            <DialogDescription>
              Apply cleared client account funds against {tenancy.reference}. Current balance:{" "}
              {formatPence(tenancy.tenantBalancePence)}.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleRecordPayment}>
            <DialogPanel className="flex flex-col gap-4">
              <div className="grid grid-cols-2 gap-3">
                <Field>
                  <FieldLabel>Amount received (£)</FieldLabel>
                  <Input
                    onChange={(event) => setPaymentAmountPounds(event.target.value)}
                    required
                    value={paymentAmountPounds}
                  />
                </Field>
                <Field>
                  <FieldLabel>Payment method</FieldLabel>
                  <Select
                    onValueChange={(value) => {
                      if (value && isPaymentMethod(value)) {
                        setPaymentMethod(value)
                      }
                    }}
                    value={paymentMethod}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectPopup>
                      {PAYMENT_METHODS.map((method) => (
                        <SelectItem key={method} value={method}>
                          {method}
                        </SelectItem>
                      ))}
                    </SelectPopup>
                  </Select>
                </Field>
              </div>
              <Field>
                <FieldLabel>Bank / Receipt reference</FieldLabel>
                <Input
                  onChange={(event) => setPaymentReference(event.target.value)}
                  placeholder="e.g. FP-DEC-2026-881"
                  value={paymentReference}
                />
              </Field>
            </DialogPanel>
            <DialogFooter>
              <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
              <Button type="submit">Post Payment</Button>
            </DialogFooter>
          </form>
        </DialogPopup>
      </Dialog>

      <Dialog onOpenChange={setNoticeDialogOpen} open={noticeDialogOpen}>
        <DialogPopup>
          <DialogHeader>
            <DialogTitle>Serve Tenancy Notice</DialogTitle>
            <DialogDescription>
              Record statutory landlord or tenant notice for {tenancy.propertyAddress}.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleServeNoticeSubmit}>
            <DialogPanel className="flex flex-col gap-4">
              <Field>
                <FieldLabel>Notice type</FieldLabel>
                <Select
                  onValueChange={(value) => {
                    if (value && isNoticeKind(value)) {
                      setNoticeKind(value)
                    }
                  }}
                  value={noticeKind}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectPopup>
                    {NOTICE_KINDS.map((kind) => (
                      <SelectItem key={kind} value={kind}>
                        {kind}
                      </SelectItem>
                    ))}
                  </SelectPopup>
                </Select>
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field>
                  <FieldLabel>Date served</FieldLabel>
                  <Input
                    onChange={(event) => setNoticeServedDate(event.target.value)}
                    required
                    value={noticeServedDate}
                  />
                </Field>
                <Field>
                  <FieldLabel>Target vacate date</FieldLabel>
                  <Input
                    onChange={(event) => setVacateDate(event.target.value)}
                    required
                    value={vacateDate}
                  />
                </Field>
              </div>
            </DialogPanel>
            <DialogFooter>
              <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
              <Button type="submit">Serve Notice</Button>
            </DialogFooter>
          </form>
        </DialogPopup>
      </Dialog>
    </>
  )
}

export interface TenancyDetailScreenProps {
  tenancyId: string
  onBack: () => void
  onOpenProperty: (propertyId: string) => void
}

export function TenancyDetailScreen({
  tenancyId,
  onBack,
  onOpenProperty,
}: TenancyDetailScreenProps): React.ReactElement {
  const { tenancies } = useAgencyWorkflows()
  const tenancy = tenancies.find((item) => item.id === tenancyId) ?? null

  if (!tenancy) {
    return (
      <div className="p-6">
        <Empty className="rounded-2xl border bg-card py-20">
          <EmptyMedia variant="icon">
            <KeyRoundIcon />
          </EmptyMedia>
          <EmptyHeader>
            <EmptyTitle>Tenancy not found</EmptyTitle>
            <EmptyDescription>
              The tenancy record may have been removed or the link is out of date.
            </EmptyDescription>
          </EmptyHeader>
          <Button onClick={onBack} size="sm">
            Back to Tenancies
          </Button>
        </Empty>
      </div>
    )
  }

  return (
    <TenancyDetailContent
      key={tenancy.id}
      onBack={onBack}
      onOpenProperty={onOpenProperty}
      tenancy={tenancy}
    />
  )
}
