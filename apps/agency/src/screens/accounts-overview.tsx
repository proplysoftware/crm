import {
  ArrowDownLeftIcon,
  ArrowUpRightIcon,
  Building2Icon,
  CheckCircle2Icon,
  LandmarkIcon,
  LockIcon,
  RefreshCwIcon,
  RotateCcwIcon,
  ScaleIcon,
  ShieldCheckIcon,
  TriangleAlertIcon,
} from "lucide-react"
import type React from "react"
import { useMemo, useState } from "react"
import { Badge } from "@proply/ui/components/badge"
import { Button } from "@proply/ui/components/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@proply/ui/components/card"
import { MiniSheet, type SheetRow } from "@proply/ui/components/mini-sheet"
import { Money } from "@proply/ui/components/money"
import { Odometer } from "@proply/ui/components/odometer"
import { PageHeader } from "@proply/ui/components/page-header"
import { RadialGauge } from "@proply/ui/components/radial-gauge"
import { SplitCard } from "@proply/ui/components/split-card"
import { Tabs, TabsList, TabsPanel, TabsTab } from "@proply/ui/components/tabs"
import { toastManager } from "@proply/ui/components/toast"
import {
  ACCOUNTS_CONFIG,
  ACCOUNTS_CYCLE_LABEL,
  ACCOUNTS_TODAY_ISO,
  CLIENT_MONEY_SPLIT_PERIODS,
  CMP_VARIANCE_BANDS,
  formatGbp,
  formatGbpFromPence,
  formatGbpWhole,
  INITIAL_TRIAL_BALANCE_ROWS,
  MONEY_ACCOUNTS,
  MONEY_BILLS,
  MONEY_BUDGETS,
  MONEY_TRANSACTIONS,
  OPEN_BANKING_FEEDS,
  RENT_COLLECTION_BANDS,
  SEGREGATED_BANK_ACCOUNTS,
  TRIAL_BALANCE_COLUMNS,
  type BankFeedEntry,
} from "../data/accounts"

const GBP_ODOMETER_FORMAT: Intl.NumberFormatOptions = {
  style: "currency",
  currency: "GBP",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
}

const FEED_STATUS_META: Record<
  BankFeedEntry["status"],
  { label: string; variant: "success" | "warning" | "error" }
> = {
  cleared_matched: { label: "Cleared & Matched", variant: "success" },
  pending_suspense: { label: "24h Suspense Hold", variant: "warning" },
  bacs_returned: { label: "ARUDD Returned", variant: "error" },
}

export interface AccountsOverviewScreenProps {
  branchId?: string
}

export function AccountsOverviewScreen({
  branchId = "all",
}: AccountsOverviewScreenProps): React.ReactElement {
  const [trialRows, setTrialRows] = useState<SheetRow[]>(INITIAL_TRIAL_BALANCE_ROWS)
  const [sheetResetKey, setSheetResetKey] = useState(0)
  const [reconLocked, setReconLocked] = useState(true)
  const [lastPolledAt, setLastPolledAt] = useState("08:42 GMT")
  const [feedFilter, setFeedFilter] = useState<"all" | "inbound" | "attention">("all")

  const trialTotals = useMemo(() => {
    let debit = 0
    let credit = 0
    for (const row of trialRows) {
      const d = row.debit
      const c = row.credit
      if (typeof d === "number" && Number.isFinite(d)) debit += d
      if (typeof c === "number" && Number.isFinite(c)) credit += c
    }
    const variance =
      Math.round((debit - credit) * ACCOUNTS_CONFIG.pencePerPound) / ACCOUNTS_CONFIG.pencePerPound
    return {
      debit,
      credit,
      variance,
      absVariance: Math.abs(variance),
      balanced: Math.abs(variance) < 0.005,
    }
  }, [trialRows])

  const clientAccount = SEGREGATED_BANK_ACCOUNTS[0]
  const depositAccount = SEGREGATED_BANK_ACCOUNTS[1]
  const officeAccount = SEGREGATED_BANK_ACCOUNTS[2]

  const clearedClientPounds = (clientAccount?.clearedPence ?? 0) / ACCOUNTS_CONFIG.pencePerPound
  const depositsHeldPounds = (depositAccount?.balancePence ?? 0) / ACCOUNTS_CONFIG.pencePerPound
  const officeCommissionPounds = (officeAccount?.balancePence ?? 0) / ACCOUNTS_CONFIG.pencePerPound

  const filteredFeeds = useMemo(() => {
    if (feedFilter === "inbound") {
      return OPEN_BANKING_FEEDS.filter((item) => item.status === "cleared_matched")
    }
    if (feedFilter === "attention") {
      return OPEN_BANKING_FEEDS.filter((item) => item.status !== "cleared_matched")
    }
    return OPEN_BANKING_FEEDS
  }, [feedFilter])

  const handlePollBankFeed = () => {
    const stamp = "09:04 GMT"
    setLastPolledAt(stamp)
    toastManager.add({
      title: "Open Banking AISP feed synced",
      description: `All 3 segregated accounts refreshed at ${stamp} with zero reconciliation drift.`,
      type: "success",
    })
  }

  const handleToggleReconLock = () => {
    if (!trialTotals.balanced) {
      toastManager.add({
        title: "CMP reconciliation lock blocked",
        description: `Trial balance variance is ${formatGbp(trialTotals.absVariance)}. Restore £0.00 variance before locking.`,
        type: "error",
      })
      return
    }
    setReconLocked((prev) => !prev)
    toastManager.add({
      title: reconLocked ? "Daily reconciliation unlocked" : "CMP daily reconciliation sealed",
      description: reconLocked
        ? "Journal adjustments reopened for accounts review."
        : "Immutable £0.00 variance seal recorded in Module 13 audit log.",
      type: reconLocked ? "warning" : "success",
    })
  }

  const handleResetTrialBalance = () => {
    setTrialRows(INITIAL_TRIAL_BALANCE_ROWS)
    setSheetResetKey((k) => k + 1)
    toastManager.add({
      title: "Trial balance restored",
      description: "Double-entry ledger reset to verified £0.00 balanced snapshot.",
      type: "info",
    })
  }

  return (
    <div className="flex min-h-full flex-col gap-6 p-6">
      <PageHeader
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button onClick={handlePollBankFeed} size="sm" variant="outline">
              <RefreshCwIcon />
              Sync Open Banking AISP
            </Button>
            <Button
              onClick={handleToggleReconLock}
              size="sm"
              variant={reconLocked ? "secondary" : "default"}
            >
              <LockIcon />
              {reconLocked ? "CMP Recon Sealed" : "Seal £0.00 Recon"}
            </Button>
          </div>
        }
        badge={
          <Badge size="sm" variant="success">
            <ShieldCheckIcon />
            ARLA CMP Ring-Fenced
          </Badge>
        }
        description={`Module 13 double-entry UK client accounting, segregated trust balances, Open Banking AISP/PISP & Virtual IBAN clearing (${ACCOUNTS_CYCLE_LABEL}${branchId !== "all" ? ` / ${branchId}` : ""}).`}
        title="Client Accounting & Ledger Overview"
      />

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <Card className="max-w-none">
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between gap-2">
              <CardDescription>Cleared Client Money (ARLA CMP)</CardDescription>
              <Badge size="sm" variant="success">
                Sort 20-45-18
              </Badge>
            </div>
            <CardTitle className="pt-1 text-3xl tracking-tight">
              <Odometer
                format={GBP_ODOMETER_FORMAT}
                locale="en-GB"
                startOnView={false}
                value={clearedClientPounds}
              />
            </CardTitle>
          </CardHeader>
          <CardContent className="flex flex-wrap items-center justify-between gap-2 text-muted-foreground text-xs">
            <span>
              Uncleared cheques / pending: {formatGbpFromPence(clientAccount?.unclearedPence ?? 0)}
            </span>
            <span className="font-mono">Ends {clientAccount?.accountMask ?? "4821"}</span>
          </CardContent>
        </Card>

        <Card className="max-w-none">
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between gap-2">
              <CardDescription>Custodial Deposits Held</CardDescription>
              <Badge size="sm" variant="info">
                Excluded from payouts
              </Badge>
            </div>
            <CardTitle className="pt-1 text-3xl tracking-tight">
              <Odometer
                format={GBP_ODOMETER_FORMAT}
                locale="en-GB"
                startOnView={false}
                value={depositsHeldPounds}
              />
            </CardTitle>
          </CardHeader>
          <CardContent className="flex flex-wrap items-center justify-between gap-2 text-muted-foreground text-xs">
            <span>TDS, DPS & MyDeposits ring-fenced</span>
            <span className="font-mono">Ends {depositAccount?.accountMask ?? "7740"}</span>
          </CardContent>
        </Card>

        <Card className="max-w-none">
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between gap-2">
              <CardDescription>Agency Office Commission</CardDescription>
              <Badge size="sm" variant="secondary">
                Post-finalization only
              </Badge>
            </div>
            <CardTitle className="pt-1 text-3xl tracking-tight">
              <Odometer
                format={GBP_ODOMETER_FORMAT}
                locale="en-GB"
                startOnView={false}
                value={officeCommissionPounds}
              />
            </CardTitle>
          </CardHeader>
          <CardContent className="flex flex-wrap items-center justify-between gap-2 text-muted-foreground text-xs">
            <span>Output VAT control reserved: £13,040.00</span>
            <span className="font-mono">Ends {officeAccount?.accountMask ?? "9104"}</span>
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <RadialGauge
          action={
            <Badge size="sm" variant="success">
              {ACCOUNTS_CYCLE_LABEL}
            </Badge>
          }
          bands={RENT_COLLECTION_BANDS}
          caption="Cleared rent demands vs billed portfolio"
          className="max-w-none"
          label="Rent Collection Rate"
          max={100}
          min={0}
          target={ACCOUNTS_CONFIG.rentCollectionTargetPct}
          unit="%"
          value={96}
        >
          <div className="grid grid-cols-2 gap-2 rounded-xl border bg-muted/40 p-3 text-xs">
            <div className="flex flex-col gap-0.5">
              <span className="text-muted-foreground">Cleared this cycle</span>
              <span className="font-semibold tabular-nums">£281,450.00</span>
            </div>
            <div className="flex flex-col gap-0.5">
              <span className="text-muted-foreground">Live rent arrears</span>
              <span className="font-semibold tabular-nums">£17,875.00</span>
            </div>
          </div>
        </RadialGauge>

        <RadialGauge
          action={
            <Badge size="sm" variant={trialTotals.balanced ? "success" : "error"}>
              {trialTotals.balanced ? "Zero Drift" : "Drift Alert"}
            </Badge>
          }
          bands={CMP_VARIANCE_BANDS}
          caption={`ARLA CMP Bank Recon (${lastPolledAt})`}
          className="max-w-none"
          label="CMP Bank Recon Variance"
          max={100}
          min={0}
          target={0}
          unit="£"
          value={Math.min(100, trialTotals.absVariance)}
        >
          <div className="grid grid-cols-2 gap-2 rounded-xl border bg-muted/40 p-3 text-xs">
            <div className="flex flex-col gap-0.5">
              <span className="text-muted-foreground">Bank statement</span>
              <span className="font-semibold tabular-nums">{formatGbp(trialTotals.debit)}</span>
            </div>
            <div className="flex flex-col gap-0.5">
              <span className="text-muted-foreground">Ledger control</span>
              <span className="font-semibold tabular-nums">{formatGbp(trialTotals.credit)}</span>
            </div>
          </div>
        </RadialGauge>

        <SplitCard
          className="max-w-none"
          defaultPeriod="dec"
          format={formatGbpWhole}
          good="up"
          maxRows={5}
          periods={CLIENT_MONEY_SPLIT_PERIODS}
          title="Client Money Allocation"
        />
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[1.15fr_1fr]">
        <Card className="max-w-none">
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle>Segregated UK Bank Accounts</CardTitle>
                <CardDescription>
                  Strict Propertymark / ARLA trust separation bound to LegalEntity
                </CardDescription>
              </div>
              <Badge size="sm" variant="outline">
                Synced {lastPolledAt}
              </Badge>
            </div>
          </CardHeader>
          <CardContent className="grid gap-3">
            {SEGREGATED_BANK_ACCOUNTS.map((acct) => (
              <div
                className="flex flex-col gap-2 rounded-xl border bg-muted/30 p-3.5 sm:flex-row sm:items-center sm:justify-between"
                key={acct.id}
              >
                <div className="flex min-w-0 items-start gap-3">
                  <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg border bg-card text-foreground">
                    {acct.type === "office_account" ? (
                      <Building2Icon className="size-4" />
                    ) : (
                      <LandmarkIcon className="size-4" />
                    )}
                  </span>
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium text-sm">{acct.name}</span>
                      <Badge size="sm" variant={acct.cmpRingFenced ? "success" : "secondary"}>
                        {acct.cmpRingFenced ? "CMP Protected" : "Office Account"}
                      </Badge>
                    </div>
                    <p className="text-muted-foreground text-xs">{acct.legalEntity}</p>
                    <div className="flex flex-wrap items-center gap-3 font-mono text-muted-foreground text-xs">
                      <span>Sort {acct.sortCode}</span>
                      <span>Acct ends {acct.accountMask}</span>
                      <span>{acct.railSummary}</span>
                    </div>
                  </div>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-0.5 tabular-nums">
                  <span className="font-semibold text-base">
                    {formatGbpFromPence(acct.balancePence)}
                  </span>
                  <span className="text-muted-foreground text-xs">
                    Cleared {formatGbpFromPence(acct.clearedPence)}
                  </span>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>

        <Card className="max-w-none">
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle>Open Banking AISP/PISP & Virtual IBAN Feed</CardTitle>
                <CardDescription>
                  Automated rent receipt clearing feeding WF-10 cutoffs and WF-11 chasing gates
                </CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            <Tabs
              onValueChange={(value) => setFeedFilter(value as "all" | "inbound" | "attention")}
              value={feedFilter}
            >
              <TabsList size="sm">
                <TabsTab value="all">All Rails ({OPEN_BANKING_FEEDS.length})</TabsTab>
                <TabsTab value="inbound">Matched</TabsTab>
                <TabsTab value="attention">Suspense / Return</TabsTab>
              </TabsList>
              <TabsPanel className="mt-3 space-y-2.5" value={feedFilter}>
                {filteredFeeds.map((entry) => {
                  const statusMeta = FEED_STATUS_META[entry.status]
                  return (
                    <div
                      className="flex items-start justify-between gap-3 rounded-xl border bg-background p-3 text-sm"
                      key={entry.id}
                    >
                      <div className="flex min-w-0 items-start gap-2.5">
                        <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-lg bg-muted text-foreground">
                          {entry.direction === "inbound" ? (
                            <ArrowDownLeftIcon className="size-3.5" />
                          ) : (
                            <ArrowUpRightIcon className="size-3.5" />
                          )}
                        </span>
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-medium">{entry.counterparty}</span>
                            <Badge size="sm" variant="outline">
                              {entry.rail}
                            </Badge>
                          </div>
                          <p className="text-muted-foreground text-xs">{entry.propertyAddress}</p>
                          <div className="flex flex-wrap items-center gap-2 text-muted-foreground text-xs">
                            <span className="font-mono">{entry.reference}</span>
                            <span>{entry.receivedAt}</span>
                          </div>
                        </div>
                      </div>
                      <div className="flex shrink-0 flex-col items-end gap-1">
                        <span className="font-semibold tabular-nums">
                          {formatGbpFromPence(entry.amountPence)}
                        </span>
                        <Badge size="sm" variant={statusMeta.variant}>
                          {statusMeta.label}
                        </Badge>
                      </div>
                    </div>
                  )
                })}
              </TabsPanel>
            </Tabs>
          </CardContent>
        </Card>
      </div>

      <Card className="max-w-none">
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle className="flex items-center gap-2">
                <ScaleIcon className="size-4 text-muted-foreground" />
                Double-Entry Trial Balance & Control Ledger
              </CardTitle>
              <CardDescription>
                Canonical Module 13 system accounts enforcing SUM(debit) === SUM(credit).
                Double-click any amount to test live reconciliation guard.
              </CardDescription>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge size="lg" variant={trialTotals.balanced ? "success" : "error"}>
                {trialTotals.balanced ? <CheckCircle2Icon /> : <TriangleAlertIcon />}
                {trialTotals.balanced
                  ? `Balanced ${formatGbp(trialTotals.debit)} (Variance £0.00)`
                  : `Out of balance by ${formatGbp(trialTotals.absVariance)}`}
              </Badge>
              <Button onClick={handleResetTrialBalance} size="sm" variant="outline">
                <RotateCcwIcon />
                Reset Ledger
              </Button>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="grid grid-cols-1 gap-3 rounded-xl border bg-muted/30 p-3 text-xs sm:grid-cols-3">
            <div className="flex items-center justify-between sm:flex-col sm:items-start">
              <span className="text-muted-foreground">Total Debits</span>
              <span className="font-semibold text-sm tabular-nums">
                {formatGbp(trialTotals.debit)}
              </span>
            </div>
            <div className="flex items-center justify-between sm:flex-col sm:items-start">
              <span className="text-muted-foreground">Total Credits</span>
              <span className="font-semibold text-sm tabular-nums">
                {formatGbp(trialTotals.credit)}
              </span>
            </div>
            <div className="flex items-center justify-between sm:flex-col sm:items-start">
              <span className="text-muted-foreground">CMP Trial Variance</span>
              <span className="font-semibold text-sm tabular-nums">
                {formatGbp(trialTotals.variance)}
              </span>
            </div>
          </div>
          <MiniSheet
            className="max-w-none"
            columns={TRIAL_BALANCE_COLUMNS}
            key={sheetResetKey}
            locale="en-GB"
            onRowsChange={setTrialRows}
            rows={trialRows}
          />
        </CardContent>
      </Card>

      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-heading font-semibold text-base tracking-tight">
              Interactive Segregated Cash & Scheduled Obligations Workspace
            </h2>
            <p className="text-muted-foreground text-xs">
              Inspect account balances, Virtual IBAN receipts, upcoming BACS and HMRC remittances
              across all three UK accounts.
            </p>
          </div>
          <Badge size="sm" variant="outline">
            GBP Ledger Mirror
          </Badge>
        </div>
        <Money
          accounts={MONEY_ACCOUNTS}
          bills={MONEY_BILLS}
          budgets={MONEY_BUDGETS}
          className="max-w-none h-[680px] rounded-2xl border shadow-xs/5"
          productName="Proply Client Money"
          today={ACCOUNTS_TODAY_ISO}
          transactions={MONEY_TRANSACTIONS}
          userName="Charlotte Davies"
        />
      </div>
    </div>
  )
}
