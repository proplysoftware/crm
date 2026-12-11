import {
  Building2Icon,
  CalendarCheck2Icon,
  CheckCircle2Icon,
  Clock3Icon,
  FileCheck2Icon,
  HomeIcon,
  KeyRoundIcon,
  ShieldCheckIcon,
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
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { downloadPayoutFile, pounds, statementFigures } from "@proply/client/payouts"
import { AppraisalDefinitionList } from "@proply/ui/components/appraisal-definition-list"
import { Input } from "@proply/ui/components/input"
import { Label } from "@proply/ui/components/label"
import { authClient, rpc } from "../lib/rpc"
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
import { DashboardHeader } from "@proply/ui/components/dashboard-header"
import { Drive } from "@proply/ui/components/drive"
import { FlipClock, useCountdown } from "@proply/ui/components/flip-clock"
import { FolderView } from "@proply/ui/components/folder-view"
import { GoNoGo, type GoNoGoDecision } from "@proply/ui/components/go-no-go"
import { InkStamp, StampSurface } from "@proply/ui/components/ink-stamp"
import { Money } from "@proply/ui/components/money"
import { OrderTracker, type CarrierEvent } from "@proply/ui/components/order-tracker"
import { PageHeader } from "@proply/ui/components/page-header"
import { SegmentedControl, SegmentedControlItem } from "@proply/ui/components/segmented-control"
import { SignaturePad } from "@proply/ui/components/signature-pad"
import { EmojiRating, StarRating } from "@proply/ui/components/star-and-emoji-rating"
import { Textarea } from "@proply/ui/components/textarea"
import { toastManager } from "@proply/ui/components/toast"
import { UploadTray } from "@proply/ui/components/upload-tray"
import { useTheme } from "@proply/ui/hooks/use-theme"

import {
  CHECK_IN_INVENTORY_ITEMS,
  FAULT_TREE_OPTIONS,
  formatGbp,
  INITIAL_REPAIR_EVENTS,
  LANDLORD_COMPLIANCE_FOLDERS,
  LANDLORD_COMPLIANCE_ROOT_FILES,
  LANDLORD_DASHBOARD_DAYS,
  LANDLORD_NAV_GROUPS,
  LANDLORD_PROPERTIES,
  LANDLORD_USER,
  LANDLORD_WAL_QUOTE_REQUEST,
  type PortalPersona,
  REPAIR_TRACKER_STEPS,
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
  TENANT_REPAIR_UPLOAD_SEEDS,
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
  const [deepLink] = useState(() => window.location.hash === "#landlord-statements")
  const [persona, setPersona] = useState<PortalPersona>(deepLink ? "landlord" : "tenant")
  const [activeNavId, setActiveNavId] = useState<ResidentNavId>(
    deepLink ? "landlord-statements" : "tenant-home",
  )
  const session = authClient.useSession()
  const queryClient = useQueryClient()
  const signedIn = session.data?.user
  const onStatements = persona === "landlord" && activeNavId === "landlord-statements"
  const statements = useQuery({
    queryKey: ["myStatements", signedIn?.id],
    enabled: onStatements && !!signedIn,
    retry: false,
    staleTime: 0,
    gcTime: 0,
    refetchOnWindowFocus: true,
    queryFn: async () => {
      const [records, topUps] = await Promise.all([
        rpc.ownerPayouts((c) => c.MyStatements({})),
        rpc.ownerPayouts((c) => c.MyTopUps({})),
      ])
      return { records, topUps }
    },
  })
  const download = useMutation({
    mutationFn: async ({
      statementId,
      kind,
    }: {
      statementId: string
      kind: "statement" | "nrl6" | "top_up"
    }) =>
      downloadPayoutFile(
        await rpc.ownerPayouts((client) => client.MyStatementPdf({ statementId, kind })),
      ),
    gcTime: 0,
  })
  const [loginError, setLoginError] = useState(false)
  const [signingIn, setSigningIn] = useState(false)

  const [repairStep, setRepairStep] = useState(3)
  const [slotConfirmed, setSlotConfirmed] = useState(true)
  const [repairEvents, setRepairEvents] = useState<CarrierEvent[]>(INITIAL_REPAIR_EVENTS)
  const [selectedFaultId, setSelectedFaultId] = useState<string>(
    FAULT_TREE_OPTIONS[0]?.id ?? "boiler-pressure",
  )
  const [triageStage, setTriageStage] = useState<1 | 2>(1)
  const [accessPref, setAccessPref] = useState<
    "tenant_present" | "permission_to_use_keys" | "call_to_arrange"
  >("tenant_present")
  const [repairNote, setRepairNote] = useState("")
  const [starScore, setStarScore] = useState(4.5)
  const [emojiScore, setEmojiScore] = useState<number | null>(4)
  const [signOffOutcome, setSignOffOutcome] = useState<
    "confirmed_resolved" | "still_unresolved" | "follow_up_needed"
  >("confirmed_resolved")
  const [signOffSubmitted, setSignOffSubmitted] = useState(false)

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

  const [walDecision, setWalDecision] = useState<GoNoGoDecision | null>(null)

  const navGroups = persona === "tenant" ? TENANT_NAV_GROUPS : LANDLORD_NAV_GROUPS
  const navItems = navGroups[0]?.items ?? []
  const activeUser = persona === "tenant" ? TENANT_USER : LANDLORD_USER
  const activeWorkspace =
    RESIDENT_WORKSPACES.find((w) => w.id === persona) ?? RESIDENT_WORKSPACES[0]

  const selectedFault = useMemo(
    () => FAULT_TREE_OPTIONS.find((item) => item.id === selectedFaultId) ?? FAULT_TREE_OPTIONS[0],
    [selectedFaultId],
  )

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
            count: repairStep < 4 ? 1 : 0,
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
            count: walDecision === null ? 1 : 0,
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

  const handleConfirmSlot = () => {
    setSlotConfirmed(true)
    setRepairEvents((prev) => [
      {
        id: `re-confirm-${prev.length + 1}`,
        day: "Just now",
        time: "Confirmed",
        title: "Tenant confirmed attendance slot (13:00 to 14:30) with Thames Gas & Heating",
        location: "Flat 4, 18 Pembridge Gardens W2",
      },
      ...prev,
    ])
    toastManager.add({
      title: "Attendance window confirmed",
      description: "Thames Gas & Heating Ltd and Kensington Managed Desk have been notified.",
      type: "success",
    })
  }

  const handleCompleteRepairDemo = () => {
    setRepairStep(4)
    setRepairEvents((prev) => [
      {
        id: `re-done-${prev.length + 1}`,
        day: "Just now",
        time: "Completed",
        title: "Boiler serviced, flue analysed and heating restored. Ready for tenant sign-off.",
        location: "Flat 4, 18 Pembridge Gardens W2",
      },
      ...prev,
    ])
    toastManager.add({
      title: "Engineer marked repair completed",
      description: "Record your resolution sign-off and satisfaction rating below.",
      type: "success",
    })
  }

  const handleDeflectSelfHelp = () => {
    toastManager.add({
      title: "Issue resolved via self-help triage",
      description: `${selectedFault?.category ?? "Fault"} deflected cleanly with zero callout charge.`,
      type: "success",
    })
    setTriageStage(1)
  }

  const handleSubmitNewRepair = () => {
    const label = selectedFault?.symptom ?? "Reported maintenance issue"
    setRepairEvents((prev) => [
      {
        id: `re-new-${prev.length + 1}`,
        day: "Just now",
        time: "Logged",
        title: `New repair logged: ${label}`,
        location: "Flat 4, 18 Pembridge Gardens W2",
      },
      ...prev,
    ])
    setRepairNote("")
    setTriageStage(1)
    toastManager.add({
      title: "Maintenance issue committed",
      description: "Assigned to Kensington Managed Desk with your access preferences and photos.",
      type: "success",
    })
  }

  const handleSubmitResolutionSignOff = () => {
    setSignOffSubmitted(true)
    toastManager.add({
      title:
        signOffOutcome === "confirmed_resolved"
          ? "Repair resolution signed off"
          : "Escalated to Property Manager",
      description:
        signOffOutcome === "confirmed_resolved"
          ? `Rated ${starScore.toFixed(1)} stars. Agency accounts cleared to settle contractor invoice.`
          : "Invoice sign-off paused pending agency follow-up inspection.",
      type: signOffOutcome === "confirmed_resolved" ? "success" : "warning",
    })
  }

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
          <div className="mx-3 rounded-xl border bg-card p-3 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium text-foreground">
                {persona === "tenant" ? "Active Tenancy" : "Managed Portfolio"}
              </span>
              <Badge size="sm" variant={persona === "tenant" ? "info" : "success"}>
                {persona === "tenant" ? "Periodic" : "4 Units"}
              </Badge>
            </div>
            <p className="mt-1.5 text-muted-foreground leading-relaxed">
              {persona === "tenant"
                ? `${TENANCY_SUMMARY.property}. Co-tenant: ${TENANCY_SUMMARY.coTenant}.`
                : "Fully Managed London portfolio under ARLA Client Money Protection."}
            </p>
          </div>
        </div>
      </ShellPanel>

      <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-6 p-4 sm:p-6">
        {persona === "tenant" && activeNavId === "tenant-home" && (
          <>
            <PageHeader
              actions={
                <>
                  <Button onClick={handleConfirmSlot} size="sm" variant="outline">
                    <CalendarCheck2Icon />
                    {slotConfirmed ? "Reconfirm Slot" : "Confirm Attendance"}
                  </Button>
                  {repairStep < 4 && (
                    <Button onClick={handleCompleteRepairDemo} size="sm">
                      <CheckCircle2Icon />
                      Mark Engineer Complete
                    </Button>
                  )}
                </>
              }
              badge={<Badge variant="info">{TENANCY_SUMMARY.tenancyType}</Badge>}
              description={`${TENANCY_SUMMARY.property} — Property Manager: ${TENANCY_SUMMARY.propertyManager} (${TENANCY_SUMMARY.serviceLevel})`}
              title="My Home & Repairs"
            />

            <div className="grid items-start gap-6 xl:grid-cols-[400px_minmax(0,1fr)]">
              <div className="flex flex-col gap-4">
                <OrderTracker
                  carrier="Thames Gas & Heating Ltd"
                  className="max-w-none"
                  current={repairStep}
                  delivered={{
                    title: "Repair completed by engineer",
                    detail: "Confirm resolution and rate service below",
                  }}
                  eta={{
                    title: "Engineer attending today",
                    detail: "Confirmed window 13:00 to 14:30 GMT",
                  }}
                  events={repairEvents}
                  orderId="REP-4812"
                  steps={REPAIR_TRACKER_STEPS}
                  trackingNumber="PO-4812"
                  visibleEvents={4}
                />

                <Card>
                  <CardHeader>
                    <CardTitle>Post-Repair Completion Sign-Off</CardTitle>
                    <CardDescription>
                      Confirm whether the repair is resolved before contractor invoice approval
                    </CardDescription>
                    {signOffSubmitted && (
                      <CardAction>
                        <Badge variant="success">Recorded</Badge>
                      </CardAction>
                    )}
                  </CardHeader>
                  <CardPanel className="flex flex-col gap-5">
                    <div className="flex flex-col gap-2">
                      <span className="font-medium text-sm">Resolution Status</span>
                      <SegmentedControl size="sm">
                        <SegmentedControlItem
                          data-checked={signOffOutcome === "confirmed_resolved" ? "" : undefined}
                          onClick={() => setSignOffOutcome("confirmed_resolved")}
                        >
                          Resolved
                        </SegmentedControlItem>
                        <SegmentedControlItem
                          data-checked={signOffOutcome === "follow_up_needed" ? "" : undefined}
                          onClick={() => setSignOffOutcome("follow_up_needed")}
                        >
                          Follow-Up
                        </SegmentedControlItem>
                        <SegmentedControlItem
                          data-checked={signOffOutcome === "still_unresolved" ? "" : undefined}
                          onClick={() => setSignOffOutcome("still_unresolved")}
                        >
                          Unresolved
                        </SegmentedControlItem>
                      </SegmentedControl>
                    </div>

                    <div className="flex flex-col gap-2">
                      <span className="font-medium text-sm">Engineer & Workmanship Rating</span>
                      <StarRating
                        aria-label="Rate the completed repair"
                        onValueChange={setStarScore}
                        value={starScore}
                      />
                    </div>

                    <div className="flex flex-col items-center rounded-xl border bg-muted/30 p-4">
                      <span className="mb-2 font-medium text-xs text-muted-foreground">
                        How smooth was access & communication?
                      </span>
                      <EmojiRating
                        aria-label="Repair experience mood"
                        onValueChange={setEmojiScore}
                        value={emojiScore}
                      />
                    </div>
                  </CardPanel>
                  <CardFooter className="justify-end border-t">
                    <Button onClick={handleSubmitResolutionSignOff} size="sm">
                      {signOffSubmitted ? "Update Sign-Off" : "Submit Completion Sign-Off"}
                    </Button>
                  </CardFooter>
                </Card>
              </div>

              <Card>
                <CardHeader>
                  <CardTitle>Report a Repair (2-Stage Fault-Tree Triage)</CardTitle>
                  <CardDescription>
                    Quick self-help checks resolve common boiler pressure and RCD faults instantly
                    before dispatching a contractor
                  </CardDescription>
                  <CardAction>
                    <Badge variant="secondary">Stage {triageStage} of 2</Badge>
                  </CardAction>
                </CardHeader>
                <CardPanel className="flex flex-col gap-5">
                  <div className="grid gap-2.5 sm:grid-cols-2">
                    {FAULT_TREE_OPTIONS.map((option) => {
                      const active = option.id === selectedFaultId
                      return (
                        <button
                          className={`flex cursor-pointer flex-col gap-1.5 rounded-xl border p-3.5 text-left transition-colors ${
                            active
                              ? "border-primary bg-accent/60"
                              : "border-border hover:bg-accent/30"
                          }`}
                          key={option.id}
                          onClick={() => {
                            setSelectedFaultId(option.id)
                            setTriageStage(1)
                          }}
                          type="button"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-medium text-sm">{option.category}</span>
                            <Badge size="sm" variant="outline">
                              {option.priorityLabel}
                            </Badge>
                          </div>
                          <span className="text-muted-foreground text-xs">{option.symptom}</span>
                        </button>
                      )
                    })}
                  </div>

                  {selectedFault && (
                    <div className="rounded-xl border bg-muted/30 p-4">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium text-sm">
                          Self-Help Check: {selectedFault.category}
                        </span>
                        <Badge size="sm" variant="info">
                          Deflection Check
                        </Badge>
                      </div>
                      <ol className="mt-2.5 flex flex-col gap-1.5 text-muted-foreground text-xs">
                        {selectedFault.selfHelpSteps.map((step, idx) => (
                          <li className="flex items-start gap-2" key={step}>
                            <span className="flex size-4 shrink-0 items-center justify-center rounded-full bg-background font-mono text-[10px] text-foreground ring-1 ring-border">
                              {idx + 1}
                            </span>
                            <span>{step}</span>
                          </li>
                        ))}
                      </ol>
                      <div className="mt-3.5 flex flex-wrap items-center gap-2">
                        <Button onClick={handleDeflectSelfHelp} size="xs" variant="outline">
                          That Fixed It (Close)
                        </Button>
                        <Button
                          onClick={() => setTriageStage(2)}
                          size="xs"
                          variant={triageStage === 2 ? "secondary" : "default"}
                        >
                          Still Broken — Continue to Photos & Access
                        </Button>
                      </div>
                    </div>
                  )}

                  {triageStage === 2 && (
                    <div className="grid gap-5 border-t pt-4 lg:grid-cols-2">
                      <div className="flex flex-col gap-4">
                        <div className="flex flex-col gap-2">
                          <span className="font-medium text-sm">Access Preference</span>
                          <SegmentedControl size="sm">
                            <SegmentedControlItem
                              data-checked={accessPref === "tenant_present" ? "" : undefined}
                              onClick={() => setAccessPref("tenant_present")}
                            >
                              I Will Be Home
                            </SegmentedControlItem>
                            <SegmentedControlItem
                              data-checked={
                                accessPref === "permission_to_use_keys" ? "" : undefined
                              }
                              onClick={() => setAccessPref("permission_to_use_keys")}
                            >
                              <KeyRoundIcon />
                              Use Office Keys
                            </SegmentedControlItem>
                            <SegmentedControlItem
                              data-checked={accessPref === "call_to_arrange" ? "" : undefined}
                              onClick={() => setAccessPref("call_to_arrange")}
                            >
                              Call Me
                            </SegmentedControlItem>
                          </SegmentedControl>
                        </div>

                        <div className="flex flex-col gap-2">
                          <label className="font-medium text-sm" htmlFor="repair-details">
                            Issue Details & Access Notes
                          </label>
                          <Textarea
                            id="repair-details"
                            onChange={(event) => setRepairNote(event.target.value)}
                            placeholder="Describe the fault, preferred times, entry buzzer code or pets..."
                            rows={4}
                            value={repairNote}
                          />
                        </div>
                      </div>

                      <div className="flex flex-col gap-2">
                        <span className="font-medium text-sm">Photo or Video Evidence</span>
                        <UploadTray
                          accept="image/*,video/*"
                          className="max-w-none"
                          hint="JPG, PNG or short MP4 clip up to 50 MB"
                          initialFiles={TENANT_REPAIR_UPLOAD_SEEDS}
                        />
                      </div>
                    </div>
                  )}
                </CardPanel>
                {triageStage === 2 && (
                  <CardFooter className="justify-between border-t">
                    <span className="text-muted-foreground text-xs">
                      Co-tenant {TENANCY_SUMMARY.coTenant} will automatically receive live status
                      updates.
                    </span>
                    <Button onClick={handleSubmitNewRepair} size="sm">
                      Submit Repair Request
                    </Button>
                  </CardFooter>
                )}
              </Card>
            </div>
          </>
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
              <div className="flex flex-col gap-3">
                <div className="flex items-center justify-between">
                  <h2 className="font-semibold text-base tracking-tight">
                    Pending WAL Quote Approval
                  </h2>
                  <Badge variant={walDecision === "approved" ? "success" : "warning"}>
                    {walDecision === "approved"
                      ? "Approved"
                      : walDecision === "denied"
                        ? "Declined"
                        : "Over £250 WAL"}
                  </Badge>
                </div>
                <GoNoGo
                  className="max-w-none"
                  onDecision={(decision) => {
                    setWalDecision(decision)
                    toastManager.add({
                      title:
                        decision === "approved"
                          ? "Quote PO-4812 approved (£640.00)"
                          : decision === "denied"
                            ? "Quote PO-4812 declined"
                            : "Approval window expired",
                      description:
                        decision === "approved"
                          ? "Thames Gas & Heating Ltd authorised to fit Vaillant PCB today."
                          : "Property manager notified to request alternative quotes.",
                      type: decision === "approved" ? "success" : "warning",
                    })
                  }}
                  onUndo={() => {
                    setWalDecision(null)
                    toastManager.add({
                      title: "WAL decision undone",
                      description: "PO-4812 returned to pending landlord approval queue.",
                      type: "info",
                    })
                  }}
                  request={LANDLORD_WAL_QUOTE_REQUEST}
                  timeout={RESIDENT_CONFIG.goNoGoTimeoutSeconds}
                />
              </div>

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
                    const isMountStreet = property.id === "prop-2"
                    const liveAction =
                      isMountStreet && walDecision === "approved"
                        ? "Boiler PCB quote approved (£640)"
                        : isMountStreet && walDecision === "denied"
                          ? "Boiler quote declined — awaiting second quote"
                          : property.openAction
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

        {onStatements && (
          <>
            <PageHeader
              title="Statements and payouts"
              description={signedIn?.email ?? "Sign in with the email your agency has on file."}
              actions={
                signedIn && (
                  <Button
                    variant="outline"
                    onClick={async () => {
                      const result = await authClient.signOut()
                      if (result.error) {
                        toastManager.add({ title: "Sign out failed", type: "error" })
                        return
                      }
                      queryClient.removeQueries({ queryKey: ["myStatements"] })
                    }}
                  >
                    Sign out
                  </Button>
                )
              }
            />
            {session.isPending ? (
              <p role="status">Checking access…</p>
            ) : !signedIn ? (
              <Card className="max-w-md">
                <CardHeader>
                  <CardTitle>Landlord sign in</CardTitle>
                </CardHeader>
                <CardPanel>
                  <form
                    className="grid gap-4"
                    onSubmit={async (e) => {
                      e.preventDefault()
                      const form = new FormData(e.currentTarget)
                      setSigningIn(true)
                      setLoginError(false)
                      try {
                        const result = await authClient.signIn.email({
                          email: String(form.get("email")).trim(),
                          password: String(form.get("password")),
                        })
                        setLoginError(!!result.error)
                      } catch {
                        setLoginError(true)
                      } finally {
                        setSigningIn(false)
                      }
                    }}
                  >
                    <Label className="grid">
                      Email
                      <Input name="email" type="email" autoComplete="email" required />
                    </Label>
                    <Label className="grid">
                      Password
                      <Input
                        name="password"
                        type="password"
                        autoComplete="current-password"
                        required
                      />
                    </Label>
                    {loginError && (
                      <p role="alert">Sign-in failed. Check your details or contact your agency.</p>
                    )}
                    <Button type="submit" disabled={signingIn}>
                      Sign in
                    </Button>
                  </form>
                </CardPanel>
              </Card>
            ) : statements.isPending ? (
              <p role="status">Loading statements…</p>
            ) : statements.isError ? (
              <Card>
                <CardHeader>
                  <CardTitle>Unable to load statements</CardTitle>
                  <CardAction>
                    <Button variant="outline" onClick={() => statements.refetch()}>
                      Retry
                    </Button>
                  </CardAction>
                </CardHeader>
              </Card>
            ) : !statements.data.records.length && !statements.data.topUps.length ? (
              <Card>
                <CardHeader>
                  <CardTitle>No statements available</CardTitle>
                  <CardDescription>
                    Your agency can check your portal access. Completed statements will appear here.
                  </CardDescription>
                </CardHeader>
              </Card>
            ) : (
              <div className="grid gap-4">
                {download.isError && (
                  <p role="alert">
                    Unable to verify the document. Refresh your statements and try again.
                  </p>
                )}
                {statements.data.topUps.map((request) => (
                  <Card key={request.statementId}>
                    <CardHeader>
                      <CardTitle>Funds requested for {request.address}</CardTitle>
                      <CardDescription>
                        Confirm payment details with your branch by phone. Quote {request.reference}
                        .
                      </CardDescription>
                      <CardAction>{pounds(request.amount)}</CardAction>
                    </CardHeader>
                    <CardFooter>
                      <Button
                        variant="outline"
                        disabled={download.isPending}
                        onClick={() =>
                          download.mutate({ statementId: request.statementId, kind: "top_up" })
                        }
                      >
                        Download original request
                      </Button>
                    </CardFooter>
                  </Card>
                ))}
                {statements.data.records.map((s) => (
                  <Card key={s.id}>
                    <CardHeader>
                      <CardTitle>{s.snapshot.address}</CardTitle>
                      <CardDescription>
                        {s.number} through {s.cutoff}
                      </CardDescription>
                      <CardAction>
                        <Badge
                          variant={
                            s.status === "returned"
                              ? "error"
                              : s.status === "paid"
                                ? "success"
                                : "secondary"
                          }
                        >
                          {s.status === "paid"
                            ? "Payment sent"
                            : s.status === "returned"
                              ? "Payment returned"
                              : "No transfer"}
                        </Badge>
                      </CardAction>
                    </CardHeader>
                    <CardPanel className="grid gap-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span>{s.snapshot.owner}</span>
                        <span className="font-semibold text-xl tabular-nums">
                          {pounds(s.snapshot.breakdown.payout)}
                        </span>
                      </div>
                      {s.status === "returned" && (
                        <p role="alert">
                          Contact your agency by phone to verify your payout details.
                        </p>
                      )}
                      <details>
                        <summary className="cursor-pointer text-sm font-medium">
                          Statement breakdown
                        </summary>
                        <AppraisalDefinitionList
                          className="mt-3"
                          items={statementFigures(s.snapshot.breakdown)}
                        />
                      </details>
                    </CardPanel>
                    <CardFooter>
                      <Button
                        disabled={download.isPending}
                        variant="outline"
                        onClick={() => download.mutate({ statementId: s.id, kind: "statement" })}
                      >
                        Download statement PDF
                      </Button>
                      {s.taxCertificate && (
                        <Button
                          className="ml-2"
                          variant="outline"
                          disabled={download.isPending}
                          onClick={() => download.mutate({ statementId: s.id, kind: "nrl6" })}
                        >
                          Annual tax certificate
                        </Button>
                      )}
                    </CardFooter>
                  </Card>
                ))}
              </div>
            )}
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
