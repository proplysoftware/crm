import {
  ArchiveIcon,
  ArchiveRestoreIcon,
  CalendarDaysIcon,
  CheckCircle2Icon,
  ClockIcon,
  FilePlus2Icon,
  FileTextIcon,
  GlobeIcon,
  HandshakeIcon,
  HomeIcon,
  MessageSquarePlusIcon,
  PlusIcon,
  RotateCcwIcon,
  UploadIcon,
  UserCheckIcon,
  XCircleIcon,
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
import { StatusDot, StatusPill } from "@proply/ui/components/status-dot"
import { Textarea } from "@proply/ui/components/textarea"
import { toastManager } from "@proply/ui/components/toast"
import {
  BOARD_STATUS_META,
  EPC_BAND_TONE,
  formatPence,
  formatPropertyPrice,
  type ListingKind,
  PRICE_QUALIFIER_LABELS,
  PROPERTY_STATUS_META,
  type PropertyRecord,
  type PropertyStatus,
} from "../data/properties"
import {
  DOCUMENT_GROUP_META,
  DOCUMENT_TEMPLATES,
  type DocumentGroup,
  ESIGN_STATUS_META,
  getInitialPropertyDocuments,
  getInitialPropertyOffers,
  getInitialPropertyViewings,
  PROPERTY_OFFER_STATUS_META,
  type PropertyDocumentRecord,
  type PropertyOfferRecord,
  type PropertyOfferStatus,
  type PropertyViewingRecord,
  VIEWING_CONFIRMATION_META,
  VIEWING_OUTCOME_TONE,
  VIEWING_OUTCOMES,
  type ViewingOutcome,
} from "../data/property-records"
import { AGENCY_STAFF } from "../data/sales-applicants"

type DetailTab = "overview" | "viewings" | "offers" | "documents" | "activity"

interface ProgressionStage {
  status: PropertyStatus
  label: string
}

const PROGRESSION: Record<ListingKind, ProgressionStage[]> = {
  sale: [
    { status: "new_valuation", label: "Valuation booked" },
    { status: "valuation_completed", label: "Valuation completed" },
    { status: "available", label: "Live on the market" },
    { status: "under_offer", label: "Offer accepted" },
    { status: "sold_stc", label: "Memorandum of sale" },
    { status: "sold", label: "Completion" },
  ],
  letting: [
    { status: "new_valuation", label: "Valuation booked" },
    { status: "valuation_completed", label: "Valuation completed" },
    { status: "available", label: "Live on the market" },
    { status: "under_offer", label: "Offer accepted" },
    { status: "let_stc", label: "Referencing & contracts" },
    { status: "let", label: "Tenancy started" },
  ],
}

const STAGE_PERCENT = {
  complete: 100,
  inProgress: 50,
  pending: 0,
} as const

const DETAIL_CONFIG = {
  withdrawnStageIndex: 1,
  pencePerPound: 100,
  latestUpdatesLimit: 4,
  todayLabel: "09 Dec 2026",
  defaultViewingDate: "12 Dec 2026",
  defaultViewingTime: "14:00",
  defaultUploadSize: "1.4 MB",
  defaultGeneratedSize: "620 KB",
} as const

const DOCUMENT_GROUPS: readonly DocumentGroup[] = ["marketing", "legal", "compliance"] as const

const UNKNOWN_DATE = "—"

function isDetailTab(value: string): value is DetailTab {
  return (
    value === "overview" ||
    value === "viewings" ||
    value === "offers" ||
    value === "documents" ||
    value === "activity"
  )
}

function isViewingOutcome(value: string): value is ViewingOutcome {
  return VIEWING_OUTCOMES.some((outcome) => outcome === value)
}

function isDocumentGroup(value: string): value is DocumentGroup {
  return DOCUMENT_GROUPS.some((group) => group === value)
}

function initialsOf(name: string): string {
  return name
    .split(" ")
    .filter((part) => /^[A-Za-z]/.test(part))
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("")
}

function currentStageIndex(property: PropertyRecord): number {
  if (property.status === "withdrawn") return DETAIL_CONFIG.withdrawnStageIndex
  return PROGRESSION[property.kind].findIndex((stage) => stage.status === property.status)
}

function stageDate(property: PropertyRecord, status: PropertyStatus): string {
  if (status === "new_valuation") return property.createdAt
  if (status === "available") return property.marketFromDate ?? UNKNOWN_DATE
  if (status === "let") return property.availableFromDate ?? UNKNOWN_DATE
  return UNKNOWN_DATE
}

function buildMilestones(property: PropertyRecord): RecordMilestone[] {
  const stages = PROGRESSION[property.kind]
  const current = currentStageIndex(property)
  return stages.map((stage, index) => {
    const isLast = index === stages.length - 1
    const done =
      index < current || (index === current && isLast)
        ? STAGE_PERCENT.complete
        : index === current
          ? STAGE_PERCENT.inProgress
          : STAGE_PERCENT.pending
    return { id: stage.status, name: stage.label, date: stageDate(property, stage.status), done }
  })
}

function progressPercent(property: PropertyRecord): number {
  const stages = PROGRESSION[property.kind]
  return Math.round(((currentStageIndex(property) + 1) / stages.length) * STAGE_PERCENT.complete)
}

function nextStage(property: PropertyRecord): ProgressionStage | null {
  return PROGRESSION[property.kind][currentStageIndex(property) + 1] ?? null
}

function buildSummary(property: PropertyRecord): string {
  const rooms = property.bedrooms === 0 ? "Studio" : `${property.bedrooms} bedroom`
  const listing = property.kind === "letting" ? "to let" : "for sale"
  return `${rooms} ${property.propertyType.toLowerCase()} ${listing} in ${property.town} ${property.postcode}. ${property.floorAreaSqm} sq m, ${property.tenure.toLowerCase()}, instructed by ${property.ownerName}.`
}

function buildProperties(property: PropertyRecord): RecordProperty[] {
  const status = PROPERTY_STATUS_META[property.status]
  const board = BOARD_STATUS_META[property.boardStatus]
  const qualifier = PRICE_QUALIFIER_LABELS[property.priceQualifier]
  return [
    { label: "Status", value: <StatusPill label={status.label} tone={status.tone} /> },
    {
      label: "Negotiator",
      value: (
        <>
          <RecordPerson initials={property.assignedUser.initials} tone={property.accentTone} />
          <span className="truncate">{property.assignedUser.name}</span>
        </>
      ),
    },
    {
      label: property.kind === "letting" ? "Landlord" : "Vendor",
      value: <span className="py-1.5 leading-5">{property.ownerName}</span>,
    },
    {
      label: property.kind === "letting" ? "Rent" : "Price",
      value: (
        <span className="inline-flex flex-wrap items-baseline gap-x-2 py-1.5 tabular-nums leading-5">
          <span>{formatPropertyPrice(property)}</span>
          {qualifier && property.priceQualifier !== "poa" && (
            <span className="text-muted-foreground text-xs">{qualifier}</span>
          )}
        </span>
      ),
    },
    {
      label: "Listed",
      value: (
        <span className="flex items-center gap-1.5 tabular-nums">
          <CalendarDaysIcon className="size-3.5 shrink-0 text-muted-foreground" />
          {property.marketFromDate ?? "Not listed"}
        </span>
      ),
    },
    {
      label: "Board",
      value: <StatusDot label={board.label} tone={board.tone} />,
    },
    {
      label: "Branch",
      value: (
        <span className="inline-flex h-6 items-center rounded-md border px-2 text-xs">
          {property.branchName}
        </span>
      ),
    },
  ]
}

function buildActivity(property: PropertyRecord): RecordActivityEntry[] {
  return property.history.map((entry) => ({
    id: entry.id,
    who: entry.user,
    initials: initialsOf(entry.user),
    tone: property.accentTone,
    text: entry.summary.charAt(0).toLowerCase() + entry.summary.slice(1),
    detail: entry.detail,
    time: entry.when,
  }))
}

function showDetailToast(title: string, description?: string): void {
  toastManager.add({ title, description, type: "success" })
}

function formatOfferAmount(offer: PropertyOfferRecord): string {
  const formatted = formatPence(offer.amountPence)
  return offer.kind === "letting" ? `${formatted} pcm` : formatted
}

function PropertyDetailContent({
  property,
  onBack,
  onToggleMarket,
  onToggleArchive,
}: {
  property: PropertyRecord
  onBack: () => void
  onToggleMarket: (property: PropertyRecord) => void
  onToggleArchive: (property: PropertyRecord) => void
}): React.ReactElement {
  const [tab, setTab] = useState<DetailTab>("overview")
  const [viewings, setViewings] = useState<PropertyViewingRecord[]>(() =>
    getInitialPropertyViewings(property.id),
  )
  const [offers, setOffers] = useState<PropertyOfferRecord[]>(() =>
    getInitialPropertyOffers(property.id),
  )
  const [documents, setDocuments] = useState<PropertyDocumentRecord[]>(() =>
    getInitialPropertyDocuments(property.id),
  )

  const [bookViewingOpen, setBookViewingOpen] = useState(false)
  const [viewingApplicant, setViewingApplicant] = useState("")
  const [viewingPhone, setViewingPhone] = useState("")
  const [viewingDate, setViewingDate] = useState<string>(DETAIL_CONFIG.defaultViewingDate)
  const [viewingTime, setViewingTime] = useState<string>(DETAIL_CONFIG.defaultViewingTime)
  const [viewingNegotiator, setViewingNegotiator] = useState<string>(
    AGENCY_STAFF[0]?.name ?? "Charlotte Davies",
  )
  const [viewingAccompanied, setViewingAccompanied] = useState(true)

  const [feedbackViewingId, setFeedbackViewingId] = useState<string | null>(null)
  const [feedbackOutcome, setFeedbackOutcome] = useState<ViewingOutcome>("Under Consideration")
  const [feedbackNotes, setFeedbackNotes] = useState("")

  const [logOfferOpen, setLogOfferOpen] = useState(false)
  const [offerApplicant, setOfferApplicant] = useState("")
  const [offerAmount, setOfferAmount] = useState("")
  const [offerPosition, setOfferPosition] = useState("")
  const [offerFinancing, setOfferFinancing] = useState("")
  const [offerConditions, setOfferConditions] = useState("")

  const [generateDocOpen, setGenerateDocOpen] = useState(false)
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>(
    DOCUMENT_TEMPLATES[0]?.id ?? "tpl-brochure",
  )
  const [generatePortalVisible, setGeneratePortalVisible] = useState(false)

  const [uploadDocOpen, setUploadDocOpen] = useState(false)
  const [uploadTitle, setUploadTitle] = useState("")
  const [uploadFileName, setUploadFileName] = useState("")
  const [uploadGroup, setUploadGroup] = useState<DocumentGroup>("compliance")
  const [uploadPortalVisible, setUploadPortalVisible] = useState(true)

  const progress = progressPercent(property)
  const upcoming = nextStage(property)
  const activity = buildActivity(property)
  const milestones = buildMilestones(property)
  const completedStages = milestones.filter((item) => item.done === STAGE_PERCENT.complete).length
  const isLetting = property.kind === "letting"

  function handleConfirmViewing(viewingId: string): void {
    setViewings((current) =>
      current.map((viewing) =>
        viewing.id === viewingId ? { ...viewing, confirmation: "confirmed" } : viewing,
      ),
    )
    showDetailToast("Viewing confirmed", "Confirmation logged for applicant and owner")
  }

  function handleCancelViewing(viewingId: string): void {
    setViewings((current) =>
      current.map((viewing) =>
        viewing.id === viewingId ? { ...viewing, confirmation: "cancelled" } : viewing,
      ),
    )
    showDetailToast("Viewing cancelled", "Appointment marked cancelled")
  }

  function openFeedbackDialog(viewing: PropertyViewingRecord): void {
    setFeedbackViewingId(viewing.id)
    setFeedbackOutcome(viewing.outcome)
    setFeedbackNotes(viewing.feedbackNotes)
  }

  function handleSaveFeedback(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault()
    if (!feedbackViewingId) return
    setViewings((current) =>
      current.map((viewing) =>
        viewing.id === feedbackViewingId
          ? {
              ...viewing,
              confirmation: "confirmed",
              outcome: feedbackOutcome,
              feedbackNotes: feedbackNotes.trim() || viewing.feedbackNotes,
            }
          : viewing,
      ),
    )
    showDetailToast("Viewing feedback saved", `Outcome set to ${feedbackOutcome}`)
    setFeedbackViewingId(null)
    setFeedbackNotes("")
  }

  function handleBookViewing(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault()
    const applicant = viewingApplicant.trim()
    if (!applicant) return
    const created: PropertyViewingRecord = {
      id: `vw-new-${Date.now()}`,
      propertyId: property.id,
      dateLabel: viewingDate.trim() || DETAIL_CONFIG.defaultViewingDate,
      timeLabel: viewingTime.trim() || DETAIL_CONFIG.defaultViewingTime,
      applicantName: applicant,
      applicantPhone: viewingPhone.trim() || "07700 900555",
      negotiator: viewingNegotiator,
      accompanied: viewingAccompanied,
      confirmation: "unconfirmed",
      outcome: "Awaiting Follow Up",
      feedbackNotes: "Booked via property record; awaiting applicant confirmation.",
    }
    setViewings((current) => [created, ...current])
    showDetailToast(
      "Viewing booked",
      `${applicant} on ${created.dateLabel} at ${created.timeLabel}`,
    )
    setViewingApplicant("")
    setViewingPhone("")
    setBookViewingOpen(false)
  }

  function handleUpdateOfferStatus(offerId: string, nextStatus: PropertyOfferStatus): void {
    setOffers((current) =>
      current.map((offer) => (offer.id === offerId ? { ...offer, status: nextStatus } : offer)),
    )
    showDetailToast(
      isLetting ? "Application updated" : "Offer updated",
      `Status changed to ${PROPERTY_OFFER_STATUS_META[nextStatus].label}`,
    )
  }

  function handleLogOffer(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault()
    const applicant = offerApplicant.trim()
    if (!applicant) return
    const parsedAmount = Number(offerAmount.replaceAll(/[^0-9]/g, ""))
    const amountPence =
      parsedAmount > 0 ? parsedAmount * DETAIL_CONFIG.pencePerPound : property.pricePence
    const created: PropertyOfferRecord = {
      id: `po-new-${Date.now()}`,
      propertyId: property.id,
      kind: property.kind,
      amountPence,
      applicantName: applicant,
      positionLabel: offerPosition.trim() || (isLetting ? "Professional Tenant" : "Cash Buyer"),
      financingSummary:
        offerFinancing.trim() || (isLetting ? "Referencing pending" : "Proof of funds requested"),
      submittedAt: DETAIL_CONFIG.todayLabel,
      status: "pending",
      conditions: offerConditions.trim() || "Standard subject to contract terms.",
    }
    setOffers((current) => [created, ...current])
    showDetailToast(
      isLetting ? "Tenancy application logged" : "Offer logged",
      `${applicant} (${formatOfferAmount(created)})`,
    )
    setOfferApplicant("")
    setOfferAmount("")
    setOfferPosition("")
    setOfferFinancing("")
    setOfferConditions("")
    setLogOfferOpen(false)
  }

  function handleGenerateDocument(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault()
    const template = DOCUMENT_TEMPLATES.find((item) => item.id === selectedTemplateId)
    if (!template) return
    const created: PropertyDocumentRecord = {
      id: `doc-gen-${Date.now()}`,
      propertyId: property.id,
      group: template.group,
      title: template.title,
      fileName: `${property.reference}-${template.fileSuffix}`,
      fileSizeLabel: DETAIL_CONFIG.defaultGeneratedSize,
      updatedAt: DETAIL_CONFIG.todayLabel,
      uploadedBy: property.assignedUser.name,
      portalVisible: generatePortalVisible,
      esignStatus: template.esignStatus,
    }
    setDocuments((current) => [created, ...current])
    showDetailToast("Document generated", `${created.title} created`)
    setGenerateDocOpen(false)
  }

  function handleUploadDocument(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault()
    const title = uploadTitle.trim()
    if (!title) return
    const slug = title
      .toLowerCase()
      .replaceAll(/[^a-z0-9]+/g, "-")
      .replaceAll(/^-|-$/g, "")
    const created: PropertyDocumentRecord = {
      id: `doc-up-${Date.now()}`,
      propertyId: property.id,
      group: uploadGroup,
      title,
      fileName: uploadFileName.trim() || `${property.reference}-${slug || "document"}.pdf`,
      fileSizeLabel: DETAIL_CONFIG.defaultUploadSize,
      updatedAt: DETAIL_CONFIG.todayLabel,
      uploadedBy: property.assignedUser.name,
      portalVisible: uploadPortalVisible,
      esignStatus: uploadGroup === "legal" ? "draft" : "not_applicable",
    }
    setDocuments((current) => [created, ...current])
    showDetailToast("PDF uploaded", `${created.title} attached to ${property.reference}`)
    setUploadTitle("")
    setUploadFileName("")
    setUploadDocOpen(false)
  }

  function handleTogglePortalVisibility(docId: string): void {
    setDocuments((current) =>
      current.map((doc) =>
        doc.id === docId ? { ...doc, portalVisible: !doc.portalVisible } : doc,
      ),
    )
  }

  return (
    <>
      <RecordOverview
        actions={
          <>
            <Button onClick={() => onToggleMarket(property)} size="sm" variant="outline">
              <GlobeIcon />
              {property.onMarket ? "Take off market" : "Put on market"}
            </Button>
            <Button
              aria-label={property.archivedAt ? "Restore property" : "Archive property"}
              onClick={() => onToggleArchive(property)}
              size="icon-sm"
              variant="outline"
            >
              {property.archivedAt ? <ArchiveRestoreIcon /> : <ArchiveIcon />}
            </Button>
          </>
        }
        activeTab={tab}
        asideFooter={
          upcoming ? (
            <>
              <div className="font-medium text-foreground">Next up</div>
              {upcoming.label} with {property.assignedUser.name}.
            </>
          ) : (
            <>
              <div className="font-medium text-foreground">Complete</div>
              All progression stages are done.
            </>
          )
        }
        asideHeader={
          <div className="flex items-center gap-2 font-medium text-muted-foreground text-xs">
            <RecordProgressRing tone={property.accentTone} value={progress} />
            <span className="tabular-nums">{progress}% progressed</span>
          </div>
        }
        badges={
          <>
            <StatusPill
              label={property.onMarket ? "On Market" : "Off Market"}
              tone={property.onMarket ? "success" : "neutral"}
            />
            <StatusPill
              label={`EPC ${property.epcCurrentBand} (${property.epcCurrentRating}/${property.epcPotentialRating})`}
              tone={EPC_BAND_TONE[property.epcCurrentBand]}
            />
            <Badge className="font-mono" size="sm" variant="outline">
              {property.reference}
            </Badge>
            <span className="text-muted-foreground text-xs">{property.propertyType}</span>
          </>
        }
        back={{
          label: property.archivedAt ? "Archived properties" : "Properties",
          onClick: onBack,
        }}
        onTabChange={(id) => {
          if (isDetailTab(id)) {
            setTab(id)
          }
        }}
        properties={buildProperties(property)}
        summary={buildSummary(property)}
        tabs={[
          { id: "overview", label: "Overview" },
          { id: "viewings", label: "Viewings", count: viewings.length },
          { id: "offers", label: "Offers", count: offers.length },
          { id: "documents", label: "Documents", count: documents.length },
          { id: "activity", label: "Activity", count: property.history.length },
        ]}
        title={property.displayAddress}
      >
        {tab === "overview" && (
          <>
            <RecordProgress
              meta={`${completedStages} of ${milestones.length} stages`}
              stats={[
                {
                  label: isLetting ? "Rent" : "Asking",
                  value: formatPropertyPrice(property),
                },
                {
                  label: "Rooms",
                  value: `${property.bedrooms} bed, ${property.bathrooms} bath, ${property.receptions} rec`,
                },
                { label: "Council tax", value: `Band ${property.councilTaxBand}` },
                ...(property.annualServiceChargePence !== null
                  ? [
                      {
                        label: "Service charge",
                        value: `${formatPence(property.annualServiceChargePence)} / yr`,
                      },
                    ]
                  : []),
              ]}
              title={isLetting ? "Letting progress" : "Sales progress"}
              tone={property.accentTone}
              value={progress}
            />
            <RecordMilestones items={milestones} title="Progression" tone={property.accentTone} />
            <RecordActivity
              empty="No changes recorded yet."
              entries={activity.slice(0, DETAIL_CONFIG.latestUpdatesLimit)}
              title="Latest updates"
            />
          </>
        )}

        {tab === "viewings" && (
          <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-col">
                <h2 className="font-heading font-semibold text-sm text-foreground">
                  Viewings schedule & feedback
                </h2>
                <p className="text-muted-foreground text-xs">
                  Confirm attendance, record UK follow-up outcomes, and book new viewing slots.
                </p>
              </div>
              <Button onClick={() => setBookViewingOpen(true)} size="sm">
                <PlusIcon />
                Book viewing
              </Button>
            </div>

            {viewings.length === 0 ? (
              <Empty className="rounded-xl border bg-card py-14">
                <EmptyMedia variant="icon">
                  <CalendarDaysIcon />
                </EmptyMedia>
                <EmptyHeader>
                  <EmptyTitle>No viewings booked yet</EmptyTitle>
                  <EmptyDescription>
                    Book an accompanied or unaccompanied viewing to start capturing applicant
                    feedback.
                  </EmptyDescription>
                </EmptyHeader>
                <Button onClick={() => setBookViewingOpen(true)} size="sm">
                  <PlusIcon />
                  Book viewing
                </Button>
              </Empty>
            ) : (
              <div className="flex flex-col divide-y rounded-xl border bg-card">
                {viewings.map((viewing) => {
                  const confirmationMeta = VIEWING_CONFIRMATION_META[viewing.confirmation]
                  return (
                    <div
                      className="flex flex-col gap-3 p-4 sm:flex-row sm:items-start sm:justify-between"
                      key={viewing.id}
                    >
                      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-medium text-foreground text-sm">
                            {viewing.applicantName}
                          </span>
                          <Badge size="sm" variant="secondary">
                            {viewing.accompanied ? "Accompanied" : "Unaccompanied"}
                          </Badge>
                          <StatusPill label={confirmationMeta.label} tone={confirmationMeta.tone} />
                          <StatusPill
                            label={viewing.outcome}
                            tone={VIEWING_OUTCOME_TONE[viewing.outcome]}
                          />
                        </div>
                        <div className="flex flex-wrap items-center gap-3 text-muted-foreground text-xs tabular-nums">
                          <span className="inline-flex items-center gap-1">
                            <CalendarDaysIcon className="size-3.5" />
                            {viewing.dateLabel}
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <ClockIcon className="size-3.5" />
                            {viewing.timeLabel}
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <UserCheckIcon className="size-3.5" />
                            {viewing.negotiator}
                          </span>
                          <span>{viewing.applicantPhone}</span>
                        </div>
                        {viewing.feedbackNotes && (
                          <p className="text-muted-foreground text-xs leading-relaxed">
                            {viewing.feedbackNotes}
                          </p>
                        )}
                      </div>

                      <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                        {viewing.confirmation === "unconfirmed" && (
                          <Button
                            onClick={() => handleConfirmViewing(viewing.id)}
                            size="xs"
                            variant="default"
                          >
                            <CheckCircle2Icon />
                            Confirm
                          </Button>
                        )}
                        {viewing.confirmation !== "cancelled" && (
                          <Button
                            onClick={() => openFeedbackDialog(viewing)}
                            size="xs"
                            variant="outline"
                          >
                            <MessageSquarePlusIcon />
                            Record feedback
                          </Button>
                        )}
                        {viewing.confirmation !== "cancelled" && (
                          <Button
                            onClick={() => handleCancelViewing(viewing.id)}
                            size="xs"
                            variant="ghost"
                          >
                            <XCircleIcon />
                            Cancel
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

        {tab === "offers" && (
          <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-col">
                <h2 className="font-heading font-semibold text-sm text-foreground">
                  {isLetting ? "Tenancy applications & offers" : "Sales offers"}
                </h2>
                <p className="text-muted-foreground text-xs">
                  {isLetting
                    ? "Review tenant applications, referencing summaries, and landlord decisions."
                    : "Compare incoming buyer offers, funding positions, and accept or decline."}
                </p>
              </div>
              <Button onClick={() => setLogOfferOpen(true)} size="sm">
                <PlusIcon />
                {isLetting ? "Log application" : "Log offer"}
              </Button>
            </div>

            {offers.length === 0 ? (
              <Empty className="rounded-xl border bg-card py-14">
                <EmptyMedia variant="icon">
                  <HandshakeIcon />
                </EmptyMedia>
                <EmptyHeader>
                  <EmptyTitle>
                    {isLetting ? "No tenancy applications yet" : "No offers logged yet"}
                  </EmptyTitle>
                  <EmptyDescription>
                    {isLetting
                      ? "Log a prospective tenant application to begin referencing and landlord approval."
                      : "Log an incoming offer from a buyer to record conditions and vendor response."}
                  </EmptyDescription>
                </EmptyHeader>
                <Button onClick={() => setLogOfferOpen(true)} size="sm">
                  <PlusIcon />
                  {isLetting ? "Log application" : "Log offer"}
                </Button>
              </Empty>
            ) : (
              <div className="flex flex-col divide-y rounded-xl border bg-card">
                {offers.map((offer) => {
                  const statusMeta = PROPERTY_OFFER_STATUS_META[offer.status]
                  return (
                    <div
                      className="flex flex-col gap-3 p-4 sm:flex-row sm:items-start sm:justify-between"
                      key={offer.id}
                    >
                      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-heading font-semibold text-base text-foreground tabular-nums">
                            {formatOfferAmount(offer)}
                          </span>
                          <StatusPill label={statusMeta.label} tone={statusMeta.tone} />
                          <Badge size="sm" variant="secondary">
                            {offer.positionLabel}
                          </Badge>
                        </div>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                          <span className="font-medium text-foreground">{offer.applicantName}</span>
                          <span className="text-muted-foreground">{offer.financingSummary}</span>
                          <span className="text-muted-foreground tabular-nums">
                            Submitted {offer.submittedAt}
                          </span>
                        </div>
                        {offer.conditions && (
                          <p className="text-muted-foreground text-xs leading-relaxed">
                            {offer.conditions}
                          </p>
                        )}
                      </div>

                      <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                        {offer.status === "pending" ? (
                          <>
                            <Button
                              onClick={() => handleUpdateOfferStatus(offer.id, "accepted")}
                              size="xs"
                            >
                              <CheckCircle2Icon />
                              Accept
                            </Button>
                            <Button
                              onClick={() => handleUpdateOfferStatus(offer.id, "declined")}
                              size="xs"
                              variant="outline"
                            >
                              Decline
                            </Button>
                            <Button
                              onClick={() => handleUpdateOfferStatus(offer.id, "withdrawn")}
                              size="xs"
                              variant="ghost"
                            >
                              Withdraw
                            </Button>
                          </>
                        ) : (
                          <Button
                            onClick={() => handleUpdateOfferStatus(offer.id, "pending")}
                            size="xs"
                            variant="outline"
                          >
                            <RotateCcwIcon />
                            Reopen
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

        {tab === "documents" && (
          <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-col">
                <h2 className="font-heading font-semibold text-sm text-foreground">
                  Property documents & compliance pack
                </h2>
                <p className="text-muted-foreground text-xs">
                  Marketing brochures, agency e-sign letters, and statutory compliance PDFs.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Button onClick={() => setGenerateDocOpen(true)} size="sm" variant="outline">
                  <FilePlus2Icon />
                  Generate document
                </Button>
                <Button onClick={() => setUploadDocOpen(true)} size="sm">
                  <UploadIcon />
                  Upload PDF
                </Button>
              </div>
            </div>

            {DOCUMENT_GROUPS.map((groupKey) => {
              const groupMeta = DOCUMENT_GROUP_META[groupKey]
              const groupDocs = documents.filter((doc) => doc.group === groupKey)
              return (
                <section className="flex flex-col gap-2" key={groupKey}>
                  <div className="flex items-baseline justify-between gap-2">
                    <div>
                      <h3 className="font-medium text-foreground text-xs uppercase tracking-wider">
                        {groupMeta.label}
                      </h3>
                      <p className="text-muted-foreground text-xs">{groupMeta.description}</p>
                    </div>
                    <Badge size="sm" variant="secondary">
                      {groupDocs.length}
                    </Badge>
                  </div>

                  {groupDocs.length === 0 ? (
                    <div className="rounded-xl border border-dashed bg-card/50 px-4 py-5 text-center text-muted-foreground text-xs">
                      No documents in {groupMeta.label.toLowerCase()} yet.
                    </div>
                  ) : (
                    <div className="flex flex-col divide-y rounded-xl border bg-card">
                      {groupDocs.map((doc) => {
                        const esignMeta = ESIGN_STATUS_META[doc.esignStatus]
                        return (
                          <div
                            className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
                            key={doc.id}
                          >
                            <div className="flex min-w-0 items-start gap-2.5">
                              <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                                <FileTextIcon className="size-4" />
                              </span>
                              <div className="flex min-w-0 flex-col">
                                <span className="truncate font-medium text-foreground text-sm">
                                  {doc.title}
                                </span>
                                <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-muted-foreground text-xs tabular-nums">
                                  <span className="truncate font-mono text-[11px]">
                                    {doc.fileName}
                                  </span>
                                  <span>{doc.fileSizeLabel}</span>
                                  <span>
                                    Updated {doc.updatedAt} by {doc.uploadedBy}
                                  </span>
                                </div>
                              </div>
                            </div>

                            <div className="flex shrink-0 flex-wrap items-center gap-2">
                              {groupKey === "legal" && doc.esignStatus !== "not_applicable" && (
                                <StatusPill label={esignMeta.label} tone={esignMeta.tone} />
                              )}
                              <button
                                className="cursor-pointer rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                onClick={() => handleTogglePortalVisibility(doc.id)}
                                type="button"
                              >
                                <StatusPill
                                  icon={<GlobeIcon className="size-3" />}
                                  label={doc.portalVisible ? "Portal visible" : "Internal only"}
                                  tone={doc.portalVisible ? "teal" : "neutral"}
                                />
                              </button>
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  )}
                </section>
              )
            })}
          </div>
        )}

        {tab === "activity" && (
          <RecordActivity
            empty="No changes recorded yet."
            entries={activity}
            title="All activity"
          />
        )}
      </RecordOverview>

      <Dialog onOpenChange={setBookViewingOpen} open={bookViewingOpen}>
        <DialogPopup>
          <DialogHeader>
            <DialogTitle>Book viewing</DialogTitle>
            <DialogDescription>
              Schedule a viewing appointment for {property.displayAddress}.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleBookViewing}>
            <DialogPanel className="flex flex-col gap-4">
              <div className="grid grid-cols-2 gap-3">
                <Field>
                  <FieldLabel>Applicant name</FieldLabel>
                  <Input
                    onChange={(event) => setViewingApplicant(event.target.value)}
                    placeholder="e.g. Jonathan Hargreaves"
                    required
                    value={viewingApplicant}
                  />
                </Field>
                <Field>
                  <FieldLabel>Mobile</FieldLabel>
                  <Input
                    onChange={(event) => setViewingPhone(event.target.value)}
                    placeholder="07700 900412"
                    value={viewingPhone}
                  />
                </Field>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <Field>
                  <FieldLabel>Date</FieldLabel>
                  <Input
                    onChange={(event) => setViewingDate(event.target.value)}
                    placeholder="12 Dec 2026"
                    required
                    value={viewingDate}
                  />
                </Field>
                <Field>
                  <FieldLabel>Time</FieldLabel>
                  <Input
                    onChange={(event) => setViewingTime(event.target.value)}
                    placeholder="14:00"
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

      <Dialog
        onOpenChange={(open) => {
          if (!open) setFeedbackViewingId(null)
        }}
        open={feedbackViewingId !== null}
      >
        <DialogPopup>
          <DialogHeader>
            <DialogTitle>Record viewing feedback</DialogTitle>
            <DialogDescription>
              Select the UK follow-up outcome and log notes for the vendor or landlord.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSaveFeedback}>
            <DialogPanel className="flex flex-col gap-4">
              <Field>
                <FieldLabel>Follow-up outcome</FieldLabel>
                <Select
                  onValueChange={(value) => {
                    if (value && isViewingOutcome(value)) {
                      setFeedbackOutcome(value)
                    }
                  }}
                  value={feedbackOutcome}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectPopup>
                    {VIEWING_OUTCOMES.map((outcome) => (
                      <SelectItem key={outcome} value={outcome}>
                        {outcome}
                      </SelectItem>
                    ))}
                  </SelectPopup>
                </Select>
              </Field>
              <Field>
                <FieldLabel>Feedback notes</FieldLabel>
                <Textarea
                  onChange={(event) => setFeedbackNotes(event.target.value)}
                  placeholder="Buyer reaction to price, condition, room sizes, and next steps..."
                  size="sm"
                  value={feedbackNotes}
                />
              </Field>
            </DialogPanel>
            <DialogFooter>
              <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
              <Button type="submit">Save feedback</Button>
            </DialogFooter>
          </form>
        </DialogPopup>
      </Dialog>

      <Dialog onOpenChange={setLogOfferOpen} open={logOfferOpen}>
        <DialogPopup>
          <DialogHeader>
            <DialogTitle>{isLetting ? "Log tenancy application" : "Log offer"}</DialogTitle>
            <DialogDescription>
              Record a new {isLetting ? "tenancy application" : "purchase offer"} for{" "}
              {property.displayAddress}.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleLogOffer}>
            <DialogPanel className="flex flex-col gap-4">
              <div className="grid grid-cols-2 gap-3">
                <Field>
                  <FieldLabel>{isLetting ? "Applicant name" : "Purchaser name"}</FieldLabel>
                  <Input
                    onChange={(event) => setOfferApplicant(event.target.value)}
                    placeholder="e.g. Amelia Kensington"
                    required
                    value={offerApplicant}
                  />
                </Field>
                <Field>
                  <FieldLabel>{isLetting ? "Offered rent (£ pcm)" : "Offer amount (£)"}</FieldLabel>
                  <Input
                    onChange={(event) => setOfferAmount(event.target.value)}
                    placeholder={isLetting ? "4650" : "2800000"}
                    required
                    value={offerAmount}
                  />
                </Field>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <Field>
                  <FieldLabel>{isLetting ? "Tenant profile" : "Buying position"}</FieldLabel>
                  <Input
                    onChange={(event) => setOfferPosition(event.target.value)}
                    placeholder={isLetting ? "Corporate Relocation" : "Cash Buyer"}
                    value={offerPosition}
                  />
                </Field>
                <Field>
                  <FieldLabel>
                    {isLetting ? "Income / referencing" : "Financing summary"}
                  </FieldLabel>
                  <Input
                    onChange={(event) => setOfferFinancing(event.target.value)}
                    placeholder={
                      isLetting ? "Salary £120k, employer ref" : "AIP confirmed, 25% deposit"
                    }
                    value={offerFinancing}
                  />
                </Field>
              </div>
              <Field>
                <FieldLabel>Conditions</FieldLabel>
                <Textarea
                  onChange={(event) => setOfferConditions(event.target.value)}
                  placeholder="Move-in date, fixtures, chain conditions, or special clauses..."
                  size="sm"
                  value={offerConditions}
                />
              </Field>
            </DialogPanel>
            <DialogFooter>
              <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
              <Button type="submit">{isLetting ? "Log application" : "Log offer"}</Button>
            </DialogFooter>
          </form>
        </DialogPopup>
      </Dialog>

      <Dialog onOpenChange={setGenerateDocOpen} open={generateDocOpen}>
        <DialogPopup>
          <DialogHeader>
            <DialogTitle>Generate document</DialogTitle>
            <DialogDescription>
              Create a merged PDF or e-sign letter from agency templates for {property.reference}.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleGenerateDocument}>
            <DialogPanel className="flex flex-col gap-4">
              <Field>
                <FieldLabel>Document template</FieldLabel>
                <Select
                  onValueChange={(value) => {
                    if (value) setSelectedTemplateId(value)
                  }}
                  value={selectedTemplateId}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectPopup>
                    {DOCUMENT_TEMPLATES.map((template) => (
                      <SelectItem key={template.id} value={template.id}>
                        {template.title}
                      </SelectItem>
                    ))}
                  </SelectPopup>
                </Select>
              </Field>
              <label className="flex cursor-pointer items-center gap-2 text-sm">
                <Checkbox
                  checked={generatePortalVisible}
                  onCheckedChange={(checked) => setGeneratePortalVisible(Boolean(checked))}
                />
                <span>Publish to property portals & website</span>
              </label>
            </DialogPanel>
            <DialogFooter>
              <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
              <Button type="submit">Generate document</Button>
            </DialogFooter>
          </form>
        </DialogPopup>
      </Dialog>

      <Dialog onOpenChange={setUploadDocOpen} open={uploadDocOpen}>
        <DialogPopup>
          <DialogHeader>
            <DialogTitle>Upload PDF</DialogTitle>
            <DialogDescription>
              Attach a compliance certificate, title register, or marketing PDF to{" "}
              {property.reference}.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleUploadDocument}>
            <DialogPanel className="flex flex-col gap-4">
              <Field>
                <FieldLabel>Document title</FieldLabel>
                <Input
                  onChange={(event) => setUploadTitle(event.target.value)}
                  placeholder="e.g. Gas Safety Certificate CP12 (2026)"
                  required
                  value={uploadTitle}
                />
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field>
                  <FieldLabel>Document group</FieldLabel>
                  <Select
                    onValueChange={(value) => {
                      if (value && isDocumentGroup(value)) {
                        setUploadGroup(value)
                      }
                    }}
                    value={uploadGroup}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectPopup>
                      {DOCUMENT_GROUPS.map((group) => (
                        <SelectItem key={group} value={group}>
                          {DOCUMENT_GROUP_META[group].label}
                        </SelectItem>
                      ))}
                    </SelectPopup>
                  </Select>
                </Field>
                <Field>
                  <FieldLabel>File name (optional)</FieldLabel>
                  <Input
                    onChange={(event) => setUploadFileName(event.target.value)}
                    placeholder="certificate.pdf"
                    value={uploadFileName}
                  />
                </Field>
              </div>
              <label className="flex cursor-pointer items-center gap-2 text-sm">
                <Checkbox
                  checked={uploadPortalVisible}
                  onCheckedChange={(checked) => setUploadPortalVisible(Boolean(checked))}
                />
                <span>Visible on portals & client brochure downloads</span>
              </label>
            </DialogPanel>
            <DialogFooter>
              <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
              <Button type="submit">Attach PDF</Button>
            </DialogFooter>
          </form>
        </DialogPopup>
      </Dialog>
    </>
  )
}

export interface PropertyDetailScreenProps {
  property: PropertyRecord | null
  onBack: () => void
  onToggleMarket: (property: PropertyRecord) => void
  onToggleArchive: (property: PropertyRecord) => void
}

export function PropertyDetailScreen({
  property,
  onBack,
  onToggleMarket,
  onToggleArchive,
}: PropertyDetailScreenProps): React.ReactElement {
  if (!property) {
    return (
      <div className="p-6">
        <Empty className="rounded-2xl border bg-card py-20">
          <EmptyMedia variant="icon">
            <HomeIcon />
          </EmptyMedia>
          <EmptyHeader>
            <EmptyTitle>Property not found</EmptyTitle>
            <EmptyDescription>
              It may have been removed or the link is out of date.
            </EmptyDescription>
          </EmptyHeader>
          <Button onClick={onBack} size="sm">
            Back to Properties
          </Button>
        </Empty>
      </div>
    )
  }

  return (
    <PropertyDetailContent
      key={property.id}
      onBack={onBack}
      onToggleArchive={onToggleArchive}
      onToggleMarket={onToggleMarket}
      property={property}
    />
  )
}
