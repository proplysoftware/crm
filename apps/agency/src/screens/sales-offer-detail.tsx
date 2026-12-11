import {
  ArrowDownIcon,
  ArrowUpIcon,
  ArrowUpRightIcon,
  Building2Icon,
  CalendarDaysIcon,
  CheckCircle2Icon,
  CircleIcon,
  FileCheck2Icon,
  FilePlus2Icon,
  FileTextIcon,
  HandshakeIcon,
  Link2Icon,
  MailIcon,
  MessageSquarePlusIcon,
  PencilIcon,
  PhoneCallIcon,
  PhoneIcon,
  PlusIcon,
  PoundSterlingIcon,
  RotateCcwIcon,
  SaveIcon,
  ScaleIcon,
  Trash2Icon,
  XCircleIcon,
} from "lucide-react"
import type React from "react"
import { useMemo, useState } from "react"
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
import { Progress } from "@proply/ui/components/progress"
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
import { StatusDot, StatusPill, type StatusTone } from "@proply/ui/components/status-dot"
import { Textarea } from "@proply/ui/components/textarea"
import { toastManager } from "@proply/ui/components/toast"
import { cn } from "@proply/ui/lib/utils"
import { formatPence } from "../data/properties"
import { BUYING_POSITION_META } from "../data/sales-applicants"
import {
  CHAIN_POSITION_LABELS,
  type ChainPosition,
  computeAskingPercent,
  computeMilestoneProgress,
  createInitialProgression,
  formatFeeStructure,
  type MilestoneKey,
  OFFER_STATUS_META,
  PROGRESSION_CONFIG,
  PROGRESSION_STATUS_META,
  type SalesChainLink,
  type SalesOfferRecord,
  type SolicitorFirm,
} from "../data/sales-offers"
import { useAgencyWorkflows } from "../state/agency-store"

type OfferDetailTab = "overview" | "chain" | "parties" | "documents" | "activity"
type SolicitorSide = "vendor" | "purchaser"
type ActivityCategory = "solicitor_chase" | "buyer_update" | "vendor_update" | "internal_note"
type CaseDocumentStatus = "not_issued" | "issued" | "received"

interface CaseDocumentItem {
  id: string
  title: string
  description: string
  actionMode: "generate" | "receive"
  status: CaseDocumentStatus
  updatedAt: string | null
  isMemorandum?: boolean
}

const OFFER_DETAIL_CONFIG = {
  pencePerPound: 100,
  percentBase: 100,
  pendingStagePercent: 15,
  closedStagePercent: 0,
  latestUpdatesLimit: 4,
  vatMultiplier: 1.2,
  todayLabel: "09 Dec 2026",
} as const

const ACTIVITY_CATEGORIES: readonly {
  id: ActivityCategory
  label: string
  summaryPrefix: string
}[] = [
  { id: "solicitor_chase", label: "Solicitor chase", summaryPrefix: "Solicitor chase logged" },
  { id: "buyer_update", label: "Buyer update", summaryPrefix: "Purchaser update logged" },
  { id: "vendor_update", label: "Vendor update", summaryPrefix: "Vendor update logged" },
  { id: "internal_note", label: "Internal note", summaryPrefix: "Internal progression note" },
] as const

const CHAIN_ADD_POSITIONS: readonly { value: Exclude<ChainPosition, "subject">; label: string }[] =
  [
    { value: "upper", label: "Upper chain (vendor's onward purchase)" },
    { value: "lower", label: "Lower chain (purchaser's related sale)" },
  ] as const

const DOCUMENT_STATUS_META: Record<CaseDocumentStatus, { label: string; tone: StatusTone }> = {
  not_issued: { label: "Not issued", tone: "warning" },
  issued: { label: "Issued", tone: "success" },
  received: { label: "Received", tone: "teal" },
}

function isOfferDetailTab(value: string): value is OfferDetailTab {
  return (
    value === "overview" ||
    value === "chain" ||
    value === "parties" ||
    value === "documents" ||
    value === "activity"
  )
}

function isActivityCategory(value: string): value is ActivityCategory {
  return ACTIVITY_CATEGORIES.some((category) => category.id === value)
}

function isExternalChainPosition(value: string): value is Exclude<ChainPosition, "subject"> {
  return value === "upper" || value === "lower"
}

function initialsOf(name: string): string {
  return name
    .split(" ")
    .filter((part) => /^[A-Za-z]/.test(part))
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("")
}

function computeProjectedFeePence(offer: SalesOfferRecord): number {
  if (offer.progression) {
    return offer.progression.projectedFeePence
  }
  return Math.round(
    (offer.offerAmountPence * PROGRESSION_CONFIG.defaultFeePercent) /
      OFFER_DETAIL_CONFIG.percentBase,
  )
}

function computeFeeWithVatPence(feePence: number): number {
  return Math.round(feePence * OFFER_DETAIL_CONFIG.vatMultiplier)
}

function resolveAccentTone(offer: SalesOfferRecord): StatusTone {
  if (offer.progression) {
    return PROGRESSION_STATUS_META[offer.progression.status].tone
  }
  return OFFER_STATUS_META[offer.status].tone
}

function resolveRingPercent(offer: SalesOfferRecord): { value: number; label: string } {
  if (offer.progression) {
    const progress = computeMilestoneProgress(offer.progression.milestones)
    if (offer.progression.status === "fallen_through") {
      return { value: progress.percent, label: `${progress.percent}% before fall-through` }
    }
    return { value: progress.percent, label: `${progress.percent}% conveyed` }
  }
  if (offer.status === "pending") {
    return { value: OFFER_DETAIL_CONFIG.pendingStagePercent, label: "Offer under review" }
  }
  return {
    value: OFFER_DETAIL_CONFIG.closedStagePercent,
    label: OFFER_STATUS_META[offer.status].label,
  }
}

function resolveNextStep(offer: SalesOfferRecord): { heading: string; body: string } {
  if (offer.status === "pending") {
    return {
      heading: "Vendor decision required",
      body: `Present ${formatPence(offer.offerAmountPence)} offer to vendor or log a counter-offer.`,
    }
  }
  if (offer.status === "declined" || offer.status === "withdrawn") {
    if (offer.progression?.status === "fallen_through") {
      return {
        heading: "Sale fallen through",
        body:
          offer.progression.fallenThroughReason ??
          "Progression closed. Reopen or re-market the property.",
      }
    }
    return {
      heading: `Offer ${OFFER_STATUS_META[offer.status].label.toLowerCase()}`,
      body: "Reopen if negotiations resume with this purchaser.",
    }
  }
  if (offer.progression?.status === "completed") {
    return {
      heading: "Sale completed",
      body: `All conveyancing stages complete. Raise agency fee invoice for ${formatPence(offer.progression.projectedFeePence)} + VAT.`,
    }
  }
  if (offer.progression && !offer.progression.memorandumIssued) {
    return {
      heading: "Issue Memorandum of Sale",
      body: `Confirm solicitor details for ${offer.vendorSolicitor.firmName} and ${offer.purchaserSolicitor.firmName} and issue memorandum.`,
    }
  }
  if (offer.progression) {
    const nextMilestone = offer.progression.milestones.find(
      (milestone) => milestone.completedDate === null,
    )
    const laggingChainLink = offer.progression.chain.find(
      (link) =>
        link.position !== "subject" &&
        link.completedMilestones <
          (offer.progression
            ? computeMilestoneProgress(offer.progression.milestones).completed
            : 0),
    )
    if (nextMilestone) {
      const bottleneckNote = laggingChainLink
        ? ` Chain watch: ${laggingChainLink.address} is at ${laggingChainLink.completedMilestones}/${laggingChainLink.totalMilestones} stages.`
        : ""
      return {
        heading: nextMilestone.label,
        body: `Chase ${offer.purchaserSolicitor.firmName} and ${offer.vendorSolicitor.firmName} toward target completion ${offer.targetCompletionDate}.${bottleneckNote}`,
      }
    }
  }
  return {
    heading: "In progression",
    body: `Coordinate exchange and completion with ${offer.assignedUser.name}.`,
  }
}

function buildInitialCaseDocuments(offer: SalesOfferRecord): CaseDocumentItem[] {
  const isAccepted = offer.status === "accepted" || offer.status === "contracts_exchanged"
  const isExchanged = offer.status === "contracts_exchanged"
  return [
    {
      id: "doc-offer-letter",
      title: "Formal Offer Letter",
      description: `Written offer summary from ${offer.purchaserName} at ${formatPence(offer.offerAmountPence)}.`,
      actionMode: "generate",
      status: "issued",
      updatedAt: offer.submittedAt,
    },
    {
      id: "doc-acceptance-letter",
      title: "Offer Acceptance Letter",
      description: "Subject-to-contract acceptance confirmation issued to vendor and purchaser.",
      actionMode: "generate",
      status: isAccepted ? "issued" : "not_issued",
      updatedAt: isAccepted ? offer.submittedAt : null,
    },
    {
      id: "doc-memo",
      title: "Memorandum of Sale",
      description: `Formal sales particulars sent to ${offer.vendorSolicitor.firmName} and ${offer.purchaserSolicitor.firmName}.`,
      actionMode: "generate",
      status: offer.progression?.memorandumIssued ? "issued" : "not_issued",
      updatedAt: offer.progression?.memorandumIssuedDate ?? null,
      isMemorandum: true,
    },
    {
      id: "doc-fee-invoice",
      title: "Contracts Exchanged Fee Invoice",
      description: `Commission invoice for ${formatPence(computeProjectedFeePence(offer))} + VAT payable on completion.`,
      actionMode: "generate",
      status: isExchanged ? "issued" : "not_issued",
      updatedAt:
        offer.progression?.milestones.find((item) => item.key === "exchange")?.completedDate ??
        null,
    },
    {
      id: "doc-pof-aml",
      title: "Buyer Proof of Funds & AML Pack",
      description: offer.financingProof,
      actionMode: "receive",
      status: offer.financingProof.toLowerCase().includes("requested") ? "not_issued" : "received",
      updatedAt: offer.financingProof.toLowerCase().includes("requested")
        ? null
        : offer.submittedAt,
    },
  ]
}

function buildSummary(offer: SalesOfferRecord): string {
  const pct = computeAskingPercent(offer.offerAmountPence, offer.askingPricePence)
  const position = BUYING_POSITION_META[offer.buyingPosition].label
  return `${formatPence(offer.offerAmountPence)} (${pct}% of ${formatPence(offer.askingPricePence)} asking) from ${offer.purchaserName} (${position}) for ${offer.propertyAddress}, ${offer.postcode}.`
}

function buildActivity(offer: SalesOfferRecord): RecordActivityEntry[] {
  const tone = resolveAccentTone(offer)
  return offer.timeline.map((entry) => ({
    id: entry.id,
    who: entry.user,
    initials: initialsOf(entry.user),
    tone,
    text: entry.summary.charAt(0).toLowerCase() + entry.summary.slice(1),
    detail: entry.detail,
    time: entry.when,
  }))
}

function showOfferDetailToast(title: string, description?: string): void {
  toastManager.add({ title, description, type: "success" })
}

function SalesOfferDetailContent({
  offer,
  onBack,
  onOpenProperty,
  onUpdateOffer,
}: {
  offer: SalesOfferRecord
  onBack: () => void
  onOpenProperty: (propertyId: string) => void
  onUpdateOffer: (updater: (current: SalesOfferRecord) => SalesOfferRecord) => void
}): React.ReactElement {
  const [tab, setTab] = useState<OfferDetailTab>("overview")
  const [documents, setDocuments] = useState<CaseDocumentItem[]>(() =>
    buildInitialCaseDocuments(offer),
  )
  const [chainContacts, setChainContacts] = useState<Record<string, string>>({})

  const [counterOpen, setCounterOpen] = useState(false)
  const [counterAmountInput, setCounterAmountInput] = useState(() =>
    String(Math.round(offer.offerAmountPence / OFFER_DETAIL_CONFIG.pencePerPound)),
  )
  const [counterNoteInput, setCounterNoteInput] = useState("")

  const [declineConfirmOpen, setDeclineConfirmOpen] = useState(false)

  const [completeOpen, setCompleteOpen] = useState(false)
  const [completionDateInput, setCompletionDateInput] = useState<string>(
    OFFER_DETAIL_CONFIG.todayLabel,
  )

  const [fallThroughOpen, setFallThroughOpen] = useState(false)
  const [fallThroughReason, setFallThroughReason] = useState("")

  const [milestoneDialogKey, setMilestoneDialogKey] = useState<MilestoneKey | null>(null)
  const [milestoneDateInput, setMilestoneDateInput] = useState<string>(
    OFFER_DETAIL_CONFIG.todayLabel,
  )
  const [milestoneChaseNote, setMilestoneChaseNote] = useState("")

  const [editingCommercials, setEditingCommercials] = useState(false)
  const [conditionsInput, setConditionsInput] = useState(offer.specialConditions)
  const [targetDateInput, setTargetDateInput] = useState(offer.targetCompletionDate)
  const [notesInput, setNotesInput] = useState(offer.notes)

  const [addChainOpen, setAddChainOpen] = useState(false)
  const [chainPosition, setChainPosition] = useState<Exclude<ChainPosition, "subject">>("lower")
  const [chainAddress, setChainAddress] = useState("")
  const [chainPriceInput, setChainPriceInput] = useState("")
  const [chainAgency, setChainAgency] = useState("")
  const [chainContact, setChainContact] = useState("")
  const [chainStatusLabel, setChainStatusLabel] = useState("Draft contract issued")

  const [editSolicitorSide, setEditSolicitorSide] = useState<SolicitorSide | null>(null)
  const [solicitorFirm, setSolicitorFirm] = useState("")
  const [solicitorContact, setSolicitorContact] = useState("")
  const [solicitorEmail, setSolicitorEmail] = useState("")
  const [solicitorPhone, setSolicitorPhone] = useState("")

  const [activityCategory, setActivityCategory] = useState<ActivityCategory>("solicitor_chase")
  const [activityNote, setActivityNote] = useState("")

  const accentTone = resolveAccentTone(offer)
  const ring = resolveRingPercent(offer)
  const nextStep = resolveNextStep(offer)
  const askingPct = computeAskingPercent(offer.offerAmountPence, offer.askingPricePence)
  const projectedFeePence = computeProjectedFeePence(offer)
  const feeWithVatPence = computeFeeWithVatPence(projectedFeePence)
  const milestoneProgress = offer.progression
    ? computeMilestoneProgress(offer.progression.milestones)
    : { completed: 0, total: PROGRESSION_CONFIG.milestoneCount, percent: 0 }
  const activity = useMemo(() => buildActivity(offer), [offer])

  const isActiveProgression =
    offer.progression?.status === "in_progress" ||
    (offer.status === "accepted" &&
      offer.progression?.status !== "completed" &&
      offer.progression?.status !== "fallen_through")
  const isClosedOrDone =
    offer.progression?.status === "completed" ||
    offer.progression?.status === "fallen_through" ||
    offer.status === "declined" ||
    offer.status === "withdrawn"

  const resolvedDocuments = useMemo(
    () =>
      documents.map((doc) => {
        if (!doc.isMemorandum) return doc
        return {
          ...doc,
          status: offer.progression?.memorandumIssued
            ? ("issued" as const)
            : ("not_issued" as const),
          updatedAt: offer.progression?.memorandumIssuedDate ?? doc.updatedAt,
        }
      }),
    [documents, offer.progression?.memorandumIssued, offer.progression?.memorandumIssuedDate],
  )

  const properties: RecordProperty[] = [
    {
      label: "Offer status",
      value: (
        <StatusPill
          label={OFFER_STATUS_META[offer.status].label}
          tone={OFFER_STATUS_META[offer.status].tone}
        />
      ),
    },
    {
      label: "Progression",
      value: offer.progression ? (
        <StatusPill
          label={PROGRESSION_STATUS_META[offer.progression.status].label}
          tone={PROGRESSION_STATUS_META[offer.progression.status].tone}
        />
      ) : (
        <span className="text-muted-foreground text-xs">Not started</span>
      ),
    },
    {
      label: "Offer price",
      value: (
        <span className="inline-flex items-baseline gap-x-2 tabular-nums">
          <span>{formatPence(offer.offerAmountPence)}</span>
          <span className="text-muted-foreground text-xs">{askingPct}%</span>
        </span>
      ),
    },
    {
      label: "Property",
      value: (
        <button
          className="inline-flex min-w-0 cursor-pointer items-center gap-1 text-left font-medium text-primary text-xs hover:underline"
          onClick={() => onOpenProperty(offer.propertyId)}
          type="button"
        >
          <span className="truncate">{offer.propertyRef}</span>
          <ArrowUpRightIcon className="size-3 shrink-0" />
        </button>
      ),
    },
    {
      label: "Purchaser",
      value: <span className="truncate">{offer.purchaserName}</span>,
    },
    {
      label: "Position",
      value: (
        <StatusPill
          label={BUYING_POSITION_META[offer.buyingPosition].label}
          tone={BUYING_POSITION_META[offer.buyingPosition].tone}
        />
      ),
    },
    {
      label: "Fee + VAT",
      value: (
        <span className="tabular-nums text-xs">
          {formatPence(projectedFeePence)} ({formatPence(feeWithVatPence)} inc VAT)
        </span>
      ),
    },
    {
      label: "Target date",
      value: (
        <span className="inline-flex items-center gap-1.5 tabular-nums text-xs">
          <CalendarDaysIcon className="size-3.5 shrink-0 text-muted-foreground" />
          {offer.targetCompletionDate}
        </span>
      ),
    },
    {
      label: "Negotiator",
      value: (
        <>
          <RecordPerson initials={offer.assignedUser.initials} tone={accentTone} />
          <span className="truncate">{offer.assignedUser.name}</span>
        </>
      ),
    },
  ]

  function handleAcceptOffer(): void {
    onUpdateOffer((current) => ({
      ...current,
      status: "accepted",
      progression:
        current.progression ??
        createInitialProgression(current.offerAmountPence, current.propertyAddress),
      timeline: [
        {
          id: `ot-acc-${Date.now()}`,
          summary: `Offer accepted at ${formatPence(current.offerAmountPence)} — Sale created`,
          detail: "6-milestone UK conveyancing tracker initialised",
          user: current.assignedUser.name,
          when: "Just now",
        },
        ...current.timeline,
      ],
    }))
    setDocuments((current) =>
      current.map((doc) =>
        doc.id === "doc-acceptance-letter"
          ? { ...doc, status: "issued", updatedAt: OFFER_DETAIL_CONFIG.todayLabel }
          : doc,
      ),
    )
    showOfferDetailToast(
      "Offer accepted & sale created",
      `${offer.propertyAddress} at ${formatPence(offer.offerAmountPence)}`,
    )
  }

  function handleCounterOffer(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault()
    const parsed = Number(counterAmountInput.replaceAll(/[^0-9]/g, ""))
    if (parsed <= 0) return
    const nextAmountPence = parsed * OFFER_DETAIL_CONFIG.pencePerPound
    const pct = computeAskingPercent(nextAmountPence, offer.askingPricePence)

    onUpdateOffer((current) => ({
      ...current,
      offerAmountPence: nextAmountPence,
      timeline: [
        {
          id: `ot-counter-${Date.now()}`,
          summary: `Counter-offer logged at ${formatPence(nextAmountPence)} (${pct}% of asking)`,
          detail:
            counterNoteInput.trim() ||
            `Revised from ${formatPence(current.offerAmountPence)} during negotiation`,
          user: current.assignedUser.name,
          when: "Just now",
        },
        ...current.timeline,
      ],
    }))
    showOfferDetailToast(
      "Counter-offer recorded",
      `Offer price updated to ${formatPence(nextAmountPence)}`,
    )
    setCounterNoteInput("")
    setCounterOpen(false)
  }

  function handleDeclineOffer(): void {
    onUpdateOffer((current) => ({
      ...current,
      status: "declined",
      timeline: [
        {
          id: `ot-dec-${Date.now()}`,
          summary: "Offer declined by vendor",
          detail: `${formatPence(current.offerAmountPence)} from ${current.purchaserName} rejected`,
          user: current.assignedUser.name,
          when: "Just now",
        },
        ...current.timeline,
      ],
    }))
    showOfferDetailToast("Offer declined", `${offer.reference} marked declined`)
  }

  function handleWithdrawOffer(): void {
    onUpdateOffer((current) => ({
      ...current,
      status: "withdrawn",
      timeline: [
        {
          id: `ot-wd-${Date.now()}`,
          summary: "Offer withdrawn by purchaser",
          detail: `${current.purchaserName} withdrew ${formatPence(current.offerAmountPence)} offer`,
          user: current.assignedUser.name,
          when: "Just now",
        },
        ...current.timeline,
      ],
    }))
    showOfferDetailToast("Offer withdrawn", `${offer.reference} marked withdrawn`)
  }

  function handleIssueMemorandum(reissue = false): void {
    onUpdateOffer((current) => {
      const baseProgression =
        current.progression ??
        createInitialProgression(current.offerAmountPence, current.propertyAddress)
      return {
        ...current,
        progression: {
          ...baseProgression,
          memorandumIssued: true,
          memorandumIssuedDate: OFFER_DETAIL_CONFIG.todayLabel,
        },
        timeline: [
          {
            id: `ot-memo-${Date.now()}`,
            summary: reissue ? "Memorandum of Sale re-issued" : "Memorandum of Sale issued",
            detail: `Sent to ${current.vendorSolicitor.firmName} and ${current.purchaserSolicitor.firmName}`,
            user: current.assignedUser.name,
            when: "Just now",
          },
          ...current.timeline,
        ],
      }
    })
    showOfferDetailToast(
      reissue ? "Memorandum of Sale re-issued" : "Memorandum of Sale issued",
      `Distributed to both solicitors for ${offer.propertyAddress}`,
    )
  }

  function handleCompleteSale(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault()
    const dateLabel = completionDateInput.trim() || OFFER_DETAIL_CONFIG.todayLabel

    onUpdateOffer((current) => {
      const baseProgression =
        current.progression ??
        createInitialProgression(current.offerAmountPence, current.propertyAddress)
      const completedMilestones = baseProgression.milestones.map((milestone) => ({
        ...milestone,
        completedDate:
          milestone.key === "completion" ? dateLabel : (milestone.completedDate ?? dateLabel),
      }))
      return {
        ...current,
        status: "contracts_exchanged",
        targetCompletionDate: dateLabel,
        progression: {
          ...baseProgression,
          status: "completed",
          memorandumIssued: true,
          memorandumIssuedDate: baseProgression.memorandumIssuedDate ?? dateLabel,
          milestones: completedMilestones,
          chain: baseProgression.chain.map((link) =>
            link.position === "subject"
              ? {
                  ...link,
                  completedMilestones: completedMilestones.length,
                  statusLabel: "Completed",
                }
              : link,
          ),
        },
        timeline: [
          {
            id: `ot-comp-${Date.now()}`,
            summary: `Sale completed on ${dateLabel} at ${formatPence(current.offerAmountPence)}`,
            detail: `Keys authorised for release; fee ${formatPence(baseProgression.projectedFeePence)} + VAT due`,
            user: current.assignedUser.name,
            when: "Just now",
          },
          ...current.timeline,
        ],
      }
    })
    setDocuments((current) =>
      current.map((doc) =>
        doc.id === "doc-fee-invoice" ? { ...doc, status: "issued", updatedAt: dateLabel } : doc,
      ),
    )
    showOfferDetailToast("Sale completed", `${offer.propertyAddress} completed on ${dateLabel}`)
    setCompleteOpen(false)
  }

  function handleFallThrough(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault()
    const reason = fallThroughReason.trim() || "Sale collapsed prior to exchange."

    onUpdateOffer((current) => {
      const baseProgression =
        current.progression ??
        createInitialProgression(current.offerAmountPence, current.propertyAddress)
      return {
        ...current,
        status: "withdrawn",
        progression: {
          ...baseProgression,
          status: "fallen_through",
          fallenThroughReason: reason,
        },
        timeline: [
          {
            id: `ot-fall-${Date.now()}`,
            summary: "Sale marked Fallen Through",
            detail: reason,
            user: current.assignedUser.name,
            when: "Just now",
          },
          ...current.timeline,
        ],
      }
    })
    showOfferDetailToast("Marked fallen through", `${offer.reference} moved out of active pipeline`)
    setFallThroughReason("")
    setFallThroughOpen(false)
  }

  function handleReopenProgression(): void {
    onUpdateOffer((current) => ({
      ...current,
      status: current.progression ? "accepted" : "pending",
      progression: current.progression
        ? {
            ...current.progression,
            status: "in_progress",
            fallenThroughReason: null,
            milestones: current.progression.milestones.map((milestone) =>
              milestone.key === "completion" ? { ...milestone, completedDate: null } : milestone,
            ),
          }
        : null,
      timeline: [
        {
          id: `ot-reopen-${Date.now()}`,
          summary: current.progression ? "Sale progression reopened" : "Offer reopened",
          detail: `Returned ${current.reference} to active sales workflow`,
          user: current.assignedUser.name,
          when: "Just now",
        },
        ...current.timeline,
      ],
    }))
    showOfferDetailToast("Progression reopened", `${offer.reference} restored to active pipeline`)
  }

  function applyMilestoneUpdate(
    milestoneKey: MilestoneKey,
    nextDate: string | null,
    chaseDetail?: string,
  ): void {
    onUpdateOffer((current) => {
      if (!current.progression) return current
      const target = current.progression.milestones.find((item) => item.key === milestoneKey)
      if (!target) return current
      const nextMilestones = current.progression.milestones.map((milestone) =>
        milestone.key === milestoneKey ? { ...milestone, completedDate: nextDate } : milestone,
      )
      const progress = computeMilestoneProgress(nextMilestones)
      const isExchanged = nextMilestones.some(
        (milestone) => milestone.key === "exchange" && milestone.completedDate !== null,
      )
      const isCompleted = nextMilestones.some(
        (milestone) => milestone.key === "completion" && milestone.completedDate !== null,
      )

      return {
        ...current,
        status: isExchanged || isCompleted ? "contracts_exchanged" : "accepted",
        progression: {
          ...current.progression,
          status: isCompleted ? "completed" : "in_progress",
          milestones: nextMilestones,
          chain: current.progression.chain.map((link) =>
            link.position === "subject"
              ? {
                  ...link,
                  completedMilestones: progress.completed,
                  statusLabel: isCompleted
                    ? "Completed"
                    : isExchanged
                      ? "Contracts exchanged"
                      : `${progress.completed}/${progress.total} milestones`,
                }
              : link,
          ),
        },
        timeline: [
          {
            id: `ot-ms-${Date.now()}`,
            summary: nextDate
              ? `Milestone completed: ${target.label}`
              : chaseDetail
                ? `Milestone chased: ${target.label}`
                : `Milestone reopened: ${target.label}`,
            detail:
              chaseDetail ||
              (nextDate
                ? `Dated ${nextDate}, progression ${progress.percent}% (${progress.completed}/${progress.total})`
                : `Progression now ${progress.percent}% (${progress.completed}/${progress.total})`),
            user: current.assignedUser.name,
            when: "Just now",
          },
          ...current.timeline,
        ],
      }
    })
  }

  function handleToggleMilestone(milestoneKey: MilestoneKey): void {
    if (!offer.progression) return
    const target = offer.progression.milestones.find((item) => item.key === milestoneKey)
    if (!target) return
    const nextDate = target.completedDate === null ? OFFER_DETAIL_CONFIG.todayLabel : null
    applyMilestoneUpdate(milestoneKey, nextDate)
    showOfferDetailToast(
      nextDate ? `${target.label} complete` : `${target.label} reopened`,
      nextDate ? `Recorded for ${nextDate}` : "Marked pending",
    )
  }

  function openMilestoneDialog(milestoneKey: MilestoneKey): void {
    const existing = offer.progression?.milestones.find((item) => item.key === milestoneKey)
    setMilestoneDialogKey(milestoneKey)
    setMilestoneDateInput(existing?.completedDate ?? OFFER_DETAIL_CONFIG.todayLabel)
    setMilestoneChaseNote("")
  }

  function handleSaveMilestoneDetail(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault()
    if (!milestoneDialogKey || !offer.progression) return
    const trimmedDate = milestoneDateInput.trim()
    const trimmedNote = milestoneChaseNote.trim()
    applyMilestoneUpdate(milestoneDialogKey, trimmedDate || null, trimmedNote || undefined)
    showOfferDetailToast(
      "Milestone updated",
      trimmedDate ? `Date set to ${trimmedDate}` : "Chase note logged",
    )
    setMilestoneDialogKey(null)
    setMilestoneChaseNote("")
  }

  function handleSaveCommercials(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault()
    onUpdateOffer((current) => ({
      ...current,
      specialConditions: conditionsInput.trim() || current.specialConditions,
      targetCompletionDate: targetDateInput.trim() || current.targetCompletionDate,
      notes: notesInput.trim(),
      timeline: [
        {
          id: `ot-comm-${Date.now()}`,
          summary: "Offer conditions & target dates updated",
          detail: `Target completion: ${targetDateInput.trim() || current.targetCompletionDate}`,
          user: current.assignedUser.name,
          when: "Just now",
        },
        ...current.timeline,
      ],
    }))
    showOfferDetailToast("Case details saved", "Conditions and target completion updated")
    setEditingCommercials(false)
  }

  function handleMoveChainLink(index: number, direction: -1 | 1): void {
    onUpdateOffer((current) => {
      if (!current.progression) return current
      const nextIndex = index + direction
      if (nextIndex < 0 || nextIndex >= current.progression.chain.length) return current
      const nextChain = [...current.progression.chain]
      const currentItem = nextChain[index]
      const swapItem = nextChain[nextIndex]
      if (!currentItem || !swapItem) return current
      nextChain[index] = swapItem
      nextChain[nextIndex] = currentItem
      return {
        ...current,
        progression: {
          ...current.progression,
          chain: nextChain,
        },
      }
    })
  }

  function handleRemoveChainLink(linkId: string): void {
    const target = offer.progression?.chain.find((item) => item.id === linkId)
    if (!target || target.position === "subject") return
    onUpdateOffer((current) => {
      if (!current.progression) return current
      return {
        ...current,
        progression: {
          ...current.progression,
          chain: current.progression.chain.filter((item) => item.id !== linkId),
        },
        timeline: [
          {
            id: `ot-chrem-${Date.now()}`,
            summary: `Removed chain link: ${target.address}`,
            detail: `${CHAIN_POSITION_LABELS[target.position].label} updated`,
            user: current.assignedUser.name,
            when: "Just now",
          },
          ...current.timeline,
        ],
      }
    })
    showOfferDetailToast("Chain link removed", target.address)
  }

  function handleAddChainLink(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault()
    const address = chainAddress.trim()
    if (!address) return
    const parsedPrice = Number(chainPriceInput.replaceAll(/[^0-9]/g, ""))
    const newId = `ch-new-${Date.now()}`
    const createdLink: SalesChainLink = {
      id: newId,
      position: chainPosition,
      address,
      pricePence: parsedPrice > 0 ? parsedPrice * OFFER_DETAIL_CONFIG.pencePerPound : 0,
      agencyName: chainAgency.trim() || "External agency",
      completedMilestones: 1,
      totalMilestones: PROGRESSION_CONFIG.milestoneCount,
      statusLabel: chainStatusLabel.trim() || "In conveyancing",
    }

    if (chainContact.trim()) {
      setChainContacts((current) => ({ ...current, [newId]: chainContact.trim() }))
    }

    onUpdateOffer((current) => {
      const baseProgression =
        current.progression ??
        createInitialProgression(current.offerAmountPence, current.propertyAddress)
      const nextChain =
        chainPosition === "upper"
          ? [createdLink, ...baseProgression.chain]
          : [...baseProgression.chain, createdLink]
      return {
        ...current,
        progression: {
          ...baseProgression,
          chain: nextChain,
        },
        timeline: [
          {
            id: `ot-chadd-${Date.now()}`,
            summary: `Added ${CHAIN_POSITION_LABELS[chainPosition].label.toLowerCase()}: ${address}`,
            detail: `${createdLink.agencyName} (${createdLink.statusLabel})`,
            user: current.assignedUser.name,
            when: "Just now",
          },
          ...current.timeline,
        ],
      }
    })
    showOfferDetailToast("Chain link added", address)
    setChainAddress("")
    setChainPriceInput("")
    setChainAgency("")
    setChainContact("")
    setAddChainOpen(false)
  }

  function openEditSolicitor(side: SolicitorSide): void {
    const firm: SolicitorFirm = side === "vendor" ? offer.vendorSolicitor : offer.purchaserSolicitor
    setEditSolicitorSide(side)
    setSolicitorFirm(firm.firmName)
    setSolicitorContact(firm.contactName)
    setSolicitorEmail(firm.email)
    setSolicitorPhone(firm.phone)
  }

  function handleSaveSolicitor(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault()
    if (!editSolicitorSide) return
    const updated: SolicitorFirm = {
      firmName: solicitorFirm.trim() || "Solicitor TBC",
      contactName: solicitorContact.trim() || "To be confirmed",
      email: solicitorEmail.trim() || "conveyancing@solicitor.co.uk",
      phone: solicitorPhone.trim() || "020 7946 0000",
    }
    const label = editSolicitorSide === "vendor" ? "Vendor's solicitor" : "Purchaser's solicitor"

    onUpdateOffer((current) => ({
      ...current,
      vendorSolicitor: editSolicitorSide === "vendor" ? updated : current.vendorSolicitor,
      purchaserSolicitor: editSolicitorSide === "purchaser" ? updated : current.purchaserSolicitor,
      timeline: [
        {
          id: `ot-sol-${Date.now()}`,
          summary: `${label} updated`,
          detail: `${updated.firmName} (${updated.contactName})`,
          user: current.assignedUser.name,
          when: "Just now",
        },
        ...current.timeline,
      ],
    }))
    showOfferDetailToast(`${label} saved`, updated.firmName)
    setEditSolicitorSide(null)
  }

  function handleLogSolicitorChase(side: SolicitorSide): void {
    const firm = side === "vendor" ? offer.vendorSolicitor : offer.purchaserSolicitor
    const sideLabel = side === "vendor" ? "Vendor's solicitor" : "Purchaser's solicitor"
    onUpdateOffer((current) => ({
      ...current,
      timeline: [
        {
          id: `ot-chase-${Date.now()}`,
          summary: `Chased ${sideLabel.toLowerCase()} (${firm.firmName})`,
          detail: `Follow-up call & email to ${firm.contactName} (${firm.phone}) requesting conveyancing update`,
          user: current.assignedUser.name,
          when: "Just now",
        },
        ...current.timeline,
      ],
    }))
    showOfferDetailToast("Solicitor chase logged", `${firm.firmName} (${firm.contactName})`)
  }

  function handleDocumentAction(doc: CaseDocumentItem): void {
    if (doc.isMemorandum) {
      handleIssueMemorandum(doc.status === "issued")
      return
    }
    const nextStatus: CaseDocumentStatus = doc.actionMode === "generate" ? "issued" : "received"
    const actionVerb =
      doc.actionMode === "generate"
        ? doc.status === "issued"
          ? "re-issued"
          : "generated"
        : "marked received"

    setDocuments((current) =>
      current.map((item) =>
        item.id === doc.id
          ? { ...item, status: nextStatus, updatedAt: OFFER_DETAIL_CONFIG.todayLabel }
          : item,
      ),
    )
    onUpdateOffer((current) => ({
      ...current,
      timeline: [
        {
          id: `ot-doc-${Date.now()}`,
          summary: `Document ${actionVerb}: ${doc.title}`,
          detail: `${current.reference} (${current.propertyAddress})`,
          user: current.assignedUser.name,
          when: "Just now",
        },
        ...current.timeline,
      ],
    }))
    showOfferDetailToast(`${doc.title} ${actionVerb}`, offer.reference)
  }

  function handleLogProgressionUpdate(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault()
    const trimmed = activityNote.trim()
    if (!trimmed) return
    const meta =
      ACTIVITY_CATEGORIES.find((item) => item.id === activityCategory) ?? ACTIVITY_CATEGORIES[0]

    onUpdateOffer((current) => ({
      ...current,
      timeline: [
        {
          id: `ot-upd-${Date.now()}`,
          summary: meta?.summaryPrefix ?? "Progression update logged",
          detail: trimmed,
          user: current.assignedUser.name,
          when: "Just now",
        },
        ...current.timeline,
      ],
    }))
    setActivityNote("")
    showOfferDetailToast("Update logged", `${meta?.label ?? "Update"} added to progression file`)
  }

  const activeMilestoneMeta = offer.progression?.milestones.find(
    (item) => item.key === milestoneDialogKey,
  )

  return (
    <>
      <RecordOverview
        actions={
          <>
            {offer.status === "pending" && (
              <>
                <Button onClick={handleAcceptOffer} size="sm">
                  <CheckCircle2Icon />
                  Accept & Create Sale
                </Button>
                <Button onClick={() => setCounterOpen(true)} size="sm" variant="outline">
                  <PoundSterlingIcon />
                  Counter-offer
                </Button>
                <Button onClick={() => setDeclineConfirmOpen(true)} size="sm" variant="outline">
                  <XCircleIcon />
                  Decline
                </Button>
                <Button onClick={handleWithdrawOffer} size="sm" variant="ghost">
                  Withdraw
                </Button>
              </>
            )}

            {isActiveProgression && (
              <>
                {!offer.progression?.memorandumIssued ? (
                  <Button onClick={() => handleIssueMemorandum(false)} size="sm">
                    <FileCheck2Icon />
                    Issue Memorandum of Sale
                  </Button>
                ) : (
                  <Button onClick={() => setCompleteOpen(true)} size="sm">
                    <CheckCircle2Icon />
                    Complete Sale
                  </Button>
                )}
                {!offer.progression?.memorandumIssued && (
                  <Button onClick={() => setCompleteOpen(true)} size="sm" variant="outline">
                    Complete Sale
                  </Button>
                )}
                <Button onClick={() => setFallThroughOpen(true)} size="sm" variant="outline">
                  <XCircleIcon />
                  Mark Fallen Through
                </Button>
              </>
            )}

            {isClosedOrDone && (
              <Button onClick={handleReopenProgression} size="sm">
                <RotateCcwIcon />
                Reopen Progression
              </Button>
            )}
          </>
        }
        activeTab={tab}
        asideFooter={
          <>
            <div className="mb-1 flex flex-col gap-0.5">
              <span className="font-medium text-[11px] text-muted-foreground uppercase tracking-wider">
                Next up
              </span>
              <span className="font-medium text-foreground">{nextStep.heading}</span>
            </div>
            {nextStep.body}
          </>
        }
        asideHeader={
          <div className="flex items-center gap-2 font-medium text-muted-foreground text-xs">
            <RecordProgressRing tone={accentTone} value={ring.value} />
            <span className="tabular-nums">{ring.label}</span>
          </div>
        }
        back={{
          label: "Sales offers",
          onClick: onBack,
        }}
        badges={
          <>
            <StatusPill
              label={OFFER_STATUS_META[offer.status].label}
              tone={OFFER_STATUS_META[offer.status].tone}
            />
            {offer.progression && (
              <StatusPill
                label={PROGRESSION_STATUS_META[offer.progression.status].label}
                tone={PROGRESSION_STATUS_META[offer.progression.status].tone}
              />
            )}
            <StatusPill
              label={BUYING_POSITION_META[offer.buyingPosition].label}
              tone={BUYING_POSITION_META[offer.buyingPosition].tone}
            />
            <Badge className="font-mono" size="sm" variant="outline">
              {offer.reference}
            </Badge>
            <span className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 font-mono text-muted-foreground text-xs">
              <span>{offer.propertyRef}</span>
              <span>{offer.postcode}</span>
            </span>
          </>
        }
        onTabChange={(id) => {
          if (isOfferDetailTab(id)) {
            setTab(id)
          }
        }}
        properties={properties}
        summary={buildSummary(offer)}
        tabs={[
          { id: "overview", label: "Overview" },
          { id: "chain", label: "Chain", count: offer.progression?.chain.length ?? 0 },
          { id: "parties", label: "Solicitors & Parties" },
          { id: "documents", label: "Documents", count: resolvedDocuments.length },
          { id: "activity", label: "Activity", count: offer.timeline.length },
        ]}
        title={offer.propertyAddress}
      >
        {tab === "overview" && (
          <>
            <RecordProgress
              meta={
                offer.progression
                  ? `${milestoneProgress.completed} of ${milestoneProgress.total} milestones`
                  : "Awaiting offer acceptance"
              }
              stats={[
                { label: "Agreed price", value: formatPence(offer.offerAmountPence) },
                { label: "Asking", value: `${askingPct}%` },
                {
                  label: "Fee",
                  value: offer.progression
                    ? `${formatPence(projectedFeePence)} (${formatFeeStructure(offer.progression.fee)})`
                    : `${formatPence(projectedFeePence)} (${PROGRESSION_CONFIG.defaultFeePercent}% + VAT)`,
                },
                { label: "Target", value: offer.targetCompletionDate },
              ]}
              title="Conveyancing progression"
              tone={accentTone}
              value={offer.progression ? milestoneProgress.percent : ring.value}
            />

            <section className="flex flex-col gap-3 rounded-xl border bg-card p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-medium text-foreground text-sm">
                    6-Milestone conveyancing tracker
                  </h2>
                  <p className="text-muted-foreground text-xs">
                    {offer.progression
                      ? "Click any milestone to toggle completion live, or set a specific date and chase note."
                      : "Accept the offer to activate conveyancing milestone tracking."}
                  </p>
                </div>
                {offer.progression && (
                  <StatusDot
                    label={
                      offer.progression.memorandumIssued
                        ? `Memo issued ${offer.progression.memorandumIssuedDate ?? ""}`
                        : "Memo not yet issued"
                    }
                    tone={offer.progression.memorandumIssued ? "success" : "warning"}
                  />
                )}
              </div>

              {offer.progression ? (
                <div className="flex flex-col divide-y rounded-lg border">
                  {offer.progression.milestones.map((milestone, index) => {
                    const isDone = milestone.completedDate !== null
                    return (
                      <div
                        className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 transition-colors hover:bg-accent/40"
                        key={milestone.key}
                      >
                        <button
                          className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 text-left outline-none"
                          onClick={() => handleToggleMilestone(milestone.key)}
                          type="button"
                        >
                          {isDone ? (
                            <CheckCircle2Icon className="size-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                          ) : (
                            <CircleIcon className="size-4 shrink-0 text-muted-foreground" />
                          )}
                          <span className="text-muted-foreground text-xs tabular-nums">
                            0{index + 1}
                          </span>
                          <span
                            className={cn(
                              "truncate text-sm",
                              isDone ? "font-medium text-foreground" : "text-muted-foreground",
                            )}
                          >
                            {milestone.label}
                          </span>
                        </button>
                        <div className="flex shrink-0 items-center gap-2">
                          <span className="text-muted-foreground text-xs tabular-nums">
                            {milestone.completedDate ?? "Pending"}
                          </span>
                          <Button
                            onClick={() => openMilestoneDialog(milestone.key)}
                            size="xs"
                            variant="ghost"
                          >
                            <CalendarDaysIcon />
                            {isDone ? "Edit date" : "Date / Chase"}
                          </Button>
                        </div>
                      </div>
                    )
                  })}
                </div>
              ) : (
                <div className="flex flex-col items-start justify-between gap-3 rounded-lg border border-dashed bg-muted/30 p-4 sm:flex-row sm:items-center">
                  <p className="text-muted-foreground text-xs">
                    Once the vendor accepts this offer, all 6 UK conveyancing milestones and the
                    Memorandum of Sale checklist become active.
                  </p>
                  {offer.status === "pending" && (
                    <Button onClick={handleAcceptOffer} size="xs">
                      <CheckCircle2Icon />
                      Accept & Create Sale
                    </Button>
                  )}
                </div>
              )}
            </section>

            <section className="flex flex-col gap-3 rounded-xl border bg-card p-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="font-medium text-foreground text-sm">
                    Special conditions & commercials
                  </h2>
                  <p className="text-muted-foreground text-xs">
                    Funding verification, agreed clauses, commission basis, and negotiator notes.
                  </p>
                </div>
                {!editingCommercials && (
                  <Button onClick={() => setEditingCommercials(true)} size="xs" variant="outline">
                    <PencilIcon />
                    Edit
                  </Button>
                )}
              </div>

              {offer.progression?.fallenThroughReason && (
                <div className="rounded-lg border border-destructive/30 bg-destructive/5 px-3.5 py-2.5 text-destructive text-xs">
                  <span className="font-medium">Fallen through reason: </span>
                  {offer.progression.fallenThroughReason}
                </div>
              )}

              {editingCommercials ? (
                <form className="flex flex-col gap-3" onSubmit={handleSaveCommercials}>
                  <Field>
                    <FieldLabel>Target completion date</FieldLabel>
                    <Input
                      onChange={(event) => setTargetDateInput(event.target.value)}
                      value={targetDateInput}
                    />
                  </Field>
                  <Field>
                    <FieldLabel>Special conditions</FieldLabel>
                    <Textarea
                      onChange={(event) => setConditionsInput(event.target.value)}
                      size="sm"
                      value={conditionsInput}
                    />
                  </Field>
                  <Field>
                    <FieldLabel>Negotiator notes</FieldLabel>
                    <Textarea
                      onChange={(event) => setNotesInput(event.target.value)}
                      size="sm"
                      value={notesInput}
                    />
                  </Field>
                  <div className="flex justify-end gap-2">
                    <Button
                      onClick={() => {
                        setConditionsInput(offer.specialConditions)
                        setTargetDateInput(offer.targetCompletionDate)
                        setNotesInput(offer.notes)
                        setEditingCommercials(false)
                      }}
                      size="xs"
                      type="button"
                      variant="outline"
                    >
                      Cancel
                    </Button>
                    <Button size="xs" type="submit">
                      <SaveIcon />
                      Save details
                    </Button>
                  </div>
                </form>
              ) : (
                <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
                  <div className="flex flex-col gap-1 rounded-lg border bg-muted/30 p-3">
                    <span className="font-medium text-muted-foreground uppercase tracking-wider text-[11px]">
                      Financing proof
                    </span>
                    <span className="text-foreground leading-relaxed">{offer.financingProof}</span>
                  </div>
                  <div className="flex flex-col gap-1 rounded-lg border bg-muted/30 p-3">
                    <span className="font-medium text-muted-foreground uppercase tracking-wider text-[11px]">
                      Agency commission
                    </span>
                    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 tabular-nums leading-relaxed">
                      <span className="text-foreground">
                        {formatPence(projectedFeePence)} + VAT ({formatPence(feeWithVatPence)}{" "}
                        gross)
                      </span>
                      <span className="text-muted-foreground text-xs">
                        {offer.progression
                          ? formatFeeStructure(offer.progression.fee)
                          : `${PROGRESSION_CONFIG.defaultFeePercent}% + VAT`}
                      </span>
                    </div>
                  </div>
                  <div className="flex flex-col gap-1 rounded-lg border bg-muted/30 p-3">
                    <span className="font-medium text-muted-foreground uppercase tracking-wider text-[11px]">
                      Special conditions
                    </span>
                    <span className="text-foreground leading-relaxed">
                      {offer.specialConditions}
                    </span>
                  </div>
                  <div className="flex flex-col gap-1 rounded-lg border bg-muted/30 p-3">
                    <span className="font-medium text-muted-foreground uppercase tracking-wider text-[11px]">
                      Case notes
                    </span>
                    <span className="text-foreground leading-relaxed">{offer.notes}</span>
                  </div>
                </div>
              )}
            </section>

            <RecordActivity
              empty="No offer activity logged yet."
              entries={activity.slice(0, OFFER_DETAIL_CONFIG.latestUpdatesLimit)}
              title="Latest activity"
            />
          </>
        )}

        {tab === "chain" && (
          <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-heading font-semibold text-foreground text-sm">
                  Sales chain progression
                </h2>
                <p className="text-muted-foreground text-xs">
                  Ordered from upper chain through subject instruction to lower chain buyers.
                </p>
              </div>
              <Button onClick={() => setAddChainOpen(true)} size="sm">
                <PlusIcon />
                Add chain link
              </Button>
            </div>

            {!offer.progression || offer.progression.chain.length === 0 ? (
              <Empty className="rounded-xl border bg-card py-14">
                <EmptyMedia variant="icon">
                  <Link2Icon />
                </EmptyMedia>
                <EmptyHeader>
                  <EmptyTitle>No chain links mapped yet</EmptyTitle>
                  <EmptyDescription>
                    Accept the offer or add upper and lower chain properties to track dependencies.
                  </EmptyDescription>
                </EmptyHeader>
                <Button onClick={() => setAddChainOpen(true)} size="sm">
                  <PlusIcon />
                  Add chain link
                </Button>
              </Empty>
            ) : (
              <ol className="flex flex-col gap-3">
                {offer.progression.chain.map((link, index) => {
                  const posMeta = CHAIN_POSITION_LABELS[link.position]
                  const isSubject = link.position === "subject"
                  const percent =
                    link.totalMilestones > 0
                      ? Math.round(
                          (link.completedMilestones / link.totalMilestones) *
                            OFFER_DETAIL_CONFIG.percentBase,
                        )
                      : 0
                  const contactInfo = chainContacts[link.id]
                  return (
                    <li
                      className={cn(
                        "flex flex-col gap-3 rounded-xl border bg-card p-4",
                        isSubject && "border-primary/40 ring-1 ring-primary/20",
                      )}
                      key={link.id}
                    >
                      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                        <div className="flex min-w-0 flex-1 flex-col gap-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <Badge size="sm" variant="secondary">
                              #{index + 1}
                            </Badge>
                            <StatusPill label={posMeta.label} tone={posMeta.tone} />
                            <span className="truncate font-medium text-foreground text-sm">
                              {link.address}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-muted-foreground text-xs">
                            <span>{link.agencyName}</span>
                            <span>{link.statusLabel}</span>
                            {contactInfo && <span>{contactInfo}</span>}
                          </div>
                        </div>

                        <div className="flex shrink-0 items-center gap-1.5">
                          <span className="me-1 font-medium text-foreground text-sm tabular-nums">
                            {link.pricePence > 0 ? formatPence(link.pricePence) : "Chain-free"}
                          </span>
                          <Button
                            aria-label="Move chain link up"
                            disabled={index === 0}
                            onClick={() => handleMoveChainLink(index, -1)}
                            size="icon-xs"
                            variant="outline"
                          >
                            <ArrowUpIcon />
                          </Button>
                          <Button
                            aria-label="Move chain link down"
                            disabled={index === (offer.progression?.chain.length ?? 0) - 1}
                            onClick={() => handleMoveChainLink(index, 1)}
                            size="icon-xs"
                            variant="outline"
                          >
                            <ArrowDownIcon />
                          </Button>
                          {!isSubject && (
                            <Button
                              aria-label="Remove chain link"
                              onClick={() => handleRemoveChainLink(link.id)}
                              size="icon-xs"
                              variant="ghost"
                            >
                              <Trash2Icon />
                            </Button>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-3">
                        <Progress className="flex-1" value={percent} />
                        <span className="shrink-0 text-muted-foreground text-xs tabular-nums">
                          {link.completedMilestones}/{link.totalMilestones} stages ({percent}%)
                        </span>
                      </div>
                    </li>
                  )
                })}
              </ol>
            )}
          </div>
        )}

        {tab === "parties" && (
          <div className="flex flex-col gap-4">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <section className="flex flex-col justify-between gap-4 rounded-xl border bg-card p-4">
                <div className="flex flex-col gap-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-medium text-muted-foreground text-xs uppercase tracking-wider">
                      <ScaleIcon className="size-3.5" />
                      Vendor&apos;s Solicitor
                    </span>
                    <Button onClick={() => openEditSolicitor("vendor")} size="xs" variant="ghost">
                      <PencilIcon />
                      Edit solicitor
                    </Button>
                  </div>
                  <div className="font-heading font-semibold text-base text-foreground">
                    {offer.vendorSolicitor.firmName}
                  </div>
                  <div className="flex flex-col gap-1 text-muted-foreground text-xs">
                    <span className="font-medium text-foreground">
                      {offer.vendorSolicitor.contactName}
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <MailIcon className="size-3.5 shrink-0" />
                      {offer.vendorSolicitor.email}
                    </span>
                    <span className="inline-flex items-center gap-1.5 tabular-nums">
                      <PhoneIcon className="size-3.5 shrink-0" />
                      {offer.vendorSolicitor.phone}
                    </span>
                  </div>
                </div>
                <div className="border-t pt-3">
                  <Button
                    className="w-full"
                    onClick={() => handleLogSolicitorChase("vendor")}
                    size="sm"
                    variant="outline"
                  >
                    <PhoneCallIcon />
                    Log solicitor chase
                  </Button>
                </div>
              </section>

              <section className="flex flex-col justify-between gap-4 rounded-xl border bg-card p-4">
                <div className="flex flex-col gap-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-medium text-muted-foreground text-xs uppercase tracking-wider">
                      <ScaleIcon className="size-3.5" />
                      Purchaser&apos;s Solicitor
                    </span>
                    <Button
                      onClick={() => openEditSolicitor("purchaser")}
                      size="xs"
                      variant="ghost"
                    >
                      <PencilIcon />
                      Edit solicitor
                    </Button>
                  </div>
                  <div className="font-heading font-semibold text-base text-foreground">
                    {offer.purchaserSolicitor.firmName}
                  </div>
                  <div className="flex flex-col gap-1 text-muted-foreground text-xs">
                    <span className="font-medium text-foreground">
                      {offer.purchaserSolicitor.contactName}
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <MailIcon className="size-3.5 shrink-0" />
                      {offer.purchaserSolicitor.email}
                    </span>
                    <span className="inline-flex items-center gap-1.5 tabular-nums">
                      <PhoneIcon className="size-3.5 shrink-0" />
                      {offer.purchaserSolicitor.phone}
                    </span>
                  </div>
                </div>
                <div className="border-t pt-3">
                  <Button
                    className="w-full"
                    onClick={() => handleLogSolicitorChase("purchaser")}
                    size="sm"
                    variant="outline"
                  >
                    <PhoneCallIcon />
                    Log solicitor chase
                  </Button>
                </div>
              </section>
            </div>

            <section className="flex flex-col gap-2 rounded-xl border bg-card p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-medium text-foreground text-sm">
                  Purchaser & subject property
                </h3>
                <Button
                  onClick={() => onOpenProperty(offer.propertyId)}
                  size="xs"
                  variant="outline"
                >
                  <Building2Icon />
                  Open property record
                </Button>
              </div>
              <div className="grid grid-cols-1 gap-2 text-xs sm:grid-cols-3">
                <div>
                  <span className="text-muted-foreground">Purchaser</span>
                  <div className="font-medium text-foreground">{offer.purchaserName}</div>
                  <div className="text-muted-foreground">{offer.purchaserEmail}</div>
                </div>
                <div>
                  <span className="text-muted-foreground">Buying position</span>
                  <div className="mt-1">
                    <StatusPill
                      label={BUYING_POSITION_META[offer.buyingPosition].label}
                      tone={BUYING_POSITION_META[offer.buyingPosition].tone}
                    />
                  </div>
                </div>
                <div>
                  <span className="text-muted-foreground">Funding verification</span>
                  <div className="text-foreground">{offer.financingProof}</div>
                </div>
              </div>
            </section>
          </div>
        )}

        {tab === "documents" && (
          <div className="flex flex-col gap-4">
            <div>
              <h2 className="font-heading font-semibold text-foreground text-sm">
                Sales & conveyancing documents
              </h2>
              <p className="text-muted-foreground text-xs">
                Generate formal agency letters, issue the Memorandum of Sale, and verify compliance
                packs.
              </p>
            </div>

            <div className="flex flex-col divide-y rounded-xl border bg-card">
              {resolvedDocuments.map((doc) => {
                const statusMeta = DOCUMENT_STATUS_META[doc.status]
                return (
                  <div
                    className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
                    key={doc.id}
                  >
                    <div className="flex min-w-0 flex-1 items-start gap-3">
                      <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                        <FileTextIcon className="size-4" />
                      </span>
                      <div className="flex min-w-0 flex-col gap-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-medium text-foreground text-sm">{doc.title}</span>
                          <StatusPill label={statusMeta.label} tone={statusMeta.tone} />
                        </div>
                        <p className="text-muted-foreground text-xs">{doc.description}</p>
                        <span className="text-muted-foreground text-xs tabular-nums">
                          {doc.updatedAt ? `Last updated ${doc.updatedAt}` : "Pending issue"}
                        </span>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      {doc.actionMode === "generate" ? (
                        <Button
                          onClick={() => handleDocumentAction(doc)}
                          size="xs"
                          variant={doc.status === "not_issued" ? "default" : "outline"}
                        >
                          <FilePlus2Icon />
                          {doc.status === "issued" ? "Re-issue" : "Generate"}
                        </Button>
                      ) : (
                        <Button
                          onClick={() => handleDocumentAction(doc)}
                          size="xs"
                          variant={doc.status === "received" ? "outline" : "default"}
                        >
                          <CheckCircle2Icon />
                          {doc.status === "received" ? "Re-verify" : "Mark received"}
                        </Button>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        )}

        {tab === "activity" && (
          <div className="flex flex-col gap-5">
            <section className="flex flex-col gap-3 rounded-xl border bg-card p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-medium text-foreground text-sm">Log progression update</h2>
                <div className="flex flex-wrap items-center gap-1">
                  {ACTIVITY_CATEGORIES.map((category) => (
                    <Button
                      key={category.id}
                      onClick={() => {
                        if (isActivityCategory(category.id)) {
                          setActivityCategory(category.id)
                        }
                      }}
                      size="xs"
                      type="button"
                      variant={activityCategory === category.id ? "secondary" : "ghost"}
                    >
                      {category.label}
                    </Button>
                  ))}
                </div>
              </div>
              <form className="flex flex-col gap-2.5" onSubmit={handleLogProgressionUpdate}>
                <Textarea
                  onChange={(event) => setActivityNote(event.target.value)}
                  placeholder="Log solicitor feedback, enquiry replies, survey updates, or exchange milestones..."
                  size="sm"
                  value={activityNote}
                />
                <div className="flex justify-end">
                  <Button disabled={activityNote.trim().length === 0} size="sm" type="submit">
                    <MessageSquarePlusIcon />
                    Save update
                  </Button>
                </div>
              </form>
            </section>

            <RecordActivity
              empty="No progression activity logged yet."
              entries={activity}
              title="All activity"
            />
          </div>
        )}
      </RecordOverview>

      <Dialog onOpenChange={setCounterOpen} open={counterOpen}>
        <DialogPopup>
          <DialogHeader>
            <DialogTitle>Log counter-offer</DialogTitle>
            <DialogDescription>
              Update the negotiated offer amount for {offer.propertyAddress} ({offer.reference}).
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCounterOffer}>
            <DialogPanel className="flex flex-col gap-4">
              <Field>
                <FieldLabel>Revised offer amount (£)</FieldLabel>
                <Input
                  onChange={(event) => setCounterAmountInput(event.target.value)}
                  required
                  value={counterAmountInput}
                />
              </Field>
              <Field>
                <FieldLabel>Negotiation notes</FieldLabel>
                <Textarea
                  onChange={(event) => setCounterNoteInput(event.target.value)}
                  placeholder="Vendor counter-proposal, revised fixtures, or completion window..."
                  size="sm"
                  value={counterNoteInput}
                />
              </Field>
            </DialogPanel>
            <DialogFooter>
              <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
              <Button type="submit">Save counter-offer</Button>
            </DialogFooter>
          </form>
        </DialogPopup>
      </Dialog>

      <ConfirmDialog
        confirmLabel="Decline offer"
        description={`Decline ${offer.purchaserName}'s offer of ${formatPence(offer.offerAmountPence)} on ${offer.propertyAddress}?`}
        destructive
        onConfirm={handleDeclineOffer}
        onOpenChange={setDeclineConfirmOpen}
        open={declineConfirmOpen}
        title="Decline sales offer"
      />

      <Dialog onOpenChange={setCompleteOpen} open={completeOpen}>
        <DialogPopup>
          <DialogHeader>
            <DialogTitle>Complete sale</DialogTitle>
            <DialogDescription>
              Confirm actual completion date for {offer.propertyAddress} to close all conveyancing
              milestones.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCompleteSale}>
            <DialogPanel className="flex flex-col gap-4">
              <Field>
                <FieldLabel>Actual completion date</FieldLabel>
                <Input
                  onChange={(event) => setCompletionDateInput(event.target.value)}
                  required
                  value={completionDateInput}
                />
              </Field>
            </DialogPanel>
            <DialogFooter>
              <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
              <Button type="submit">Confirm completion</Button>
            </DialogFooter>
          </form>
        </DialogPopup>
      </Dialog>

      <Dialog onOpenChange={setFallThroughOpen} open={fallThroughOpen}>
        <DialogPopup>
          <DialogHeader>
            <DialogTitle>Mark sale fallen through</DialogTitle>
            <DialogDescription>
              Record why {offer.propertyAddress} ({offer.reference}) collapsed during conveyancing.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleFallThrough}>
            <DialogPanel className="flex flex-col gap-4">
              <Field>
                <FieldLabel>Fallen-through reason</FieldLabel>
                <Textarea
                  onChange={(event) => setFallThroughReason(event.target.value)}
                  placeholder="e.g. Lower chain collapsed, adverse survey findings, mortgage declined..."
                  required
                  size="sm"
                  value={fallThroughReason}
                />
              </Field>
            </DialogPanel>
            <DialogFooter>
              <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
              <Button type="submit" variant="destructive">
                Mark fallen through
              </Button>
            </DialogFooter>
          </form>
        </DialogPopup>
      </Dialog>

      <Dialog
        onOpenChange={(open) => {
          if (!open) setMilestoneDialogKey(null)
        }}
        open={milestoneDialogKey !== null}
      >
        <DialogPopup>
          <DialogHeader>
            <DialogTitle>{activeMilestoneMeta?.label ?? "Update milestone"}</DialogTitle>
            <DialogDescription>
              Set a completion date or leave the date blank to log a solicitor chase note.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSaveMilestoneDetail}>
            <DialogPanel className="flex flex-col gap-4">
              <Field>
                <FieldLabel>Completion date (leave blank if still pending)</FieldLabel>
                <Input
                  onChange={(event) => setMilestoneDateInput(event.target.value)}
                  placeholder="e.g. 09 Dec 2026"
                  value={milestoneDateInput}
                />
              </Field>
              <Field>
                <FieldLabel>Chase or milestone note</FieldLabel>
                <Textarea
                  onChange={(event) => setMilestoneChaseNote(event.target.value)}
                  placeholder="Optional note recorded to the progression timeline..."
                  size="sm"
                  value={milestoneChaseNote}
                />
              </Field>
            </DialogPanel>
            <DialogFooter>
              <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
              <Button type="submit">Save milestone</Button>
            </DialogFooter>
          </form>
        </DialogPopup>
      </Dialog>

      <Dialog onOpenChange={setAddChainOpen} open={addChainOpen}>
        <DialogPopup>
          <DialogHeader>
            <DialogTitle>Add sales chain link</DialogTitle>
            <DialogDescription>
              Add a related upper or lower chain transaction to monitor completion risk.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleAddChainLink}>
            <DialogPanel className="flex flex-col gap-4">
              <Field>
                <FieldLabel>Chain position</FieldLabel>
                <Select
                  onValueChange={(value) => {
                    if (value && isExternalChainPosition(value)) {
                      setChainPosition(value)
                    }
                  }}
                  value={chainPosition}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectPopup>
                    {CHAIN_ADD_POSITIONS.map((item) => (
                      <SelectItem key={item.value} value={item.value}>
                        {item.label}
                      </SelectItem>
                    ))}
                  </SelectPopup>
                </Select>
              </Field>
              <Field>
                <FieldLabel>Property address</FieldLabel>
                <Input
                  onChange={(event) => setChainAddress(event.target.value)}
                  placeholder="e.g. 19 Cadogan Gardens, SW3"
                  required
                  value={chainAddress}
                />
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field>
                  <FieldLabel>Agreed price (£)</FieldLabel>
                  <Input
                    onChange={(event) => setChainPriceInput(event.target.value)}
                    placeholder="1950000"
                    value={chainPriceInput}
                  />
                </Field>
                <Field>
                  <FieldLabel>Selling agency</FieldLabel>
                  <Input
                    onChange={(event) => setChainAgency(event.target.value)}
                    placeholder="e.g. Sloane Residential"
                    value={chainAgency}
                  />
                </Field>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <Field>
                  <FieldLabel>Agency contact (optional)</FieldLabel>
                  <Input
                    onChange={(event) => setChainContact(event.target.value)}
                    placeholder="e.g. James Reid, 020 7946 0192"
                    value={chainContact}
                  />
                </Field>
                <Field>
                  <FieldLabel>Current stage</FieldLabel>
                  <Input
                    onChange={(event) => setChainStatusLabel(event.target.value)}
                    placeholder="Searches in progress"
                    value={chainStatusLabel}
                  />
                </Field>
              </div>
            </DialogPanel>
            <DialogFooter>
              <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
              <Button type="submit">Add chain link</Button>
            </DialogFooter>
          </form>
        </DialogPopup>
      </Dialog>

      <Dialog
        onOpenChange={(open) => {
          if (!open) setEditSolicitorSide(null)
        }}
        open={editSolicitorSide !== null}
      >
        <DialogPopup>
          <DialogHeader>
            <DialogTitle>
              Edit {editSolicitorSide === "vendor" ? "vendor's" : "purchaser's"} solicitor
            </DialogTitle>
            <DialogDescription>
              Update conveyancing firm and lead contact details for {offer.reference}.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSaveSolicitor}>
            <DialogPanel className="flex flex-col gap-4">
              <Field>
                <FieldLabel>Solicitor firm</FieldLabel>
                <Input
                  onChange={(event) => setSolicitorFirm(event.target.value)}
                  required
                  value={solicitorFirm}
                />
              </Field>
              <Field>
                <FieldLabel>Lead conveyancer</FieldLabel>
                <Input
                  onChange={(event) => setSolicitorContact(event.target.value)}
                  required
                  value={solicitorContact}
                />
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field>
                  <FieldLabel>Email</FieldLabel>
                  <Input
                    onChange={(event) => setSolicitorEmail(event.target.value)}
                    type="email"
                    value={solicitorEmail}
                  />
                </Field>
                <Field>
                  <FieldLabel>Phone</FieldLabel>
                  <Input
                    onChange={(event) => setSolicitorPhone(event.target.value)}
                    value={solicitorPhone}
                  />
                </Field>
              </div>
            </DialogPanel>
            <DialogFooter>
              <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
              <Button type="submit">Save solicitor</Button>
            </DialogFooter>
          </form>
        </DialogPopup>
      </Dialog>
    </>
  )
}

export interface SalesOfferDetailScreenProps {
  offerId: string
  onBack: () => void
  onOpenProperty: (propertyId: string) => void
}

export function SalesOfferDetailScreen({
  offerId,
  onBack,
  onOpenProperty,
}: SalesOfferDetailScreenProps): React.ReactElement {
  const { salesOffers, setSalesOffers } = useAgencyWorkflows()
  const offer = salesOffers.find((item) => item.id === offerId) ?? null

  if (!offer) {
    return (
      <div className="p-6">
        <Empty className="rounded-2xl border bg-card py-20">
          <EmptyMedia variant="icon">
            <HandshakeIcon />
          </EmptyMedia>
          <EmptyHeader>
            <EmptyTitle>Sales offer not found</EmptyTitle>
            <EmptyDescription>
              This offer or sales progression file may have been removed or the link is out of date.
            </EmptyDescription>
          </EmptyHeader>
          <Button onClick={onBack} size="sm">
            Back to Sales offers
          </Button>
        </Empty>
      </div>
    )
  }

  return (
    <SalesOfferDetailContent
      key={offer.id}
      offer={offer}
      onBack={onBack}
      onOpenProperty={onOpenProperty}
      onUpdateOffer={(updater) =>
        setSalesOffers((current) =>
          current.map((item) => (item.id === offer.id ? updater(item) : item)),
        )
      }
    />
  )
}
