import {
  CheckCircle2Icon,
  DownloadIcon,
  FileCheck2Icon,
  LockIcon,
  PauseCircleIcon,
  SendIcon,
  ShieldAlertIcon,
  ShieldCheckIcon,
} from "lucide-react"
import type React from "react"
import { useCallback, useMemo, useRef, useState } from "react"
import { Badge } from "@proply/ui/components/badge"
import { BillingOverview } from "@proply/ui/components/billing-overview"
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
import { GoNoGo, type GoNoGoDecision } from "@proply/ui/components/go-no-go"
import { IncidentBanner } from "@proply/ui/components/incident-banner"
import { InkStamp, type InkStampTone, StampSurface } from "@proply/ui/components/ink-stamp"
import { type Currency, MoneyInput } from "@proply/ui/components/money-input"
import { PageHeader } from "@proply/ui/components/page-header"
import {
  type NewCardDetails,
  type PaymentCard,
  PaymentFailed,
} from "@proply/ui/components/payment-failed"
import { Tabs, TabsList, TabsPanel, TabsTab } from "@proply/ui/components/tabs"
import { toastManager } from "@proply/ui/components/toast"
import {
  ACCOUNTS_CONFIG,
  ACCOUNTS_CYCLE_LABEL,
  BACS_BATCH_APPROVAL_REQUEST,
  BACS_RETURN_CARDS,
  BACS_RETURN_DECLINES,
  BACS_RETURN_REASONS,
  DISBURSEMENT_BANK_CARD,
  DISBURSEMENT_CYCLE_NEXT,
  DISBURSEMENT_CYCLE_PLAN,
  DISBURSEMENT_CYCLE_USAGE,
  DISBURSEMENT_STATEMENTS,
  formatGbpFromPence,
  INITIAL_LANDLORD_PAYOUTS,
  PAYOUT_BEC_INCIDENT_UPDATES,
  recalculatePayoutWithFloat,
  type LandlordPayoutRecord,
  type LandlordPayoutStatus,
} from "../data/accounts"

const GBP_ONLY_CURRENCIES: Currency[] = [{ code: "GBP", locale: "en-GB", name: "British pound" }]

const STATUS_META: Record<
  LandlordPayoutStatus,
  { label: string; variant: "success" | "info" | "warning" | "error" | "secondary" }
> = {
  pending_review: { label: "Pending Review", variant: "warning" },
  finalized_locked: { label: "Finalized Locked", variant: "info" },
  approved_bacs: { label: "Approved BACS", variant: "success" },
  on_hold_bec_lock: { label: "48h BEC Lock", variant: "error" },
  on_hold_deficit: { label: "Deficit Hold", variant: "error" },
  bacs_returned: { label: "ARUDD Returned", variant: "error" },
}

function resolveStamp(
  status: LandlordPayoutStatus,
): { label: string; caption: string; tone: InkStampTone } | null {
  if (status === "finalized_locked") {
    return { label: "FINALIZED", caption: "IMMUTABLE LEDGER LOCK", tone: "emerald" }
  }
  if (status === "approved_bacs") {
    return { label: "APPROVED", caption: "MAKER CHECKER CLEARED", tone: "sky" }
  }
  if (status === "on_hold_bec_lock") {
    return { label: "BEC HOLD", caption: "48H BANK COOLDOWN", tone: "rose" }
  }
  if (status === "on_hold_deficit" || status === "bacs_returned") {
    return { label: "ON HOLD", caption: "PAYOUT BLOCKED", tone: "amber" }
  }
  return null
}

function buildPayoutColumns(handlers: {
  onFinalize: (record: LandlordPayoutRecord) => void
  onApprove: (record: LandlordPayoutRecord) => void
  onHold: (record: LandlordPayoutRecord) => void
}): DataTableColumnDef<LandlordPayoutRecord>[] {
  return [
    {
      accessorKey: "landlordName",
      header: ({ column }) => <DataTableColumnHeader column={column} title="Landlord & Property" />,
      cell: ({ row }) => {
        const item = row.original
        return (
          <div className="flex flex-col gap-0.5">
            <span className="font-medium text-foreground">{item.landlordName}</span>
            <span className="text-muted-foreground text-xs">
              {item.propertyAddress}, {item.postcode}
            </span>
            <span className="text-muted-foreground text-xs">{item.ownershipSummary}</span>
          </div>
        )
      },
    },
    {
      accessorKey: "clearedRentPence",
      header: ({ column }) => <DataTableColumnHeader column={column} title="Cleared & Fees" />,
      cell: ({ row }) => {
        const item = row.original
        const feeGross = item.agencyFeesNetPence + item.agencyFeesVatPence
        return (
          <div className="flex flex-col gap-0.5 tabular-nums">
            <span className="font-medium text-foreground">
              {formatGbpFromPence(item.clearedRentPence)}
            </span>
            <span className="text-muted-foreground text-xs">
              Fee + VAT: {formatGbpFromPence(feeGross)}
            </span>
            {item.contractorDeductionsPence > 0 && (
              <span className="text-muted-foreground text-xs">
                Repairs: {formatGbpFromPence(item.contractorDeductionsPence)}
              </span>
            )}
          </div>
        )
      },
    },
    {
      accessorKey: "nrlTaxWithheldPence",
      header: ({ column }) => <DataTableColumnHeader column={column} title="NRL & Float" />,
      cell: ({ row }) => {
        const item = row.original
        return (
          <div className="flex flex-col gap-1 tabular-nums">
            {item.nrlTaxWithheldPence > 0 ? (
              <Badge size="sm" variant="warning">
                NRL 20%: {formatGbpFromPence(item.nrlTaxWithheldPence)}
              </Badge>
            ) : (
              <span className="text-muted-foreground text-xs">UK Resident / Exempt</span>
            )}
            <span className="text-muted-foreground text-xs">
              Float: {formatGbpFromPence(item.minimumFloatPence)}
              {item.floatTopUpDeltaPence !== 0
                ? ` (Delta ${formatGbpFromPence(item.floatTopUpDeltaPence)})`
                : " (Funded)"}
            </span>
          </div>
        )
      },
    },
    {
      accessorKey: "netAvailableToPayPence",
      header: ({ column }) => <DataTableColumnHeader column={column} title="Net Payout" />,
      cell: ({ row }) => {
        const item = row.original
        const negative = item.netAvailableToPayPence < 0
        return (
          <div className="flex flex-col gap-0.5 tabular-nums">
            <span
              className={
                negative
                  ? "font-semibold text-destructive-foreground"
                  : "font-semibold text-foreground"
              }
            >
              {formatGbpFromPence(item.netAvailableToPayPence)}
            </span>
            <span className="font-mono text-muted-foreground text-xs">
              {item.bankSortCode} / {item.bankAccountMask}
            </span>
          </div>
        )
      },
    },
    {
      accessorKey: "status",
      header: ({ column }) => <DataTableColumnHeader column={column} title="Gate Status" />,
      cell: ({ row }) => {
        const item = row.original
        const meta = STATUS_META[item.status]
        return (
          <div className="flex flex-col items-start gap-1">
            <Badge size="sm" variant={meta.variant}>
              {meta.label}
            </Badge>
            {item.becLockHoursRemaining !== null && item.status === "on_hold_bec_lock" && (
              <span className="text-destructive-foreground text-xs tabular-nums">
                {item.becLockHoursRemaining}h cooldown left
              </span>
            )}
            {item.bacsReturnCode && (
              <span className="font-mono text-destructive-foreground text-xs">
                {item.bacsReturnCode}
              </span>
            )}
          </div>
        )
      },
    },
    {
      id: "actions",
      header: () => <span>Actions</span>,
      enableSorting: false,
      cell: ({ row }) => {
        const item = row.original
        return (
          <div
            className="flex flex-wrap items-center gap-1.5"
            onClick={(event) => event.stopPropagation()}
          >
            {item.status === "pending_review" && (
              <Button onClick={() => handlers.onFinalize(item)} size="xs" variant="default">
                <FileCheck2Icon />
                Finalize
              </Button>
            )}
            {item.status === "finalized_locked" && (
              <Button onClick={() => handlers.onApprove(item)} size="xs" variant="default">
                <CheckCircle2Icon />
                Approve
              </Button>
            )}
            {item.status !== "on_hold_bec_lock" &&
              item.status !== "on_hold_deficit" &&
              item.status !== "bacs_returned" && (
                <Button onClick={() => handlers.onHold(item)} size="xs" variant="outline">
                  <PauseCircleIcon />
                  Hold
                </Button>
              )}
          </div>
        )
      },
    },
  ]
}

export interface LandlordPayoutsScreenProps {
  branchId?: string
}

export function LandlordPayoutsScreen({
  branchId = "all",
}: LandlordPayoutsScreenProps): React.ReactElement {
  const [payouts, setPayouts] = useState<LandlordPayoutRecord[]>(INITIAL_LANDLORD_PAYOUTS)
  const [sorting, setSorting] = useState<SortingState>([])
  const [statusFilter, setStatusFilter] = useState<"all" | "ready" | "held">("all")
  const [selectedId, setSelectedId] = useState<string>(INITIAL_LANDLORD_PAYOUTS[0]?.id ?? "pay-01")
  const [stampNonce, setStampNonce] = useState(1)
  const [floatDraftPounds, setFloatDraftPounds] = useState<number | null>(
    (INITIAL_LANDLORD_PAYOUTS[0]?.minimumFloatPence ?? ACCOUNTS_CONFIG.defaultFloatPence) /
      ACCOUNTS_CONFIG.pencePerPound,
  )
  const [bannerVisible, setBannerVisible] = useState(true)
  const [batchDecision, setBatchDecision] = useState<GoNoGoDecision | null>(null)
  const [returnCards, setReturnCards] = useState<PaymentCard[]>(BACS_RETURN_CARDS)
  const [returnStatus, setReturnStatus] = useState<"due" | "processing" | "paid">("due")
  const [paidReturnCardId, setPaidReturnCardId] = useState<string | undefined>(undefined)
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const scopedPayouts = useMemo(
    () => payouts.filter((item) => branchId === "all" || item.branchId === branchId),
    [payouts, branchId],
  )

  const visiblePayouts = useMemo(() => {
    if (statusFilter === "ready") {
      return scopedPayouts.filter(
        (p) =>
          p.status === "pending_review" ||
          p.status === "finalized_locked" ||
          p.status === "approved_bacs",
      )
    }
    if (statusFilter === "held") {
      return scopedPayouts.filter(
        (p) =>
          p.status === "on_hold_bec_lock" ||
          p.status === "on_hold_deficit" ||
          p.status === "bacs_returned",
      )
    }
    return scopedPayouts
  }, [scopedPayouts, statusFilter])

  const selectedPayout = useMemo(
    () => payouts.find((p) => p.id === selectedId) ?? scopedPayouts[0] ?? payouts[0],
    [payouts, scopedPayouts, selectedId],
  )

  const selectRow = useCallback((record: LandlordPayoutRecord) => {
    setSelectedId(record.id)
    setFloatDraftPounds(record.minimumFloatPence / ACCOUNTS_CONFIG.pencePerPound)
    setStampNonce((n) => n + 1)
  }, [])

  const handleFinalize = useCallback((record: LandlordPayoutRecord) => {
    if (record.status === "on_hold_bec_lock" || record.status === "on_hold_deficit") {
      toastManager.add({
        title: "Finalization blocked by WF-10 compliance gate",
        description: `${record.landlordName} must clear active hold before locking statement.`,
        type: "error",
      })
      return
    }
    const nextStatementNo = record.statementNumber ?? `STMT-2026-12-00${record.id.slice(-2)}`
    setPayouts((prev) =>
      prev.map((item) =>
        item.id === record.id
          ? { ...item, statementNumber: nextStatementNo, status: "finalized_locked" }
          : item,
      ),
    )
    setSelectedId(record.id)
    setStampNonce((n) => n + 1)
    toastManager.add({
      title: `Statement ${nextStatementNo} finalized`,
      description: `Immutable ledger snapshot and NRL journals posted for ${record.landlordName}.`,
      type: "success",
    })
  }, [])

  const handleApproveRow = useCallback((record: LandlordPayoutRecord) => {
    if (record.status !== "finalized_locked") {
      toastManager.add({
        title: "Finalize statement first",
        description: `Statements must be locked before BACS approval for ${record.landlordName}.`,
        type: "warning",
      })
      return
    }
    setPayouts((prev) =>
      prev.map((item) => (item.id === record.id ? { ...item, status: "approved_bacs" } : item)),
    )
    setSelectedId(record.id)
    setStampNonce((n) => n + 1)
    toastManager.add({
      title: "Landlord payout queued for BACS export",
      description: `${formatGbpFromPence(record.netAvailableToPayPence)} approved for ${record.landlordName}.`,
      type: "success",
    })
  }, [])

  const handleHoldRow = useCallback((record: LandlordPayoutRecord) => {
    setPayouts((prev) =>
      prev.map((item) =>
        item.id === record.id
          ? {
              ...item,
              status: "on_hold_bec_lock",
              becLockHoursRemaining: item.becLockHoursRemaining ?? ACCOUNTS_CONFIG.becCooldownHours,
            }
          : item,
      ),
    )
    setSelectedId(record.id)
    setStampNonce((n) => n + 1)
    toastManager.add({
      title: "Payout placed on compliance hold",
      description: `${record.landlordName} excluded from active BACS disbursement batch.`,
      type: "warning",
    })
  }, [])

  const handleApplyFloatOverride = () => {
    if (!selectedPayout || floatDraftPounds === null) return
    if (selectedPayout.status === "finalized_locked" || selectedPayout.status === "approved_bacs") {
      toastManager.add({
        title: "Statement already finalized",
        description:
          "Minimum float overrides can only be applied while a statement is in Draft or Pending Review.",
        type: "error",
      })
      return
    }
    const targetPence = Math.round(floatDraftPounds * ACCOUNTS_CONFIG.pencePerPound)
    setPayouts((prev) =>
      prev.map((item) =>
        item.id === selectedPayout.id ? recalculatePayoutWithFloat(item, targetPence) : item,
      ),
    )
    toastManager.add({
      title: "Property float retention updated",
      description: `Minimum float set to ${formatGbpFromPence(targetPence)} for ${selectedPayout.propertyAddress}. Waterfall recalculated.`,
      type: "info",
    })
  }

  const handleBatchDecision = (decision: GoNoGoDecision) => {
    setBatchDecision(decision)
    if (decision === "approved") {
      setPayouts((prev) =>
        prev.map((item) =>
          item.status === "finalized_locked" ? { ...item, status: "approved_bacs" } : item,
        ),
      )
      setStampNonce((n) => n + 1)
      toastManager.add({
        title: "BACS Batch BACS-2026-12-01 approved by Checker",
        description:
          "UK BACS Standard 18 export sealed with SHA-256 hash and £0.00 CMP cash-ceiling check.",
        type: "success",
      })
    } else {
      toastManager.add({
        title:
          decision === "expired"
            ? "Maker-Checker approval window timed out"
            : "BACS Batch BACS-2026-12-01 rejected by Checker",
        description: "PaymentRun claim released cleanly. Statements remain Finalized Locked.",
        type: "warning",
      })
    }
  }

  const handleBatchUndo = () => {
    setBatchDecision(null)
    setPayouts((prev) =>
      prev.map((item) =>
        item.status === "approved_bacs" && (item.id === "pay-04" || item.id === "pay-05")
          ? { ...item, status: "finalized_locked" }
          : item,
      ),
    )
    toastManager.add({
      title: "Maker-Checker decision undone",
      description: "Batch BACS-2026-12-01 returned to awaiting independent Checker sign-off.",
      type: "info",
    })
  }

  const handleReissueBacsReturn = (cardId: string) => {
    if (cardId === "bacs-old") {
      toastManager.add({
        title: "Quarantined bank account blocked",
        description:
          "Select the CoP-verified replacement account (ends 6408) to re-issue bounced funds.",
        type: "error",
      })
      return
    }
    setReturnStatus("processing")
    if (retryTimerRef.current) clearTimeout(retryTimerRef.current)
    retryTimerRef.current = setTimeout(() => {
      setReturnStatus("paid")
      setPaidReturnCardId(cardId)
      setPayouts((prev) =>
        prev.map((item) =>
          item.id === "pay-06"
            ? { ...item, bankAccountMask: "6408", bacsReturnCode: null, status: "approved_bacs" }
            : item,
        ),
      )
      toastManager.add({
        title: "Replacement Faster Payment queued",
        description:
          "£2,840.00 cleared from bacs_return_suspense to Kensington Heritage Trust (ends 6408).",
        type: "success",
      })
    }, 650)
  }

  const handleAddReplacementAccount = (details: NewCardDetails) => {
    const mask = details.number.slice(-4) || "9921"
    const nextCard: PaymentCard = {
      id: `bacs-new-${mask}`,
      brand: "card",
      last4: mask,
      expiry: "CoP OK",
      note: "New Verified Bank Account",
    }
    setReturnCards((prev) => [...prev, nextCard])
    toastManager.add({
      title: "Replacement bank account verified",
      description: `Account ending ${mask} passed Confirmation of Payee and dual approval.`,
      type: "info",
    })
  }

  const totals = useMemo(() => {
    let eligibleNetPence = 0
    let nrlWithheldPence = 0
    let feeSweepPence = 0
    let heldCount = 0
    for (const row of scopedPayouts) {
      nrlWithheldPence += row.nrlTaxWithheldPence
      feeSweepPence += row.agencyFeesNetPence + row.agencyFeesVatPence
      if (
        row.status === "on_hold_bec_lock" ||
        row.status === "on_hold_deficit" ||
        row.status === "bacs_returned"
      ) {
        heldCount += 1
      } else if (row.netAvailableToPayPence > 0) {
        eligibleNetPence += row.netAvailableToPayPence
      }
    }
    return { eligibleNetPence, nrlWithheldPence, feeSweepPence, heldCount }
  }, [scopedPayouts])

  const columns = useMemo(
    () =>
      buildPayoutColumns({
        onFinalize: handleFinalize,
        onApprove: handleApproveRow,
        onHold: handleHoldRow,
      }),
    [handleApproveRow, handleFinalize, handleHoldRow],
  )

  const selectedStamp = selectedPayout ? resolveStamp(selectedPayout.status) : null

  return (
    <div className="flex min-h-full flex-col gap-6 p-6">
      <PageHeader
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              onClick={() =>
                toastManager.add({
                  title: "BACS Standard 18 preview exported",
                  description:
                    "CSV & SHA-256 verification digest prepared for Maker-Checker review.",
                  type: "info",
                })
              }
              size="sm"
              variant="outline"
            >
              <DownloadIcon />
              Export BACS Preview
            </Button>
            <Button
              onClick={() => {
                const firstPending = scopedPayouts.find((p) => p.status === "pending_review")
                if (firstPending) {
                  handleFinalize(firstPending)
                } else {
                  toastManager.add({
                    title: "All eligible statements finalized",
                    description: "Proceed to Maker-Checker BACS approval below.",
                    type: "success",
                  })
                }
              }}
              size="sm"
            >
              <SendIcon />
              Finalize Next Statement
            </Button>
          </div>
        }
        badge={
          <Badge size="sm" variant={batchDecision === "approved" ? "success" : "warning"}>
            {batchDecision === "approved" ? <ShieldCheckIcon /> : <ShieldAlertIcon />}
            {batchDecision === "approved"
              ? "BACS Batch Approved"
              : `${totals.heldCount} Payout Holds Active`}
          </Badge>
        }
        description={`WF-10 monthly landlord waterfall, 20% HMRC NRL withholding, minimum float retentions, 48h BEC fraud lock, and Maker-Checker UK BACS runs (${ACCOUNTS_CYCLE_LABEL}).`}
        title="Monthly Landlord Payouts Workbench"
      />

      {bannerVisible && (
        <IncidentBanner
          action={
            <Button
              onClick={() =>
                toastManager.add({
                  title: "Out-of-band callback logged",
                  description:
                    "Director verification call queued for Grosvenor Estates Ltd prior to cooldown expiry.",
                  type: "info",
                })
              }
              size="xs"
              variant="outline"
            >
              Log Callback
            </Button>
          }
          affected={[
            "Grosvenor Estates Ltd (£5,300.00)",
            "Sort 60-00-01 / 8820",
            "48h BEC Fraud Lock",
          ]}
          className="max-w-none"
          defaultExpanded={false}
          dismissible
          onDismiss={() => setBannerVisible(false)}
          timezone="GMT"
          title="48-Hour BEC Bank-Change Fraud Lock Active & Bank-Feed Cutoff Verified (£0.00 Variance)"
          updates={PAYOUT_BEC_INCIDENT_UPDATES}
        />
      )}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <Card className="max-w-none">
          <CardHeader className="pb-2">
            <CardDescription>Eligible Net Landlord Payouts</CardDescription>
            <CardTitle className="text-2xl tabular-nums">
              {formatGbpFromPence(totals.eligibleNetPence)}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-muted-foreground text-xs">
            Strictly capped at cleared Client Money Account funds
          </CardContent>
        </Card>
        <Card className="max-w-none">
          <CardHeader className="pb-2">
            <CardDescription>HMRC NRL Tax Withholding (20%)</CardDescription>
            <CardTitle className="text-2xl tabular-nums">
              {formatGbpFromPence(totals.nrlWithheldPence)}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-muted-foreground text-xs">
            Ring-fenced to suspense subledger hmrc_nrl_payable
          </CardContent>
        </Card>
        <Card className="max-w-none">
          <CardHeader className="pb-2">
            <CardDescription>Earned Commission & Output VAT Sweep</CardDescription>
            <CardTitle className="text-2xl tabular-nums">
              {formatGbpFromPence(totals.feeSweepPence)}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-muted-foreground text-xs">
            Transfers to Agency Office Account strictly post-finalization
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[1.25fr_1fr]">
        <GoNoGo
          className="max-w-none"
          onDecision={handleBatchDecision}
          onUndo={handleBatchUndo}
          request={BACS_BATCH_APPROVAL_REQUEST}
          timeout={ACCOUNTS_CONFIG.defaultGoNoGoTimeoutSec}
        />

        {selectedPayout && (
          <StampSurface>
            <Card className="max-w-none relative overflow-hidden">
              {selectedStamp && (
                <div className="pointer-events-none absolute top-4 right-4 z-10">
                  <InkStamp
                    caption={selectedStamp.caption}
                    label={selectedStamp.label}
                    rotate={-7}
                    stampKey={`${selectedPayout.id}-${selectedPayout.status}-${stampNonce}`}
                    tone={selectedStamp.tone}
                  />
                </div>
              )}
              <CardHeader className="pr-36">
                <div className="flex flex-wrap items-center gap-2">
                  <CardTitle className="text-base">{selectedPayout.landlordName}</CardTitle>
                  <Badge size="sm" variant={STATUS_META[selectedPayout.status].variant}>
                    {STATUS_META[selectedPayout.status].label}
                  </Badge>
                </div>
                <CardDescription>
                  {selectedPayout.propertyAddress}, {selectedPayout.postcode}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <dl className="grid gap-1.5 rounded-xl border bg-muted/30 p-3 text-xs tabular-nums">
                  <div className="flex justify-between gap-2">
                    <dt className="text-muted-foreground">Cleared Rent Receipts</dt>
                    <dd className="font-medium">
                      +{formatGbpFromPence(selectedPayout.clearedRentPence)}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-muted-foreground">
                      Agency Fee ({selectedPayout.managementFeeRateBps / 100}% + 20% VAT)
                    </dt>
                    <dd>
                      -
                      {formatGbpFromPence(
                        selectedPayout.agencyFeesNetPence + selectedPayout.agencyFeesVatPence,
                      )}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-muted-foreground">Approved Contractor Bills</dt>
                    <dd>-{formatGbpFromPence(selectedPayout.contractorDeductionsPence)}</dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-muted-foreground">HMRC NRL Withholding (20%)</dt>
                    <dd>-{formatGbpFromPence(selectedPayout.nrlTaxWithheldPence)}</dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-muted-foreground">Minimum Float Delta</dt>
                    <dd>
                      {selectedPayout.floatTopUpDeltaPence > 0
                        ? `-${formatGbpFromPence(selectedPayout.floatTopUpDeltaPence)}`
                        : formatGbpFromPence(Math.abs(selectedPayout.floatTopUpDeltaPence))}
                    </dd>
                  </div>
                  <div className="mt-1 flex justify-between gap-2 border-t pt-2 font-semibold text-sm">
                    <dt>Net Available to Pay</dt>
                    <dd>{formatGbpFromPence(selectedPayout.netAvailableToPayPence)}</dd>
                  </div>
                </dl>

                <div className="space-y-2">
                  <MoneyInput
                    currencies={GBP_ONLY_CURRENCIES}
                    currency="GBP"
                    hintAction={
                      <Button
                        disabled={
                          selectedPayout.status === "finalized_locked" ||
                          selectedPayout.status === "approved_bacs"
                        }
                        onClick={handleApplyFloatOverride}
                        size="xs"
                        variant="outline"
                      >
                        <LockIcon />
                        Apply Float Override
                      </Button>
                    }
                    label="Minimum Property Float Retention (GBP)"
                    max={ACCOUNTS_CONFIG.maxFloatOverridePounds}
                    min={0}
                    onValueChange={setFloatDraftPounds}
                    value={floatDraftPounds}
                  />
                </div>
              </CardContent>
            </Card>
          </StampSurface>
        )}
      </div>

      <Card className="max-w-none">
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle>Per-Landlord Payout Waterfall Queue</CardTitle>
              <CardDescription>
                Click any landlord row to inspect integer-pence waterfall, adjust float override, or
                trigger Finalize / Approve / Hold gates.
              </CardDescription>
            </div>
            <Tabs
              onValueChange={(v) => setStatusFilter(v as "all" | "ready" | "held")}
              value={statusFilter}
            >
              <TabsList size="sm">
                <TabsTab value="all">All ({scopedPayouts.length})</TabsTab>
                <TabsTab value="ready">Eligible & Locked</TabsTab>
                <TabsTab value="held">Holds & Returns ({totals.heldCount})</TabsTab>
              </TabsList>
              <TabsPanel value={statusFilter} />
            </Tabs>
          </div>
        </CardHeader>
        <CardContent>
          <DataTable
            activeRowId={selectedId}
            columns={columns}
            data={visiblePayouts}
            getRowId={(row) => row.id}
            onRowClick={selectRow}
            onSortingChange={setSorting}
            sorting={sorting}
          />
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[440px_1fr]">
        <PaymentFailed
          amount={2840}
          billingEmail="treasury@kensingtonheritage.example.co.uk"
          cards={returnCards}
          className="max-w-none"
          currency="GBP"
          declineCode="ARUDD-01"
          declineExplanation="BACS returned £2,840.00 for STMT-2026-11-0118 (Kensington Heritage Trust). Funds were reversed via bacs_return_suspense back into landlord_payable without mutating the locked statement."
          declineReason="BACS ARUDD-01 account closed / transferred"
          declines={BACS_RETURN_DECLINES}
          failedCardId="bacs-old"
          graceSeconds={ACCOUNTS_CONFIG.bacsReturnGraceSeconds}
          graceTotalSeconds={ACCOUNTS_CONFIG.bacsReturnGraceTotalSeconds}
          graceUntil="14 Dec 2026"
          onAddCard={handleAddReplacementAccount}
          onPay={handleReissueBacsReturn}
          paidCardId={paidReturnCardId}
          plan="Landlord Payout Re-Issue (29 Kensington Park Rd)"
          reasons={BACS_RETURN_REASONS}
          status={returnStatus}
        />

        <BillingOverview
          billingEmail="accounts@proply.co.uk"
          card={DISBURSEMENT_BANK_CARD}
          className="max-w-none"
          currency="£"
          invoices={DISBURSEMENT_STATEMENTS}
          next={DISBURSEMENT_CYCLE_NEXT}
          onAddSeats={() =>
            toastManager.add({
              title: "Ad-hoc landlord statement queued",
              description:
                "Manual off-cycle Faster Payment calculation started for cleared receipts.",
              type: "info",
            })
          }
          onChangePlan={() =>
            toastManager.add({
              title: "Payout cadence schedule",
              description:
                "Portfolio supports Monthly EOM, Weekly, Twice-Monthly, On-Receipt, and Quarterly UK Quarter Days.",
              type: "info",
            })
          }
          onDownload={(invoice) =>
            toastManager.add({
              title: `Statement ${invoice.id} downloaded`,
              description: "Generated immutable PDF statement with VAT & HMRC NRL schedule.",
              type: "success",
            })
          }
          onExport={() =>
            toastManager.add({
              title: "Disbursement ledger exported",
              description: "Monthly landlord statements and HMRC NRL return CSV exported.",
              type: "success",
            })
          }
          onRetry={async (invoice) => {
            await new Promise((resolve) => setTimeout(resolve, 450))
            toastManager.add({
              title: `Replacement payout queued for ${invoice.id}`,
              description: "Re-issued via Faster Payments to CoP-verified bank details.",
              type: "success",
            })
            return true
          }}
          onUpdateCard={() =>
            toastManager.add({
              title: "Client trust bank mandate verified",
              description: "UK BACS Service User Number active on Sort Code 20-45-18.",
              type: "info",
            })
          }
          plan={DISBURSEMENT_CYCLE_PLAN}
          subtitle="Monthly EOM client money disbursement cycle, HMRC NRL reserve tracking, minimum float coverage, and immutable statement ledger."
          title="Disbursement Cycle & Statement Register"
          usage={DISBURSEMENT_CYCLE_USAGE}
        />
      </div>
    </div>
  )
}
