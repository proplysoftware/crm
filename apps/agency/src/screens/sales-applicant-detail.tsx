import {
  ArchiveIcon,
  ArchiveRestoreIcon,
  ArrowUpRightIcon,
  CalendarDaysIcon,
  CheckCircle2Icon,
  HandshakeIcon,
  MailIcon,
  MessageSquareIcon,
  PauseCircleIcon,
  PhoneIcon,
  PlayCircleIcon,
  SaveIcon,
  SendIcon,
  ShieldAlertIcon,
  ShieldCheckIcon,
  ShieldQuestionIcon,
  SparklesIcon,
  UsersIcon,
  XIcon,
} from "lucide-react"
import type React from "react"
import { useMemo, useState } from "react"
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
import { formatPence, INITIAL_PROPERTIES, type PropertyRecord } from "../data/properties"
import {
  AGENCY_STAFF,
  AML_STATUS_META,
  type AmlStatus,
  BUYING_POSITION_META,
  BUYING_POSITIONS,
  type BuyingPosition,
  FINANCING_STATUS_META,
  FINANCING_STATUSES,
  type FinancingStatus,
  type GdprConsents,
  MATCH_STATE_META,
  type MatchState,
  type SalesApplicantRecord,
} from "../data/sales-applicants"
import { OFFER_STATUS_META, type SalesOfferRecord } from "../data/sales-offers"
import { useAgencyWorkflows } from "../state/agency-store"

type ApplicantDetailTab = "overview" | "matches" | "compliance" | "activity"
type MatchFilter = "all" | MatchState
type UpdateChannel = "note" | "call" | "email" | "sms"

const APPLICANT_DETAIL_CONFIG = {
  pencePerPound: 100,
  percentComplete: 100,
  percentInProgress: 50,
  percentPending: 0,
  latestUpdatesLimit: 4,
  maxBedroomsInput: 10,
  offerReferenceBase: 4030,
  todayLabel: "09 Dec 2026",
  defaultViewingDate: "12 Dec 2026",
  defaultViewingTime: "14:00",
  defaultTargetCompletion: "26 Mar 2027",
} as const

const UPDATE_CHANNELS: readonly { id: UpdateChannel; label: string; summaryPrefix: string }[] = [
  { id: "note", label: "Note", summaryPrefix: "Case note logged" },
  { id: "call", label: "Call", summaryPrefix: "Telephone call logged" },
  { id: "email", label: "Email", summaryPrefix: "Email correspondence logged" },
  { id: "sms", label: "SMS", summaryPrefix: "SMS update logged" },
] as const

const GDPR_CHANNEL_META: readonly {
  key: keyof GdprConsents
  label: string
  description: string
  destructive?: boolean
}[] = [
  {
    key: "email",
    label: "Email alerts & property matches",
    description: "Receive matched property particulars, brochures, and market updates by email.",
  },
  {
    key: "sms",
    label: "SMS notifications",
    description:
      "Receive viewing confirmations, reminders, and urgent price change alerts via SMS.",
  },
  {
    key: "phone",
    label: "Telephone contact",
    description: "Negotiator may call regarding new instructions, viewings, and offer updates.",
  },
  {
    key: "post",
    label: "Postal mailings",
    description: "Printed brochures and private client catalogues sent by post.",
  },
  {
    key: "doNotEmail",
    label: "Do Not Email suppression",
    description: "Hard block on all automated and manual marketing emails under UK GDPR.",
    destructive: true,
  },
] as const

const SALE_PROPERTIES = INITIAL_PROPERTIES.filter((property) => property.kind === "sale")

const UNKNOWN_DATE = "—"

function isApplicantDetailTab(value: string): value is ApplicantDetailTab {
  return (
    value === "overview" || value === "matches" || value === "compliance" || value === "activity"
  )
}

function isBuyingPosition(value: string): value is BuyingPosition {
  return BUYING_POSITIONS.some((position) => position === value)
}

function isFinancingStatus(value: string): value is FinancingStatus {
  return FINANCING_STATUSES.some((status) => status === value)
}

function isUpdateChannel(value: string): value is UpdateChannel {
  return UPDATE_CHANNELS.some((channel) => channel.id === value)
}

function initialsOf(name: string): string {
  return name
    .split(" ")
    .filter((part) => /^[A-Za-z]/.test(part))
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("")
}

function findPropertyById(propertyId: string): PropertyRecord | undefined {
  return INITIAL_PROPERTIES.find((property) => property.id === propertyId)
}

function detectApplicantSource(applicant: SalesApplicantRecord): string {
  const joined = applicant.timeline.map((entry) => entry.summary.toLowerCase()).join(" ")
  if (joined.includes("portal")) return "Portal enquiry"
  if (joined.includes("video")) return "Relocation desk"
  return "Direct registration"
}

function hasViewingOrOfferActivity(
  applicant: SalesApplicantRecord,
  linkedOffers: SalesOfferRecord[],
): boolean {
  if (linkedOffers.length > 0) return true
  return applicant.timeline.some((entry) => {
    const text = entry.summary.toLowerCase()
    return text.includes("viewed") || text.includes("viewing") || text.includes("offer")
  })
}

function buildReadinessMilestones(
  applicant: SalesApplicantRecord,
  linkedOffers: SalesOfferRecord[],
): RecordMilestone[] {
  const criteriaSet = applicant.maxBudgetPence > 0 && applicant.targetAreas.length > 0
  const financingVerified =
    applicant.financingStatus === "cash_verified" || applicant.financingStatus === "aip_confirmed"
  const financingInProgress = applicant.financingStatus === "broker_instructed"
  const amlVerified = applicant.amlStatus === "verified"
  const amlInProgress = applicant.amlStatus === "pending" || applicant.amlStatus === "refer"
  const sentMatch = applicant.matches.find((match) => match.matchState === "sent")
  const hasUnsentMatches = applicant.matches.some((match) => match.matchState === "new")
  const viewingOrOffer = hasViewingOrOfferActivity(applicant, linkedOffers)

  return [
    {
      id: "criteria",
      name: "Buying criteria set",
      date: criteriaSet ? applicant.registeredAt : UNKNOWN_DATE,
      done: criteriaSet
        ? APPLICANT_DETAIL_CONFIG.percentComplete
        : APPLICANT_DETAIL_CONFIG.percentPending,
    },
    {
      id: "financing",
      name: "Financing verified",
      date: financingVerified ? applicant.registeredAt : UNKNOWN_DATE,
      done: financingVerified
        ? APPLICANT_DETAIL_CONFIG.percentComplete
        : financingInProgress
          ? APPLICANT_DETAIL_CONFIG.percentInProgress
          : APPLICANT_DETAIL_CONFIG.percentPending,
    },
    {
      id: "aml",
      name: "AML & ID verified",
      date: applicant.amlCheckedAt ?? UNKNOWN_DATE,
      done: amlVerified
        ? APPLICANT_DETAIL_CONFIG.percentComplete
        : amlInProgress
          ? APPLICANT_DETAIL_CONFIG.percentInProgress
          : APPLICANT_DETAIL_CONFIG.percentPending,
    },
    {
      id: "matches",
      name: "Matched stock sent",
      date: sentMatch?.sentAt ?? UNKNOWN_DATE,
      done: sentMatch
        ? APPLICANT_DETAIL_CONFIG.percentComplete
        : hasUnsentMatches
          ? APPLICANT_DETAIL_CONFIG.percentInProgress
          : APPLICANT_DETAIL_CONFIG.percentPending,
    },
    {
      id: "engagement",
      name: "Viewing or offer active",
      date: viewingOrOffer ? applicant.lastContactedAt : UNKNOWN_DATE,
      done: viewingOrOffer
        ? APPLICANT_DETAIL_CONFIG.percentComplete
        : APPLICANT_DETAIL_CONFIG.percentPending,
    },
  ]
}

function computeReadinessPercent(milestones: RecordMilestone[]): number {
  if (milestones.length === 0) return 0
  const sum = milestones.reduce((total, item) => total + item.done, 0)
  return Math.round(sum / milestones.length)
}

function getNextUpRecommendation(
  applicant: SalesApplicantRecord,
  linkedOffers: SalesOfferRecord[],
): { heading: string; body: string } {
  if (applicant.recordStatus === "archived") {
    return {
      heading: "Archived record",
      body: "Restore this applicant if they re-enter the market.",
    }
  }
  if (applicant.requirementStatus === "inactive") {
    return {
      heading: "Requirement paused",
      body: `Schedule a re-engagement call with ${applicant.assignedUser.name} before reactivating alerts.`,
    }
  }
  if (applicant.amlStatus === "refer") {
    return {
      heading: "AML referral open",
      body: "Resolve enhanced due diligence documents before submitting a formal offer.",
    }
  }
  if (
    applicant.financingStatus === "pending_aip" ||
    applicant.financingStatus === "broker_instructed"
  ) {
    return {
      heading: "Chase financing proof",
      body: `Obtain Agreement in Principle or proof of funds to qualify ${applicant.firstName} for viewings.`,
    }
  }
  if (applicant.amlStatus !== "verified") {
    return {
      heading: "Complete AML check",
      body: "Run electronic KYC verification so buyer is cleared ahead of offer negotiation.",
    }
  }
  const unsentCount = applicant.matches.filter((match) => match.matchState === "new").length
  if (unsentCount > 0) {
    return {
      heading: `Send ${unsentCount} unsent match${unsentCount === 1 ? "" : "es"}`,
      body: "Issue matched property particulars and invite buyer to book accompanied viewings.",
    }
  }
  if (linkedOffers.length > 0) {
    const latestOffer = linkedOffers[0]
    if (latestOffer) {
      return {
        heading: "Active offer in progress",
        body: `Follow up ${latestOffer.reference} on ${latestOffer.propertyAddress} (${OFFER_STATUS_META[latestOffer.status].label}).`,
      }
    }
  }
  return {
    heading: "Follow up viewings",
    body: `Contact ${applicant.firstName} to gather feedback or invite an offer on sent stock.`,
  }
}

function buildProperties(applicant: SalesApplicantRecord): RecordProperty[] {
  const positionMeta = BUYING_POSITION_META[applicant.buyingPosition]
  const financeMeta = FINANCING_STATUS_META[applicant.financingStatus]
  const statusLabel =
    applicant.recordStatus === "archived"
      ? "Archived"
      : applicant.requirementStatus === "active"
        ? "Active"
        : "Inactive"
  const statusTone =
    applicant.recordStatus === "archived"
      ? "neutral"
      : applicant.requirementStatus === "active"
        ? "success"
        : "warning"

  return [
    { label: "Status", value: <StatusPill label={statusLabel} tone={statusTone} /> },
    {
      label: "Position",
      value: <StatusPill label={positionMeta.label} tone={positionMeta.tone} />,
    },
    {
      label: "Financing",
      value: <StatusDot label={financeMeta.label} tone={financeMeta.tone} />,
    },
    {
      label: "Max budget",
      value: <span className="tabular-nums">{formatPence(applicant.maxBudgetPence)}</span>,
    },
    {
      label: "Min beds",
      value: <span className="tabular-nums">{applicant.minBedrooms}+ bedrooms</span>,
    },
    {
      label: "Negotiator",
      value: (
        <>
          <RecordPerson initials={applicant.assignedUser.initials} tone={applicant.accentTone} />
          <span className="truncate">{applicant.assignedUser.name}</span>
        </>
      ),
    },
    {
      label: "Branch",
      value: (
        <span className="inline-flex h-6 items-center rounded-md border px-2 text-xs">
          {applicant.branchName}
        </span>
      ),
    },
    {
      label: "Source",
      value: <span className="text-xs">{detectApplicantSource(applicant)}</span>,
    },
  ]
}

function buildSummary(applicant: SalesApplicantRecord): string {
  const position = BUYING_POSITION_META[applicant.buyingPosition].label
  const areas = applicant.targetAreas.join(", ")
  return `${position} seeking ${applicant.minBedrooms}+ bed ${applicant.preferredTypes.join(" or ").toLowerCase()} in ${areas} (${formatPence(applicant.minBudgetPence)} – ${formatPence(applicant.maxBudgetPence)}). ${applicant.financingDetail}.`
}

function buildActivity(applicant: SalesApplicantRecord): RecordActivityEntry[] {
  return applicant.timeline.map((entry) => ({
    id: entry.id,
    who: entry.user,
    initials: initialsOf(entry.user),
    tone: applicant.accentTone,
    text: entry.summary.charAt(0).toLowerCase() + entry.summary.slice(1),
    detail: entry.detail,
    time: entry.when,
  }))
}

function showApplicantToast(title: string, description?: string): void {
  toastManager.add({ title, description, type: "success" })
}

function SalesApplicantDetailContent({
  applicant,
  linkedOffers,
  onBack,
  onOpenProperty,
  onOpenOffer,
  onUpdateApplicant,
  onCreateOffer,
}: {
  applicant: SalesApplicantRecord
  linkedOffers: SalesOfferRecord[]
  onBack: () => void
  onOpenProperty: (propertyId: string) => void
  onOpenOffer?: (offerId: string) => void
  onUpdateApplicant: (updater: (current: SalesApplicantRecord) => SalesApplicantRecord) => void
  onCreateOffer: (offer: SalesOfferRecord) => void
}): React.ReactElement {
  const [tab, setTab] = useState<ApplicantDetailTab>("overview")
  const [matchFilter, setMatchFilter] = useState<MatchFilter>("all")
  const [archiveConfirmOpen, setArchiveConfirmOpen] = useState(false)

  const [minBudgetInput, setMinBudgetInput] = useState(() =>
    String(Math.round(applicant.minBudgetPence / APPLICANT_DETAIL_CONFIG.pencePerPound)),
  )
  const [maxBudgetInput, setMaxBudgetInput] = useState(() =>
    String(Math.round(applicant.maxBudgetPence / APPLICANT_DETAIL_CONFIG.pencePerPound)),
  )
  const [minBedsInput, setMinBedsInput] = useState(() => String(applicant.minBedrooms))
  const [buyingPositionInput, setBuyingPositionInput] = useState<BuyingPosition>(
    applicant.buyingPosition,
  )
  const [financingStatusInput, setFinancingStatusInput] = useState<FinancingStatus>(
    applicant.financingStatus,
  )
  const [financingDetailInput, setFinancingDetailInput] = useState(applicant.financingDetail)
  const [notesInput, setNotesInput] = useState(applicant.notes)

  const defaultPropertyId =
    applicant.matches.find((match) => match.matchState !== "dismissed")?.propertyId ??
    SALE_PROPERTIES[0]?.id ??
    "prop-01"

  const [viewingDialogOpen, setViewingDialogOpen] = useState(false)
  const [viewingPropertyId, setViewingPropertyId] = useState(defaultPropertyId)
  const [viewingDate, setViewingDate] = useState<string>(APPLICANT_DETAIL_CONFIG.defaultViewingDate)
  const [viewingTime, setViewingTime] = useState<string>(APPLICANT_DETAIL_CONFIG.defaultViewingTime)
  const [viewingNegotiator, setViewingNegotiator] = useState(applicant.assignedUser.name)
  const [viewingAccompanied, setViewingAccompanied] = useState(true)

  const [offerDialogOpen, setOfferDialogOpen] = useState(false)
  const [offerPropertyId, setOfferPropertyId] = useState(defaultPropertyId)
  const [offerAmountInput, setOfferAmountInput] = useState(() => {
    const prop = findPropertyById(defaultPropertyId)
    return prop
      ? String(Math.round(prop.pricePence / APPLICANT_DETAIL_CONFIG.pencePerPound))
      : String(Math.round(applicant.maxBudgetPence / APPLICANT_DETAIL_CONFIG.pencePerPound))
  })
  const [offerTargetCompletion, setOfferTargetCompletion] = useState<string>(
    APPLICANT_DETAIL_CONFIG.defaultTargetCompletion,
  )
  const [offerConditions, setOfferConditions] = useState("")

  const [updateChannel, setUpdateChannel] = useState<UpdateChannel>("note")
  const [updateText, setUpdateText] = useState("")

  const milestones = useMemo(
    () => buildReadinessMilestones(applicant, linkedOffers),
    [applicant, linkedOffers],
  )
  const readiness = computeReadinessPercent(milestones)
  const completedMilestones = milestones.filter(
    (item) => item.done === APPLICANT_DETAIL_CONFIG.percentComplete,
  ).length
  const nextUp = getNextUpRecommendation(applicant, linkedOffers)
  const activity = useMemo(() => buildActivity(applicant), [applicant])

  const unsentCount = applicant.matches.filter((match) => match.matchState === "new").length
  const sentCount = applicant.matches.filter((match) => match.matchState === "sent").length
  const dismissedCount = applicant.matches.filter(
    (match) => match.matchState === "dismissed",
  ).length

  const filteredMatches = useMemo(() => {
    if (matchFilter === "all") return applicant.matches
    return applicant.matches.filter((match) => match.matchState === matchFilter)
  }, [applicant.matches, matchFilter])

  const criteriaDirty =
    Number(minBudgetInput.replaceAll(/[^0-9]/g, "")) * APPLICANT_DETAIL_CONFIG.pencePerPound !==
      applicant.minBudgetPence ||
    Number(maxBudgetInput.replaceAll(/[^0-9]/g, "")) * APPLICANT_DETAIL_CONFIG.pencePerPound !==
      applicant.maxBudgetPence ||
    Number(minBedsInput) !== applicant.minBedrooms ||
    buyingPositionInput !== applicant.buyingPosition ||
    financingStatusInput !== applicant.financingStatus ||
    financingDetailInput !== applicant.financingDetail ||
    notesInput !== applicant.notes

  function openBookViewingForProperty(propertyId?: string): void {
    if (propertyId) {
      setViewingPropertyId(propertyId)
    }
    setViewingDialogOpen(true)
  }

  function handlePropertyChangeForOffer(propertyId: string): void {
    setOfferPropertyId(propertyId)
    const selectedProperty = findPropertyById(propertyId)
    if (selectedProperty) {
      setOfferAmountInput(
        String(Math.round(selectedProperty.pricePence / APPLICANT_DETAIL_CONFIG.pencePerPound)),
      )
    }
  }

  function handleSaveCriteria(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault()
    const parsedMin = Number(minBudgetInput.replaceAll(/[^0-9]/g, ""))
    const parsedMax = Number(maxBudgetInput.replaceAll(/[^0-9]/g, ""))
    const nextMinPence =
      parsedMin > 0 ? parsedMin * APPLICANT_DETAIL_CONFIG.pencePerPound : applicant.minBudgetPence
    const nextMaxPence =
      parsedMax > 0
        ? Math.max(nextMinPence, parsedMax * APPLICANT_DETAIL_CONFIG.pencePerPound)
        : Math.max(nextMinPence, applicant.maxBudgetPence)
    const nextBeds = Math.max(
      1,
      Math.min(
        APPLICANT_DETAIL_CONFIG.maxBedroomsInput,
        Number(minBedsInput) || applicant.minBedrooms,
      ),
    )

    onUpdateApplicant((current) => ({
      ...current,
      minBudgetPence: nextMinPence,
      maxBudgetPence: nextMaxPence,
      minBedrooms: nextBeds,
      buyingPosition: buyingPositionInput,
      financingStatus: financingStatusInput,
      financingDetail: financingDetailInput.trim() || current.financingDetail,
      notes: notesInput.trim(),
      lastContactedAt: "Just now",
      timeline: [
        {
          id: `at-crit-${Date.now()}`,
          summary: "Buying criteria & financing updated",
          detail: `${BUYING_POSITION_META[buyingPositionInput].label}, ${formatPence(nextMinPence)} – ${formatPence(nextMaxPence)}, ${nextBeds}+ bed`,
          user: current.assignedUser.name,
          when: "Just now",
        },
        ...current.timeline,
      ],
    }))
    showApplicantToast("Criteria saved", `${applicant.fullName} requirement updated`)
  }

  function handleResetCriteria(): void {
    setMinBudgetInput(
      String(Math.round(applicant.minBudgetPence / APPLICANT_DETAIL_CONFIG.pencePerPound)),
    )
    setMaxBudgetInput(
      String(Math.round(applicant.maxBudgetPence / APPLICANT_DETAIL_CONFIG.pencePerPound)),
    )
    setMinBedsInput(String(applicant.minBedrooms))
    setBuyingPositionInput(applicant.buyingPosition)
    setFinancingStatusInput(applicant.financingStatus)
    setFinancingDetailInput(applicant.financingDetail)
    setNotesInput(applicant.notes)
  }

  function handleBookViewing(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault()
    const property = findPropertyById(viewingPropertyId)
    const address = property?.displayAddress ?? viewingPropertyId
    const dateLabel = viewingDate.trim() || APPLICANT_DETAIL_CONFIG.defaultViewingDate
    const timeLabel = viewingTime.trim() || APPLICANT_DETAIL_CONFIG.defaultViewingTime

    onUpdateApplicant((current) => {
      const hasMatch = current.matches.some((match) => match.propertyId === viewingPropertyId)
      const nextMatches = hasMatch
        ? current.matches.map((match) =>
            match.propertyId === viewingPropertyId && match.matchState === "new"
              ? {
                  ...match,
                  matchState: "sent" as const,
                  sentAt: APPLICANT_DETAIL_CONFIG.todayLabel,
                }
              : match,
          )
        : current.matches

      return {
        ...current,
        matches: nextMatches,
        lastContactedAt: "Just now",
        timeline: [
          {
            id: `at-view-${Date.now()}`,
            summary: `Viewing booked at ${address}`,
            detail: `${dateLabel} at ${timeLabel}, ${viewingAccompanied ? "accompanied" : "unaccompanied"} (${viewingNegotiator})`,
            user: viewingNegotiator,
            when: "Just now",
          },
          ...current.timeline,
        ],
      }
    })
    showApplicantToast("Viewing booked", `${address} on ${dateLabel} at ${timeLabel}`)
    setViewingDialogOpen(false)
  }

  function handleLogOffer(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault()
    const property = findPropertyById(offerPropertyId) ?? SALE_PROPERTIES[0]
    if (!property) return

    const parsedAmount = Number(offerAmountInput.replaceAll(/[^0-9]/g, ""))
    const amountPence =
      parsedAmount > 0 ? parsedAmount * APPLICANT_DETAIL_CONFIG.pencePerPound : property.pricePence
    const offerId = `ofr-app-${Date.now()}`
    const offerRef = `OFR-${APPLICANT_DETAIL_CONFIG.offerReferenceBase + linkedOffers.length + (Date.now() % 90)}`

    const createdOffer: SalesOfferRecord = {
      id: offerId,
      reference: offerRef,
      propertyId: property.id,
      propertyRef: property.reference,
      propertyAddress: property.displayAddress,
      postcode: property.postcode,
      branchId: property.branchId,
      branchName: property.branchName,
      status: "pending",
      offerAmountPence: amountPence,
      askingPricePence: property.pricePence,
      purchaserName: applicant.fullName,
      purchaserEmail: applicant.email,
      buyingPosition: applicant.buyingPosition,
      financingProof: applicant.financingDetail,
      submittedAt: APPLICANT_DETAIL_CONFIG.todayLabel,
      targetCompletionDate:
        offerTargetCompletion.trim() || APPLICANT_DETAIL_CONFIG.defaultTargetCompletion,
      vendorSolicitor: {
        firmName: "Solicitor TBC",
        contactName: "To be confirmed",
        email: "conveyancing@vendor-solicitor.co.uk",
        phone: "020 7946 0100",
      },
      purchaserSolicitor: {
        firmName: "Solicitor TBC",
        contactName: "To be confirmed",
        email: "conveyancing@buyer-solicitor.co.uk",
        phone: "020 7946 0200",
      },
      specialConditions: offerConditions.trim() || "Standard subject to contract terms.",
      notes: `Offer logged from applicant case ${applicant.reference}.`,
      assignedUser: applicant.assignedUser,
      progression: null,
      timeline: [
        {
          id: `ot-app-${Date.now()}`,
          summary: `Offer submitted at ${formatPence(amountPence)}`,
          detail: `${applicant.fullName} (${applicant.reference}), ${BUYING_POSITION_META[applicant.buyingPosition].label}`,
          user: applicant.assignedUser.name,
          when: "Just now",
        },
      ],
    }

    onCreateOffer(createdOffer)
    onUpdateApplicant((current) => ({
      ...current,
      lastContactedAt: "Just now",
      timeline: [
        {
          id: `at-offer-${Date.now()}`,
          summary: `Offer logged on ${property.displayAddress}`,
          detail: `${formatPence(amountPence)} (${offerRef}), ${offerConditions.trim() || "Subject to contract"}`,
          user: current.assignedUser.name,
          when: "Just now",
        },
        ...current.timeline,
      ],
    }))

    toastManager.add({
      title: `Offer logged (${offerRef})`,
      description: `${property.displayAddress} at ${formatPence(amountPence)}`,
      type: "success",
      actionProps: onOpenOffer
        ? {
            children: "Open offer",
            onClick: () => onOpenOffer(offerId),
          }
        : undefined,
    })

    setOfferConditions("")
    setOfferDialogOpen(false)
  }

  function handleToggleRequirement(): void {
    const nextStatus = applicant.requirementStatus === "active" ? "inactive" : "active"
    onUpdateApplicant((current) => ({
      ...current,
      requirementStatus: nextStatus,
      lastContactedAt: "Just now",
      timeline: [
        {
          id: `at-req-${Date.now()}`,
          summary: `Requirement marked ${nextStatus}`,
          detail:
            nextStatus === "active"
              ? "Re-enabled for automatic stock matching and alerts"
              : "Paused from automatic property matching",
          user: current.assignedUser.name,
          when: "Just now",
        },
        ...current.timeline,
      ],
    }))
    showApplicantToast(
      applicant.fullName,
      nextStatus === "active" ? "Marked active" : "Marked inactive",
    )
  }

  function handleConfirmArchiveToggle(): void {
    const nextRecordStatus = applicant.recordStatus === "archived" ? "in_use" : "archived"
    onUpdateApplicant((current) => ({
      ...current,
      recordStatus: nextRecordStatus,
      requirementStatus: nextRecordStatus === "archived" ? "inactive" : current.requirementStatus,
      lastContactedAt: "Just now",
      timeline: [
        {
          id: `at-arc-${Date.now()}`,
          summary: nextRecordStatus === "archived" ? "Applicant archived" : "Applicant restored",
          detail:
            nextRecordStatus === "archived"
              ? "Moved out of active buyer list"
              : "Returned to active sales workspace",
          user: current.assignedUser.name,
          when: "Just now",
        },
        ...current.timeline,
      ],
    }))
    showApplicantToast(
      applicant.fullName,
      nextRecordStatus === "archived" ? "Applicant archived" : "Applicant restored",
    )
  }

  function handleSendSingleMatch(propertyId: string): void {
    const property = findPropertyById(propertyId)
    const label = property?.displayAddress ?? propertyId
    onUpdateApplicant((current) => ({
      ...current,
      lastContactedAt: "Just now",
      matches: current.matches.map((match) =>
        match.propertyId === propertyId
          ? { ...match, matchState: "sent", sentAt: APPLICANT_DETAIL_CONFIG.todayLabel }
          : match,
      ),
      timeline: [
        {
          id: `at-send-${Date.now()}`,
          summary: `Matched property details sent`,
          detail: label,
          user: current.assignedUser.name,
          when: "Just now",
        },
        ...current.timeline,
      ],
    }))
    showApplicantToast("Match sent", `Particulars for ${label} sent to ${applicant.fullName}`)
  }

  function handleSendAllNewMatches(): void {
    const unsent = applicant.matches.filter((match) => match.matchState === "new")
    if (unsent.length === 0) return
    const labels = unsent
      .map((match) => findPropertyById(match.propertyId)?.displayAddress ?? match.propertyId)
      .join(", ")

    onUpdateApplicant((current) => ({
      ...current,
      lastContactedAt: "Just now",
      matches: current.matches.map((match) =>
        match.matchState === "new"
          ? { ...match, matchState: "sent", sentAt: APPLICANT_DETAIL_CONFIG.todayLabel }
          : match,
      ),
      timeline: [
        {
          id: `at-sendall-${Date.now()}`,
          summary: `Sent ${unsent.length} matched propert${unsent.length === 1 ? "y" : "ies"}`,
          detail: labels,
          user: current.assignedUser.name,
          when: "Just now",
        },
        ...current.timeline,
      ],
    }))
    showApplicantToast(
      `Sent ${unsent.length} match${unsent.length === 1 ? "" : "es"}`,
      `Emailed property particulars to ${applicant.fullName}`,
    )
  }

  function handleMatchStateToggle(propertyId: string, nextState: MatchState): void {
    const property = findPropertyById(propertyId)
    const label = property?.displayAddress ?? propertyId
    onUpdateApplicant((current) => ({
      ...current,
      matches: current.matches.map((match) =>
        match.propertyId === propertyId ? { ...match, matchState: nextState } : match,
      ),
      timeline: [
        {
          id: `at-mstate-${Date.now()}`,
          summary:
            nextState === "dismissed" ? `Match dismissed: ${label}` : `Match restored: ${label}`,
          detail:
            nextState === "dismissed"
              ? "Excluded from active property match queue"
              : "Returned to unsent matches queue",
          user: current.assignedUser.name,
          when: "Just now",
        },
        ...current.timeline,
      ],
    }))
    showApplicantToast(nextState === "dismissed" ? "Match dismissed" : "Match restored", label)
  }

  function handleSetAmlStatus(nextStatus: AmlStatus): void {
    const summaryMap: Record<AmlStatus, string> = {
      pending: "AML electronic KYC check initiated",
      verified: "AML identity & source-of-funds verified",
      refer: "AML flagged for enhanced due diligence",
      not_started: "AML verification reset",
    }
    const detailMap: Record<AmlStatus, string> = {
      pending: "Passport, address verification, and PEP/sanctions screening requested",
      verified: "Electronic KYC cleared with no PEP or sanctions hits",
      refer: "Referred to Money Laundering Reporting Officer for UBO & funds review",
      not_started: "Check returned to not started",
    }

    onUpdateApplicant((current) => ({
      ...current,
      amlStatus: nextStatus,
      amlCheckedAt: nextStatus === "not_started" ? null : APPLICANT_DETAIL_CONFIG.todayLabel,
      lastContactedAt: "Just now",
      timeline: [
        {
          id: `at-aml-${Date.now()}`,
          summary: summaryMap[nextStatus],
          detail: detailMap[nextStatus],
          user: "Hannah Brooks",
          when: "Just now",
        },
        ...current.timeline,
      ],
    }))
    showApplicantToast(
      `AML status: ${AML_STATUS_META[nextStatus].label}`,
      `${applicant.fullName} compliance updated`,
    )
  }

  function handleToggleGdpr(key: keyof GdprConsents, checked: boolean): void {
    const channelMeta = GDPR_CHANNEL_META.find((item) => item.key === key)
    const label = channelMeta?.label ?? key

    onUpdateApplicant((current) => {
      const nextGdpr: GdprConsents = {
        ...current.gdpr,
        [key]: checked,
        ...(key === "doNotEmail" && checked ? { email: false } : {}),
        ...(key === "email" && checked ? { doNotEmail: false } : {}),
      }
      return {
        ...current,
        gdpr: nextGdpr,
        lastContactedAt: "Just now",
        timeline: [
          {
            id: `at-gdpr-${Date.now()}`,
            summary: `GDPR consent updated: ${label}`,
            detail: checked ? "Enabled by negotiator" : "Disabled by negotiator",
            user: current.assignedUser.name,
            when: "Just now",
          },
          ...current.timeline,
        ],
      }
    })
    showApplicantToast("GDPR preference saved", `${label}: ${checked ? "On" : "Off"}`)
  }

  function handleLogCaseUpdate(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault()
    const trimmed = updateText.trim()
    if (!trimmed) return
    const channelMeta =
      UPDATE_CHANNELS.find((channel) => channel.id === updateChannel) ?? UPDATE_CHANNELS[0]

    onUpdateApplicant((current) => ({
      ...current,
      lastContactedAt: "Just now",
      timeline: [
        {
          id: `at-upd-${Date.now()}`,
          summary: channelMeta?.summaryPrefix ?? "Case note logged",
          detail: trimmed,
          user: current.assignedUser.name,
          when: "Just now",
        },
        ...current.timeline,
      ],
    }))
    setUpdateText("")
    showApplicantToast("Activity logged", `${channelMeta?.label ?? "Note"} added to case timeline`)
  }

  const positionMeta = BUYING_POSITION_META[applicant.buyingPosition]
  const amlMeta = AML_STATUS_META[applicant.amlStatus]
  const recordStatusLabel =
    applicant.recordStatus === "archived"
      ? "Archived"
      : applicant.requirementStatus === "active"
        ? "Active"
        : "Inactive"
  const recordStatusTone =
    applicant.recordStatus === "archived"
      ? "neutral"
      : applicant.requirementStatus === "active"
        ? "success"
        : "warning"

  return (
    <>
      <RecordOverview
        actions={
          <>
            <Button onClick={() => openBookViewingForProperty()} size="sm" variant="outline">
              <CalendarDaysIcon />
              Book viewing
            </Button>
            <Button onClick={() => setOfferDialogOpen(true)} size="sm">
              <HandshakeIcon />
              Log offer
            </Button>
            {applicant.recordStatus === "in_use" && (
              <Button onClick={handleToggleRequirement} size="sm" variant="outline">
                {applicant.requirementStatus === "active" ? (
                  <PauseCircleIcon />
                ) : (
                  <PlayCircleIcon />
                )}
                {applicant.requirementStatus === "active" ? "Mark inactive" : "Mark active"}
              </Button>
            )}
            <Button
              aria-label={
                applicant.recordStatus === "archived" ? "Restore applicant" : "Archive applicant"
              }
              onClick={() => setArchiveConfirmOpen(true)}
              size="icon-sm"
              variant="outline"
            >
              {applicant.recordStatus === "archived" ? <ArchiveRestoreIcon /> : <ArchiveIcon />}
            </Button>
          </>
        }
        activeTab={tab}
        asideFooter={
          <>
            <div className="mb-1 flex flex-col gap-0.5">
              <span className="font-medium text-[11px] text-muted-foreground uppercase tracking-wider">
                Next up
              </span>
              <span className="font-medium text-foreground">{nextUp.heading}</span>
            </div>
            {nextUp.body}
          </>
        }
        asideHeader={
          <div className="flex items-center gap-2 font-medium text-muted-foreground text-xs">
            <RecordProgressRing tone={applicant.accentTone} value={readiness} />
            <span className="tabular-nums">{readiness}% buyer ready</span>
          </div>
        }
        back={{
          label: "Sales applicants",
          onClick: onBack,
        }}
        badges={
          <>
            <StatusPill label={recordStatusLabel} tone={recordStatusTone} />
            <StatusPill label={positionMeta.label} tone={positionMeta.tone} />
            <StatusPill label={`AML: ${amlMeta.label}`} tone={amlMeta.tone} />
            <Badge className="font-mono" size="sm" variant="outline">
              {applicant.reference}
            </Badge>
            <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-muted-foreground text-xs">
              <span>{applicant.email}</span>
              <span className="tabular-nums">{applicant.phone}</span>
            </span>
          </>
        }
        onTabChange={(id) => {
          if (isApplicantDetailTab(id)) {
            setTab(id)
          }
        }}
        properties={buildProperties(applicant)}
        summary={buildSummary(applicant)}
        tabs={[
          { id: "overview", label: "Overview" },
          { id: "matches", label: "Matches", count: applicant.matches.length },
          { id: "compliance", label: "Compliance & GDPR" },
          { id: "activity", label: "Activity", count: applicant.timeline.length },
        ]}
        title={applicant.fullName}
      >
        {tab === "overview" && (
          <>
            <RecordProgress
              meta={`${completedMilestones} of ${milestones.length} stages`}
              stats={[
                {
                  label: "Budget",
                  value: `${formatPence(applicant.minBudgetPence)} – ${formatPence(applicant.maxBudgetPence)}`,
                },
                { label: "Min beds", value: `${applicant.minBedrooms}+` },
                {
                  label: "Matches",
                  value: `${sentCount} sent, ${unsentCount} new`,
                },
                { label: "AML", value: amlMeta.label },
              ]}
              title="Buyer readiness"
              tone={applicant.accentTone}
              value={readiness}
            />

            <RecordMilestones
              items={milestones}
              title="Qualification stages"
              tone={applicant.accentTone}
            />

            {linkedOffers.length > 0 && (
              <section className="flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <h2 className="font-medium">Active & submitted offers</h2>
                  <Badge size="sm" variant="secondary">
                    {linkedOffers.length}
                  </Badge>
                </div>
                <div className="flex flex-col divide-y rounded-xl border bg-card">
                  {linkedOffers.map((offer) => {
                    const offerStatusMeta = OFFER_STATUS_META[offer.status]
                    return (
                      <div
                        className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
                        key={offer.id}
                      >
                        <div className="flex min-w-0 flex-col gap-0.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="truncate font-medium text-foreground text-sm">
                              {offer.propertyAddress}
                            </span>
                            <StatusPill label={offerStatusMeta.label} tone={offerStatusMeta.tone} />
                          </div>
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-muted-foreground text-xs tabular-nums">
                            <span className="font-mono text-[11px]">{offer.reference}</span>
                            <span className="font-medium text-foreground">
                              {formatPence(offer.offerAmountPence)}
                            </span>
                            <span>Submitted {offer.submittedAt}</span>
                          </div>
                        </div>
                        {onOpenOffer && (
                          <Button onClick={() => onOpenOffer(offer.id)} size="xs" variant="outline">
                            Open offer case
                            <ArrowUpRightIcon />
                          </Button>
                        )}
                      </div>
                    )
                  })}
                </div>
              </section>
            )}

            <section className="flex flex-col gap-3 rounded-xl border bg-card p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-medium text-foreground text-sm">
                    Buying criteria & financing
                  </h2>
                  <p className="text-muted-foreground text-xs">
                    Update budget thresholds, funding position, and negotiator notes inline.
                  </p>
                </div>
                {criteriaDirty && (
                  <Badge size="sm" variant="secondary">
                    Unsaved changes
                  </Badge>
                )}
              </div>

              <form className="flex flex-col gap-4" onSubmit={handleSaveCriteria}>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <Field>
                    <FieldLabel>Min budget (£)</FieldLabel>
                    <Input
                      onChange={(event) => setMinBudgetInput(event.target.value)}
                      value={minBudgetInput}
                    />
                  </Field>
                  <Field>
                    <FieldLabel>Max budget (£)</FieldLabel>
                    <Input
                      onChange={(event) => setMaxBudgetInput(event.target.value)}
                      value={maxBudgetInput}
                    />
                  </Field>
                  <Field>
                    <FieldLabel>Min bedrooms</FieldLabel>
                    <Input
                      max={APPLICANT_DETAIL_CONFIG.maxBedroomsInput}
                      min={1}
                      onChange={(event) => setMinBedsInput(event.target.value)}
                      type="number"
                      value={minBedsInput}
                    />
                  </Field>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <Field>
                    <FieldLabel>Buying position</FieldLabel>
                    <Select
                      onValueChange={(value) => {
                        if (value && isBuyingPosition(value)) {
                          setBuyingPositionInput(value)
                        }
                      }}
                      value={buyingPositionInput}
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectPopup>
                        {BUYING_POSITIONS.map((position) => (
                          <SelectItem key={position} value={position}>
                            {BUYING_POSITION_META[position].label}
                          </SelectItem>
                        ))}
                      </SelectPopup>
                    </Select>
                  </Field>
                  <Field>
                    <FieldLabel>Financing status</FieldLabel>
                    <Select
                      onValueChange={(value) => {
                        if (value && isFinancingStatus(value)) {
                          setFinancingStatusInput(value)
                        }
                      }}
                      value={financingStatusInput}
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectPopup>
                        {FINANCING_STATUSES.map((status) => (
                          <SelectItem key={status} value={status}>
                            {FINANCING_STATUS_META[status].label}
                          </SelectItem>
                        ))}
                      </SelectPopup>
                    </Select>
                  </Field>
                </div>

                <Field>
                  <FieldLabel>Financing evidence & lender notes</FieldLabel>
                  <Input
                    onChange={(event) => setFinancingDetailInput(event.target.value)}
                    value={financingDetailInput}
                  />
                </Field>

                <Field>
                  <FieldLabel>Buyer brief & negotiator notes</FieldLabel>
                  <Textarea
                    onChange={(event) => setNotesInput(event.target.value)}
                    size="sm"
                    value={notesInput}
                  />
                </Field>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {applicant.mustHaves.map((feature) => (
                      <Badge key={feature} size="sm" variant="secondary">
                        {feature}
                      </Badge>
                    ))}
                  </div>
                  <div className="flex items-center gap-2">
                    {criteriaDirty && (
                      <Button
                        onClick={handleResetCriteria}
                        size="sm"
                        type="button"
                        variant="outline"
                      >
                        Reset
                      </Button>
                    )}
                    <Button disabled={!criteriaDirty} size="sm" type="submit">
                      <SaveIcon />
                      Save changes
                    </Button>
                  </div>
                </div>
              </form>
            </section>

            <RecordActivity
              empty="No case activity recorded yet."
              entries={activity.slice(0, APPLICANT_DETAIL_CONFIG.latestUpdatesLimit)}
              title="Latest activity"
            />
          </>
        )}

        {tab === "matches" && (
          <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <Button
                  onClick={() => setMatchFilter("all")}
                  size="xs"
                  variant={matchFilter === "all" ? "secondary" : "outline"}
                >
                  All ({applicant.matches.length})
                </Button>
                <Button
                  onClick={() => setMatchFilter("new")}
                  size="xs"
                  variant={matchFilter === "new" ? "secondary" : "outline"}
                >
                  New ({unsentCount})
                </Button>
                <Button
                  onClick={() => setMatchFilter("sent")}
                  size="xs"
                  variant={matchFilter === "sent" ? "secondary" : "outline"}
                >
                  Sent ({sentCount})
                </Button>
                <Button
                  onClick={() => setMatchFilter("dismissed")}
                  size="xs"
                  variant={matchFilter === "dismissed" ? "secondary" : "outline"}
                >
                  Dismissed ({dismissedCount})
                </Button>
              </div>
              {unsentCount > 0 && (
                <Button onClick={handleSendAllNewMatches} size="sm">
                  <SendIcon />
                  Send all new matches ({unsentCount})
                </Button>
              )}
            </div>

            {filteredMatches.length === 0 ? (
              <Empty className="rounded-xl border bg-card py-14">
                <EmptyMedia variant="icon">
                  <SparklesIcon />
                </EmptyMedia>
                <EmptyHeader>
                  <EmptyTitle>No matches in this view</EmptyTitle>
                  <EmptyDescription>
                    Switch filter status or broaden the applicant&apos;s budget and target areas.
                  </EmptyDescription>
                </EmptyHeader>
                {matchFilter !== "all" && (
                  <Button onClick={() => setMatchFilter("all")} size="sm" variant="outline">
                    Show all matches
                  </Button>
                )}
              </Empty>
            ) : (
              <div className="flex flex-col divide-y rounded-xl border bg-card">
                {filteredMatches.map((match) => {
                  const property = findPropertyById(match.propertyId)
                  const stateMeta = MATCH_STATE_META[match.matchState]
                  return (
                    <div
                      className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
                      key={match.propertyId}
                    >
                      <div className="flex min-w-0 flex-1 flex-col gap-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            className="inline-flex cursor-pointer items-center gap-1 font-medium text-foreground text-sm hover:text-primary"
                            onClick={() => onOpenProperty(match.propertyId)}
                            type="button"
                          >
                            <span className="truncate">
                              {property?.displayAddress ?? match.propertyId}
                            </span>
                            <ArrowUpRightIcon className="size-3.5 shrink-0 text-muted-foreground" />
                          </button>
                          <StatusPill label={stateMeta.label} tone={stateMeta.tone} />
                          <Badge size="sm" variant="secondary">
                            {match.matchScore}% match
                          </Badge>
                        </div>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-muted-foreground text-xs tabular-nums">
                          <span className="font-medium text-foreground">
                            {property ? formatPence(property.pricePence) : "Price TBC"}
                          </span>
                          {property && (
                            <>
                              <span>
                                {property.bedrooms} bed {property.propertyType.toLowerCase()}
                              </span>
                              <span className="font-mono text-[11px]">{property.postcode}</span>
                            </>
                          )}
                          {match.sentAt && <span>Sent {match.sentAt}</span>}
                        </div>
                      </div>

                      <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                        {match.matchState === "new" && (
                          <Button onClick={() => handleSendSingleMatch(match.propertyId)} size="xs">
                            <SendIcon />
                            Send match
                          </Button>
                        )}
                        {match.matchState !== "dismissed" && (
                          <Button
                            onClick={() => openBookViewingForProperty(match.propertyId)}
                            size="xs"
                            variant="outline"
                          >
                            <CalendarDaysIcon />
                            Book viewing
                          </Button>
                        )}
                        {match.matchState === "dismissed" ? (
                          <Button
                            onClick={() => handleMatchStateToggle(match.propertyId, "new")}
                            size="xs"
                            variant="outline"
                          >
                            Restore
                          </Button>
                        ) : (
                          <Button
                            onClick={() => handleMatchStateToggle(match.propertyId, "dismissed")}
                            size="xs"
                            variant="ghost"
                          >
                            <XIcon />
                            Dismiss
                          </Button>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        )}

        {tab === "compliance" && (
          <div className="flex flex-col gap-5">
            <section className="flex flex-col gap-4 rounded-xl border bg-card p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex flex-col gap-1">
                  <div className="flex items-center gap-2">
                    <h2 className="font-medium text-foreground text-sm">
                      AML & identity verification
                    </h2>
                    <StatusPill label={amlMeta.label} tone={amlMeta.tone} />
                  </div>
                  <p className="text-muted-foreground text-xs">
                    UK Money Laundering Regulations customer due diligence and source-of-funds
                    status.
                  </p>
                </div>
                <span className="text-muted-foreground text-xs tabular-nums">
                  {applicant.amlCheckedAt
                    ? `Last checked ${applicant.amlCheckedAt}`
                    : "Not yet checked"}
                </span>
              </div>

              <div className="rounded-lg border bg-muted/40 px-3.5 py-2.5 text-muted-foreground text-xs leading-relaxed">
                <span className="font-medium text-foreground">Funding declaration: </span>
                {applicant.financingDetail}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  onClick={() => handleSetAmlStatus("pending")}
                  size="sm"
                  variant={applicant.amlStatus === "not_started" ? "default" : "outline"}
                >
                  <ShieldQuestionIcon />
                  Run AML check
                </Button>
                <Button
                  onClick={() => handleSetAmlStatus("verified")}
                  size="sm"
                  variant={applicant.amlStatus === "verified" ? "secondary" : "default"}
                >
                  <ShieldCheckIcon />
                  Mark verified
                </Button>
                <Button onClick={() => handleSetAmlStatus("refer")} size="sm" variant="outline">
                  <ShieldAlertIcon />
                  Mark refer
                </Button>
              </div>
            </section>

            <section className="flex flex-col gap-3 rounded-xl border bg-card p-4">
              <div className="flex flex-col gap-0.5">
                <h2 className="font-medium text-foreground text-sm">GDPR contact consents</h2>
                <p className="text-muted-foreground text-xs">
                  Changes apply immediately and are recorded on the applicant audit trail.
                </p>
              </div>

              <div className="flex flex-col divide-y rounded-lg border">
                {GDPR_CHANNEL_META.map((channel) => {
                  const isChecked = applicant.gdpr[channel.key]
                  return (
                    <label
                      className="flex cursor-pointer items-center justify-between gap-4 px-3.5 py-3"
                      key={channel.key}
                    >
                      <div className="flex min-w-0 flex-col gap-0.5">
                        <span className="flex items-center gap-2 font-medium text-foreground text-sm">
                          {channel.label}
                          {channel.destructive && isChecked && (
                            <StatusPill label="Suppressed" tone="destructive" />
                          )}
                        </span>
                        <span className="text-muted-foreground text-xs">{channel.description}</span>
                      </div>
                      <Switch
                        checked={isChecked}
                        onCheckedChange={(checked) => handleToggleGdpr(channel.key, checked)}
                      />
                    </label>
                  )
                })}
              </div>
            </section>
          </div>
        )}

        {tab === "activity" && (
          <div className="flex flex-col gap-5">
            <section className="flex flex-col gap-3 rounded-xl border bg-card p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-medium text-foreground text-sm">Log case update</h2>
                <div className="flex items-center gap-1">
                  {UPDATE_CHANNELS.map((channel) => (
                    <Button
                      key={channel.id}
                      onClick={() => {
                        if (isUpdateChannel(channel.id)) {
                          setUpdateChannel(channel.id)
                        }
                      }}
                      size="xs"
                      type="button"
                      variant={updateChannel === channel.id ? "secondary" : "ghost"}
                    >
                      {channel.id === "call" && <PhoneIcon />}
                      {channel.id === "email" && <MailIcon />}
                      {channel.id === "sms" && <MessageSquareIcon />}
                      {channel.label}
                    </Button>
                  ))}
                </div>
              </div>
              <form className="flex flex-col gap-2.5" onSubmit={handleLogCaseUpdate}>
                <Textarea
                  onChange={(event) => setUpdateText(event.target.value)}
                  placeholder="Record buyer call notes, viewing reaction, funding update, or follow-up action..."
                  size="sm"
                  value={updateText}
                />
                <div className="flex justify-end">
                  <Button disabled={updateText.trim().length === 0} size="sm" type="submit">
                    <CheckCircle2Icon />
                    Save update
                  </Button>
                </div>
              </form>
            </section>

            <RecordActivity
              empty="No case activity recorded yet."
              entries={activity}
              title="All activity"
            />
          </div>
        )}
      </RecordOverview>

      <Dialog onOpenChange={setViewingDialogOpen} open={viewingDialogOpen}>
        <DialogPopup>
          <DialogHeader>
            <DialogTitle>Book viewing</DialogTitle>
            <DialogDescription>
              Schedule a property viewing for {applicant.fullName}.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleBookViewing}>
            <DialogPanel className="flex flex-col gap-4">
              <Field>
                <FieldLabel>Property</FieldLabel>
                <Select
                  onValueChange={(value) => {
                    if (value) setViewingPropertyId(value)
                  }}
                  value={viewingPropertyId}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectPopup>
                    {SALE_PROPERTIES.map((property) => (
                      <SelectItem key={property.id} value={property.id}>
                        {property.displayAddress} ({formatPence(property.pricePence)})
                      </SelectItem>
                    ))}
                  </SelectPopup>
                </Select>
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field>
                  <FieldLabel>Date</FieldLabel>
                  <Input
                    onChange={(event) => setViewingDate(event.target.value)}
                    required
                    value={viewingDate}
                  />
                </Field>
                <Field>
                  <FieldLabel>Time</FieldLabel>
                  <Input
                    onChange={(event) => setViewingTime(event.target.value)}
                    required
                    value={viewingTime}
                  />
                </Field>
              </div>
              <Field>
                <FieldLabel>Negotiator</FieldLabel>
                <Select
                  onValueChange={(value) => {
                    if (value) setViewingNegotiator(value)
                  }}
                  value={viewingNegotiator}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectPopup>
                    {AGENCY_STAFF.map((member) => (
                      <SelectItem key={member.name} value={member.name}>
                        {member.name}
                      </SelectItem>
                    ))}
                  </SelectPopup>
                </Select>
              </Field>
              <label className="flex cursor-pointer items-center gap-2 text-sm">
                <Checkbox
                  checked={viewingAccompanied}
                  onCheckedChange={(checked) => setViewingAccompanied(Boolean(checked))}
                />
                <span>Accompanied viewing by negotiator</span>
              </label>
            </DialogPanel>
            <DialogFooter>
              <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
              <Button type="submit">Book viewing</Button>
            </DialogFooter>
          </form>
        </DialogPopup>
      </Dialog>

      <Dialog onOpenChange={setOfferDialogOpen} open={offerDialogOpen}>
        <DialogPopup>
          <DialogHeader>
            <DialogTitle>Log sales offer</DialogTitle>
            <DialogDescription>
              Submit a formal offer for {applicant.fullName} into the offers & progression ledger.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleLogOffer}>
            <DialogPanel className="flex flex-col gap-4">
              <Field>
                <FieldLabel>Property</FieldLabel>
                <Select
                  onValueChange={(value) => {
                    if (value) handlePropertyChangeForOffer(value)
                  }}
                  value={offerPropertyId}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectPopup>
                    {SALE_PROPERTIES.map((property) => (
                      <SelectItem key={property.id} value={property.id}>
                        {property.displayAddress} ({formatPence(property.pricePence)})
                      </SelectItem>
                    ))}
                  </SelectPopup>
                </Select>
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field>
                  <FieldLabel>Offer amount (£)</FieldLabel>
                  <Input
                    onChange={(event) => setOfferAmountInput(event.target.value)}
                    required
                    value={offerAmountInput}
                  />
                </Field>
                <Field>
                  <FieldLabel>Target completion</FieldLabel>
                  <Input
                    onChange={(event) => setOfferTargetCompletion(event.target.value)}
                    value={offerTargetCompletion}
                  />
                </Field>
              </div>
              <Field>
                <FieldLabel>Special conditions</FieldLabel>
                <Textarea
                  onChange={(event) => setOfferConditions(event.target.value)}
                  placeholder="Fixtures, chain conditions, exclusivity window, or survey terms..."
                  size="sm"
                  value={offerConditions}
                />
              </Field>
            </DialogPanel>
            <DialogFooter>
              <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
              <Button type="submit">Log offer</Button>
            </DialogFooter>
          </form>
        </DialogPopup>
      </Dialog>

      <ConfirmDialog
        confirmLabel={applicant.recordStatus === "archived" ? "Restore applicant" : "Archive"}
        description={
          applicant.recordStatus === "archived"
            ? `Restore ${applicant.fullName} (${applicant.reference}) to the active sales workspace?`
            : `Archive ${applicant.fullName} (${applicant.reference})? Their requirement will be marked inactive and hidden from active buyer lists.`
        }
        destructive={applicant.recordStatus !== "archived"}
        onConfirm={handleConfirmArchiveToggle}
        onOpenChange={setArchiveConfirmOpen}
        open={archiveConfirmOpen}
        title={applicant.recordStatus === "archived" ? "Restore applicant" : "Archive applicant"}
      />
    </>
  )
}

export interface SalesApplicantDetailScreenProps {
  applicantId: string
  onBack: () => void
  onOpenProperty: (propertyId: string) => void
  onOpenOffer?: (offerId: string) => void
}

export function SalesApplicantDetailScreen({
  applicantId,
  onBack,
  onOpenProperty,
  onOpenOffer,
}: SalesApplicantDetailScreenProps): React.ReactElement {
  const { salesApplicants, setSalesApplicants, salesOffers, setSalesOffers } = useAgencyWorkflows()

  const applicant = salesApplicants.find((item) => item.id === applicantId) ?? null

  const linkedOffers = useMemo(() => {
    if (!applicant) return []
    return salesOffers.filter(
      (offer) =>
        offer.purchaserEmail.toLowerCase() === applicant.email.toLowerCase() ||
        offer.purchaserName.toLowerCase() === applicant.fullName.toLowerCase(),
    )
  }, [applicant, salesOffers])

  if (!applicant) {
    return (
      <div className="p-6">
        <Empty className="rounded-2xl border bg-card py-20">
          <EmptyMedia variant="icon">
            <UsersIcon />
          </EmptyMedia>
          <EmptyHeader>
            <EmptyTitle>Sales applicant not found</EmptyTitle>
            <EmptyDescription>
              This buyer record may have been removed or the link is out of date.
            </EmptyDescription>
          </EmptyHeader>
          <Button onClick={onBack} size="sm">
            Back to Sales applicants
          </Button>
        </Empty>
      </div>
    )
  }

  return (
    <SalesApplicantDetailContent
      applicant={applicant}
      key={applicant.id}
      linkedOffers={linkedOffers}
      onBack={onBack}
      onCreateOffer={(created) => setSalesOffers((current) => [created, ...current])}
      onOpenOffer={onOpenOffer}
      onOpenProperty={onOpenProperty}
      onUpdateApplicant={(updater) =>
        setSalesApplicants((current) =>
          current.map((item) => (item.id === applicant.id ? updater(item) : item)),
        )
      }
    />
  )
}
