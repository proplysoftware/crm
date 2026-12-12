import { RepairsScreen } from "./repairs"
import {
  Building2Icon,
  CheckCircle2Icon,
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
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { downloadPayoutFile, pounds, statementFigures } from "@proply/client/payouts"
import { AppraisalDefinitionList } from "@proply/ui/components/appraisal-definition-list"
import { Input } from "@proply/ui/components/input"
import { Label } from "@proply/ui/components/label"
import { apiOrigin, authClient, rpc } from "../lib/rpc"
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
import { ComplianceLinkEntry } from "@proply/ui/components/compliance-portal"
import { InkStamp, StampSurface } from "@proply/ui/components/ink-stamp"
import { Field, FieldLabel } from "@proply/ui/components/field"
import { rentAmount, residentRentClient } from "@proply/client/arrears"
import { ErrorAlert } from "@proply/ui/components/instruction-error-alert"
import { PageHeader } from "@proply/ui/components/page-header"
import { SegmentedControl, SegmentedControlItem } from "@proply/ui/components/segmented-control"
import { SignaturePad } from "@proply/ui/components/signature-pad"
import { Textarea } from "@proply/ui/components/textarea"
import { toastManager } from "@proply/ui/components/toast"
import { useTheme } from "@proply/ui/hooks/use-theme"

import {
  CHECK_IN_INVENTORY_ITEMS,
  formatGbp,
  LANDLORD_DASHBOARD_DAYS,
  LANDLORD_NAV_GROUPS,
  LANDLORD_PROPERTIES,
  LANDLORD_USER,
  type PortalPersona,
  RESIDENT_CONFIG,
  type ResidentNavId,
  RESIDENT_VIEW_TITLES,
  RESIDENT_WORKSPACES,
  TENANCY_SUMMARY,
  TENANT_DRIVE_FOLDERS,
  TENANT_DRIVE_TEMPLATES,
  TENANT_NAV_GROUPS,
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
  const [deepLink] = useState(() => window.location.hash === "#landlord-statements")
  const [persona, setPersona] = useState<PortalPersona>(deepLink ? "landlord" : "tenant")
  const [activeNavId, setActiveNavId] = useState<ResidentNavId>(
    deepLink ? "landlord-statements" : "tenant-home",
  )
  const queryClient = useQueryClient()
  const session = authClient.useSession()
  const authentication = useMutation({
    mutationFn: async (data: FormData | null) => {
      const result = data
        ? await authClient.signIn.email({
            email: String(data.get("email")).trim(),
            password: String(data.get("password")),
          })
        : await authClient.signOut()
      if (result.error) throw new Error("Unable to sign in or out.")
      queryClient.removeQueries({ queryKey: ["ledger", "resident-rent"] })
      queryClient.removeQueries({ queryKey: ["myStatements"] })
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

  const [checkInTarget] = useState(
    () => Date.now() + RESIDENT_CONFIG.checkInHoursRemaining * 3_600_000 + 22 * 60_000,
  )
  const activeCountdown = useCountdown(checkInTarget)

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
        </div>
      </ShellPanel>

      <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-6 p-4 sm:p-6">
        {persona === "tenant" && activeNavId === "tenant-home" && (
          <>
            <Button render={<a href="/decants" />} className="w-fit" size="sm" variant="outline">
              Accommodation
            </Button>
            <RepairsScreen key="tenant" role="tenant" />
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

            <ComplianceLinkEntry />
            <Drive
              folders={TENANT_DRIVE_FOLDERS}
              onOpenFolder={(folder) => {
                toastManager.add({
                  title: `Opened ${folder.name}`,
                  description: `${folder.files} files in this folder.`,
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
              description="Real-time portfolio rental income, landlord Works Authorisation Limit (WAL) approvals above £250, and open requests across your London properties."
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
                    disabled={authentication.isPending}
                    onClick={() => authentication.mutate(null)}
                  >
                    Sign out
                  </Button>
                )
              }
            />
            {signedIn && authentication.isError && (
              <ErrorAlert title="Could not sign out" message="Try again." />
            )}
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
                    onSubmit={(e) => {
                      e.preventDefault()
                      authentication.mutate(new FormData(e.currentTarget))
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
                    {authentication.isError && (
                      <p role="alert">Sign-in failed. Check your details or contact your agency.</p>
                    )}
                    <Button type="submit" disabled={authentication.isPending}>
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
              title="Property compliance"
              description="Review costs and send inspection reports for verification."
            />
            <ComplianceLinkEntry />
          </>
        )}
      </div>
    </AppShell>
  )
}
