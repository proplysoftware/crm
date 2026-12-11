import {
  AlertTriangleIcon,
  ArrowRightLeftIcon,
  BellIcon,
  CheckCircle2Icon,
  FileCheck2Icon,
  KeyRoundIcon,
  MapPinIcon,
  ReceiptPoundSterlingIcon,
  StampIcon,
  UsersIcon,
  WrenchIcon,
} from "lucide-react"
import { useMemo, useState } from "react"

import {
  AppShell,
  ShellPanel,
  ShellPanelNav,
  type ShellTopAction,
} from "@proply/ui/components/app-shell"
import { Badge } from "@proply/ui/components/badge"
import { Button } from "@proply/ui/components/button"
import {
  Card,
  CardAction,
  CardDescription,
  CardFooter,
  CardHeader,
  CardPanel,
  CardTitle,
} from "@proply/ui/components/card"
import { IncidentBanner } from "@proply/ui/components/incident-banner"
import { InkStamp, StampSurface } from "@proply/ui/components/ink-stamp"
import { Input } from "@proply/ui/components/input"
import { IssueTracker } from "@proply/ui/components/issue-tracker"
import { Money } from "@proply/ui/components/money"
import { MoneyInput } from "@proply/ui/components/money-input"
import { NotificationMatrix } from "@proply/ui/components/notification-matrix"
import { PageHeader } from "@proply/ui/components/page-header"
import { RadialGauge } from "@proply/ui/components/radial-gauge"
import { SegmentedControl, SegmentedControlItem } from "@proply/ui/components/segmented-control"
import { Tabs, TabsList, TabsPanel, TabsTab } from "@proply/ui/components/tabs"
import { Textarea } from "@proply/ui/components/textarea"
import { toastManager } from "@proply/ui/components/toast"
import { UploadTray } from "@proply/ui/components/upload-tray"
import { WeekAgenda } from "@proply/ui/components/week-agenda"
import { useTheme } from "@proply/ui/hooks/use-theme"

import {
  COMPLIANCE_GAUGE_BANDS,
  CONTRACTOR_AGENDA_EVENTS,
  CONTRACTOR_AGENDA_NOW,
  CONTRACTOR_CALENDARS,
  CONTRACTOR_CONFIG,
  CONTRACTOR_ISSUES,
  CONTRACTOR_LABELS,
  CONTRACTOR_MONEY_ACCOUNTS,
  CONTRACTOR_MONEY_BILLS,
  CONTRACTOR_MONEY_BUDGETS,
  CONTRACTOR_MONEY_TRANSACTIONS,
  CONTRACTOR_NAV_GROUPS,
  CONTRACTOR_NOTIFICATION_DEFAULTS,
  CONTRACTOR_NOTIFICATION_GROUPS,
  CONTRACTOR_PEOPLE,
  CONTRACTOR_PROFILE,
  CONTRACTOR_UPLOAD_SEEDS,
  CONTRACTOR_USER,
  CONTRACTOR_VIEW_TITLES,
  CONTRACTOR_WORK_ORDER_META,
  CONTRACTOR_WORKSPACES,
  EMERGENCY_SLA_UPDATES,
  formatGbp,
  GBP_CURRENCIES,
  INITIAL_KEY_RECORDS,
  INITIAL_QUOTES_INVOICES,
  type ContractorNavId,
  type KeyCustodyRecord,
  type QuoteInvoiceRecord,
  type SupplierCertification,
  SUPPLIER_CERTIFICATIONS,
  SUPPLIER_TEAM,
  type WorkOrderAuthorityItem,
} from "../data/contractor-portal"

function isContractorNavId(value: string): value is ContractorNavId {
  return (
    value === "work-orders" ||
    value === "schedule-keys" ||
    value === "quotes-invoices" ||
    value === "compliance-team"
  )
}

function quoteStatusMeta(status: QuoteInvoiceRecord["status"]): {
  label: string
  variant: "warning" | "info" | "secondary" | "success"
} {
  if (status === "pending_wal") return { label: "Pending Landlord WAL", variant: "warning" }
  if (status === "approved") return { label: "Approved for Works", variant: "info" }
  if (status === "awaiting_bacs") return { label: "Awaiting BACS Run", variant: "secondary" }
  return { label: "BACS Paid", variant: "success" }
}

function keyStatusMeta(status: KeyCustodyRecord["status"]): {
  label: string
  variant: "warning" | "info" | "success"
} {
  if (status === "ready_for_pickup") return { label: "Ready at Office", variant: "warning" }
  if (status === "checked_out") return { label: "Checked Out", variant: "info" }
  return { label: "Returned to Branch", variant: "success" }
}

export function ContractorPortalScreen() {
  const { resolvedTheme, setPreference } = useTheme()
  const [activeWorkspaceId, setActiveWorkspaceId] = useState("thames-gas")
  const [activeNavId, setActiveNavId] = useState<ContractorNavId>("work-orders")

  const [workOrdersMeta, setWorkOrdersMeta] = useState<WorkOrderAuthorityItem[]>(
    CONTRACTOR_WORK_ORDER_META,
  )
  const [quoteTargetPo, setQuoteTargetPo] = useState<string>("PO-4812")
  const [quoteInsteadOpen, setQuoteInsteadOpen] = useState(false)
  const [quoteAmountGbp, setQuoteAmountGbp] = useState<number | null>(
    CONTRACTOR_CONFIG.defaultQuoteAmountGbp,
  )
  const [quoteScopeNote, setQuoteScopeNote] = useState(
    "Main PCB replacement, expansion vessel recharge, OEM seals and 2.5h Gas Safe labour",
  )

  const [keyRecords, setKeyRecords] = useState<KeyCustodyRecord[]>(INITIAL_KEY_RECORDS)
  const [quotesInvoices, setQuotesInvoices] =
    useState<QuoteInvoiceRecord[]>(INITIAL_QUOTES_INVOICES)
  const [ledgerFilter, setLedgerFilter] = useState<"all" | "quote" | "invoice">("all")
  const [uploadedCount, setUploadedCount] = useState(CONTRACTOR_UPLOAD_SEEDS.length)
  const [invoicePoInput, setInvoicePoInput] = useState("PO-4819")
  const [invoiceAmountGbp, setInvoiceAmountGbp] = useState<number | null>(120)
  const [invoiceDescription, setInvoiceDescription] = useState(
    "Annual CP12 Gas Safety inspection, flue combustion printout and boiler service",
  )

  const [certifications, setCertifications] =
    useState<SupplierCertification[]>(SUPPLIER_CERTIFICATIONS)
  const [complianceScore, setComplianceScore] = useState<number>(
    CONTRACTOR_CONFIG.complianceCurrentScore,
  )
  const [stampCount, setStampCount] = useState(1)
  const [standbyMap, setStandbyMap] = useState<Map<string, boolean>>(
    () => new Map(SUPPLIER_TEAM.map((member) => [member.id, member.oohStandby])),
  )
  const [bannerVisible, setBannerVisible] = useState(true)

  const activeWorkspace =
    CONTRACTOR_WORKSPACES.find((w) => w.id === activeWorkspaceId) ?? CONTRACTOR_WORKSPACES[0]

  const primaryGroup = CONTRACTOR_NAV_GROUPS[0]
  const navItems = primaryGroup?.items ?? []

  const filteredQuotesInvoices = useMemo(() => {
    if (ledgerFilter === "all") return quotesInvoices
    return quotesInvoices.filter((item) => item.kind === ledgerFilter)
  }, [ledgerFilter, quotesInvoices])

  const checkedOutKeysCount = useMemo(
    () => keyRecords.filter((item) => item.status === "checked_out").length,
    [keyRecords],
  )

  const topActions: ShellTopAction[] = [
    {
      id: "top-quotes",
      label: "Quotes & Invoices",
      icon: ReceiptPoundSterlingIcon,
      count: quotesInvoices.filter((item) => item.status !== "paid").length,
      active: activeNavId === "quotes-invoices",
      onClick: () => setActiveNavId("quotes-invoices"),
    },
    {
      id: "top-keys",
      label: "Keys & Schedule",
      icon: KeyRoundIcon,
      count: checkedOutKeysCount,
      active: activeNavId === "schedule-keys",
      onClick: () => setActiveNavId("schedule-keys"),
    },
    {
      id: "top-alerts",
      label: "Dispatch Alerts",
      icon: BellIcon,
      active: activeNavId === "compliance-team",
      onClick: () => setActiveNavId("compliance-team"),
    },
  ]

  const handleNavigate = (id: string) => {
    if (isContractorNavId(id)) {
      setActiveNavId(id)
    }
  }

  const handleSubmitQuoteInstead = () => {
    const target = workOrdersMeta.find((item) => item.poRef === quoteTargetPo)
    if (!target || quoteAmountGbp === null || quoteAmountGbp <= 0) {
      toastManager.add({
        title: "Enter a valid quote total",
        description: "Quote Instead requires a GBP total above £0.00.",
        type: "error",
      })
      return
    }
    const gross = Number(quoteAmountGbp.toFixed(2))
    const net = Number((gross / (1 + CONTRACTOR_CONFIG.vatRatePercent / 100)).toFixed(2))
    const vat = Number((gross - net).toFixed(2))
    const nextQuoteId = `QT-2026-0${42 + quotesInvoices.length}`

    setWorkOrdersMeta((prev) =>
      prev.map((item) =>
        item.poRef === target.poRef
          ? { ...item, authorityMode: "quote_required", estimatedGbp: gross }
          : item,
      ),
    )

    const newQuote: QuoteInvoiceRecord = {
      id: nextQuoteId,
      poRef: target.poRef,
      property: `${target.propertyAddress}, ${target.postcode}`,
      kind: "quote",
      description: quoteScopeNote.trim() || target.summary,
      netGbp: net,
      vatGbp: vat,
      grossGbp: gross,
      status: "pending_wal",
      submittedDate: "Today",
      attachmentCount: Math.max(1, uploadedCount),
    }

    setQuotesInvoices((prev) => [newQuote, ...prev])
    setQuoteInsteadOpen(false)
    toastManager.add({
      title: `Quote ${nextQuoteId} submitted for ${target.poRef}`,
      description: `${formatGbp(gross)} inc VAT routed to landlord WAL approval above £${target.walLimitGbp} limit.`,
      type: "success",
    })
  }

  const handleSubmitCompletionPack = () => {
    if (invoiceAmountGbp === null || invoiceAmountGbp <= 0) {
      toastManager.add({
        title: "Enter an invoice amount",
        description: "Provide a GBP total before submitting your completion pack.",
        type: "error",
      })
      return
    }
    const matchedPo = workOrdersMeta.find((item) => item.poRef === invoicePoInput.trim())
    const gross = Number(invoiceAmountGbp.toFixed(2))
    const net = Number((gross / (1 + CONTRACTOR_CONFIG.vatRatePercent / 100)).toFixed(2))
    const vat = Number((gross - net).toFixed(2))
    const nextId = `INV-2026-0${852 + quotesInvoices.length}`

    const record: QuoteInvoiceRecord = {
      id: nextId,
      poRef: matchedPo ? matchedPo.poRef : invoicePoInput.trim() || "PO-4819",
      property: matchedPo
        ? `${matchedPo.propertyAddress}, ${matchedPo.postcode}`
        : "Flat 4, 18 Pembridge Gardens, W2 4DU",
      kind: "invoice",
      description: invoiceDescription.trim() || "Completed works and statutory certificate pack",
      netGbp: net,
      vatGbp: vat,
      grossGbp: gross,
      status: "awaiting_bacs",
      submittedDate: "Today",
      attachmentCount: uploadedCount,
    }

    setQuotesInvoices((prev) => [record, ...prev])
    toastManager.add({
      title: `Payable invoice ${nextId} logged`,
      description: `${formatGbp(gross)} inc VAT queued for ${CONTRACTOR_CONFIG.paymentTermsLabel} client-account BACS run.`,
      type: "success",
    })
  }

  const handleConvertQuoteToInvoice = (quote: QuoteInvoiceRecord) => {
    const invoiceId = `INV-2026-0${860 + quotesInvoices.length}`
    setQuotesInvoices((prev) =>
      prev.map((item) =>
        item.id === quote.id
          ? {
              ...item,
              id: invoiceId,
              kind: "invoice",
              status: "awaiting_bacs",
              submittedDate: "Today",
            }
          : item,
      ),
    )
    toastManager.add({
      title: `${quote.poRef} invoiced as ${invoiceId}`,
      description: `${formatGbp(quote.grossGbp)} submitted to agency accounts for Net 14 BACS payout.`,
      type: "success",
    })
  }

  const handleKeyTransition = (record: KeyCustodyRecord) => {
    const nextStatus: KeyCustodyRecord["status"] =
      record.status === "ready_for_pickup"
        ? "checked_out"
        : record.status === "checked_out"
          ? "returned"
          : "checked_out"

    setKeyRecords((prev) =>
      prev.map((item) =>
        item.id === record.id
          ? {
              ...item,
              status: nextStatus,
              holder: nextStatus === "checked_out" ? CONTRACTOR_USER.name : null,
            }
          : item,
      ),
    )

    toastManager.add({
      title:
        nextStatus === "checked_out"
          ? `${record.keyCode} checked out`
          : `${record.keyCode} returned to ${record.branchOffice}`,
      description: `${record.poRef} custody timestamp recorded on property key register.`,
      type: "info",
    })
  }

  const handleRenewCertification = (cert: SupplierCertification) => {
    setCertifications((prev) =>
      prev.map((item) =>
        item.id === cert.id ? { ...item, status: "valid", expiryDate: "18 Dec 2027" } : item,
      ),
    )
    setComplianceScore(100)
    setStampCount((count) => count + 1)
    toastManager.add({
      title: `${cert.name} renewed`,
      description: "Verification pack re-stamped and dispatch eligibility confirmed at 100%.",
      type: "success",
    })
  }

  const toggleStandby = (memberId: string, name: string) => {
    setStandbyMap((prev) => {
      const next = new Map(prev)
      const current = next.get(memberId) ?? false
      next.set(memberId, !current)
      toastManager.add({
        title: `${name} ${current ? "removed from" : "added to"} 24/7 standby`,
        description: "Out-of-hours dispatch rota updated for London W1, W2, W8 and E14.",
        type: "info",
      })
      return next
    })
  }

  return (
    <AppShell
      activeNavId={activeNavId}
      activeWorkspaceId={activeWorkspaceId}
      breadcrumbs={[
        activeWorkspace?.name ?? CONTRACTOR_PROFILE.companyName,
        CONTRACTOR_VIEW_TITLES[activeNavId],
      ]}
      contentKey={`${activeWorkspaceId}-${activeNavId}`}
      darkMode={resolvedTheme === "dark"}
      headerActions={
        <div className="flex items-center gap-2">
          <Badge variant="success">Gas Safe #{CONTRACTOR_PROFILE.gasSafeNumber}</Badge>
          <Badge className="hidden sm:inline-flex" variant="outline">
            PLI {CONTRACTOR_PROFILE.pliCover}
          </Badge>
        </div>
      }
      navGroups={CONTRACTOR_NAV_GROUPS}
      onNavigate={handleNavigate}
      onToggleDarkMode={() => setPreference(resolvedTheme === "dark" ? "light" : "dark")}
      onWorkspaceChange={(id) => {
        setActiveWorkspaceId(id)
        const target = CONTRACTOR_WORKSPACES.find((w) => w.id === id)
        if (target) {
          toastManager.add({
            title: `Switched to ${target.name}`,
            description: target.subtitle,
            type: "info",
          })
        }
      }}
      topActions={topActions}
      user={CONTRACTOR_USER}
      workspaceMenuLabel="Supplier Accounts"
      workspaces={CONTRACTOR_WORKSPACES}
    >
      <ShellPanel title={activeWorkspace?.name ?? "Supplier Desk"}>
        <div className="flex flex-col gap-4 pb-4">
          <ShellPanelNav
            activeId={activeNavId}
            items={navItems}
            label="Contractor navigation"
            onSelect={handleNavigate}
          />
          <div className="mx-3 rounded-xl border bg-card p-3 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium text-foreground">Scope Isolation</span>
              <Badge size="sm" variant="success">
                Verified
              </Badge>
            </div>
            <p className="mt-1.5 text-muted-foreground leading-relaxed">
              Showing strictly assigned works orders, tenant slots and BACS remittances for{" "}
              {CONTRACTOR_PROFILE.companyName}.
            </p>
            <div className="mt-2.5 flex flex-wrap gap-1">
              {CONTRACTOR_PROFILE.coveragePostcodes.map((code) => (
                <Badge key={code} size="sm" variant="secondary">
                  {code}
                </Badge>
              ))}
            </div>
          </div>
        </div>
      </ShellPanel>

      <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-6 p-4 sm:p-6">
        {activeNavId === "work-orders" && (
          <>
            <PageHeader
              actions={
                <>
                  <Button
                    onClick={() => setQuoteInsteadOpen((open) => !open)}
                    size="sm"
                    variant={quoteInsteadOpen ? "secondary" : "default"}
                  >
                    <ArrowRightLeftIcon />
                    {quoteInsteadOpen ? "Close Quote Instead" : "Quote Instead"}
                  </Button>
                  <Button
                    onClick={() => setActiveNavId("schedule-keys")}
                    size="sm"
                    variant="outline"
                  >
                    <KeyRoundIcon />
                    Keys & Slots
                  </Button>
                </>
              }
              badge={
                <Badge variant="info">Direct WAL £{CONTRACTOR_CONFIG.directWalLimitGbp}</Badge>
              }
              description="Keyboard-driven supplier job desk (J/K move, S status, P priority, A assign, L label). Raise Quote Instead whenever on-site works exceed the direct Works Authorisation Limit."
              title="Assigned Work Orders"
            />

            {bannerVisible && (
              <IncidentBanner
                action={
                  <Button
                    onClick={() => {
                      setQuoteTargetPo("PO-4812")
                      setQuoteAmountGbp(CONTRACTOR_CONFIG.defaultQuoteAmountGbp)
                      setQuoteInsteadOpen(true)
                    }}
                    size="xs"
                    variant="outline"
                  >
                    Raise Quote Instead
                  </Button>
                }
                affected={["PO-4812", "14 Mount Street W1K", "24h Statutory Heating SLA"]}
                onDismiss={() => setBannerVisible(false)}
                timezone="GMT"
                title="Emergency PO-4812 exceeds £250 Direct WAL"
                updates={EMERGENCY_SLA_UPDATES}
              />
            )}

            {quoteInsteadOpen && (
              <Card>
                <CardHeader>
                  <CardTitle>Convert Direct WAL Job to Quote Instead</CardTitle>
                  <CardDescription>
                    Decline direct £{CONTRACTOR_CONFIG.directWalLimitGbp} instruction and submit an
                    itemised estimate for immediate landlord portal sign-off.
                  </CardDescription>
                  <CardAction>
                    <Badge variant="warning">Landlord Approval Required</Badge>
                  </CardAction>
                </CardHeader>
                <CardPanel className="grid gap-4 lg:grid-cols-3">
                  <div className="flex flex-col gap-2">
                    <span className="font-medium text-sm">Select Purchase Order</span>
                    <div className="flex flex-col gap-1.5">
                      {workOrdersMeta.map((item) => {
                        const selected = item.poRef === quoteTargetPo
                        return (
                          <button
                            className={`flex cursor-pointer flex-col gap-1 rounded-xl border p-2.5 text-left transition-colors ${
                              selected
                                ? "border-primary bg-accent/60"
                                : "border-border hover:bg-accent/30"
                            }`}
                            key={item.poRef}
                            onClick={() => {
                              setQuoteTargetPo(item.poRef)
                              setQuoteAmountGbp(item.estimatedGbp)
                              setQuoteScopeNote(item.summary)
                            }}
                            type="button"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-mono font-medium text-xs">{item.poRef}</span>
                              <Badge
                                size="sm"
                                variant={
                                  item.authorityMode === "direct_wal" ? "success" : "warning"
                                }
                              >
                                {item.authorityMode === "direct_wal"
                                  ? `Direct WAL £${item.walLimitGbp}`
                                  : "Quote Required"}
                              </Badge>
                            </div>
                            <span className="truncate text-foreground text-xs font-medium">
                              {item.propertyAddress}
                            </span>
                            <span className="text-muted-foreground text-[11px]">
                              {item.attendanceWindow}
                            </span>
                          </button>
                        )
                      })}
                    </div>
                  </div>

                  <div className="flex flex-col gap-3">
                    <MoneyInput
                      currencies={GBP_CURRENCIES}
                      currency="GBP"
                      label="Revised Quote Total (inc VAT)"
                      max={CONTRACTOR_CONFIG.maxQuoteAmountGbp}
                      min={CONTRACTOR_CONFIG.minQuoteAmountGbp}
                      onValueChange={setQuoteAmountGbp}
                      value={quoteAmountGbp}
                    />
                    <div className="rounded-xl border bg-muted/40 p-3 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="text-muted-foreground">Direct WAL limit</span>
                        <span className="font-mono font-medium">
                          {formatGbp(CONTRACTOR_CONFIG.directWalLimitGbp)}
                        </span>
                      </div>
                      <div className="mt-1.5 flex items-center justify-between">
                        <span className="text-muted-foreground">VAT portion (20%)</span>
                        <span className="font-mono font-medium">
                          {formatGbp(
                            quoteAmountGbp
                              ? quoteAmountGbp -
                                  quoteAmountGbp / (1 + CONTRACTOR_CONFIG.vatRatePercent / 100)
                              : 0,
                          )}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-col gap-2">
                    <span className="font-medium text-sm">Itemised Parts & Labour Breakdown</span>
                    <Textarea
                      onChange={(event) => setQuoteScopeNote(event.target.value)}
                      placeholder="List OEM parts, hours and statutory testing included..."
                      rows={5}
                      value={quoteScopeNote}
                    />
                  </div>
                </CardPanel>
                <CardFooter className="justify-between gap-3 border-t">
                  <span className="text-muted-foreground text-xs">
                    Submitting notifies the agency desk and sends a one-click approval request to
                    the landlord.
                  </span>
                  <div className="flex items-center gap-2">
                    <Button onClick={() => setQuoteInsteadOpen(false)} size="sm" variant="ghost">
                      Cancel
                    </Button>
                    <Button onClick={handleSubmitQuoteInstead} size="sm">
                      Submit Quote Instead
                    </Button>
                  </div>
                </CardFooter>
              </Card>
            )}

            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
              {workOrdersMeta.map((order) => {
                const overWal = order.estimatedGbp > order.walLimitGbp
                return (
                  <Card key={order.poRef}>
                    <CardHeader className="pb-3">
                      <div className="flex items-center justify-between gap-2">
                        <Badge variant="outline">
                          <span className="font-mono">{order.poRef}</span>
                        </Badge>
                        <Badge
                          variant={order.authorityMode === "quote_required" ? "warning" : "success"}
                        >
                          {order.authorityMode === "quote_required"
                            ? "Quote Required"
                            : `WAL £${order.walLimitGbp}`}
                        </Badge>
                      </div>
                      <CardTitle className="mt-2 text-sm leading-snug">
                        {order.propertyAddress}
                      </CardTitle>
                      <CardDescription className="text-xs">
                        {order.postcode} ({order.agencyBranch})
                      </CardDescription>
                    </CardHeader>
                    <CardPanel className="flex flex-col gap-2 pt-0 text-xs">
                      <p className="text-muted-foreground leading-relaxed">{order.summary}</p>
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        <Badge size="sm" variant="secondary">
                          {order.attendanceWindow}
                        </Badge>
                        {order.keySetCode && (
                          <Badge size="sm" variant="info">
                            {order.keySetCode}
                          </Badge>
                        )}
                      </div>
                    </CardPanel>
                    <CardFooter className="justify-between border-t pt-3">
                      <span className="font-mono text-xs font-medium">
                        Est. {formatGbp(order.estimatedGbp)}
                      </span>
                      {overWal && order.authorityMode === "direct_wal" ? (
                        <Button
                          onClick={() => {
                            setQuoteTargetPo(order.poRef)
                            setQuoteAmountGbp(order.estimatedGbp)
                            setQuoteScopeNote(order.summary)
                            setQuoteInsteadOpen(true)
                          }}
                          size="xs"
                          variant="outline"
                        >
                          <AlertTriangleIcon />
                          Quote Instead
                        </Button>
                      ) : (
                        <Badge size="sm" variant="outline">
                          {order.entryNoticeStatus === "confirmed"
                            ? "Slot Confirmed"
                            : "24h Notice Served"}
                        </Badge>
                      )}
                    </CardFooter>
                  </Card>
                )
              })}
            </div>

            <IssueTracker
              className="min-h-[560px]"
              issues={CONTRACTOR_ISSUES}
              labels={CONTRACTOR_LABELS}
              me="callum"
              people={CONTRACTOR_PEOPLE}
              team={{ name: CONTRACTOR_PROFILE.companyName, key: "PO" }}
            />
          </>
        )}

        {activeNavId === "schedule-keys" && (
          <>
            <PageHeader
              actions={
                <Button
                  onClick={() =>
                    toastManager.add({
                      title: "iCal feed link copied",
                      description: "Europe/London engineer diary synced for Thames Gas & Heating.",
                      type: "info",
                    })
                  }
                  size="sm"
                  variant="outline"
                >
                  Sync Engineer Diary
                </Button>
              }
              badge={<Badge variant="info">Europe/London</Badge>}
              description="Drag attendance slots or press arrow keys to adjust visits. All occupied visits require either tenant confirmation, office key permission, or 24h written entry notice."
              title="Schedule, Entry Notices & Office Keys"
            />

            <div className="grid items-start gap-6 xl:grid-cols-[420px_minmax(0,1fr)]">
              <WeekAgenda
                calendars={CONTRACTOR_CALENDARS}
                className="max-w-none"
                events={CONTRACTOR_AGENDA_EVENTS}
                now={CONTRACTOR_AGENDA_NOW}
                onEventChange={(updated) => {
                  toastManager.add({
                    title: `Attendance window updated`,
                    description: `${updated.title} rescheduled. Tenant confirmation notice queued.`,
                    type: "info",
                  })
                }}
              />

              <div className="flex flex-col gap-4">
                <Card>
                  <CardHeader>
                    <CardTitle>Office Key Checkout & 24h Entry Notice Register</CardTitle>
                    <CardDescription>
                      Statutory quiet-enjoyment audit log for occupied tenancies and branch key sets
                    </CardDescription>
                    <CardAction>
                      <Badge variant={checkedOutKeysCount > 0 ? "info" : "success"}>
                        {checkedOutKeysCount} keys currently out
                      </Badge>
                    </CardAction>
                  </CardHeader>
                  <CardPanel className="flex flex-col gap-3">
                    {keyRecords.map((record) => {
                      const meta = keyStatusMeta(record.status)
                      return (
                        <div
                          className="flex flex-col justify-between gap-3 rounded-xl border bg-background p-4 sm:flex-row sm:items-center"
                          key={record.id}
                        >
                          <div className="flex min-w-0 flex-col gap-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <Badge variant="outline">
                                <span className="font-mono">{record.keyCode}</span>
                              </Badge>
                              <Badge variant="secondary">
                                <span className="font-mono">{record.poRef}</span>
                              </Badge>
                              <Badge variant={meta.variant}>{meta.label}</Badge>
                            </div>
                            <p className="font-medium text-sm">{record.property}</p>
                            <div className="flex flex-wrap items-center gap-3 text-muted-foreground text-xs">
                              <span className="inline-flex items-center gap-1">
                                <MapPinIcon className="size-3.5" />
                                {record.branchOffice}
                              </span>
                              <span>{record.noticeStatus}</span>
                              <span>{record.slotWindow}</span>
                            </div>
                            {record.holder && (
                              <span className="text-xs text-foreground">
                                Custody holder: <span className="font-medium">{record.holder}</span>
                              </span>
                            )}
                          </div>
                          <div className="flex shrink-0 items-center gap-2">
                            <Button
                              onClick={() => handleKeyTransition(record)}
                              size="sm"
                              variant={record.status === "checked_out" ? "outline" : "default"}
                            >
                              <KeyRoundIcon />
                              {record.status === "ready_for_pickup"
                                ? "Check Out Key"
                                : record.status === "checked_out"
                                  ? "Return Key"
                                  : "Check Out Again"}
                            </Button>
                          </div>
                        </div>
                      )
                    })}
                  </CardPanel>
                </Card>

                <Card>
                  <CardHeader>
                    <CardTitle>No-Access Protocol & Quiet Enjoyment Rules</CardTitle>
                    <CardDescription>
                      Required proof before logging a missed attendance visit
                    </CardDescription>
                  </CardHeader>
                  <CardPanel className="grid gap-3 sm:grid-cols-3 text-xs">
                    <div className="rounded-xl border bg-muted/30 p-3">
                      <p className="font-medium text-foreground">1. 24h Entry Notice</p>
                      <p className="mt-1 text-muted-foreground">
                        Written notice served via Proply at least 24 hours ahead unless emergency.
                      </p>
                    </div>
                    <div className="rounded-xl border bg-muted/30 p-3">
                      <p className="font-medium text-foreground">2. Same-Day Key Return</p>
                      <p className="mt-1 text-muted-foreground">
                        Branch key sets must be signed back in before 17:30 on the visit day.
                      </p>
                    </div>
                    <div className="rounded-xl border bg-muted/30 p-3">
                      <p className="font-medium text-foreground">3. Timestamped Proof</p>
                      <p className="mt-1 text-muted-foreground">
                        Upload front door photo and call attempt log to claim abortive visit fee.
                      </p>
                    </div>
                  </CardPanel>
                </Card>
              </div>
            </div>
          </>
        )}

        {activeNavId === "quotes-invoices" && (
          <>
            <PageHeader
              actions={<Badge variant="outline">VAT {CONTRACTOR_PROFILE.vatNumber}</Badge>}
              badge={<Badge variant="success">Terms {CONTRACTOR_CONFIG.paymentTermsLabel}</Badge>}
              description="Submit itemised GBP quotes, upload completion photos, CP12 or EICR certificates, and track payable invoices through cleared BACS payment runs."
              title="Quotes, Certificates & Payable Invoices"
            />

            <Tabs defaultValue="workbench">
              <TabsList>
                <TabsTab value="workbench">Quote & Completion Desk</TabsTab>
                <TabsTab value="remittances">BACS Remittance Ledger</TabsTab>
              </TabsList>

              <TabsPanel className="mt-4 flex flex-col gap-6" value="workbench">
                <div className="grid gap-6 lg:grid-cols-2">
                  <Card>
                    <CardHeader>
                      <CardTitle>Submit Payable Invoice or Itemised Quote</CardTitle>
                      <CardDescription>
                        Matched against your assigned PO and routed into agency client accounting
                      </CardDescription>
                    </CardHeader>
                    <CardPanel className="flex flex-col gap-4">
                      <div className="grid gap-2">
                        <label className="font-medium text-sm" htmlFor="contractor-po-ref">
                          Purchase Order Reference
                        </label>
                        <Input
                          id="contractor-po-ref"
                          onChange={(event) => setInvoicePoInput(event.target.value)}
                          placeholder="e.g. PO-4819"
                          value={invoicePoInput}
                        />
                      </div>

                      <MoneyInput
                        currencies={GBP_CURRENCIES}
                        currency="GBP"
                        label="Invoice / Quote Gross Total (inc 20% VAT)"
                        max={CONTRACTOR_CONFIG.maxQuoteAmountGbp}
                        min={CONTRACTOR_CONFIG.minQuoteAmountGbp}
                        onValueChange={setInvoiceAmountGbp}
                        value={invoiceAmountGbp}
                      />

                      <div className="grid gap-2">
                        <label className="font-medium text-sm" htmlFor="contractor-desc">
                          Works Completed & Materials Breakdown
                        </label>
                        <Textarea
                          id="contractor-desc"
                          onChange={(event) => setInvoiceDescription(event.target.value)}
                          rows={3}
                          value={invoiceDescription}
                        />
                      </div>
                    </CardPanel>
                    <CardFooter className="justify-between gap-2 border-t">
                      <span className="text-muted-foreground text-xs">
                        {uploadedCount} compliance & photo files attached
                      </span>
                      <Button onClick={handleSubmitCompletionPack} size="sm">
                        <FileCheck2Icon />
                        Submit Payable Invoice
                      </Button>
                    </CardFooter>
                  </Card>

                  <Card>
                    <CardHeader>
                      <CardTitle>Completion Photos, CP12 & EICR Certificates</CardTitle>
                      <CardDescription>
                        Attach signed statutory certificates and before/after site photographs
                      </CardDescription>
                    </CardHeader>
                    <CardPanel>
                      <UploadTray
                        accept=".pdf,.jpg,.jpeg,.png,.mp4"
                        className="max-w-none"
                        hint="CP12, EICR PDFs, site photos or video up to 50 MB"
                        initialFiles={CONTRACTOR_UPLOAD_SEEDS}
                        onFiles={(files) => {
                          setUploadedCount((count) => count + files.length)
                          toastManager.add({
                            title: `${files.length} file${files.length === 1 ? "" : "s"} queued`,
                            description: "Attachments will bind automatically to the submitted PO.",
                            type: "info",
                          })
                        }}
                      />
                    </CardPanel>
                  </Card>
                </div>

                <Card>
                  <CardHeader>
                    <CardTitle>Quotes & Payable Invoices Register</CardTitle>
                    <CardDescription>
                      Live status from landlord WAL sign-off through cleared BACS remittance
                    </CardDescription>
                    <CardAction>
                      <SegmentedControl size="sm">
                        <SegmentedControlItem
                          data-checked={ledgerFilter === "all" ? "" : undefined}
                          onClick={() => setLedgerFilter("all")}
                        >
                          All
                        </SegmentedControlItem>
                        <SegmentedControlItem
                          data-checked={ledgerFilter === "quote" ? "" : undefined}
                          onClick={() => setLedgerFilter("quote")}
                        >
                          Quotes
                        </SegmentedControlItem>
                        <SegmentedControlItem
                          data-checked={ledgerFilter === "invoice" ? "" : undefined}
                          onClick={() => setLedgerFilter("invoice")}
                        >
                          Invoices
                        </SegmentedControlItem>
                      </SegmentedControl>
                    </CardAction>
                  </CardHeader>
                  <CardPanel className="flex flex-col gap-3">
                    {filteredQuotesInvoices.map((entry) => {
                      const status = quoteStatusMeta(entry.status)
                      return (
                        <div
                          className="flex flex-col justify-between gap-3 rounded-xl border bg-background p-4 lg:flex-row lg:items-center"
                          key={entry.id}
                        >
                          <div className="flex min-w-0 flex-col gap-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono font-semibold text-sm">{entry.id}</span>
                              <Badge size="sm" variant="outline">
                                <span className="font-mono">{entry.poRef}</span>
                              </Badge>
                              <Badge size="sm" variant={status.variant}>
                                {status.label}
                              </Badge>
                              <Badge size="sm" variant="secondary">
                                {entry.attachmentCount} files
                              </Badge>
                            </div>
                            <p className="font-medium text-sm">{entry.property}</p>
                            <p className="text-muted-foreground text-xs">{entry.description}</p>
                          </div>
                          <div className="flex shrink-0 flex-wrap items-center gap-4">
                            <div className="flex flex-col text-right text-xs tabular-nums">
                              <span className="font-semibold text-sm text-foreground">
                                {formatGbp(entry.grossGbp)}
                              </span>
                              <span className="text-muted-foreground">
                                Net {formatGbp(entry.netGbp)} + VAT {formatGbp(entry.vatGbp)}
                              </span>
                              <span className="text-muted-foreground">{entry.submittedDate}</span>
                            </div>
                            {entry.kind === "quote" && entry.status === "approved" && (
                              <Button
                                onClick={() => handleConvertQuoteToInvoice(entry)}
                                size="sm"
                                variant="default"
                              >
                                Convert to Invoice
                              </Button>
                            )}
                          </div>
                        </div>
                      )
                    })}
                  </CardPanel>
                </Card>
              </TabsPanel>

              <TabsPanel className="mt-4" value="remittances">
                <Money
                  accounts={CONTRACTOR_MONEY_ACCOUNTS}
                  bills={CONTRACTOR_MONEY_BILLS}
                  budgets={CONTRACTOR_MONEY_BUDGETS}
                  productName="BACS Remittances"
                  today={CONTRACTOR_CONFIG.referenceDateIso}
                  transactions={CONTRACTOR_MONEY_TRANSACTIONS}
                  userName={CONTRACTOR_PROFILE.companyName}
                />
              </TabsPanel>
            </Tabs>
          </>
        )}

        {activeNavId === "compliance-team" && (
          <>
            <PageHeader
              actions={
                <Button
                  onClick={() => {
                    setStampCount((count) => count + 1)
                    toastManager.add({
                      title: "Supplier dossier re-verified",
                      description: "Gas Safe #642198 and £5M PLI confirmed active for dispatch.",
                      type: "success",
                    })
                  }}
                  size="sm"
                  variant="outline"
                >
                  <StampIcon />
                  Verify Supplier Pack
                </Button>
              }
              badge={<Badge variant="success">Dispatch Eligible</Badge>}
              description="Maintain PLI, Gas Safe and NICEIC credentials to prevent automated dispatch holds, manage engineer out-of-hours standby and configure dispatch alerts."
              title="Compliance, Accreditations & Team"
            />

            <div className="grid items-start gap-6 lg:grid-cols-[340px_minmax(0,1fr)]">
              <RadialGauge
                action={
                  <Badge variant={complianceScore >= 95 ? "success" : "warning"}>
                    {complianceScore >= 95 ? "Active" : "Review"}
                  </Badge>
                }
                bands={COMPLIANCE_GAUGE_BANDS}
                caption="PLI, Gas Safe & NICEIC"
                label="Supplier Compliance Score"
                target={CONTRACTOR_CONFIG.complianceTargetScore}
                unit="%"
                value={complianceScore}
              >
                <div className="grid grid-cols-2 gap-2 border-t pt-3 text-xs">
                  <div>
                    <span className="text-muted-foreground">Call-Out Rate</span>
                    <p className="font-mono font-medium">
                      {formatGbp(CONTRACTOR_PROFILE.callOutFeeGbp)}
                    </p>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Hourly Rate</span>
                    <p className="font-mono font-medium">
                      {formatGbp(CONTRACTOR_PROFILE.hourlyRateGbp)}/hr
                    </p>
                  </div>
                </div>
              </RadialGauge>

              <StampSurface>
                <Card className="overflow-hidden">
                  <CardHeader>
                    <CardTitle>{CONTRACTOR_PROFILE.companyName}</CardTitle>
                    <CardDescription>
                      Approved UK trade supplier dossier across Mayfair, Kensington & Canary Wharf
                    </CardDescription>
                    <CardAction>
                      <InkStamp
                        caption={`GAS SAFE #${CONTRACTOR_PROFILE.gasSafeNumber}`}
                        className="scale-75 origin-top-right"
                        label="VERIFIED SUPPLIER"
                        rotate={-7}
                        stampKey={stampCount}
                        tone="emerald"
                      />
                    </CardAction>
                  </CardHeader>
                  <CardPanel className="flex flex-col gap-3">
                    {certifications.map((cert) => (
                      <div
                        className="flex flex-col justify-between gap-3 rounded-xl border bg-background p-3.5 sm:flex-row sm:items-center"
                        key={cert.id}
                      >
                        <div className="flex flex-col gap-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-medium text-sm">{cert.name}</span>
                            <Badge size="sm" variant="outline">
                              <span className="font-mono">{cert.registrationNumber}</span>
                            </Badge>
                            <Badge
                              size="sm"
                              variant={cert.status === "valid" ? "success" : "warning"}
                            >
                              {cert.status === "valid" ? "Valid" : "Expiring Soon"}
                            </Badge>
                          </div>
                          <span className="text-muted-foreground text-xs">{cert.coverOrScope}</span>
                        </div>
                        <div className="flex shrink-0 items-center gap-3">
                          <span className="text-muted-foreground text-xs tabular-nums">
                            Expires {cert.expiryDate}
                          </span>
                          {cert.status === "expiring_soon" ? (
                            <Button
                              onClick={() => handleRenewCertification(cert)}
                              size="xs"
                              variant="default"
                            >
                              Upload Renewal
                            </Button>
                          ) : (
                            <CheckCircle2Icon className="size-4 text-success" />
                          )}
                        </div>
                      </div>
                    ))}
                  </CardPanel>
                </Card>
              </StampSurface>
            </div>

            <Card>
              <CardHeader>
                <CardTitle>Portal Team & Out-of-Hours Standby Roster</CardTitle>
                <CardDescription>
                  Multi-user supplier accounts with individual accreditation tracking
                </CardDescription>
                <CardAction>
                  <Badge variant="secondary">
                    <UsersIcon />
                    {SUPPLIER_TEAM.length} active users
                  </Badge>
                </CardAction>
              </CardHeader>
              <CardPanel className="grid gap-3 md:grid-cols-2">
                {SUPPLIER_TEAM.map((member) => {
                  const onStandby = standbyMap.get(member.id) ?? false
                  return (
                    <div
                      className="flex items-center justify-between gap-3 rounded-xl border bg-background p-3.5"
                      key={member.id}
                    >
                      <div className="flex min-w-0 flex-col gap-0.5">
                        <span className="truncate font-medium text-sm">{member.name}</span>
                        <span className="text-muted-foreground text-xs">{member.role}</span>
                        <span className="font-mono text-[11px] text-muted-foreground">
                          {member.accreditation}
                        </span>
                      </div>
                      <Button
                        onClick={() => toggleStandby(member.id, member.name)}
                        size="xs"
                        variant={onStandby ? "default" : "outline"}
                      >
                        <WrenchIcon />
                        {onStandby ? "24/7 Standby On" : "Standby Off"}
                      </Button>
                    </div>
                  )
                })}
              </CardPanel>
            </Card>

            <NotificationMatrix
              className="max-w-none"
              defaultValue={CONTRACTOR_NOTIFICATION_DEFAULTS}
              description="Control how work order instructions, tenant slot confirmations, BACS remittances and out-of-hours emergencies reach your team."
              groups={CONTRACTOR_NOTIFICATION_GROUPS}
              onSave={async () => {
                toastManager.add({
                  title: "Dispatch notification preferences saved",
                  description: "Alert channels updated for Thames Gas & Heating Ltd.",
                  type: "success",
                })
              }}
              quietHours="10 pm to 7 am (Emergency 24h bypass enabled)"
              title="Dispatch & Out-of-Hours Alerts"
            />
          </>
        )}
      </div>
    </AppShell>
  )
}
