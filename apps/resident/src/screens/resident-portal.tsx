import { RepairsScreen } from "./repairs"
import {
  Building2Icon,
  CheckCircle2Icon,
  Clock3Icon,
  FileCheck2Icon,
  HomeIcon,
  ShieldCheckIcon,
  WrenchIcon,
} from "lucide-react"
import { useState } from "react"

import {
  AppShell,
  ShellPanel,
  ShellPanelNav,
  type ShellTopAction,
} from "@proply/ui/components/app-shell"
import { Badge } from "@proply/ui/components/badge"
import { BillingOverview } from "@proply/ui/components/billing-overview"
import { Button } from "@proply/ui/components/button"
import {
  Card,
  CardAction,
  CardDescription,
  CardHeader,
  CardPanel,
  CardTitle,
} from "@proply/ui/components/card"
import { DashboardHeader } from "@proply/ui/components/dashboard-header"
import { Drive } from "@proply/ui/components/drive"
import { FlipClock, useCountdown } from "@proply/ui/components/flip-clock"
import { FolderView } from "@proply/ui/components/folder-view"
import { InkStamp, StampSurface } from "@proply/ui/components/ink-stamp"
import { Money } from "@proply/ui/components/money"
import { PageHeader } from "@proply/ui/components/page-header"
import { SegmentedControl, SegmentedControlItem } from "@proply/ui/components/segmented-control"
import { SignaturePad } from "@proply/ui/components/signature-pad"
import { Tabs, TabsList, TabsPanel, TabsTab } from "@proply/ui/components/tabs"
import { Textarea } from "@proply/ui/components/textarea"
import { toastManager } from "@proply/ui/components/toast"
import { useTheme } from "@proply/ui/hooks/use-theme"

import {
  CHECK_IN_INVENTORY_ITEMS,
  formatGbp,
  LANDLORD_BILLING_PLAN,
  LANDLORD_COMPLIANCE_FOLDERS,
  LANDLORD_COMPLIANCE_ROOT_FILES,
  LANDLORD_DASHBOARD_DAYS,
  LANDLORD_NAV_GROUPS,
  LANDLORD_NEXT_STATEMENT,
  LANDLORD_PAYOUT_CARD,
  LANDLORD_PORTFOLIO_USAGE,
  LANDLORD_PROPERTIES,
  LANDLORD_STATEMENTS,
  LANDLORD_USER,
  type PortalPersona,
  RESIDENT_CONFIG,
  type ResidentNavId,
  RESIDENT_VIEW_TITLES,
  RESIDENT_WORKSPACES,
  TENANCY_SUMMARY,
  TENANT_DRIVE_FOLDERS,
  TENANT_DRIVE_TEMPLATES,
  TENANT_MONEY_ACCOUNTS,
  TENANT_MONEY_BILLS,
  TENANT_MONEY_BUDGETS,
  TENANT_MONEY_TRANSACTIONS,
  TENANT_NAV_GROUPS,
  TENANT_USER,
} from "../data/resident-portal"

function isResidentNavId(value: string): value is ResidentNavId {
  return (
    value === "tenant-home" ||
    value === "tenant-rent" ||
    value === "tenant-documents" ||
    value === "landlord-overview" ||
    value === "landlord-statements" ||
    value === "landlord-compliance"
  )
}

function isPortalPersona(value: string): value is PortalPersona {
  return value === "tenant" || value === "landlord"
}

export function ResidentPortalScreen() {
  const { resolvedTheme, setPreference } = useTheme()
  const [persona, setPersona] = useState<PortalPersona>("tenant")
  const [activeNavId, setActiveNavId] = useState<ResidentNavId>("tenant-home")

  const [countdownMode, setCountdownMode] = useState<"section13" | "checkin">("section13")
  const [section13Target] = useState(
    () => Date.now() + RESIDENT_CONFIG.section13DaysRemaining * 86_400_000 + 14 * 3_600_000,
  )
  const [checkInTarget] = useState(
    () => Date.now() + RESIDENT_CONFIG.checkInHoursRemaining * 3_600_000 + 22 * 60_000,
  )
  const activeCountdown = useCountdown(
    countdownMode === "section13" ? section13Target : checkInTarget,
  )

  const [inventoryComment, setInventoryComment] = useState("")
  const [signedStampKey, setSignedStampKey] = useState<string | null>(null)
  const [signedDateLabel, setSignedDateLabel] = useState<string | null>(null)

  const navGroups = persona === "tenant" ? TENANT_NAV_GROUPS : LANDLORD_NAV_GROUPS
  const navItems = navGroups[0]?.items ?? []
  const activeUser = persona === "tenant" ? TENANT_USER : LANDLORD_USER
  const activeWorkspace =
    RESIDENT_WORKSPACES.find((w) => w.id === persona) ?? RESIDENT_WORKSPACES[0]

  const switchPersona = (next: PortalPersona) => {
    setPersona(next)
    setActiveNavId(next === "tenant" ? "tenant-home" : "landlord-overview")
    toastManager.add({
      title: next === "tenant" ? "Switched to Tenant Portal" : "Switched to Landlord Portal",
      description:
        next === "tenant"
          ? TENANCY_SUMMARY.property
          : "4 Managed London Properties (Vance Holdings Ltd)",
      type: "info",
    })
  }

  const handleNavigate = (id: string) => {
    if (isResidentNavId(id)) {
      setActiveNavId(id)
    }
  }

  const topActions: ShellTopAction[] =
    persona === "tenant"
      ? [
          {
            id: "quick-repairs",
            label: "Repairs",
            icon: WrenchIcon,
            active: activeNavId === "tenant-home",
            onClick: () => setActiveNavId("tenant-home"),
          },
          {
            id: "quick-docs",
            label: "Statutory Vault",
            icon: FileCheck2Icon,
            active: activeNavId === "tenant-documents",
            onClick: () => setActiveNavId("tenant-documents"),
          },
        ]
      : [
          {
            id: "quick-wal",
            label: "WAL Approvals",
            icon: CheckCircle2Icon,
            active: activeNavId === "landlord-overview",
            onClick: () => setActiveNavId("landlord-overview"),
          },
          {
            id: "quick-compliance",
            label: "Compliance Vault",
            icon: ShieldCheckIcon,
            active: activeNavId === "landlord-compliance",
            onClick: () => setActiveNavId("landlord-compliance"),
          },
        ]

  const flipUnits =
    countdownMode === "section13"
      ? [
          { label: "Days", value: activeCountdown.days },
          { label: "Hours", value: activeCountdown.hours },
          { label: "Min", value: activeCountdown.minutes },
          { label: "Sec", value: activeCountdown.seconds },
        ]
      : [
          { label: "Days", value: activeCountdown.days },
          { label: "Hours", value: activeCountdown.hours },
          { label: "Min", value: activeCountdown.minutes },
          { label: "Sec", value: activeCountdown.seconds },
        ]

  return (
    <AppShell
      activeNavId={activeNavId}
      activeWorkspaceId={persona}
      breadcrumbs={[activeWorkspace?.subtitle ?? "Portal", RESIDENT_VIEW_TITLES[activeNavId]]}
      contentKey={`${persona}-${activeNavId}`}
      darkMode={resolvedTheme === "dark"}
      headerActions={
        <SegmentedControl size="sm">
          <SegmentedControlItem
            data-checked={persona === "tenant" ? "" : undefined}
            onClick={() => switchPersona("tenant")}
          >
            <HomeIcon />
            Tenant
          </SegmentedControlItem>
          <SegmentedControlItem
            data-checked={persona === "landlord" ? "" : undefined}
            onClick={() => switchPersona("landlord")}
          >
            <Building2Icon />
            Landlord
          </SegmentedControlItem>
        </SegmentedControl>
      }
      navGroups={navGroups}
      onNavigate={handleNavigate}
      onToggleDarkMode={() => setPreference(resolvedTheme === "dark" ? "light" : "dark")}
      onWorkspaceChange={(id) => {
        if (isPortalPersona(id)) {
          switchPersona(id)
        }
      }}
      topActions={topActions}
      user={activeUser}
      workspaceMenuLabel="Switch Portal Persona"
      workspaces={RESIDENT_WORKSPACES}
    >
      <ShellPanel title={activeWorkspace?.subtitle ?? "Portal"}>
        <div className="flex flex-col gap-4 pb-4">
          <ShellPanelNav
            activeId={activeNavId}
            items={navItems}
            label="Resident portal navigation"
            onSelect={handleNavigate}
          />
        </div>
      </ShellPanel>

      <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-6 p-4 sm:p-6">
        {persona === "tenant" && activeNavId === "tenant-home" && (
          <RepairsScreen key="tenant" role="tenant" />
        )}
        {persona === "tenant" && activeNavId === "tenant-rent" && (
          <>
            <PageHeader
              actions={<Badge variant="outline">TDP Ref {TENANCY_SUMMARY.tdpReference}</Badge>}
              badge={<Badge variant="success">Deposit Protected (5-Week Cap)</Badge>}
              description="Track your monthly rent standing order, custodial deposit protection, and statutory Renters' Rights Act notice countdowns."
              title="Rent Ledger, Deposit & Statutory Notices"
            />

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Card>
                <CardHeader className="pb-2">
                  <CardDescription>Current Monthly Rent</CardDescription>
                  <CardTitle className="font-mono text-2xl">
                    {formatGbp(RESIDENT_CONFIG.monthlyRentGbp)}
                  </CardTitle>
                </CardHeader>
                <CardPanel className="pt-0 text-xs text-muted-foreground">
                  Next due {TENANCY_SUMMARY.nextRentDueDate}
                </CardPanel>
              </Card>
              <Card>
                <CardHeader className="pb-2">
                  <CardDescription>Custodial TDP Deposit</CardDescription>
                  <CardTitle className="font-mono text-2xl">
                    {formatGbp(RESIDENT_CONFIG.depositProtectedGbp)}
                  </CardTitle>
                </CardHeader>
                <CardPanel className="pt-0 text-xs text-muted-foreground">
                  Protected {TENANCY_SUMMARY.prescribedInfoServed} (
                  {RESIDENT_CONFIG.depositWeeksCap} wks)
                </CardPanel>
              </Card>
              <Card>
                <CardHeader className="pb-2">
                  <CardDescription>Rent Account Balance</CardDescription>
                  <CardTitle className="font-mono text-2xl text-success-foreground">
                    £0.00
                  </CardTitle>
                </CardHeader>
                <CardPanel className="pt-0 text-xs text-muted-foreground">
                  Up to date via Virtual IBAN
                </CardPanel>
              </Card>
              <Card>
                <CardHeader className="pb-2">
                  <CardDescription>Section 13 Proposed Rent</CardDescription>
                  <CardTitle className="font-mono text-2xl">
                    {formatGbp(TENANCY_SUMMARY.section13ProposedRentGbp)}
                  </CardTitle>
                </CardHeader>
                <CardPanel className="pt-0 text-xs text-muted-foreground">
                  Effective {TENANCY_SUMMARY.section13EffectiveDate} (Form 4A)
                </CardPanel>
              </Card>
            </div>

            <Card>
              <CardHeader>
                <CardTitle>
                  {countdownMode === "section13"
                    ? "Active Section 13 (Form 4A) Statutory Notice Countdown"
                    : "7-Day Check-In Inventory Sign-Off Countdown"}
                </CardTitle>
                <CardDescription>
                  {countdownMode === "section13"
                    ? `Renters' Rights Act 2-month notice served for ${formatGbp(TENANCY_SUMMARY.section13CurrentRentGbp)} to ${formatGbp(TENANCY_SUMMARY.section13ProposedRentGbp)} effective ${TENANCY_SUMMARY.section13EffectiveDate}. You may refer to the First-tier Tribunal before the effective date.`
                    : "Add condition comments and sign your baseline inventory before the 7-day statutory check-in window closes."}
                </CardDescription>
                <CardAction>
                  <SegmentedControl size="sm">
                    <SegmentedControlItem
                      data-checked={countdownMode === "section13" ? "" : undefined}
                      onClick={() => setCountdownMode("section13")}
                    >
                      <Clock3Icon />
                      Section 13 Form 4A
                    </SegmentedControlItem>
                    <SegmentedControlItem
                      data-checked={countdownMode === "checkin" ? "" : undefined}
                      onClick={() => setCountdownMode("checkin")}
                    >
                      7-Day Check-In
                    </SegmentedControlItem>
                  </SegmentedControl>
                </CardAction>
              </CardHeader>
              <CardPanel className="flex flex-col items-center justify-between gap-6 py-4 lg:flex-row">
                <FlipClock
                  className="text-[32px] sm:text-[40px]"
                  label={
                    countdownMode === "section13"
                      ? "Time remaining on Section 13 Form 4A notice"
                      : "Time remaining to sign check-in inventory"
                  }
                  units={flipUnits}
                />
                <div className="flex flex-col gap-2 sm:flex-row lg:flex-col">
                  <Button
                    onClick={() => setActiveNavId("tenant-documents")}
                    size="sm"
                    variant="outline"
                  >
                    Open Form 4A & Comparables
                  </Button>
                  <Button
                    onClick={() =>
                      toastManager.add({
                        title: "First-tier Tribunal guidance opened",
                        description:
                          "Under the Renters' Rights Act, FTT rent determinations cannot exceed the landlord's proposed market rent.",
                        type: "info",
                      })
                    }
                    size="sm"
                    variant="ghost"
                  >
                    Review Tenant Rights
                  </Button>
                </div>
              </CardPanel>
            </Card>

            <Money
              accounts={TENANT_MONEY_ACCOUNTS}
              bills={TENANT_MONEY_BILLS}
              budgets={TENANT_MONEY_BUDGETS}
              productName="Rent & Deposit Ledger"
              today={RESIDENT_CONFIG.referenceDateIso}
              transactions={TENANT_MONEY_TRANSACTIONS}
              userName={TENANT_USER.name}
            />
          </>
        )}

        {persona === "tenant" && activeNavId === "tenant-documents" && (
          <>
            <PageHeader
              badge={
                <Badge variant={signedStampKey ? "success" : "warning"}>
                  {signedStampKey ? "Inventory Signed Off" : "7-Day Sign-Off Open"}
                </Badge>
              }
              description="Review your independent check-in inventory, add condition comments, sign off your baseline record and download every statutory tenancy document."
              title="Check-In Sign-Off & Statutory Document Vault"
            />

            <StampSurface>
              <Card className="overflow-hidden">
                <CardHeader>
                  <CardTitle>7-Day Check-In Inventory Sign-Off</CardTitle>
                  <CardDescription>
                    Lock your opening condition report, smoke/CO alarm test proof and utility meter
                    readings for {TENANCY_SUMMARY.property}
                  </CardDescription>
                  <CardAction>
                    <InkStamp
                      caption="CHECK-IN BASELINE"
                      className="scale-75 origin-top-right"
                      label="SIGNED OFF"
                      rotate={-8}
                      stampKey={signedStampKey}
                      tone="emerald"
                    />
                  </CardAction>
                </CardHeader>
                <CardPanel className="grid gap-6 lg:grid-cols-2">
                  <div className="flex flex-col gap-3">
                    {CHECK_IN_INVENTORY_ITEMS.map((item) => (
                      <div
                        className="flex flex-col gap-1 rounded-xl border bg-background p-3.5"
                        key={item.id}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium text-sm">{item.area}</span>
                          <Badge size="sm" variant="secondary">
                            {item.condition}
                          </Badge>
                        </div>
                        <p className="text-muted-foreground text-xs">{item.notes}</p>
                      </div>
                    ))}
                    <div className="grid gap-1.5 pt-1">
                      <label className="font-medium text-sm" htmlFor="inventory-comment">
                        Optional Tenant Condition Comments
                      </label>
                      <Textarea
                        id="inventory-comment"
                        onChange={(event) => setInventoryComment(event.target.value)}
                        placeholder="Add any additional observations to append to the baseline inventory..."
                        rows={2}
                        value={inventoryComment}
                      />
                    </div>
                  </div>

                  <div className="flex flex-col justify-between gap-4">
                    <SignaturePad
                      label="Tenant Baseline Inventory Signature"
                      onClear={() => {
                        setSignedStampKey(null)
                        setSignedDateLabel(null)
                      }}
                      onSign={(_png, signedAt) => {
                        const stampId = `signed-${signedAt.getTime()}`
                        const formatted = new Intl.DateTimeFormat("en-GB", {
                          day: "numeric",
                          month: "short",
                          year: "numeric",
                          hour: "2-digit",
                          minute: "2-digit",
                        }).format(signedAt)
                        setSignedStampKey(stampId)
                        setSignedDateLabel(formatted)
                        toastManager.add({
                          title: "Check-in inventory signed off",
                          description: `Baseline report locked on ${formatted} and copied to your statutory vault.`,
                          type: "success",
                        })
                      }}
                      signer={TENANCY_SUMMARY.leadTenant}
                    />
                    <div className="rounded-xl border bg-muted/30 p-3 text-xs text-muted-foreground">
                      {signedDateLabel ? (
                        <span className="text-foreground">
                          Timestamped audit signature locked at{" "}
                          <span className="font-medium">{signedDateLabel}</span> by{" "}
                          {TENANCY_SUMMARY.leadTenant}.
                        </span>
                      ) : (
                        "Draw or type your signature above and click Adopt and sign to stamp your baseline inventory."
                      )}
                    </div>
                  </div>
                </CardPanel>
              </Card>
            </StampSurface>

            <Drive
              folders={TENANT_DRIVE_FOLDERS}
              onOpenFolder={(folder) => {
                toastManager.add({
                  title: `Opened ${folder.name}`,
                  description: `${folder.files} statutory files verified and ready to download.`,
                  type: "info",
                })
              }}
              templates={TENANT_DRIVE_TEMPLATES}
              title="Statutory Document Vault"
              totalGb={5}
              usedGb={0.07}
              workspace="Flat 4, 18 Pembridge Gardens W2"
            />
          </>
        )}

        {persona === "landlord" && activeNavId === "landlord-overview" && (
          <>
            <PageHeader
              actions={
                <Button
                  onClick={() => setActiveNavId("landlord-statements")}
                  size="sm"
                  variant="outline"
                >
                  View Monthly Statements
                </Button>
              }
              badge={<Badge variant="success">100% Occupied (4 / 4)</Badge>}
              description="Real-time portfolio rental income, landlord Works Authorisation Limit (WAL) approvals above £250, and compliance health across your London properties."
              title="Landlord Portfolio Overview"
            />

            <DashboardHeader
              currency="£"
              dailyGoal={RESIDENT_CONFIG.portfolioDailyGoalGbp}
              days={LANDLORD_DASHBOARD_DAYS}
              defaultRange={30}
              title="Portfolio Rental Income"
            />

            <div className="grid items-start gap-6 xl:grid-cols-[420px_minmax(0,1fr)]">
              <RepairsScreen role="landlord" key="landlord" />
              <Card>
                <CardHeader>
                  <CardTitle>Managed Portfolio Properties</CardTitle>
                  <CardDescription>
                    Monthly rent roll of {formatGbp(14050)} across Kensington, Mayfair & Canary
                    Wharf
                  </CardDescription>
                  <CardAction>
                    <Badge variant="outline">WAL £{RESIDENT_CONFIG.walThresholdGbp}</Badge>
                  </CardAction>
                </CardHeader>
                <CardPanel className="flex flex-col gap-3">
                  {LANDLORD_PROPERTIES.map((property) => {
                    const liveAction = property.openAction
                    return (
                      <div
                        className="flex flex-col justify-between gap-3 rounded-xl border bg-background p-4 sm:flex-row sm:items-center"
                        key={property.id}
                      >
                        <div className="flex min-w-0 flex-col gap-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-medium text-sm">{property.address}</span>
                            <Badge size="sm" variant="outline">
                              {property.postcode}
                            </Badge>
                            <Badge
                              size="sm"
                              variant={
                                property.complianceStatus === "All Valid" ? "success" : "warning"
                              }
                            >
                              {property.complianceStatus}
                            </Badge>
                          </div>
                          {liveAction && (
                            <span className="text-muted-foreground text-xs">{liveAction}</span>
                          )}
                        </div>
                        <div className="flex shrink-0 flex-col items-end gap-0.5 tabular-nums">
                          <span className="font-mono font-semibold text-sm">
                            {formatGbp(property.monthlyRentGbp)}
                          </span>
                          <span className="text-muted-foreground text-xs">
                            {property.tenancyStatus}
                          </span>
                        </div>
                      </div>
                    )
                  })}
                </CardPanel>
              </Card>
            </div>
          </>
        )}

        {persona === "landlord" && activeNavId === "landlord-statements" && (
          <>
            <PageHeader
              actions={
                <Badge variant="outline">
                  HMRC NRL {RESIDENT_CONFIG.nrlWithholdingPercent}% Active
                </Badge>
              }
              badge={<Badge variant="success">ARLA Client Money Protected</Badge>}
              description="Review monthly landlord statements, 10% + VAT management fees, 20% Non-Resident Landlord tax withholdings, minimum maintenance float and cleared BACS payouts."
              title="Landlord Statements & Payouts"
            />

            <Tabs defaultValue="overview">
              <TabsList>
                <TabsTab value="overview">Statements & BACS Payouts</TabsTab>
                <TabsTab value="nrl-summary">NRL & Fee Breakdown</TabsTab>
              </TabsList>

              <TabsPanel className="mt-4" value="overview">
                <BillingOverview
                  billingEmail={LANDLORD_USER.email}
                  card={LANDLORD_PAYOUT_CARD}
                  className="max-w-none"
                  currency="£"
                  invoices={LANDLORD_STATEMENTS}
                  next={LANDLORD_NEXT_STATEMENT}
                  onChangePlan={() =>
                    toastManager.add({
                      title: "Management terms inquiry logged",
                      description: "Your portfolio director will contact you regarding fee terms.",
                      type: "info",
                    })
                  }
                  onDownload={(statement) =>
                    toastManager.add({
                      title: `Downloaded ${statement.id}.pdf`,
                      description: `Finalized statement for ${statement.date} (${formatGbp(statement.amount)}).`,
                      type: "success",
                    })
                  }
                  onExport={() =>
                    toastManager.add({
                      title: "Annual tax pack exported",
                      description: "CSV & PDF landlord income-and-expenditure ledger ready.",
                      type: "success",
                    })
                  }
                  onUpdateCard={() =>
                    toastManager.add({
                      title: "Payout bank verification required",
                      description: "Changing BACS payout sort code requires 2FA verification.",
                      type: "warning",
                    })
                  }
                  plan={LANDLORD_BILLING_PLAN}
                  subtitle="Cleared BACS disbursements, management fees and HMRC NRL deductions"
                  title="Vance Holdings Portfolio Account"
                  usage={LANDLORD_PORTFOLIO_USAGE}
                />
              </TabsPanel>

              <TabsPanel className="mt-4" value="nrl-summary">
                <Card>
                  <CardHeader>
                    <CardTitle>November 2026 Projected Statement Calculation</CardTitle>
                    <CardDescription>
                      Double-entry client account reconciliation before BACS release on 03 Nov 2026
                    </CardDescription>
                  </CardHeader>
                  <CardPanel className="flex flex-col gap-3 text-sm">
                    {LANDLORD_NEXT_STATEMENT.lines.map((line) => (
                      <div
                        className="flex items-center justify-between border-b pb-2.5 last:border-b-0 last:pb-0"
                        key={line.label}
                      >
                        <span className="text-muted-foreground">{line.label}</span>
                        <span className="font-mono font-medium tabular-nums">
                          {line.amount < 0 ? "-" : ""}
                          {formatGbp(Math.abs(line.amount))}
                        </span>
                      </div>
                    ))}
                    <div className="flex items-center justify-between rounded-xl bg-muted/50 px-4 py-3 font-semibold">
                      <span>Estimated Net BACS Payout</span>
                      <span className="font-mono text-base tabular-nums">
                        {formatGbp(
                          LANDLORD_NEXT_STATEMENT.lines.reduce((sum, l) => sum + l.amount, 0),
                        )}
                      </span>
                    </div>
                  </CardPanel>
                </Card>
              </TabsPanel>
            </Tabs>
          </>
        )}

        {persona === "landlord" && activeNavId === "landlord-compliance" && (
          <>
            <PageHeader
              actions={
                <Button
                  onClick={() =>
                    toastManager.add({
                      title: "EICR renewal instructed for Landmark Pinnacle E14",
                      description:
                        "NICEIC electrical inspection ordered ahead of the 42-day expiry window.",
                      type: "success",
                    })
                  }
                  size="sm"
                >
                  <ShieldCheckIcon />
                  Instruct EICR Renewal (E14)
                </Button>
              }
              badge={<Badge variant="warning">15 / 16 Valid — 1 Due in 42d</Badge>}
              description="Property-by-property UK statutory certificates including Gas Safety (CP12), 5-Year EICR, EPC (MEES Band E+ compliant), Custodial TDP and HMO licensing."
              title="Landlord Compliance Vault"
            />

            <FolderView
              files={LANDLORD_COMPLIANCE_ROOT_FILES}
              folders={LANDLORD_COMPLIANCE_FOLDERS}
              me="AV"
              members={["AV", "HS"]}
              name="Statutory Compliance Vault"
              path={["Vance Holdings Portfolio", "Compliance Certificates"]}
              workspace="Landlord Portal"
            />
          </>
        )}
      </div>
    </AppShell>
  )
}
