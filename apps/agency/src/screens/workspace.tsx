import { Outlet, useNavigate, useRouterState } from "@tanstack/react-router"
import {
  BellIcon,
  Building2Icon,
  CalendarDaysIcon,
  ListTodoIcon,
  MailIcon,
  MessagesSquareIcon,
} from "lucide-react"
import { createContext, useContext, useMemo, useState } from "react"

import {
  AppShell,
  type ShellNavGroup,
  ShellPanel,
  ShellPanelNav,
} from "@proply/ui/components/app-shell"
import { Button } from "@proply/ui/components/button"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@proply/ui/components/empty"
import { toastManager } from "@proply/ui/components/toast"
import { useTheme } from "@proply/ui/hooks/use-theme"

import {
  AGENCY_BRANCHES,
  AGENCY_PRIMARY_NAV,
  AGENCY_USER,
  buildAgencyNavGroups,
} from "../config/navigation"
import { AGENCY_MENU_LINKS } from "../config/links"
import { INITIAL_PROPERTIES, type PropertyRecord } from "../data/properties"
import { CommandSearch } from "./command-search"
import { PropertyDetailScreen } from "./property-detail"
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
  navGroups: ShellNavGroup[]
  activeNavId: string
  navigateTo: (navId: string) => void
}

const AgencyStateContext = createContext<AgencyStateContextValue | null>(null)

function useAgencyState(): AgencyStateContextValue {
  const value = useContext(AgencyStateContext)
  if (!value) {
    throw new Error("AgencyStateContext is missing")
  }
  return value
}

const TOP_LEVEL_PATHS = [
  "/enquiries",
  "/calendar",
  "/mail",
  "/chat",
  "/tasks",
  "/maintenance",
  "/compliance",
  "/tenancies",
  "/contractors",
  "/people",
  "/complaints",
  "/keys",
]

const NOTIFICATION_COUNT = 5
const UNREAD_MAIL_COUNT = 3

const NAV_ROUTE_MAP: Record<string, string> = {
  "sales-properties": "/sales/properties",
  "lettings-properties": "/lettings/properties",
  boards: "/properties/boards",
  "sales-pipeline": "/sales/pipeline",
  archived: "/properties/archived",
  settings: "/settings/profile",
  today: "/",
}

const PROPERTY_DETAIL_PREFIX = "/properties/"

function propertyFromPath(
  pathname: string,
  properties: PropertyRecord[],
): PropertyRecord | undefined {
  if (!pathname.startsWith(PROPERTY_DETAIL_PREFIX)) return undefined
  const id = pathname.slice(PROPERTY_DETAIL_PREFIX.length)
  return properties.find((property) => property.id === id)
}

function listRouteFor(property: PropertyRecord): string {
  if (property.archivedAt) return "/properties/archived"
  return property.kind === "letting" ? "/lettings/properties" : "/sales/properties"
}

function activeNavIdFromPath(pathname: string, detail?: PropertyRecord): string {
  if (detail) {
    if (detail.archivedAt) return "archived"
    return detail.kind === "letting" ? "lettings-properties" : "sales-properties"
  }
  if (pathname.startsWith("/settings")) {
    return `settings-${settingsSectionFromPath(pathname)}`
  }
  if (pathname.startsWith("/sales/pipeline")) return "sales-pipeline"
  if (pathname.startsWith("/lettings/properties")) return "lettings-properties"
  if (pathname.startsWith("/properties/boards")) return "boards"
  if (pathname.startsWith("/properties/archived")) return "archived"
  if (pathname === "/") return "today"
  if (pathname.startsWith("/sales/properties")) return "sales-properties"
  return pathname.replace(/^\//, "") || "sales-properties"
}

function breadcrumbsFromPath(pathname: string, detail?: PropertyRecord): string[] {
  if (detail) {
    if (detail.archivedAt) return ["Properties", "Archived", detail.displayAddress]
    return [detail.kind === "letting" ? "Lettings" : "Sales", "Properties", detail.displayAddress]
  }
  if (pathname.startsWith("/settings")) {
    return ["Settings", SETTINGS_LABELS[settingsSectionFromPath(pathname)]]
  }
  if (
    pathname.startsWith(PROPERTY_DETAIL_PREFIX) &&
    !pathname.startsWith("/properties/boards") &&
    !pathname.startsWith("/properties/archived")
  ) {
    return ["Properties", "Not found"]
  }
  if (pathname.startsWith("/sales/pipeline")) return ["Sales", "Valuation pipeline"]
  if (pathname.startsWith("/lettings/properties")) return ["Lettings", "Properties"]
  if (pathname === "/properties") return ["Properties", "All properties"]
  if (pathname.startsWith("/properties/boards")) return ["Properties", "Board status"]
  if (pathname.startsWith("/properties/archived")) return ["Properties", "Archived"]
  if (pathname === "/" || TOP_LEVEL_PATHS.some((path) => pathname.startsWith(path))) return []
  if (pathname.startsWith("/sales/properties")) return ["Sales", "Properties"]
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
  const { resolvedTheme, setPreference } = useTheme()
  const darkMode = resolvedTheme === "dark"
  const [searchOpen, setSearchOpen] = useState(false)
  const [properties, setProperties] = useState<PropertyRecord[]>(INITIAL_PROPERTIES)
  const [selectedPropertyId, setSelectedPropertyId] = useState<string | null>(null)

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

  const toggleDarkMode = () => setPreference(darkMode ? "light" : "dark")
  const isSettingsRoute = pathname.startsWith("/settings")
  const detailProperty = propertyFromPath(pathname, properties)
  const activeNavId = activeNavIdFromPath(pathname, detailProperty)

  const stateValue: AgencyStateContextValue = {
    branchId,
    darkMode,
    toggleDarkMode,
    properties,
    selectedPropertyId,
    setSelectedPropertyId,
    updateProperties,
    createProperty,
    navGroups,
    activeNavId,
    navigateTo: handleNavigate,
  }

  return (
    <AgencyStateContext.Provider value={stateValue}>
      <AppShell
        activeNavId={activeNavId}
        activeWorkspaceId={branchId}
        breadcrumbs={breadcrumbsFromPath(pathname, detailProperty)}
        contentKey={pathname}
        darkMode={darkMode}
        topActions={[
          {
            id: "mail",
            label: "Mail",
            icon: MailIcon,
            count: UNREAD_MAIL_COUNT,
            active: pathname.startsWith("/mail"),
            onClick: () => handleNavigate("mail"),
          },
          {
            id: "chat",
            label: "Chat",
            icon: MessagesSquareIcon,
            active: pathname.startsWith("/chat"),
            onClick: () => handleNavigate("chat"),
          },
          {
            id: "notifications",
            label: "Notifications",
            icon: BellIcon,
            count: NOTIFICATION_COUNT,
            onClick: () =>
              toastManager.add({
                title: "Notifications",
                description: "2 viewing requests and 3 board installs pending today.",
                type: "info",
              }),
          },
          {
            id: "calendar",
            label: "Calendar",
            icon: CalendarDaysIcon,
            active: pathname.startsWith("/calendar"),
            onClick: () => void navigate({ to: "/calendar" }),
          },
          {
            id: "tasks",
            label: "Tasks",
            icon: ListTodoIcon,
            active: pathname.startsWith("/tasks"),
            onClick: () => handleNavigate("tasks"),
          },
        ]}
        detailNav={
          isSettingsRoute
            ? {
                id: "settings",
                label: "Settings",
                groups: SETTINGS_NAV_GROUPS,
                backAction: {
                  label: "Back to Proply",
                  onClick: () => void navigate({ to: "/sales/properties" }),
                },
              }
            : undefined
        }
        navGroups={navGroups}
        onNavigate={handleNavigate}
        onSearchOpen={() => setSearchOpen(true)}
        onSettingsOpen={() => void navigate({ to: "/settings/profile" })}
        onHelpOpen={() => void navigate({ to: "/help" })}
        menuLinks={AGENCY_MENU_LINKS}
        onToggleDarkMode={toggleDarkMode}
        onWorkspaceChange={setBranchId}
        primaryNav={AGENCY_PRIMARY_NAV}
        user={AGENCY_USER}
        workspaceMenuLabel="Branches"
        workspaces={AGENCY_BRANCHES}
      >
        <Outlet />
      </AppShell>

      <CommandSearch
        onOpenChange={setSearchOpen}
        onSelectProperty={(property) => {
          void navigate({ to: "/properties/$propertyId", params: { propertyId: property.id } })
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
    <>
      <SectionPanel />
      <PropertiesListScreen
        branchId={branchId}
        mode={mode}
        onCreateProperty={createProperty}
        onModeChange={handleModeChange}
        onOpenProperty={(id) => {
          setSelectedPropertyId(null)
          void navigate({ to: "/properties/$propertyId", params: { propertyId: id } })
        }}
        onSelectProperty={setSelectedPropertyId}
        onUpdateProperties={updateProperties}
        properties={properties}
        selectedPropertyId={selectedPropertyId}
      />
    </>
  )
}

export function PropertyDetailRouteView({ propertyId }: { propertyId: string }) {
  const navigate = useNavigate()
  const { properties, updateProperties } = useAgencyState()
  const property = properties.find((item) => item.id === propertyId) ?? null

  return (
    <>
      <SectionPanel />
      <PropertyDetailScreen
        key={propertyId}
        onBack={() =>
          void navigate({ to: property ? listRouteFor(property) : "/sales/properties" })
        }
        onToggleArchive={(record) => {
          const restoring = record.archivedAt !== null
          updateProperties(
            [record.id],
            { archivedAt: restoring ? null : "09 Dec 2026", onMarket: false },
            restoring ? "Restored from archive" : "Archived",
          )
          toastManager.add({
            title: record.displayAddress,
            description: restoring ? "Restored from archive" : "Archived",
            type: "success",
          })
        }}
        onToggleMarket={(record) => {
          const nextOnMarket = !record.onMarket
          updateProperties(
            [record.id],
            {
              onMarket: nextOnMarket,
              marketFromDate: nextOnMarket ? "09 Dec 2026" : record.marketFromDate,
            },
            nextOnMarket ? "Put on market" : "Taken off market",
          )
          toastManager.add({
            title: record.displayAddress,
            description: nextOnMarket ? "Put on market" : "Taken off market",
            type: "success",
          })
        }}
        property={property}
      />
    </>
  )
}

export function SectionPanel() {
  const { navGroups, activeNavId, navigateTo } = useAgencyState()
  const group = navGroups.find((item) => item.items.some((entry) => entry.id === activeNavId))
  if (!group || group.items.length < 2) return null
  return (
    <ShellPanel title={group.label}>
      <ShellPanelNav
        activeId={activeNavId}
        items={group.items}
        label={group.label}
        onSelect={navigateTo}
      />
    </ShellPanel>
  )
}

export function PlaceholderSectionView() {
  const navigate = useNavigate()
  return (
    <div className="p-6">
      <SectionPanel />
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
