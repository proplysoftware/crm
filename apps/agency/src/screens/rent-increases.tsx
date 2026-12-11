import {
  CheckCircle2Icon,
  ClockIcon,
  GavelIcon,
  RefreshCwIcon,
  ScaleIcon,
  ShieldCheckIcon,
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
import { DraftReview } from "@proply/ui/components/draft-review"
import { FlipClock, useCountdown } from "@proply/ui/components/flip-clock"
import { MilestoneRail, type MilestoneStep } from "@proply/ui/components/milestone-rail"
import { MiniSheet, type SheetColumn, type SheetRow } from "@proply/ui/components/mini-sheet"
import { PageHeader } from "@proply/ui/components/page-header"
import { toastManager } from "@proply/ui/components/toast"
import {
  formatGbpFromPence,
  INITIAL_RENT_INCREASE_CASES,
  type RentIncreaseCaseRecord,
  type RentIncreaseStage,
  SHARED_COMPARABLES,
  WORKFLOW_CONFIG,
} from "../data/blueprint-workflows"

export interface RentIncreasesScreenProps {
  branchId?: string
}

const SECTION_13_STEPS: MilestoneStep[] = [
  {
    id: "proposed",
    title: "Proposed & Comparable Appraisal",
    description: "90-day pre-anniversary review and landlord sign-off",
  },
  {
    id: "statutory_checks",
    title: "Statutory Checks (12m & Period)",
    description: "12-month interval cap and rent-period alignment verified",
  },
  {
    id: "form_4a_served",
    title: "Form 4A Served",
    description: "Prescribed Form 4A dispatched with Certificate of Service",
  },
  {
    id: "notice_window",
    title: "2-Month Notice Window",
    description: "Tenant review and pre-effective FTT referral window",
  },
  {
    id: "ftt_effective",
    title: "FTT Review / Effective",
    description: "No-higher cap, zero backdating, optional 2m hardship deferral",
  },
  {
    id: "billing_sync",
    title: "SO / DD Billing Sync",
    description: "Module 13 future demands, management fee, and mandate updated",
  },
]

const FTT_SHEET_COLUMNS: SheetColumn[] = [
  { key: "reference", label: "Ref", width: 88 },
  { key: "address", label: "Comparable Address", width: 220 },
  { key: "postcode", label: "Postcode", width: 92 },
  { key: "bedrooms", label: "Beds", type: "number", width: 64 },
  { key: "area", label: "Sq Ft", type: "number", width: 78 },
  {
    key: "rentPcm",
    label: "Achieved PCM",
    type: "number",
    width: 118,
    format: { style: "currency", currency: "GBP", maximumFractionDigits: 0 },
  },
  { key: "completed", label: "Let Date", width: 108 },
]

const INITIAL_FTT_SHEET_ROWS: SheetRow[] = SHARED_COMPARABLES.filter((c) => c.kind === "let").map(
  (c) => ({
    id: c.id,
    reference: c.reference,
    address: c.address,
    postcode: c.postcode,
    bedrooms: c.bedrooms,
    area: c.floorAreaSqFt,
    rentPcm: Math.round(c.achievedAmountPence / WORKFLOW_CONFIG.pencePerPound),
    completed: c.dateCompleted,
  }),
)

function stageBadgeVariant(
  stage: RentIncreaseStage,
): "success" | "info" | "warning" | "destructive" | "secondary" | "outline" {
  if (stage === "billing_synced") return "success"
  if (stage === "ftt_review") return "destructive"
  if (stage === "hardship_deferral") return "warning"
  if (stage === "notice_window" || stage === "form_4a_served") return "info"
  return "secondary"
}

function stageLabel(stage: RentIncreaseStage): string {
  switch (stage) {
    case "proposed":
      return "Proposed"
    case "statutory_checks":
      return "Statutory Checks"
    case "form_4a_served":
      return "Form 4A Served"
    case "notice_window":
      return "2m Notice Window"
    case "ftt_review":
      return "FTT Challenge"
    case "hardship_deferral":
      return "Hardship Deferral"
    case "billing_synced":
      return "Billing Synced"
  }
}

interface RentIncreaseColumnHandlers {
  onLogTribunalChallenge: (id: string) => void
  onHardshipDeferral: (id: string) => void
  onSyncBilling: (id: string) => void
}

function createRentIncreaseColumns(
  handlers: RentIncreaseColumnHandlers,
): DataTableColumnDef<RentIncreaseCaseRecord>[] {
  return [
    {
      accessorKey: "propertyAddress",
      header: ({ column }) => <DataTableColumnHeader column={column} title="Tenancy & Property" />,
      cell: ({ row }) => {
        const item = row.original
        return (
          <div className="flex flex-col gap-0.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-medium text-sm">{item.propertyAddress}</span>
              <Badge size="sm" variant="outline">
                {item.reference}
              </Badge>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-muted-foreground text-xs">
              <span>{item.tenantNames}</span>
              <span>{item.tenancyRef}</span>
              <span>Day {item.paymentDay} rent period</span>
            </div>
          </div>
        )
      },
    },
    {
      id: "rentDelta",
      header: "Current vs Proposed",
      cell: ({ row }) => {
        const item = row.original
        const upliftPct = (
          ((item.finalRentPcmPence - item.currentRentPcmPence) / item.currentRentPcmPence) *
          100
        ).toFixed(1)
        return (
          <div className="flex flex-col gap-0.5 text-xs tabular-nums">
            <span className="font-medium text-sm">
              {formatGbpFromPence(item.currentRentPcmPence)} to{" "}
              {formatGbpFromPence(item.finalRentPcmPence)} pcm
            </span>
            <span className="text-muted-foreground">
              +{upliftPct}% ({item.formCode})
            </span>
          </div>
        )
      },
    },
    {
      id: "statutoryGates",
      header: "RRA 2025 Gates",
      cell: ({ row }) => {
        const item = row.original
        return (
          <div className="flex flex-wrap items-center gap-1">
            <Badge size="sm" variant={item.twelveMonthCapPassed ? "success" : "destructive"}>
              12m Cap
            </Badge>
            <Badge size="sm" variant={item.twoMonthNoticePassed ? "success" : "destructive"}>
              2m Notice
            </Badge>
            <Badge size="sm" variant={item.periodAlignedPassed ? "success" : "destructive"}>
              Period Aligned
            </Badge>
          </div>
        )
      },
    },
    {
      accessorKey: "stage",
      header: "Stage & Tribunal",
      cell: ({ row }) => {
        const item = row.original
        return (
          <div className="flex flex-col items-start gap-1">
            <Badge size="sm" variant={stageBadgeVariant(item.stage)}>
              {stageLabel(item.stage)}
            </Badge>
            <span className="text-muted-foreground text-xs">
              {item.fttReferralRef
                ? `FTT ${item.fttReferralRef}`
                : `Effective ${item.proposedEffectiveDate}`}
            </span>
          </div>
        )
      },
    },
    {
      id: "actions",
      header: "Actions",
      cell: ({ row }) => {
        const item = row.original
        return (
          <div
            className="flex flex-wrap items-center gap-1.5"
            onClick={(event) => event.stopPropagation()}
          >
            {item.stage === "notice_window" && (
              <Button
                onClick={() => handlers.onLogTribunalChallenge(item.id)}
                size="xs"
                variant="outline"
              >
                <GavelIcon />
                FTT Challenge
              </Button>
            )}
            {item.stage === "ftt_review" && (
              <Button
                onClick={() => handlers.onHardshipDeferral(item.id)}
                size="xs"
                variant="outline"
              >
                <ClockIcon />
                2m Hardship Deferral
              </Button>
            )}
            {item.billingSyncStatus !== "synced" ? (
              <Button onClick={() => handlers.onSyncBilling(item.id)} size="xs">
                <RefreshCwIcon />
                Sync SO/DD
              </Button>
            ) : (
              <Badge size="sm" variant="success">
                SO/DD Synced
              </Badge>
            )}
          </div>
        )
      },
    },
  ]
}

export function RentIncreasesScreen({
  branchId = "all",
}: RentIncreasesScreenProps): React.ReactElement {
  const [cases, setCases] = useState<RentIncreaseCaseRecord[]>(INITIAL_RENT_INCREASE_CASES)
  const [selectedId, setSelectedId] = useState<string>(INITIAL_RENT_INCREASE_CASES[0]?.id ?? "")
  const [sorting, setSorting] = useState<SortingState>([])
  const [mountTime] = useState<number>(() => Date.now())

  const scopedCases = useMemo(
    () => cases.filter((item) => branchId === "all" || item.branchId === branchId),
    [cases, branchId],
  )

  const selectedCase = useMemo(
    () => scopedCases.find((c) => c.id === selectedId) ?? scopedCases[0] ?? cases[0],
    [scopedCases, selectedId, cases],
  )

  const countdownTarget = useMemo(() => {
    if (!selectedCase || selectedCase.countdownDaysRemaining <= 0) return null
    return (
      mountTime +
      selectedCase.countdownDaysRemaining * WORKFLOW_CONFIG.dayMs +
      6 * WORKFLOW_CONFIG.hourMs
    )
  }, [mountTime, selectedCase])

  const countdown = useCountdown(countdownTarget)

  const handleServeForm4A = useCallback((id: string) => {
    let ref = ""
    setCases((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item
        ref = item.reference
        return {
          ...item,
          deemedServiceDate: "11 Dec 2026",
          stage: "notice_window",
          milestoneDoneCount: Math.max(item.milestoneDoneCount, 3),
        }
      }),
    )
    if (ref) {
      toastManager.add({
        title: "Form 4A served & vaulted",
        description: `${ref} dispatched with Certificate of Service. 2-month statutory notice window active.`,
        type: "success",
      })
    }
  }, [])

  const handleLogTribunalChallenge = useCallback((id: string) => {
    let ref = ""
    setCases((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item
        ref = item.reference
        const fttRef = item.fttReferralRef ?? `LON/00BK/MNR/2026/${item.reference.slice(-3)}`
        const assessedMarket = Math.round(item.proposedRentPcmPence * 1.02)
        const cappedFinal = Math.min(assessedMarket, item.proposedRentPcmPence)
        return {
          ...item,
          stage: "ftt_review",
          fttReferralRef: fttRef,
          fttMarketRentPcmPence: assessedMarket,
          finalRentPcmPence: cappedFinal,
          milestoneDoneCount: 4,
        }
      }),
    )
    if (ref) {
      toastManager.add({
        title: "First-tier Tribunal referral logged",
        description: `${ref} billing frozen at current rent. RRA 2025 no-higher cap and zero-backdating guards locked.`,
        type: "warning",
      })
    }
  }, [])

  const handleHardshipDeferral = useCallback((id: string) => {
    let ref = ""
    setCases((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item
        ref = item.reference
        return {
          ...item,
          stage: "hardship_deferral",
          hardshipDeferralMonths: WORKFLOW_CONFIG.rraMaxHardshipDeferralMonths,
          countdownDaysRemaining: item.countdownDaysRemaining + 60,
          milestoneDoneCount: 5,
        }
      }),
    )
    if (ref) {
      toastManager.add({
        title: "Undue hardship deferral applied",
        description: `${ref} effective date deferred by 2 months prospectively. Current rent maintained with zero arrears.`,
        type: "info",
      })
    }
  }, [])

  const handleSyncBilling = useCallback((id: string) => {
    let summary = ""
    setCases((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item
        summary = `${item.tenancyRef} updated to ${formatGbpFromPence(item.finalRentPcmPence)} pcm (${item.paymentMethod === "direct_debit" ? "Direct Debit" : "Standing Order"} notice issued)`
        return {
          ...item,
          stage: "billing_synced",
          billingSyncStatus: "synced",
          milestoneDoneCount: 6,
          countdownDaysRemaining: 0,
        }
      }),
    )
    if (summary) {
      toastManager.add({
        title: "Module 13 billing synchronised",
        description: summary,
        type: "success",
      })
    }
  }, [])

  const columns = useMemo(
    () =>
      createRentIncreaseColumns({
        onLogTribunalChallenge: handleLogTribunalChallenge,
        onHardshipDeferral: handleHardshipDeferral,
        onSyncBilling: handleSyncBilling,
      }),
    [handleHardshipDeferral, handleLogTribunalChallenge, handleSyncBilling],
  )

  const draftRecipients = useMemo(() => {
    if (!selectedCase) return []
    return [
      {
        name: selectedCase.tenantNames,
        email: selectedCase.tenantEmail,
        firstName: selectedCase.tenantNames.split(" ")[0],
      },
      {
        name: `${selectedCase.landlordName} (Landlord Copy)`,
        email: "landlord-desk@proply.uk",
        firstName: selectedCase.landlordName.split(" ")[0],
      },
    ]
  }, [selectedCase])

  const draftBodies = useMemo(() => {
    if (!selectedCase) {
      return { formal: "", collaborative: "", tribunal: "" }
    }
    const currentFmt = formatGbpFromPence(selectedCase.currentRentPcmPence)
    const proposedFmt = formatGbpFromPence(selectedCase.proposedRentPcmPence)
    return {
      formal: `Dear {name},\n\nPlease find enclosed statutory Section 13 Notice (Form 4A) under the Housing Act 1988 as amended by the Renters' Rights Act 2025 for ${selectedCase.propertyAddress}.\n\nYour current rent of ${currentFmt} pcm is proposed to adjust to ${proposedFmt} pcm taking effect on ${selectedCase.proposedEffectiveDate} (at least two full calendar months' notice aligned to day ${selectedCase.paymentDay} of your rent period).\n\nIf you wish to refer this notice to the First-tier Tribunal (Property Chamber), you may do so before ${selectedCase.proposedEffectiveDate}. Under the 2025 Act, the Tribunal cannot determine a rent higher than ${proposedFmt} pcm and no backdated increase applies.`,
      collaborative: `Dear {name},\n\nFollowing our annual market review for ${selectedCase.propertyAddress}, we have attached the prescribed Form 4A notice proposing a rent adjustment from ${currentFmt} pcm to ${proposedFmt} pcm from ${selectedCase.proposedEffectiveDate}.\n\nWe have included verified local comparable lettings in the pack. If you would like to discuss the proposed figure or agree a lower figure in writing before ${selectedCase.proposedEffectiveDate}, please reply directly and we will liaise with ${selectedCase.landlordName}.`,
      tribunal: `Dear {name},\n\nEnclosed is Form 4A together with our verified ComparableEvidence schedule (${INITIAL_FTT_SHEET_ROWS.length} recent nearby lettings) supporting the proposed rent of ${proposedFmt} pcm for ${selectedCase.propertyAddress} effective ${selectedCase.proposedEffectiveDate}.\n\nShould this notice be referred to the First-tier Tribunal, billing remains at ${currentFmt} pcm throughout adjudication with zero arrears accrued on the proposed difference.`,
    }
  }, [selectedCase])

  const activeWindowCount = scopedCases.filter(
    (c) => c.stage === "notice_window" || c.stage === "ftt_review",
  ).length
  const fttCount = scopedCases.filter((c) => c.fttReferralRef !== null).length

  return (
    <div className="flex min-h-full flex-col gap-5 p-6">
      <PageHeader
        actions={
          selectedCase && (
            <div className="flex flex-wrap items-center gap-2">
              {selectedCase.stage !== "ftt_review" && selectedCase.stage !== "billing_synced" && (
                <Button
                  onClick={() => handleLogTribunalChallenge(selectedCase.id)}
                  size="sm"
                  variant="outline"
                >
                  <GavelIcon />
                  Record FTT Referral
                </Button>
              )}
              {selectedCase.billingSyncStatus !== "synced" && (
                <Button onClick={() => handleSyncBilling(selectedCase.id)} size="sm">
                  <RefreshCwIcon />
                  Sync SO / DD Billing
                </Button>
              )}
            </div>
          )
        }
        badge={
          <div className="flex items-center gap-1.5">
            <Badge size="sm" variant="info">
              {activeWindowCount} In 2m Window
            </Badge>
            <Badge size="sm" variant="warning">
              {fttCount} FTT Referrals
            </Badge>
          </div>
        }
        description="WF-09 Renters' Rights Act 2025 Section 13 (Form 4A) engine: 12-month statutory interval cap, 2-month period-aligned notice countdown, FTT no-higher cap, and Module 13 billing sync."
        title="RRA 2025 Section 13 Rent Increases"
      />

      {selectedCase && (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
          <Card className="xl:col-span-5">
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CardTitle className="flex items-center gap-2 text-base">
                  <ShieldCheckIcon className="size-4 text-primary" />
                  Statutory 2-Month Form 4A Countdown
                </CardTitle>
                <Badge size="sm" variant={stageBadgeVariant(selectedCase.stage)}>
                  {selectedCase.reference}
                </Badge>
              </div>
              <CardDescription>
                {selectedCase.propertyAddress} (Effective {selectedCase.proposedEffectiveDate})
              </CardDescription>
            </CardHeader>
            <CardPanel className="flex flex-col items-center gap-5">
              <FlipClock
                className="text-[28px] sm:text-[34px]"
                label={`Statutory Form 4A countdown for ${selectedCase.reference}`}
                units={[
                  { label: "Days", value: countdown.days, digits: 2 },
                  { label: "Hours", value: countdown.hours, digits: 2 },
                  { label: "Mins", value: countdown.minutes, digits: 2 },
                  { label: "Secs", value: countdown.seconds, digits: 2 },
                ]}
              />

              <div className="grid w-full grid-cols-2 gap-2.5 text-xs">
                <div className="rounded-xl border bg-muted/30 p-3">
                  <span className="text-muted-foreground">12-Month Interval Gate</span>
                  <div className="mt-1 flex items-center gap-1.5 font-medium text-success-foreground">
                    <CheckCircle2Icon className="size-3.5" />
                    Eligible from {selectedCase.earliestEligibleDate}
                  </div>
                </div>
                <div className="rounded-xl border bg-muted/30 p-3">
                  <span className="text-muted-foreground">FTT No-Higher Cap</span>
                  <div className="mt-1 flex items-center gap-1.5 font-medium">
                    <ScaleIcon className="size-3.5 text-info" />
                    Max {formatGbpFromPence(selectedCase.proposedRentPcmPence)} pcm
                  </div>
                </div>
              </div>

              {selectedCase.fttReferralRef && (
                <div className="w-full rounded-xl border border-warning/40 bg-warning/10 p-3 text-xs text-warning-foreground">
                  <div className="font-medium">
                    First-tier Tribunal Active ({selectedCase.fttReferralRef})
                  </div>
                  <p className="mt-1 text-pretty">
                    Zero backdating enforced: billing stays at{" "}
                    {formatGbpFromPence(selectedCase.currentRentPcmPence)} pcm during review.
                    {selectedCase.fttMarketRentPcmPence !== null &&
                      ` Open market assessed at ${formatGbpFromPence(selectedCase.fttMarketRentPcmPence)} pcm, capped to ${formatGbpFromPence(selectedCase.finalRentPcmPence)} pcm.`}
                    {selectedCase.hardshipDeferralMonths > 0 &&
                      ` Undue hardship deferral active (+${selectedCase.hardshipDeferralMonths} months).`}
                  </p>
                </div>
              )}
            </CardPanel>
          </Card>

          <div className="xl:col-span-3">
            <MilestoneRail
              className="h-full max-w-none"
              initialDone={selectedCase.milestoneDoneCount}
              key={`${selectedCase.id}-${selectedCase.milestoneDoneCount}`}
              steps={SECTION_13_STEPS}
              title={`Case Progression (${selectedCase.reference})`}
            />
          </div>

          <div className="xl:col-span-4">
            <DraftReview
              attachment={{
                name: `Form-4A-${selectedCase.reference}.pdf`,
                size: "312 KB",
              }}
              bodies={draftBodies}
              className="max-w-none"
              key={selectedCase.id}
              onSend={() => handleServeForm4A(selectedCase.id)}
              recipients={draftRecipients}
              subject={`Statutory Section 13 Notice (Form 4A) — ${selectedCase.propertyAddress}`}
              undoMs={5000}
            />
          </div>
        </div>
      )}

      <DataTable
        activeRowId={selectedCase?.id ?? null}
        columns={columns}
        data={scopedCases}
        getRowId={(row) => row.id}
        onRowClick={(row) => setSelectedId(row.id)}
        onSortingChange={setSorting}
        sorting={sorting}
      />

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Shared ComparableEvidence FTT Tribunal Pack</CardTitle>
          <CardDescription>
            Live editable spreadsheet synced with Module 5 comparable lettings for First-tier
            Tribunal (Property Chamber) market-rent submissions.
          </CardDescription>
        </CardHeader>
        <CardPanel>
          <MiniSheet
            className="max-w-none"
            columns={FTT_SHEET_COLUMNS}
            locale="en-GB"
            rows={INITIAL_FTT_SHEET_ROWS}
          />
        </CardPanel>
      </Card>
    </div>
  )
}
