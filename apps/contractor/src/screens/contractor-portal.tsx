import { RepairsScreen } from "./repairs"
import {
  BellIcon,
  CheckCircle2Icon,
  KeyRoundIcon,
  ReceiptPoundSterlingIcon,
  StampIcon,
  UsersIcon,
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
import { Button } from "@proply/ui/components/button"
import {
  Card,
  CardAction,
  CardDescription,
  CardHeader,
  CardPanel,
  CardTitle,
} from "@proply/ui/components/card"
import { InkStamp, StampSurface } from "@proply/ui/components/ink-stamp"
import { NotificationMatrix } from "@proply/ui/components/notification-matrix"
import { PageHeader } from "@proply/ui/components/page-header"
import { RadialGauge } from "@proply/ui/components/radial-gauge"
import { toastManager } from "@proply/ui/components/toast"
import { useTheme } from "@proply/ui/hooks/use-theme"

import {
  COMPLIANCE_GAUGE_BANDS,
  CONTRACTOR_CONFIG,
  CONTRACTOR_NAV_GROUPS,
  CONTRACTOR_NOTIFICATION_DEFAULTS,
  CONTRACTOR_NOTIFICATION_GROUPS,
  CONTRACTOR_PROFILE,
  CONTRACTOR_USER,
  CONTRACTOR_VIEW_TITLES,
  CONTRACTOR_WORKSPACES,
  formatGbp,
  type ContractorNavId,
  type SupplierCertification,
  SUPPLIER_CERTIFICATIONS,
  SUPPLIER_TEAM,
} from "../data/contractor-portal"

function isContractorNavId(value: string): value is ContractorNavId {
  return (
    value === "work-orders" ||
    value === "schedule-keys" ||
    value === "quotes-invoices" ||
    value === "compliance-team"
  )
}

export function ContractorPortalScreen() {
  const { resolvedTheme, setPreference } = useTheme()
  const [activeWorkspaceId, setActiveWorkspaceId] = useState("thames-gas")
  const [activeNavId, setActiveNavId] = useState<ContractorNavId>("work-orders")

  const [certifications, setCertifications] =
    useState<SupplierCertification[]>(SUPPLIER_CERTIFICATIONS)
  const [complianceScore, setComplianceScore] = useState<number>(
    CONTRACTOR_CONFIG.complianceCurrentScore,
  )
  const [stampCount, setStampCount] = useState(1)
  const [standbyMap, setStandbyMap] = useState<Map<string, boolean>>(
    () => new Map(SUPPLIER_TEAM.map((member) => [member.id, member.oohStandby])),
  )

  const activeWorkspace =
    CONTRACTOR_WORKSPACES.find((w) => w.id === activeWorkspaceId) ?? CONTRACTOR_WORKSPACES[0]

  const primaryGroup = CONTRACTOR_NAV_GROUPS[0]
  const navItems = primaryGroup?.items ?? []

  const topActions: ShellTopAction[] = [
    {
      id: "top-quotes",
      label: "Quotes & Invoices",
      icon: ReceiptPoundSterlingIcon,
      active: activeNavId === "quotes-invoices",
      onClick: () => setActiveNavId("quotes-invoices"),
    },
    {
      id: "top-keys",
      label: "Keys & Schedule",
      icon: KeyRoundIcon,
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
        </div>
      </ShellPanel>

      <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-6 p-4 sm:p-6">
        {activeNavId !== "compliance-team" && <RepairsScreen role="contractor" />}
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
