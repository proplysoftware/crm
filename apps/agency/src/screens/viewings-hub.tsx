import {
  BellRingIcon,
  CalendarCheck2Icon,
  CheckCircle2Icon,
  KeyRoundIcon,
  LockIcon,
  SendIcon,
  SparklesIcon,
  TriangleAlertIcon,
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
  type SortingState,
} from "@proply/ui/components/data-table"
import { MetricCard } from "@proply/ui/components/metric-card"
import { PageHeader } from "@proply/ui/components/page-header"
import { EmojiRating, StarRating } from "@proply/ui/components/star-and-emoji-rating"
import { Tabs, TabsList, TabsTab } from "@proply/ui/components/tabs"
import { toastManager } from "@proply/ui/components/toast"
import { WeekAgenda } from "@proply/ui/components/week-agenda"
import {
  createViewingAgendaEvents,
  INITIAL_LISTING_VIEWINGS,
  type ListingKind,
  type ListingViewingRecord,
  VIEWING_AGENDA_CALENDARS,
  VIEWING_METRIC_RANGES,
  VIEWING_METRIC_SERIES,
  VIEWING_OUTCOME_LABELS,
  VIEWING_PRICE_PERCEPTION_LABELS,
  type ViewingFollowUpOutcome,
  type ViewingMode,
  type ViewingStatus,
  WORKFLOW_CONFIG,
} from "../data/blueprint-workflows"

export interface ViewingsHubScreenProps {
  branchId?: string
}

const AGENDA_BASE_DATE = new Date(2026, 11, 11, 9, 45)
const AGENDA_INITIAL_EVENTS = createViewingAgendaEvents(AGENDA_BASE_DATE)

const OUTCOME_KEYS = Object.keys(VIEWING_OUTCOME_LABELS) as ViewingFollowUpOutcome[]

function viewingModeLabel(mode: ViewingMode): string {
  if (mode === "block_slot") return "Block Slot"
  if (mode === "open_house") return "Open House"
  return "Individual"
}

function viewingStatusVariant(
  status: ViewingStatus,
): "success" | "info" | "warning" | "destructive" | "secondary" | "outline" {
  if (status === "attended" || status === "confirmed") return "success"
  if (status === "awaiting_tenant_notice") return "destructive"
  if (status === "awaiting_confirmation") return "warning"
  if (status === "cancelled" || status === "no_show") return "secondary"
  return "outline"
}

interface ViewingColumnHandlers {
  onServeTenantNotice: (id: string) => void
  onToggleKeyCheckout: (id: string) => void
  onShareVendorFeedback: (id: string) => void
  onConvertToOffer: (id: string) => void
}

function createViewingColumns(
  handlers: ViewingColumnHandlers,
): DataTableColumnDef<ListingViewingRecord>[] {
  return [
    {
      accessorKey: "propertyAddress",
      header: ({ column }) => <DataTableColumnHeader column={column} title="Listing & Applicant" />,
      cell: ({ row }) => {
        const item = row.original
        return (
          <div className="flex flex-col gap-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge size="sm" variant={item.listingKind === "sale" ? "info" : "success"}>
                {item.listingKind === "sale" ? "Sale" : "Letting"}
              </Badge>
              <span className="font-medium text-sm">{item.propertyAddress}</span>
              <Badge size="sm" variant="outline">
                {item.listingId}
              </Badge>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-muted-foreground text-xs">
              <span>{item.applicantName}</span>
              <span>{viewingModeLabel(item.viewingMode)}</span>
              {item.parentViewingRef && (
                <Badge size="sm" variant="secondary">
                  Follow-on from {item.parentViewingRef}
                </Badge>
              )}
            </div>
          </div>
        )
      },
    },
    {
      id: "confirmations",
      header: "3-Party Confirmations",
      cell: ({ row }) => {
        const item = row.original
        return (
          <div className="flex flex-wrap items-center gap-1">
            <Badge size="sm" variant={item.agentConfirmed ? "success" : "outline"}>
              Agent
            </Badge>
            <Badge
              size="sm"
              variant={
                item.occupantConfirmed === "confirmed"
                  ? "success"
                  : item.occupantConfirmed === "not_required"
                    ? "secondary"
                    : "warning"
              }
            >
              {item.occupantConfirmed === "not_required" ? "Vacant" : "Occupant"}
            </Badge>
            <Badge size="sm" variant={item.applicantConfirmed ? "success" : "warning"}>
              Applicant
            </Badge>
          </div>
        )
      },
    },
    {
      id: "access",
      header: "Access & 24h Notice",
      cell: ({ row }) => {
        const item = row.original
        const noticeShort =
          item.occupancyType === "tenants" &&
          (item.occupantNoticeHours === null ||
            item.occupantNoticeHours < WORKFLOW_CONFIG.minTenantNoticeHours)
        return (
          <div className="flex flex-col items-start gap-1 text-xs">
            {item.occupancyType === "tenants" ? (
              <div className="flex items-center gap-1.5">
                <Badge size="sm" variant={noticeShort ? "destructive" : "success"}>
                  {item.occupantNoticeSentAt
                    ? `24h Notice (${item.occupantNoticeHours ?? 24}h)`
                    : "24h Notice Due"}
                </Badge>
                {!item.occupantNoticeSentAt && (
                  <Button
                    onClick={(event) => {
                      event.stopPropagation()
                      handlers.onServeTenantNotice(item.id)
                    }}
                    size="xs"
                    variant="outline"
                  >
                    <BellRingIcon />
                    Serve Notice
                  </Button>
                )}
              </div>
            ) : (
              <span className="text-muted-foreground capitalize">
                {item.accessMethod.replaceAll("_", " ")}
              </span>
            )}
            {item.keySetCode && (
              <Button
                onClick={(event) => {
                  event.stopPropagation()
                  handlers.onToggleKeyCheckout(item.id)
                }}
                size="xs"
                variant={item.keyCheckedOut ? "secondary" : "outline"}
              >
                <KeyRoundIcon />
                {item.keyCheckedOut ? `Return ${item.keySetCode}` : `Check Out ${item.keySetCode}`}
              </Button>
            )}
          </div>
        )
      },
    },
    {
      accessorKey: "outcome",
      header: "Status & Follow-Up",
      cell: ({ row }) => {
        const item = row.original
        return (
          <div className="flex flex-col items-start gap-1">
            <Badge size="sm" variant={viewingStatusVariant(item.status)}>
              {item.status.replaceAll("_", " ")}
            </Badge>
            <span className="text-muted-foreground text-xs">
              {VIEWING_OUTCOME_LABELS[item.outcome]}
            </span>
          </div>
        )
      },
    },
    {
      id: "actions",
      header: "Workflow Actions",
      cell: ({ row }) => {
        const item = row.original
        return (
          <div
            className="flex flex-wrap items-center gap-1.5"
            onClick={(event) => event.stopPropagation()}
          >
            <Button
              disabled={Boolean(item.sharedWithOwnerAt)}
              onClick={() => handlers.onShareVendorFeedback(item.id)}
              size="xs"
              variant="outline"
            >
              <SendIcon />
              {item.sharedWithOwnerAt ? "Shared" : "Share Owner Feedback"}
            </Button>
            {item.convertedOfferRef ? (
              <Badge size="sm" variant="success">
                {item.convertedOfferRef}
              </Badge>
            ) : (
              <Button onClick={() => handlers.onConvertToOffer(item.id)} size="xs">
                <SparklesIcon />
                Convert to Offer
              </Button>
            )}
          </div>
        )
      },
    },
  ]
}

export function ViewingsHubScreen({
  branchId = "all",
}: ViewingsHubScreenProps): React.ReactElement {
  const [viewings, setViewings] = useState<ListingViewingRecord[]>(INITIAL_LISTING_VIEWINGS)
  const [kindFilter, setKindFilter] = useState<"all" | ListingKind>("all")
  const [selectedId, setSelectedId] = useState<string>(INITIAL_LISTING_VIEWINGS[0]?.id ?? "")
  const [sorting, setSorting] = useState<SortingState>([])

  const scopedViewings = useMemo(
    () =>
      viewings.filter((item) => {
        const matchesBranch = branchId === "all" || item.branchId === branchId
        const matchesKind = kindFilter === "all" || item.listingKind === kindFilter
        return matchesBranch && matchesKind
      }),
    [viewings, branchId, kindFilter],
  )

  const selectedViewing = useMemo(
    () => scopedViewings.find((v) => v.id === selectedId) ?? scopedViewings[0] ?? viewings[0],
    [scopedViewings, selectedId, viewings],
  )

  const handleToggleKeyCheckout = useCallback((id: string) => {
    let message = ""
    let blocked = false
    setViewings((prev) =>
      prev.map((item) => {
        if (item.id !== id || !item.keySetCode) return item
        if (
          !item.keyCheckedOut &&
          item.occupancyType === "tenants" &&
          item.occupantConfirmed !== "confirmed"
        ) {
          blocked = true
          return item
        }
        const nextOut = !item.keyCheckedOut
        message = nextOut
          ? `${item.keySetCode} checked out for ${item.negotiator}`
          : `${item.keySetCode} checked back in to branch cabinet`
        return { ...item, keyCheckedOut: nextOut }
      }),
    )
    if (blocked) {
      toastManager.add({
        title: "Key checkout blocked",
        description:
          "Sitting tenant must confirm key permission before office keys leave the branch.",
        type: "error",
      })
      return
    }
    if (message) {
      toastManager.add({
        title: "Key custody updated",
        description: message,
        type: "info",
      })
    }
  }, [])

  const handleServeTenantNotice = useCallback((id: string) => {
    let targetAddress = ""
    setViewings((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item
        targetAddress = item.propertyAddress
        return {
          ...item,
          occupantNoticeSentAt: "Today, 10:15",
          occupantNoticeHours: WORKFLOW_CONFIG.minTenantNoticeHours,
          status: "awaiting_confirmation",
        }
      }),
    )
    if (targetAddress) {
      toastManager.add({
        title: "24h statutory entry notice served",
        description: `Written notice and tokenized consent link dispatched to sitting tenant at ${targetAddress}.`,
        type: "info",
      })
    }
  }, [])

  const handleShareVendorFeedback = useCallback((id: string) => {
    let targetAddress = ""
    setViewings((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item
        targetAddress = item.propertyAddress
        return {
          ...item,
          sharedWithOwnerAt: "Just now",
        }
      }),
    )
    if (targetAddress) {
      toastManager.add({
        title: "Vendor-safe feedback shared",
        description: `Sanitised owner summary dispatched for ${targetAddress}. Internal negotiator notes withheld.`,
        type: "success",
      })
    }
  }, [])

  const handleConvertToOffer = useCallback((id: string) => {
    let summary = ""
    setViewings((prev) =>
      prev.map((item) => {
        if (item.id !== id || item.convertedOfferRef) return item
        const prefix = item.listingKind === "sale" ? "SOF" : "LOF"
        const ref = `${prefix}-2026-${item.reference.slice(-3)}`
        summary =
          item.listingKind === "sale"
            ? `Created Sales Offer ${ref} (Module 7) from ${item.reference}`
            : `Created Lettings Offer ${ref} (Module 8) from ${item.reference}`
        return {
          ...item,
          status: "attended",
          outcome: "made_offer",
          convertedOfferRef: ref,
        }
      }),
    )
    if (summary) {
      toastManager.add({
        title: "Converted to offer",
        description: summary,
        type: "success",
      })
    }
  }, [])

  const handleFeedbackChange = useCallback(
    (
      id: string,
      patch: Partial<Pick<ListingViewingRecord, "starRating" | "pricePerceptionIndex" | "outcome">>,
    ) => {
      setViewings((prev) => prev.map((item) => (item.id === id ? { ...item, ...patch } : item)))
    },
    [],
  )

  const columns = useMemo(
    () =>
      createViewingColumns({
        onServeTenantNotice: handleServeTenantNotice,
        onToggleKeyCheckout: handleToggleKeyCheckout,
        onShareVendorFeedback: handleShareVendorFeedback,
        onConvertToOffer: handleConvertToOffer,
      }),
    [
      handleConvertToOffer,
      handleServeTenantNotice,
      handleShareVendorFeedback,
      handleToggleKeyCheckout,
    ],
  )

  const confirmedCount = scopedViewings.filter(
    (v) => v.status === "confirmed" || v.status === "attended",
  ).length
  const offerCount = scopedViewings.filter((v) => v.convertedOfferRef !== null).length

  return (
    <div className="flex min-h-full flex-col gap-5 p-6">
      <PageHeader
        actions={
          <Tabs
            onValueChange={(value) => setKindFilter(value as "all" | ListingKind)}
            value={kindFilter}
          >
            <TabsList>
              <TabsTab value="all">All Listings</TabsTab>
              <TabsTab value="sale">Sales</TabsTab>
              <TabsTab value="letting">Lettings</TabsTab>
            </TabsList>
          </Tabs>
        }
        badge={
          <div className="flex items-center gap-1.5">
            <Badge size="sm" variant="success">
              {confirmedCount} Confirmed / Attended
            </Badge>
            <Badge size="sm" variant="info">
              {offerCount} Converted to Offer
            </Badge>
          </div>
        }
        description="Module 6A (WF-02) listing-bound viewings with strict sale and letting isolation, 3-party confirmations, 24h sitting-tenant notice, key custody, and vendor-safe feedback."
        title="Listing-Bound Viewings Hub"
      />

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <div className="xl:col-span-5">
          <WeekAgenda
            calendars={VIEWING_AGENDA_CALENDARS}
            className="max-w-none"
            endHour={18}
            events={AGENDA_INITIAL_EVENTS}
            now={AGENDA_BASE_DATE}
            onEventChange={(event) => {
              toastManager.add({
                title: "Viewing rescheduled in diary",
                description: `${event.title} moved; confirmations and follow-up due date recalculated.`,
                type: "info",
              })
            }}
            startHour={9}
          />
        </div>

        <div className="flex flex-col gap-4 xl:col-span-7">
          <MetricCard
            className="max-w-none"
            defaultRange="30d"
            format={{ maximumFractionDigits: 0 }}
            locale="en-GB"
            ranges={VIEWING_METRIC_RANGES}
            series={VIEWING_METRIC_SERIES}
            title="Confirmation Rate & Viewing-to-Offer Conversion (%)"
          />

          {selectedViewing && (
            <Card>
              <CardHeader>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <CardTitle className="flex items-center gap-2 text-base">
                      <CalendarCheck2Icon className="size-4" />
                      Structured Feedback & Price Perception ({selectedViewing.reference})
                    </CardTitle>
                    <CardDescription>
                      {selectedViewing.propertyAddress} ({selectedViewing.applicantName})
                    </CardDescription>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge
                      size="sm"
                      variant={selectedViewing.listingKind === "sale" ? "info" : "success"}
                    >
                      {selectedViewing.listingId}
                    </Badge>
                    <Button
                      disabled={Boolean(selectedViewing.sharedWithOwnerAt)}
                      onClick={() => handleShareVendorFeedback(selectedViewing.id)}
                      size="xs"
                      variant="outline"
                    >
                      <SendIcon />
                      {selectedViewing.sharedWithOwnerAt
                        ? `Shared ${selectedViewing.sharedWithOwnerAt}`
                        : "Share Vendor-Safe Summary"}
                    </Button>
                  </div>
                </div>
              </CardHeader>
              <CardPanel className="grid grid-cols-1 gap-5 md:grid-cols-12">
                <div className="flex flex-col gap-4 md:col-span-6">
                  <div className="flex flex-col gap-1.5">
                    <span className="font-medium text-xs uppercase tracking-wider text-muted-foreground">
                      Applicant Overall Impression
                    </span>
                    <StarRating
                      aria-label="Viewing overall rating"
                      onValueChange={(value) =>
                        handleFeedbackChange(selectedViewing.id, { starRating: value })
                      }
                      value={selectedViewing.starRating}
                    />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <span className="font-medium text-xs uppercase tracking-wider text-muted-foreground">
                      11-Value Follow-Up Outcome
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {OUTCOME_KEYS.map((key) => (
                        <Button
                          key={key}
                          onClick={() => handleFeedbackChange(selectedViewing.id, { outcome: key })}
                          size="xs"
                          variant={selectedViewing.outcome === key ? "default" : "outline"}
                        >
                          {VIEWING_OUTCOME_LABELS[key]}
                        </Button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="flex flex-col items-center justify-center rounded-xl border bg-muted/30 p-4 md:col-span-6">
                  <span className="mb-2 font-medium text-xs uppercase tracking-wider text-muted-foreground">
                    Applicant Price Perception
                  </span>
                  <EmojiRating
                    aria-label="Applicant price perception"
                    labels={VIEWING_PRICE_PERCEPTION_LABELS}
                    onValueChange={(value) =>
                      handleFeedbackChange(selectedViewing.id, { pricePerceptionIndex: value })
                    }
                    value={selectedViewing.pricePerceptionIndex}
                  />
                </div>

                <div className="grid grid-cols-1 gap-3 md:col-span-12 md:grid-cols-2">
                  <div className="flex flex-col gap-1.5 rounded-xl border bg-success/5 p-3">
                    <div className="flex items-center gap-1.5 font-medium text-xs text-success-foreground">
                      <CheckCircle2Icon className="size-3.5" />
                      Vendor-Safe Owner Summary
                    </div>
                    <p className="text-pretty text-xs text-foreground">
                      {selectedViewing.vendorSafeSummary}
                    </p>
                  </div>
                  <div className="flex flex-col gap-1.5 rounded-xl border bg-warning/8 p-3">
                    <div className="flex items-center gap-1.5 font-medium text-xs text-warning-foreground">
                      <LockIcon className="size-3.5" />
                      Internal Negotiator Notes (Never Shared)
                    </div>
                    <p className="text-pretty text-xs text-muted-foreground">
                      {selectedViewing.internalNotes}
                    </p>
                  </div>
                </div>
              </CardPanel>
            </Card>
          )}
        </div>
      </div>

      {scopedViewings.some((v) => v.status === "awaiting_tenant_notice") && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-warning/40 bg-warning/10 px-4 py-3 text-xs text-warning-foreground">
          <div className="flex items-center gap-2">
            <TriangleAlertIcon className="size-4 shrink-0" />
            <span>
              Statutory Housing Act quiet-enjoyment guard active: tenanted listings require at least
              24 hours written notice and sitting-tenant consent before key checkout.
            </span>
          </div>
        </div>
      )}

      <DataTable
        activeRowId={selectedViewing?.id ?? null}
        columns={columns}
        data={scopedViewings}
        getRowId={(row) => row.id}
        onRowClick={(row) => setSelectedId(row.id)}
        onSortingChange={setSorting}
        sorting={sorting}
      />
    </div>
  )
}
