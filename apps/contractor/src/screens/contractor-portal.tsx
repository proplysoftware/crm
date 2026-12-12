import { RenewalInstructions } from "@proply/ui/components/repair-renewal"
import { RepairsScreen } from "./repairs"
import {
  BellIcon,
  KeyRoundIcon,
  ReceiptPoundSterlingIcon,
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
import { NotificationMatrix } from "@proply/ui/components/notification-matrix"
import { toastManager } from "@proply/ui/components/toast"
import { ComplianceLinkEntry } from "@proply/ui/components/compliance-portal"
import { useTheme } from "@proply/ui/hooks/use-theme"

import {
  CONTRACTOR_NAV_GROUPS,
  CONTRACTOR_NOTIFICATION_DEFAULTS,
  CONTRACTOR_NOTIFICATION_GROUPS,
  CONTRACTOR_USER,
  CONTRACTOR_VIEW_TITLES,
  CONTRACTOR_WORKSPACES,
  type ContractorNavId,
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
  const [activeWorkspaceId, setActiveWorkspaceId] = useState("repairs")
  const [activeNavId, setActiveNavId] = useState<ContractorNavId>("work-orders")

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
      label: "Credentials",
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

  const toggleStandby = (memberId: string, name: string) => {
    setStandbyMap((prev) => {
      const next = new Map(prev)
      const current = next.get(memberId) ?? false
      next.set(memberId, !current)
      toastManager.add({
        title: `${name} ${current ? "removed from" : "added to"} 24/7 standby`,
        description: "Preview only. Changes stay in this session.",
        type: "info",
      })
      return next
    })
  }

  return (
    <AppShell
      activeNavId={activeNavId}
      activeWorkspaceId={activeWorkspaceId}
      breadcrumbs={[activeWorkspace?.name ?? "Contractor", CONTRACTOR_VIEW_TITLES[activeNavId]]}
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
        {activeNavId === "work-orders" && <ComplianceLinkEntry />}
        {activeNavId === "compliance-team" && (
          <>
            <RenewalInstructions />
            {import.meta.env.DEV && (
              <>
                <Card>
                  <CardHeader>
                    <CardTitle>Sample standby roster</CardTitle>
                    <CardDescription>Preview only. Changes stay in this session.</CardDescription>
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
                      title: "Preview updated",
                      description: "This preview does not change delivery.",
                      type: "success",
                    })
                  }}
                  quietHours="10 pm to 7 am (Emergency 24h bypass enabled)"
                  title="Sample notification preferences"
                />
              </>
            )}
          </>
        )}
      </div>
    </AppShell>
  )
}
