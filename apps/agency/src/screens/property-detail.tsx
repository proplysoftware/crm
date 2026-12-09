import {
  ArchiveIcon,
  ArchiveRestoreIcon,
  CalendarDaysIcon,
  FileTextIcon,
  GlobeIcon,
  HandshakeIcon,
  HomeIcon,
} from "lucide-react"
import { useState } from "react"

import { Button } from "@proply/ui/components/button"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@proply/ui/components/empty"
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
import { StatusDot, StatusPill } from "@proply/ui/components/status-dot"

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

const WITHDRAWN_STAGE_INDEX = 1
const UNKNOWN_DATE = "—"

function initialsOf(name: string): string {
  return name
    .split(" ")
    .filter((part) => /^[A-Za-z]/.test(part))
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("")
}

function currentStageIndex(property: PropertyRecord): number {
  if (property.status === "withdrawn") return WITHDRAWN_STAGE_INDEX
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
        <span className="py-1.5 tabular-nums leading-5">
          {formatPropertyPrice(property)}
          {qualifier && property.priceQualifier !== "poa" && (
            <span className="text-muted-foreground"> · {qualifier}</span>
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

function TabPlaceholder({
  icon: Icon,
  title,
  description,
}: {
  icon: typeof HomeIcon
  title: string
  description: string
}) {
  return (
    <Empty className="rounded-xl border bg-card py-14">
      <EmptyMedia variant="icon">
        <Icon />
      </EmptyMedia>
      <EmptyHeader>
        <EmptyTitle>{title}</EmptyTitle>
        <EmptyDescription>{description}</EmptyDescription>
      </EmptyHeader>
    </Empty>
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
}: PropertyDetailScreenProps) {
  const [tab, setTab] = useState<DetailTab>("overview")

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

  const progress = progressPercent(property)
  const upcoming = nextStage(property)
  const activity = buildActivity(property)
  const milestones = buildMilestones(property)
  const completedStages = milestones.filter((item) => item.done === STAGE_PERCENT.complete).length

  return (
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
          <span className="text-muted-foreground text-xs">
            {property.reference} · {property.propertyType}
          </span>
        </>
      }
      back={{
        label: property.archivedAt ? "Archived properties" : "Properties",
        onClick: onBack,
      }}
      onTabChange={(id) => setTab(id as DetailTab)}
      properties={buildProperties(property)}
      summary={buildSummary(property)}
      tabs={[
        { id: "overview", label: "Overview" },
        { id: "viewings", label: "Viewings" },
        { id: "offers", label: "Offers" },
        { id: "documents", label: "Documents" },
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
                label: property.kind === "letting" ? "Rent" : "Asking",
                value: formatPropertyPrice(property),
              },
              {
                label: "Rooms",
                value: `${property.bedrooms} bed · ${property.bathrooms} bath · ${property.receptions} rec`,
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
            title={property.kind === "letting" ? "Letting progress" : "Sales progress"}
            tone={property.accentTone}
            value={progress}
          />
          <RecordMilestones items={milestones} title="Progression" tone={property.accentTone} />
          <RecordActivity
            empty="No changes recorded yet."
            entries={activity.slice(0, 4)}
            title="Latest updates"
          />
        </>
      )}
      {tab === "viewings" && (
        <TabPlaceholder
          description="Booked and completed viewings for this property will show here."
          icon={CalendarDaysIcon}
          title="No viewings yet"
        />
      )}
      {tab === "offers" && (
        <TabPlaceholder
          description="Offers from applicants and their status will show here."
          icon={HandshakeIcon}
          title="No offers yet"
        />
      )}
      {tab === "documents" && (
        <TabPlaceholder
          description="EPCs, floor plans, contracts and compliance certificates will show here."
          icon={FileTextIcon}
          title="No documents yet"
        />
      )}
      {tab === "activity" && (
        <RecordActivity empty="No changes recorded yet." entries={activity} title="All activity" />
      )}
    </RecordOverview>
  )
}
