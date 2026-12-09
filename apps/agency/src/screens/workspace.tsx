import { Outlet, useNavigate, useRouterState } from "@tanstack/react-router"
import { BellIcon, Building2Icon, PlusIcon } from "lucide-react"
import { createContext, useContext, useEffect, useMemo, useState } from "react"

import { AppShell } from "@proply/ui/components/app-shell"
import { Button } from "@proply/ui/components/button"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@proply/ui/components/empty"
import { toastManager } from "@proply/ui/components/toast"

import {
  AGENCY_BRANCHES,
  AGENCY_PRIMARY_NAV,
  AGENCY_USER,
  buildAgencyNavGroups,
} from "../config/navigation"
import { INITIAL_PROPERTIES, type PropertyRecord } from "../data/properties"
import { CommandSearch } from "./command-search"
import { PropertiesListScreen, type PropertiesViewMode } from "./properties-list"
import {
  SETTINGS_LABELS,
  SETTINGS_NAV_GROUPS,
  SETTINGS_ROUTES,
  SettingsArea,
  type SettingsSection,
  settingsSectionFromNavId,
  settingsSectionFromPath,
} from "./settings-area"

interface AgencyStateContextValue {
  branchId: string
  darkMode: boolean
  toggleDarkMode: () => void
  properties: PropertyRecord[]
  selectedPropertyId: string | null
  setSelectedPropertyId: (id: string | null) => void
  updateProperties: (ids: string[], patch: Partial<PropertyRecord>, summary: string) => void
  createProperty: (record: PropertyRecord) => void
}

const AgencyStateContext = createContext<AgencyStateContextValue | null>(null)

function useAgencyState(): AgencyStateContextValue {
  const value = useContext(AgencyStateContext)
  if (!value) {
    throw new Error("AgencyStateContext is missing")
  }
  return value
}

const NAV_ROUTE_MAP: Record<string, string> = {
  "sales-properties": "/sales/properties",
  "lettings-properties": "/lettings/properties",
  boards: "/properties/boards",
  archived: "/properties/archived",
  settings: "/settings/profile",
  today: "/sales/properties",
}

function activeNavIdFromPath(pathname: string): string {
  if (pathname.startsWith("/settings")) {
    return `settings-${settingsSectionFromPath(pathname)}`
  }
  if (pathname.startsWith("/lettings/properties")) return "lettings-properties"
  if (pathname.startsWith("/properties/boards")) return "boards"
  if (pathname.startsWith("/properties/archived")) return "archived"
  if (pathname.startsWith("/sales/properties") || pathname === "/") return "sales-properties"
  return pathname.replace(/^\//, "") || "sales-properties"
}

function breadcrumbsFromPath(pathname: string): string[] {
  if (pathname.startsWith("/settings")) {
    return ["Settings", SETTINGS_LABELS[settingsSectionFromPath(pathname)]]
  }
  if (pathname.startsWith("/lettings/properties")) return ["Lettings", "Properties"]
  if (pathname.startsWith("/properties/boards")) return ["Operations", "Board Status"]
  if (pathname.startsWith("/properties/archived")) return ["Operations", "Archived Properties"]
  if (pathname.startsWith("/sales/properties") || pathname === "/") return ["Sales", "Properties"]
  const label = pathname
    .replace(/^\//, "")
    .split("-")
    .map((part) => (part[0] ? `${part[0].toUpperCase()}${part.slice(1)}` : ""))
    .join(" ")
  return ["Agency Desk", label || "Properties"]
}

export function WorkspaceLayout() {
  const navigate = useNavigate()
  const pathname = useRouterState({ select: (state) => state.location.pathname })
  const [branchId, setBranchId] = useState("all")
  const [darkMode, setDarkMode] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const [properties, setProperties] = useState<PropertyRecord[]>(INITIAL_PROPERTIES)
  const [selectedPropertyId, setSelectedPropertyId] = useState<string | null>(null)

  useEffect(() => {
    document.documentElement.classList.toggle("dark", darkMode)
  }, [darkMode])

  const updateProperties = (ids: string[], patch: Partial<PropertyRecord>, summary: string) => {
    setProperties((current) =>
      current.map((property) => {
        if (!ids.includes(property.id)) return property
        const nextEntry = {
          id: `h-${Date.now()}-${property.id}`,
          field: "status" as const,
          user: AGENCY_USER.name,
          summary,
          detail: property.reference,
          when: "Just now",
        }
        return {
          ...property,
          ...patch,
          history: [nextEntry, ...property.history],
        }
      }),
    )
  }

  const createProperty = (record: PropertyRecord) => {
    setProperties((current) => [record, ...current])
  }

  const navGroups = useMemo(() => {
    const visible = properties.filter((p) => branchId === "all" || p.branchId === branchId)
    return buildAgencyNavGroups({
      sales: visible.filter((p) => p.kind === "sale" && p.archivedAt === null).length,
      lettings: visible.filter((p) => p.kind === "letting" && p.archivedAt === null).length,
      boards: visible.filter((p) => p.archivedAt === null && p.boardStatus === "required").length,
      archived: visible.filter((p) => p.archivedAt !== null).length,
    })
  }, [branchId, properties])

  const handleNavigate = (navId: string) => {
    const settingsSection = settingsSectionFromNavId(navId)
    if (settingsSection) {
      void navigate({ to: SETTINGS_ROUTES[settingsSection] })
      return
    }
    const target = NAV_ROUTE_MAP[navId] ?? `/${navId}`
    void navigate({ to: target })
  }

  const toggleDarkMode = () => setDarkMode((current) => !current)
  const isSettingsRoute = pathname.startsWith("/settings")

  const stateValue: AgencyStateContextValue = {
    branchId,
    darkMode,
    toggleDarkMode,
    properties,
    selectedPropertyId,
    setSelectedPropertyId,
    updateProperties,
    createProperty,
  }

  return (
    <AgencyStateContext.Provider value={stateValue}>
      <AppShell
        activeNavId={activeNavIdFromPath(pathname)}
        activeWorkspaceId={branchId}
        backAction={
          isSettingsRoute
            ? {
                label: "Back to Proply",
                onClick: () => void navigate({ to: "/sales/properties" }),
              }
            : undefined
        }
        breadcrumbs={breadcrumbsFromPath(pathname)}
        contentKey={pathname}
        darkMode={darkMode}
        headerActions={
          isSettingsRoute ? undefined : (
            <>
              <Button
                onClick={() => {
                  toastManager.add({
                    title: "Notifications",
                    description: "2 viewing requests and 3 board installs pending today.",
                    type: "info",
                  })
                }}
                size="icon-sm"
                variant="ghost"
              >
                <BellIcon />
              </Button>
              <Button
                className="hidden sm:inline-flex"
                onClick={() => setSearchOpen(true)}
                size="sm"
                variant="outline"
              >
                <PlusIcon />
                Quick jump
              </Button>
            </>
          )
        }
        navGroups={isSettingsRoute ? SETTINGS_NAV_GROUPS : navGroups}
        onNavigate={handleNavigate}
        onSearchOpen={isSettingsRoute ? undefined : () => setSearchOpen(true)}
        onSettingsOpen={() => void navigate({ to: "/settings/profile" })}
        onToggleDarkMode={toggleDarkMode}
        onWorkspaceChange={setBranchId}
        primaryNav={isSettingsRoute ? [] : AGENCY_PRIMARY_NAV}
        sidebarKey={isSettingsRoute ? "settings" : "workspace"}
        user={AGENCY_USER}
        workspaceMenuLabel="Branches"
        workspaces={AGENCY_BRANCHES}
      >
        <Outlet />
      </AppShell>

      <CommandSearch
        onOpenChange={setSearchOpen}
        onSelectProperty={(property) => {
          const targetRoute = property.archivedAt
            ? "/properties/archived"
            : property.kind === "letting"
              ? "/lettings/properties"
              : "/sales/properties"
          void navigate({ to: targetRoute })
          setSelectedPropertyId(property.id)
        }}
        open={searchOpen}
        properties={properties}
      />
    </AgencyStateContext.Provider>
  )
}

export function PropertiesRouteView({ mode }: { mode: PropertiesViewMode }) {
  const navigate = useNavigate()
  const {
    branchId,
    properties,
    selectedPropertyId,
    setSelectedPropertyId,
    updateProperties,
    createProperty,
  } = useAgencyState()

  const handleModeChange = (nextMode: PropertiesViewMode) => {
    const routeByMode: Record<PropertiesViewMode, string> = {
      sale: "/sales/properties",
      letting: "/lettings/properties",
      boards: "/properties/boards",
      archived: "/properties/archived",
    }
    void navigate({ to: routeByMode[nextMode] })
  }

  return (
    <PropertiesListScreen
      branchId={branchId}
      mode={mode}
      onCreateProperty={createProperty}
      onModeChange={handleModeChange}
      onSelectProperty={setSelectedPropertyId}
      onUpdateProperties={updateProperties}
      properties={properties}
      selectedPropertyId={selectedPropertyId}
    />
  )
}

export function PlaceholderSectionView() {
  const navigate = useNavigate()
  return (
    <div className="p-6">
      <Empty className="rounded-2xl border bg-card py-20">
        <EmptyMedia variant="icon">
          <Building2Icon />
        </EmptyMedia>
        <EmptyHeader>
          <EmptyTitle>Screen coming next</EmptyTitle>
          <EmptyDescription>
            This workspace route shares the same AppShell, DataTable, FilterBar, and RecordDrawer
            components from @proply/ui.
          </EmptyDescription>
        </EmptyHeader>
        <Button onClick={() => void navigate({ to: "/sales/properties" })} size="sm">
          Back to Properties
        </Button>
      </Empty>
    </div>
  )
}

export function SettingsRouteView({ section }: { section: SettingsSection }) {
  return <SettingsArea section={section} />
}
