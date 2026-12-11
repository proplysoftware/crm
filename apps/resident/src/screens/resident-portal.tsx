import {
  Building2Icon,
  CalendarCheck2Icon,
  CheckCircle2Icon,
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
import { BillingOverview } from "@proply/ui/components/billing-overview"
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
import { Field, FieldLabel } from "@proply/ui/components/field"
import { Input } from "@proply/ui/components/input"
import { useQuery, useQueryClient, useMutation } from "@tanstack/react-query"
import { rentAmount, residentRentClient } from "@proply/client/arrears"
import { ErrorAlert } from "@proply/ui/components/instruction-error-alert"
import { residentAuth, apiOrigin } from "../lib/rpc"
import { OrderTracker, type CarrierEvent } from "@proply/ui/components/order-tracker"
import { PageHeader } from "@proply/ui/components/page-header"
import { SegmentedControl, SegmentedControlItem } from "@proply/ui/components/segmented-control"
import { SignaturePad } from "@proply/ui/components/signature-pad"
import { EmojiRating, StarRating } from "@proply/ui/components/star-and-emoji-rating"
import { Tabs, TabsList, TabsPanel, TabsTab } from "@proply/ui/components/tabs"
import { Textarea } from "@proply/ui/components/textarea"
import { toastManager } from "@proply/ui/components/toast"
import { UploadTray } from "@proply/ui/components/upload-tray"
import { useTheme } from "@proply/ui/hooks/use-theme"

import {
  CHECK_IN_INVENTORY_ITEMS,
  FAULT_TREE_OPTIONS,
  formatGbp,
  INITIAL_REPAIR_EVENTS,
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
  TENANT_NAV_GROUPS,
  TENANT_REPAIR_UPLOAD_SEEDS,
  TENANT_USER,
} from "../data/resident-portal"

const loadRent = residentRentClient(apiOrigin)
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

  const queryClient = useQueryClient()
  const session = residentAuth.useSession()
  const authentication = useMutation({
    mutationFn: async (data: FormData | null) => {
      const result = data
        ? await residentAuth.signIn.email({
            email: String(data.get("email")),
            password: String(data.get("password")),
          })
        : await residentAuth.signOut()
      if (result.error) throw new Error("Unable to sign in or out.")
      queryClient.removeQueries({ queryKey: ["ledger", "resident-rent"] })
      await session.refetch()
    },
    retry: false,
  })
  const showRent = activeNavId === "tenant-rent" || activeNavId === "landlord-overview"
  const identity = session.data?.user.id
  const accounts = useQuery({
    queryKey: ["ledger", "resident-rent", identity],
    enabled: showRent && !!identity,
    queryFn: loadRent,
    gcTime: 0,
    staleTime: 0,
    refetchOnWindowFocus: true,
    retry: false,
  })
  const linked = accounts.data?.filter((x) => x.role === persona) ?? []
  const rentPanel = (
    <>
      {identity && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span>{session.data?.user.email}</span>
          <Button
            size="sm"
            variant="outline"
            disabled={authentication.isPending}
            onClick={() => authentication.mutate(null)}
          >
            Sign out
          </Button>
        </div>
      )}
      {authentication.isError && (
        <ErrorAlert
          title="Could not change your sign-in"
          message="Check your details and try again."
        />
      )}
      {session.isPending || (identity && accounts.isPending) ? (
        <p role="status">Loading rent accounts…</p>
      ) : session.error || accounts.error ? (
        <ErrorAlert
          title="Rent accounts are unavailable"
          message="Check your sign-in and try again."
          onRetry={() => {
            void session.refetch()
            void accounts.refetch()
          }}
        />
      ) : !identity ? (
        <Card>
          <CardHeader>
            <CardTitle>Sign in to view your rent account</CardTitle>
          </CardHeader>
          <CardPanel>
            <form
              className="grid max-w-sm gap-3"
              onSubmit={(e) => {
                e.preventDefault()
                authentication.mutate(new FormData(e.currentTarget))
              }}
            >
              <Field>
                <FieldLabel>Email</FieldLabel>
                <Input type="email" name="email" required autoComplete="email" />
              </Field>
              <Field>
                <FieldLabel>Password</FieldLabel>
                <Input type="password" name="password" required autoComplete="current-password" />
              </Field>
              <Button type="submit" disabled={authentication.isPending}>
                Sign in
              </Button>
            </form>
          </CardPanel>
        </Card>
      ) : !linked.length ? (
        <p>
          No rent account is linked to this profile. Give your branch your user ID{" "}
          <strong>{identity}</strong> to request access.
        </p>
      ) : (
        linked.map((account, index) => (
          <Card key={account.reference + index}>
            <CardHeader>
              <CardDescription>{account.reference}</CardDescription>
              <CardTitle>{rentAmount(account.principalPence)} overdue rent</CardTitle>
              {account.landlordAlert && <Badge variant="warning">Arrears escalated</Badge>}
            </CardHeader>
            <CardPanel className="grid gap-3 text-sm">
              <p>Outstanding interest {rentAmount(account.interestPence)}</p>
              <div className="grid grid-cols-3 gap-2 font-medium">
                <span>Due date</span>
                <span>Rent</span>
                <span>Unpaid</span>
              </div>
              {account.demands.map((d, i) => (
                <div
                  key={d.dueDate + i}
                  className="grid grid-cols-3 gap-2 border-t pt-2 tabular-nums"
                >
                  <span>{d.dueDate}</span>
                  <span>{rentAmount(d.totalPence)}</span>
                  <span>{rentAmount(d.balancePence)}</span>
                </div>
              ))}
              {account.instalments && (
                <>
                  <h3 className="font-medium">Agreed repayment plan</h3>
                  {account.instalments.map((item, i) => (
                    <div className="flex flex-wrap justify-between gap-2" key={item.dueDate}>
                      <span>{item.dueDate}</span>
                      <span>
                        {rentAmount(item.ongoingRentPence)} rent + {rentAmount(item.arrearsPence)}{" "}
                        repayment
                      </span>
                      <Badge variant={i < account.paidCount ? "success" : "outline"}>
                        {i < account.paidCount ? "Paid" : "Scheduled"}
                      </Badge>
                    </div>
                  ))}
                </>
              )}
            </CardPanel>
          </Card>
        ))
      )}
    </>
  )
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

  const [checkInTarget] = useState(
    () => Date.now() + RESIDENT_CONFIG.checkInHoursRemaining * 3_600_000 + 22 * 60_000,
  )
  const activeCountdown = useCountdown(checkInTarget)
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

  const flipUnits = [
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
              title="Rent and repayment plans"
              description="Check your rent charges, outstanding balances and agreed instalments."
            />
            {rentPanel}
            {!identity && (
              <Card>
                <CardHeader>
                  <CardTitle>Check-in inventory preview</CardTitle>
                  <CardDescription>Example time remaining to sign the inventory</CardDescription>
                </CardHeader>
                <CardPanel>
                  <FlipClock
                    className="text-[32px] sm:text-[40px]"
                    label="Check-in inventory preview"
                    units={flipUnits}
                  />
                </CardPanel>
              </Card>
            )}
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
            {rentPanel}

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
