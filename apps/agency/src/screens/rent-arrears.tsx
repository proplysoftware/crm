import {
  AlertTriangleIcon,
  CalendarClockIcon,
  CheckCircle2Icon,
  HandCoinsIcon,
  ScaleIcon,
  SendIcon,
  ShieldAlertIcon,
  ShieldCheckIcon,
} from "lucide-react"
import type React from "react"
import { useCallback, useMemo, useState } from "react"
import { Badge } from "@proply/ui/components/badge"
import { Button } from "@proply/ui/components/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@proply/ui/components/card"
import {
  DataTable,
  type DataTableColumnDef,
  DataTableColumnHeader,
  type SortingState,
} from "@proply/ui/components/data-table"
import { DraftReview } from "@proply/ui/components/draft-review"
import { IncidentBanner } from "@proply/ui/components/incident-banner"
import { PageHeader } from "@proply/ui/components/page-header"
import { RadialGauge } from "@proply/ui/components/radial-gauge"
import { SmartSearch } from "@proply/ui/components/smart-search"
import { Tabs, TabsList, TabsPanel, TabsTab } from "@proply/ui/components/tabs"
import { toastManager } from "@proply/ui/components/toast"
import { TriageDesk, type TriageItem } from "@proply/ui/components/triage-desk"
import {
  ACCOUNTS_CONFIG,
  ARREARS_DRAFT_ATTACHMENT,
  ARREARS_DRAFT_BODIES,
  ARREARS_DRAFT_RECIPIENTS,
  ARREARS_FEED_GATE_UPDATES,
  ARREARS_RECOVERY_BANDS,
  ARREARS_SEARCH_TICKETS,
  ARREARS_TRIAGE_ITEMS,
  computeTfaDailyInterestPence,
  formatGbpFromPence,
  INITIAL_ARREARS_CASES,
  type ArrearsCaseRecord,
  type ArrearsStage,
} from "../data/accounts"

const STAGE_META: Record<
  ArrearsStage,
  { label: string; variant: "info" | "warning" | "error" | "success" | "secondary" }
> = {
  stage_1_day3: { label: "Stage 1 (Day 3)", variant: "info" },
  stage_2_day7: { label: "Stage 2 (Day 7)", variant: "warning" },
  stage_3_day14: { label: "Stage 3 (Day 14)", variant: "warning" },
  stage_4_day21: { label: "Stage 4 (Day 21+)", variant: "error" },
  stage_5_legal: { label: "Stage 5 (Sec 8)", variant: "error" },
  payment_plan_active: { label: "Payment Plan", variant: "success" },
  on_hold_uc_apa: { label: "UC APA Hold", variant: "secondary" },
}

const SMART_SEARCH_EXAMPLES = [
  "status:open priority>=3",
  "status:pending",
  "channel:phone",
  "owner:me",
]

function buildArrearsColumns(handlers: {
  onNotifyRgi: (record: ArrearsCaseRecord) => void
  onActivatePlan: (record: ArrearsCaseRecord) => void
  onPlaceUcHold: (record: ArrearsCaseRecord) => void
}): DataTableColumnDef<ArrearsCaseRecord>[] {
  return [
    {
      accessorKey: "tenantName",
      header: ({ column }) => <DataTableColumnHeader column={column} title="Tenancy & Property" />,
      cell: ({ row }) => {
        const item = row.original
        return (
          <div className="flex flex-col gap-0.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-medium text-foreground">{item.tenantName}</span>
              <span className="font-mono text-muted-foreground text-xs">{item.tenancyRef}</span>
            </div>
            <span className="text-muted-foreground text-xs">
              {item.propertyAddress}, {item.postcode}
            </span>
            <span className="text-muted-foreground text-xs">{item.serviceLevel}</span>
          </div>
        )
      },
    },
    {
      accessorKey: "arrearsPrincipalPence",
      header: ({ column }) => <DataTableColumnHeader column={column} title="Rent Arrears & TFA" />,
      cell: ({ row }) => {
        const item = row.original
        const dailyPence = computeTfaDailyInterestPence(item.arrearsPrincipalPence)
        return (
          <div className="flex flex-col gap-0.5 tabular-nums">
            <span className="font-semibold text-foreground">
              {formatGbpFromPence(item.arrearsPrincipalPence)}
            </span>
            <span className="text-muted-foreground text-xs">
              {item.daysOverdue}d overdue ({item.monthsInArrears.toFixed(1)}m rent)
            </span>
            {item.tfaInterestEligible ? (
              <span className="text-warning-foreground text-xs">
                TFA 7.75%: {formatGbpFromPence(dailyPence)}/day (Accrued{" "}
                {formatGbpFromPence(item.tfaAccruedInterestPence)})
              </span>
            ) : (
              <span className="text-muted-foreground text-xs">TFA interest £0.00</span>
            )}
          </div>
        )
      },
    },
    {
      accessorKey: "stage",
      header: ({ column }) => <DataTableColumnHeader column={column} title="Escalation & Holds" />,
      cell: ({ row }) => {
        const item = row.original
        const meta = STAGE_META[item.stage]
        return (
          <div className="flex flex-col items-start gap-1">
            <Badge size="sm" variant={meta.variant}>
              {meta.label}
            </Badge>
            {item.paymentPlanSummary && (
              <span className="text-success-foreground text-xs">{item.paymentPlanSummary}</span>
            )}
            {item.ucApaHoldUntil && (
              <span className="text-info-foreground text-xs">
                UC Disregard {formatGbpFromPence(item.ucPendingPence)} until {item.ucApaHoldUntil}
              </span>
            )}
            {!item.paymentPlanSummary && !item.ucApaHoldUntil && (
              <span className="text-muted-foreground text-xs">{item.lastChaseSent}</span>
            )}
          </div>
        )
      },
    },
    {
      accessorKey: "ground8ThresholdMet",
      header: ({ column }) => (
        <DataTableColumnHeader column={column} title="RGI & Ground 8 (RRA 2025)" />
      ),
      cell: ({ row }) => {
        const item = row.original
        return (
          <div className="flex flex-col items-start gap-1">
            {item.ground8ThresholdMet ? (
              <Badge size="sm" variant="error">
                <ScaleIcon />
                Ground 8 Met (3m / 4w notice)
              </Badge>
            ) : item.ucPendingPence > 0 ? (
              <Badge size="sm" variant="info">
                Ground 8 Blocked (UC Protection)
              </Badge>
            ) : (
              <span className="text-muted-foreground text-xs">Below 3m Ground 8 threshold</span>
            )}
            {item.rgiPolicyBound && item.rgiReference && (
              <Badge size="sm" variant="success">
                RGI Filed: {item.rgiReference}
              </Badge>
            )}
            {item.rgiPolicyBound && !item.rgiReference && item.rgiNotifyDaysLeft !== null && (
              <Badge
                size="sm"
                variant={
                  item.rgiNotifyDaysLeft <= ACCOUNTS_CONFIG.rgiWindowWarningDays
                    ? "error"
                    : "warning"
                }
              >
                <AlertTriangleIcon />
                RGI SLA: {item.rgiNotifyDaysLeft}d left
              </Badge>
            )}
            {item.guarantorName && (
              <span className="text-muted-foreground text-xs">Guarantor: {item.guarantorName}</span>
            )}
          </div>
        )
      },
    },
    {
      id: "actions",
      header: () => <span>Credit Control</span>,
      enableSorting: false,
      cell: ({ row }) => {
        const item = row.original
        return (
          <div className="flex flex-wrap items-center gap-1.5">
            {item.rgiPolicyBound && !item.rgiReference && (
              <Button onClick={() => handlers.onNotifyRgi(item)} size="xs" variant="default">
                <ShieldAlertIcon />
                Notify RGI
              </Button>
            )}
            {item.stage !== "payment_plan_active" && item.stage !== "on_hold_uc_apa" && (
              <Button onClick={() => handlers.onActivatePlan(item)} size="xs" variant="outline">
                <HandCoinsIcon />
                Payment Plan
              </Button>
            )}
            {item.stage !== "on_hold_uc_apa" && (
              <Button onClick={() => handlers.onPlaceUcHold(item)} size="xs" variant="ghost">
                <CalendarClockIcon />
                UC Hold
              </Button>
            )}
          </div>
        )
      },
    },
  ]
}

export interface RentArrearsScreenProps {
  branchId?: string
}

export function RentArrearsScreen({
  branchId = "all",
}: RentArrearsScreenProps): React.ReactElement {
  const [cases, setCases] = useState<ArrearsCaseRecord[]>(INITIAL_ARREARS_CASES)
  const [sorting, setSorting] = useState<SortingState>([])
  const [caseFilter, setCaseFilter] = useState<"all" | "chasing" | "protected" | "legal">("all")
  const [feedBannerOpen, setFeedBannerOpen] = useState(true)
  const [recoveryRatePct, setRecoveryRatePct] = useState(91)

  const scopedCases = useMemo(
    () => cases.filter((item) => branchId === "all" || item.branchId === branchId),
    [cases, branchId],
  )

  const visibleCases = useMemo(() => {
    if (caseFilter === "chasing") {
      return scopedCases.filter(
        (c) =>
          c.stage === "stage_1_day3" ||
          c.stage === "stage_2_day7" ||
          c.stage === "stage_3_day14" ||
          c.stage === "stage_4_day21",
      )
    }
    if (caseFilter === "protected") {
      return scopedCases.filter(
        (c) => c.stage === "payment_plan_active" || c.stage === "on_hold_uc_apa",
      )
    }
    if (caseFilter === "legal") {
      return scopedCases.filter(
        (c) => c.ground8ThresholdMet || (c.rgiPolicyBound && c.rgiNotifyDaysLeft !== null),
      )
    }
    return scopedCases
  }, [scopedCases, caseFilter])

  const summary = useMemo(() => {
    let totalPrincipalPence = 0
    let rgiPendingCount = 0
    let ground8ReadyCount = 0
    let protectedCount = 0
    for (const item of scopedCases) {
      totalPrincipalPence += item.arrearsPrincipalPence
      if (item.rgiPolicyBound && !item.rgiReference) rgiPendingCount += 1
      if (item.ground8ThresholdMet) ground8ReadyCount += 1
      if (item.stage === "payment_plan_active" || item.stage === "on_hold_uc_apa") {
        protectedCount += 1
      }
    }
    return {
      totalPrincipalPence,
      rgiPendingCount,
      ground8ReadyCount,
      protectedCount,
    }
  }, [scopedCases])

  const handleNotifyRgi = useCallback((record: ArrearsCaseRecord) => {
    const ref = `RGI-CLM-${record.tenancyRef.slice(-4)}`
    setCases((prev) =>
      prev.map((item) =>
        item.id === record.id
          ? {
              ...item,
              rgiReference: ref,
              rgiNotifyDaysLeft: null,
              lastChaseSent: `RGI Notification Pack submitted (${ref})`,
            }
          : item,
      ),
    )
    toastManager.add({
      title: `RGI insurer notified (${ref})`,
      description: `Condition-precedent claim pack exported for ${record.propertyAddress} ahead of SLA deadline.`,
      type: "success",
    })
  }, [])

  const handlePlaceUcHold = useCallback((record: ArrearsCaseRecord) => {
    setCases((prev) =>
      prev.map((item) =>
        item.id === record.id
          ? {
              ...item,
              stage: "on_hold_uc_apa",
              ucApaHoldUntil: "08 Jan 2027",
              tfaInterestEligible: false,
              lastChaseSent: "Paused under verified UC APA hold",
            }
          : item,
      ),
    )
    toastManager.add({
      title: "UC APA statutory hold applied",
      description: `Automated chasing and TFA interest paused for ${record.tenantName} until 08 Jan 2027.`,
      type: "info",
    })
  }, [])

  const handleActivatePlan = useCallback((record: ArrearsCaseRecord) => {
    const instalmentPence = Math.ceil(record.arrearsPrincipalPence / 3)
    setCases((prev) =>
      prev.map((item) =>
        item.id === record.id
          ? {
              ...item,
              stage: "payment_plan_active",
              tfaInterestEligible: false,
              paymentPlanSummary: `${formatGbpFromPence(item.monthlyRentPence)} + ${formatGbpFromPence(instalmentPence)}/mo (0 of 3 paid)`,
              lastChaseSent: "Landlord-approved Payment Plan activated",
            }
          : item,
      ),
    )
    setRecoveryRatePct((prev) => Math.min(99, prev + 2))
    toastManager.add({
      title: "Payment Plan activated",
      description: `Escalation paused for ${record.tenantName} with 2-working-day instalment grace monitoring.`,
      type: "success",
    })
  }, [])

  const handleTriageResolve = useCallback(
    (item: TriageItem, action: "approve" | "edit" | "reject") => {
      if (action === "approve" || action === "edit") {
        setRecoveryRatePct((prev) => Math.min(99, prev + 1))
        if (item.id === "triage-rgi-1") {
          const target = cases.find((c) => c.id === "arr-01")
          if (target) handleNotifyRgi(target)
          return
        }
        toastManager.add({
          title: `Credit-control action ${action === "edit" ? "edited & approved" : "approved"}`,
          description: `${item.title} logged to Module 15 delivery audit trail.`,
          type: "success",
        })
      } else {
        toastManager.add({
          title: "Automated escalation held",
          description: `${item.title} suppressed and flagged for Branch Manager review.`,
          type: "warning",
        })
      }
    },
    [cases, handleNotifyRgi],
  )

  const columns = useMemo(
    () =>
      buildArrearsColumns({
        onNotifyRgi: handleNotifyRgi,
        onActivatePlan: handleActivatePlan,
        onPlaceUcHold: handlePlaceUcHold,
      }),
    [handleActivatePlan, handleNotifyRgi, handlePlaceUcHold],
  )

  return (
    <div className="flex min-h-full flex-col gap-6 p-6">
      <PageHeader
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              onClick={() =>
                toastManager.add({
                  title: "Morning bank-feed gate verified",
                  description:
                    "Open Banking AISP synced at 08:42 GMT. Zero false-chase protection active.",
                  type: "success",
                })
              }
              size="sm"
              variant="outline"
            >
              <CheckCircle2Icon />
              Verify Bank Gate
            </Button>
            <Button
              onClick={() =>
                toastManager.add({
                  title: "Daily escalation sweep completed",
                  description:
                    "Evaluated 6 active arrears cases within 08:00 to 20:00 Europe/London quiet hours.",
                  type: "info",
                })
              }
              size="sm"
            >
              <SendIcon />
              Run Daily Chase Sweep
            </Button>
          </div>
        }
        badge={
          <Badge size="sm" variant="success">
            <ShieldCheckIcon />
            Zero-False-Chase Gate Cleared
          </Badge>
        }
        description="WF-11 bank-feed-first rent chasing ladder (Day 3 / 7 / 14 / 21), Guarantor & RGI 14 to 30 day SLA alerts, TFA 2019 BoE + 3% interest cap, UC APA holds, and RRA 2025 Ground 8 guards."
        title="Monthly Rent Chasing & Arrears Desk"
      />

      {feedBannerOpen && (
        <IncidentBanner
          action={
            <Button
              onClick={() =>
                toastManager.add({
                  title: "Unallocated receipt opened",
                  description:
                    "£1,950.00 credit from C REID PERSONAL ACCT held 24h to match TEN-3082 before chasing.",
                  type: "info",
                })
              }
              size="xs"
              variant="outline"
            >
              Inspect Suspense Hold
            </Button>
          }
          affected={[
            "Open Banking AISP (08:42 GMT)",
            "48 Auto-Matched Credits",
            "1 Suspense Hold (£1,950.00)",
          ]}
          className="max-w-none"
          defaultExpanded={false}
          dismissible
          onDismiss={() => setFeedBannerOpen(false)}
          timezone="GMT"
          title="Open Banking Zero-False-Chase Freshness Gate Passed (Before 09:00 London Cutoff)"
          updates={ARREARS_FEED_GATE_UPDATES}
        />
      )}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
        <Card className="max-w-none">
          <CardHeader className="pb-2">
            <CardDescription>Eligible Rent Arrears Principal</CardDescription>
            <CardTitle className="text-2xl tabular-nums">
              {formatGbpFromPence(summary.totalPrincipalPence)}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-muted-foreground text-xs">
            Strict rent_demand only (recharges excluded)
          </CardContent>
        </Card>
        <Card className="max-w-none">
          <CardHeader className="pb-2">
            <CardDescription>TFA 2019 Statutory Cap</CardDescription>
            <CardTitle className="text-2xl tabular-nums">7.75% APR</CardTitle>
          </CardHeader>
          <CardContent className="text-muted-foreground text-xs">
            BoE 4.75% + 3.00% simple after Day 14 (£0 admin fees)
          </CardContent>
        </Card>
        <Card className="max-w-none">
          <CardHeader className="pb-2">
            <CardDescription>RGI Notification Alerts</CardDescription>
            <CardTitle className="text-2xl tabular-nums">{summary.rgiPendingCount} Open</CardTitle>
          </CardHeader>
          <CardContent className="text-muted-foreground text-xs">
            14 to 30 day underwriter SLA tracked per case
          </CardContent>
        </Card>
        <Card className="max-w-none">
          <CardHeader className="pb-2">
            <CardDescription>RRA 2025 Ground 8 & Holds</CardDescription>
            <CardTitle className="text-2xl tabular-nums">
              {summary.ground8ReadyCount} Ready / {summary.protectedCount} Protected
            </CardTitle>
          </CardHeader>
          <CardContent className="text-muted-foreground text-xs">
            3-month threshold excl. verified UC pending delay
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <TriageDesk
          className="max-w-none"
          items={ARREARS_TRIAGE_ITEMS}
          onResolve={handleTriageResolve}
          title="Credit Control Triage Queue (Keys: A Approve, E Edit, R Hold, S Skip)"
        />

        <DraftReview
          attachment={ARREARS_DRAFT_ATTACHMENT}
          bodies={ARREARS_DRAFT_BODIES}
          className="max-w-none"
          onSend={(draft) =>
            toastManager.add({
              title: `Arrears notice dispatched to ${draft.to.name}`,
              description: `${draft.subject} logged with immutable Module 15 delivery receipt.`,
              type: "success",
            })
          }
          recipients={ARREARS_DRAFT_RECIPIENTS}
          subject="Rent Arrears Action Required: 19B Docklands Quay (TEN-3074)"
          undoMs={ACCOUNTS_CONFIG.draftUndoWindowMs}
        />
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[1.5fr_1fr]">
        <SmartSearch
          className="max-w-none"
          defaultValue="status:open"
          examples={SMART_SEARCH_EXAMPLES}
          me="riley"
          tickets={ARREARS_SEARCH_TICKETS}
        />

        <RadialGauge
          action={
            <Badge size="sm" variant={recoveryRatePct >= 90 ? "success" : "warning"}>
              Target {ACCOUNTS_CONFIG.arrearsRecoveryTargetPct}%
            </Badge>
          }
          bands={ARREARS_RECOVERY_BANDS}
          caption="14-day rent arrears recovery & active plan compliance"
          className="max-w-none"
          label="Collection Recovery Rate"
          max={100}
          min={0}
          target={ACCOUNTS_CONFIG.arrearsRecoveryTargetPct}
          unit="%"
          value={recoveryRatePct}
        >
          <div className="grid grid-cols-2 gap-2 rounded-xl border bg-muted/40 p-3 text-xs">
            <div className="flex flex-col gap-0.5">
              <span className="text-muted-foreground">Recovered in 14d</span>
              <span className="font-semibold tabular-nums">£34,620.00</span>
            </div>
            <div className="flex flex-col gap-0.5">
              <span className="text-muted-foreground">Plans on track</span>
              <span className="font-semibold tabular-nums">100% compliant</span>
            </div>
          </div>
        </RadialGauge>
      </div>

      <Card className="max-w-none">
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle>Active Arrears Register</CardTitle>
              <CardDescription>
                Live rent_demand escalation ladder with Payment Plans, Universal Credit APA
                statutory holds, RGI deadlines, and RRA 2025 Section 8 Ground 8 checks.
              </CardDescription>
            </div>
            <Tabs
              onValueChange={(v) => setCaseFilter(v as "all" | "chasing" | "protected" | "legal")}
              value={caseFilter}
            >
              <TabsList size="sm">
                <TabsTab value="all">All ({scopedCases.length})</TabsTab>
                <TabsTab value="chasing">Day 3 to 21 Ladder</TabsTab>
                <TabsTab value="protected">Plans & UC Holds ({summary.protectedCount})</TabsTab>
                <TabsTab value="legal">RGI & Ground 8</TabsTab>
              </TabsList>
              <TabsPanel value={caseFilter} />
            </Tabs>
          </div>
        </CardHeader>
        <CardContent>
          <DataTable
            columns={columns}
            data={visibleCases}
            getRowId={(row) => row.id}
            onSortingChange={setSorting}
            sorting={sorting}
          />
        </CardContent>
      </Card>
    </div>
  )
}
