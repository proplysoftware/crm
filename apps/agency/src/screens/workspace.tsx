import { Outlet, useNavigate, useRouterState } from "@tanstack/react-router"
import {
  BellIcon,
  Building2Icon,
  CalendarDaysIcon,
  ListTodoIcon,
  MailIcon,
  MessagesSquareIcon,
} from "lucide-react"
import { useQueryClient } from "@tanstack/react-query"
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
import {
  AgencyWorkflowsProvider,
  type AgencyWorkflowsContextValue,
  useAgencyWorkflows,
} from "../state/agency-store"
import { AccountsOverviewScreen } from "./accounts-overview"
import {
  appraisalSettingsPageForPath,
  appraisalSettingsPathForNavId,
} from "./appraisal-settings/nav"
import { signOut } from "../lib/auth"
import { useStaffAccess } from "./instructions/shared/queries"
import { CommandSearch } from "./command-search"
import { CommsHubScreen } from "./comms-hub"
import { ComplaintDetailScreen } from "./complaint-detail"
import { ComplaintsScreen } from "./complaints"
import { ComplianceDetailScreen } from "./compliance-detail"
import { ComplianceScreen } from "./compliance"
import { ContractorDetailScreen } from "./contractor-detail"
import { ContractorsScreen } from "./contractors"
import { DecantsHubScreen } from "./decants-hub"
import { DocumentsVaultScreen } from "./documents-vault"
import { LandlordPayoutsScreen } from "./landlord-payouts"
import { LettingsApplicantDetailScreen } from "./lettings-applicant-detail"
import { LettingsApplicantsScreen } from "./lettings-applicants"
import { MaintenanceDetailScreen } from "./maintenance-detail"
import { MaintenanceScreen } from "./maintenance"
import { MarketplacePortalsScreen } from "./marketplace-portals"
import { PeopleScreen } from "./people"
import { PersonDetailScreen } from "./person-detail"
import { PropertyDetailScreen } from "./property-detail"
import { PropertiesListScreen, type PropertiesViewMode } from "./properties-list"
import { RentArrearsScreen } from "./rent-arrears"
import { RentIncreasesScreen } from "./rent-increases"
import { ReportsAnalyticsScreen } from "./reports-analytics"
import { SalesApplicantDetailScreen } from "./sales-applicant-detail"
import { SalesApplicantsScreen } from "./sales-applicants"
import { SalesOfferDetailScreen } from "./sales-offer-detail"
import { SalesOffersScreen } from "./sales-offers"
import {
  SETTINGS_LABELS,
  SETTINGS_NAV_GROUPS,
  SETTINGS_ROUTES,
  SettingsArea,
  type SettingsSection,
  settingsSectionFromNavId,
  settingsSectionFromPath,
} from "./settings-area"
import { TaskDetailScreen } from "./task-detail"
import { TasksScreen } from "./tasks"
import { TenanciesScreen } from "./tenancies"
import { TenancyDetailScreen } from "./tenancy-detail"
import { ViewingsHubScreen } from "./viewings-hub"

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
  "/reports",
  "/valuations",
  "/viewings",
  "/documents",
  "/comms",
  "/marketplace",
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
  "sales-pipeline": "/sales/pipeline",
  "sales-applicants": "/sales/applicants",
  "sales-offers": "/sales/offers",
  "property-sales": "/sales/property-sales",
  "sales-report": "/sales/property-sales/pipeline",
  "lettings-properties": "/lettings/properties",
  "lettings-applicants": "/lettings/applicants",
  "tenancies-rent-increases": "/tenancies/rent-increases",
  "tenancies-decants": "/tenancies/decants",
  accounts: "/accounts",
  "accounts-payouts": "/accounts/payouts",
  "accounts-arrears": "/accounts/arrears",
  valuations: "/valuations",
  viewings: "/viewings",
  reports: "/reports",
  documents: "/documents",
  comms: "/comms",
  marketplace: "/marketplace",
  properties: "/properties",
  boards: "/properties/boards",
  archived: "/properties/archived",
  settings: "/settings/profile",
  today: "/",
}

const APPRAISAL_SECTIONS: ReadonlyArray<{ path: string; navId: string; crumbs: string[] }> = [
  { path: "/appraisal-queues", navId: "appraisal-queues", crumbs: ["Valuations", "Queues"] },
  { path: "/instructions", navId: "instructions", crumbs: ["Valuations", "Instructions"] },
  {
    path: "/appraisal-dashboard",
    navId: "appraisal-dashboard",
    crumbs: ["Valuations", "Dashboard"],
  },
  { path: "/compliance-holds", navId: "compliance-holds", crumbs: ["Compliance", "AML holds"] },
]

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
  const appraisalSettings = appraisalSettingsPageForPath(pathname)
  if (appraisalSettings) return appraisalSettings.id
  const appraisalSection = APPRAISAL_SECTIONS.find((item) => pathname.startsWith(item.path))
  if (appraisalSection) return appraisalSection.navId
  if (pathname.startsWith("/settings")) {
    return `settings-${settingsSectionFromPath(pathname)}`
  }
  if (pathname.startsWith("/sales/pipeline")) return "sales-pipeline"
  if (pathname.startsWith("/sales/applicants")) return "sales-applicants"
  if (pathname.startsWith("/sales/property-sales/pipeline")) return "sales-report"
  if (pathname.startsWith("/sales/property-sales")) return "property-sales"
  if (pathname.startsWith("/sales/offers")) return "sales-offers"
  if (pathname.startsWith("/lettings/properties")) return "lettings-properties"
  if (pathname.startsWith("/lettings/applicants")) return "lettings-applicants"
  if (pathname.startsWith("/tenancies/rent-increases")) return "tenancies-rent-increases"
  if (pathname.startsWith("/tenancies/decants")) return "tenancies-decants"
  if (pathname.startsWith("/tenancies")) return "tenancies"
  if (pathname.startsWith("/accounts/payouts")) return "accounts-payouts"
  if (pathname.startsWith("/accounts/arrears")) return "accounts-arrears"
  if (pathname.startsWith("/accounts")) return "accounts"
  if (pathname.startsWith("/valuations")) return "valuations"
  if (pathname.startsWith("/viewings")) return "viewings"
  if (pathname.startsWith("/reports")) return "reports"
  if (pathname.startsWith("/documents")) return "documents"
  if (pathname.startsWith("/comms")) return "comms"
  if (pathname.startsWith("/marketplace")) return "marketplace"
  if (pathname.startsWith("/maintenance")) return "maintenance"
  if (pathname.startsWith("/compliance")) return "compliance"
  if (pathname.startsWith("/contractors")) return "contractors"
  if (pathname.startsWith("/people")) return "people"
  if (pathname.startsWith("/tasks")) return "tasks"
  if (pathname.startsWith("/complaints")) return "complaints"
  if (pathname === "/properties" || pathname === "/properties/") return "properties"
  if (pathname.startsWith("/properties/boards")) return "boards"
  if (pathname.startsWith("/properties/archived")) return "archived"
  if (pathname === "/") return "today"
  if (pathname.startsWith("/sales/properties")) return "sales-properties"
  return pathname.replace(/^\//, "") || "sales-properties"
}

function detailIdAfter(pathname: string, prefix: string): string | null {
  if (!pathname.startsWith(prefix)) return null
  const id = pathname.slice(prefix.length).replace(/\/$/, "")
  return id.length > 0 ? id : null
}

function breadcrumbsFromPath(
  pathname: string,
  workflows: AgencyWorkflowsContextValue,
  detail?: PropertyRecord,
): string[] {
  if (detail) {
    if (detail.archivedAt) return ["Properties", "Archived", detail.displayAddress]
    return [detail.kind === "letting" ? "Lettings" : "Sales", "Properties", detail.displayAddress]
  }
  const appraisalSettings = appraisalSettingsPageForPath(pathname)
  if (appraisalSettings) return ["Settings", appraisalSettings.label]
  const appraisalSection = APPRAISAL_SECTIONS.find((item) => pathname.startsWith(item.path))
  if (appraisalSection) {
    const isDetail = pathname.length > appraisalSection.path.length + 1
    return isDetail ? [...appraisalSection.crumbs, "Detail"] : appraisalSection.crumbs
  }
  if (pathname.startsWith("/settings")) {
    return ["Settings", SETTINGS_LABELS[settingsSectionFromPath(pathname)]]
  }
  if (pathname === "/properties" || pathname === "/properties/") {
    return ["Properties", "All properties"]
  }
  if (
    pathname.startsWith(PROPERTY_DETAIL_PREFIX) &&
    !pathname.startsWith("/properties/boards") &&
    !pathname.startsWith("/properties/archived")
  ) {
    return ["Properties", "Not found"]
  }

  const salesApplicantId = detailIdAfter(pathname, "/sales/applicants/")
  if (salesApplicantId) {
    const match = workflows.salesApplicants.find((item) => item.id === salesApplicantId)
    return ["Sales", "Applicants", match?.fullName ?? "Not found"]
  }
  const salesOfferId = detailIdAfter(pathname, "/sales/offers/")
  if (salesOfferId) {
    return ["Sales", "Offers", salesOfferId === "new" ? "New offer" : "Offer"]
  }
  const saleId = detailIdAfter(pathname, "/sales/property-sales/")
  if (saleId) return ["Sales", "Progression", saleId === "pipeline" ? "Pipeline" : "Property sale"]
  const lettingsApplicantId = detailIdAfter(pathname, "/lettings/applicants/")
  if (lettingsApplicantId) {
    const match = workflows.lettingsApplicants.find((item) => item.id === lettingsApplicantId)
    return ["Lettings", "Applicants", match?.fullName ?? "Not found"]
  }
  if (pathname.startsWith("/tenancies/rent-increases")) return ["Tenancies", "Rent increases"]
  if (pathname.startsWith("/tenancies/decants")) return ["Tenancies", "Decants"]
  const tenancyId = detailIdAfter(pathname, "/tenancies/")
  if (tenancyId) {
    const match = workflows.tenancies.find((item) => item.id === tenancyId)
    return ["Tenancies", match?.propertyAddress ?? "Not found"]
  }
  if (pathname.startsWith("/accounts/payouts")) return ["Client Accounts", "Landlord payouts"]
  if (pathname.startsWith("/accounts/arrears")) return ["Client Accounts", "Rent arrears"]
  if (pathname === "/accounts" || pathname === "/accounts/") {
    return ["Client Accounts", "Ledger & balances"]
  }
  const maintenanceId = detailIdAfter(pathname, "/maintenance/")
  if (maintenanceId) {
    const match = workflows.maintenanceIssues.find((item) => item.id === maintenanceId)
    return ["Maintenance", match?.reference ?? "Not found"]
  }
  const complianceId = detailIdAfter(pathname, "/compliance/")
  if (complianceId) {
    const match = workflows.complianceRecords.find((item) => item.id === complianceId)
    return ["Compliance", match?.propertyAddress ?? "Not found"]
  }
  const contractorId = detailIdAfter(pathname, "/contractors/")
  if (contractorId) {
    const match = workflows.contractors.find((item) => item.id === contractorId)
    return ["Contractors", match?.companyName ?? "Not found"]
  }
  const personId = detailIdAfter(pathname, "/people/")
  if (personId) {
    const match = workflows.people.find((item) => item.id === personId)
    return ["People", match?.name ?? "Not found"]
  }
  const taskId = detailIdAfter(pathname, "/tasks/")
  if (taskId) {
    const taskMatch = workflows.tasks.find((item) => item.id === taskId)
    const followUpMatch = workflows.followUps.find((item) => item.id === taskId)
    return ["Tasks", taskMatch?.subject ?? followUpMatch?.applicantName ?? "Not found"]
  }
  const complaintId = detailIdAfter(pathname, "/complaints/")
  if (complaintId) {
    const match = workflows.complaints.find((item) => item.id === complaintId)
    return ["Complaints", match?.reference ?? "Not found"]
  }

  if (pathname.startsWith("/sales/pipeline")) return ["Sales", "Valuation pipeline"]
  if (pathname.startsWith("/sales/applicants")) return ["Sales", "Applicants"]
  if (pathname.startsWith("/sales/property-sales")) return ["Sales", "Progression"]
  if (pathname.startsWith("/sales/offers")) return ["Sales", "Offers"]
  if (pathname.startsWith("/lettings/properties")) return ["Lettings", "Properties"]
  if (pathname.startsWith("/lettings/applicants")) return ["Lettings", "Applicants"]
  if (pathname.startsWith("/properties/boards")) return ["Properties", "Board status"]
  if (pathname.startsWith("/properties/archived")) return ["Properties", "Archived"]
  if (
    pathname === "/" ||
    TOP_LEVEL_PATHS.some((path) => pathname === path || pathname === `${path}/`)
  ) {
    return []
  }
  if (pathname.startsWith("/sales/properties")) return ["Sales", "Properties"]
  const label = pathname
    .replace(/^\//, "")
    .split("-")
    .map((part) => (part[0] ? `${part[0].toUpperCase()}${part.slice(1)}` : ""))
    .join(" ")
  return ["Agency Desk", label || "Properties"]
}

export function WorkspaceLayout() {
  return (
    <AgencyWorkflowsProvider>
      <WorkspaceShell />
    </AgencyWorkflowsProvider>
  )
}

function WorkspaceShell() {
  const navigate = useNavigate()
  const workflows = useAgencyWorkflows()
  const pathname = useRouterState({ select: (state) => state.location.pathname })
  const [branchId, setBranchId] = useState("all")
  const { resolvedTheme, setPreference } = useTheme()
  const darkMode = resolvedTheme === "dark"
  const [searchOpen, setSearchOpen] = useState(false)
  const [properties, setProperties] = useState<PropertyRecord[]>(INITIAL_PROPERTIES)
  const [selectedPropertyId, setSelectedPropertyId] = useState<string | null>(null)
  const { isNominatedOfficer, me } = useStaffAccess()
  const queryClient = useQueryClient()
  const shellUser = me
    ? {
        name: me.name,
        email: me.email,
        role: me.role,
        initials: me.name
          .split(/\s+/)
          .filter((part) => part.length > 0)
          .slice(0, 2)
          .map((part) => part.charAt(0).toUpperCase())
          .join(""),
      }
    : AGENCY_USER
  const handleSignOut = () => {
    void signOut().then(() => {
      queryClient.clear()
      void navigate({ to: "/sign-in" })
    })
  }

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
    return buildAgencyNavGroups(
      {
        sales: visible.filter((p) => p.kind === "sale" && p.archivedAt === null).length,
        lettings: visible.filter((p) => p.kind === "letting" && p.archivedAt === null).length,
        boards: visible.filter((p) => p.archivedAt === null && p.boardStatus === "required").length,
        archived: visible.filter((p) => p.archivedAt !== null).length,
      },
      { complianceHolds: isNominatedOfficer },
    )
  }, [branchId, properties, isNominatedOfficer])

  const handleNavigate = (navId: string) => {
    const settingsSection = settingsSectionFromNavId(navId)
    if (settingsSection) {
      void navigate({ to: SETTINGS_ROUTES[settingsSection] })
      return
    }
    const appraisalSettingsPath = appraisalSettingsPathForNavId(navId)
    if (appraisalSettingsPath) {
      void navigate({ to: appraisalSettingsPath })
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
        breadcrumbs={breadcrumbsFromPath(pathname, workflows, detailProperty)}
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
            active: pathname.startsWith("/comms"),
            onClick: () => handleNavigate("comms"),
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
        onSignOut={handleSignOut}
        menuLinks={AGENCY_MENU_LINKS}
        onToggleDarkMode={toggleDarkMode}
        onWorkspaceChange={setBranchId}
        primaryNav={AGENCY_PRIMARY_NAV}
        user={shellUser}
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
      all: "/properties",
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

export function SalesApplicantsRouteView() {
  const navigate = useNavigate()
  const { branchId } = useAgencyState()
  return (
    <>
      <SectionPanel />
      <SalesApplicantsScreen
        branchId={branchId}
        onOpenApplicant={(applicantId) =>
          void navigate({ to: "/sales/applicants/$applicantId", params: { applicantId } })
        }
        onOpenProperty={(propertyId) =>
          void navigate({ to: "/properties/$propertyId", params: { propertyId } })
        }
      />
    </>
  )
}

export function SalesApplicantDetailRouteView({ applicantId }: { applicantId: string }) {
  const navigate = useNavigate()
  return (
    <>
      <SectionPanel />
      <SalesApplicantDetailScreen
        applicantId={applicantId}
        key={applicantId}
        onBack={() => void navigate({ to: "/sales/applicants" })}
        onOpenOffer={(offerId) =>
          void navigate({ to: "/sales/offers/$offerId", params: { offerId } })
        }
        onOpenProperty={(propertyId) =>
          void navigate({ to: "/properties/$propertyId", params: { propertyId } })
        }
      />
    </>
  )
}

export function SalesOffersRouteView() {
  return (
    <>
      <SectionPanel />
      <SalesOffersScreen view="offers" />
    </>
  )
}
export function SalesOfferDetailRouteView({ offerId }: { offerId: string }) {
  return (
    <>
      <SectionPanel />
      <SalesOfferDetailScreen key={offerId} offerId={offerId} />
    </>
  )
}
export function SalesProgressionRouteView({ view }: { view: "progression" | "reports" | "new" }) {
  return (
    <>
      <SectionPanel />
      <SalesOffersScreen view={view} />
    </>
  )
}
export function PropertySaleRouteView({ saleId }: { saleId: string }) {
  return (
    <>
      <SectionPanel />
      <SalesOfferDetailScreen key={saleId} saleId={saleId} />
    </>
  )
}
export function LettingsApplicantsRouteView() {
  const navigate = useNavigate()
  const { branchId } = useAgencyState()
  return (
    <>
      <SectionPanel />
      <LettingsApplicantsScreen
        branchId={branchId}
        onOpenApplicant={(applicantId) =>
          void navigate({ to: "/lettings/applicants/$applicantId", params: { applicantId } })
        }
        onOpenProperty={(propertyId) =>
          void navigate({ to: "/properties/$propertyId", params: { propertyId } })
        }
      />
    </>
  )
}

export function LettingsApplicantDetailRouteView({ applicantId }: { applicantId: string }) {
  const navigate = useNavigate()
  return (
    <>
      <SectionPanel />
      <LettingsApplicantDetailScreen
        applicantId={applicantId}
        key={applicantId}
        onBack={() => void navigate({ to: "/lettings/applicants" })}
        onOpenProperty={(propertyId) =>
          void navigate({ to: "/properties/$propertyId", params: { propertyId } })
        }
        onOpenTenancy={(tenancyId) =>
          void navigate({ to: "/tenancies/$tenancyId", params: { tenancyId } })
        }
      />
    </>
  )
}

export function TenanciesRouteView() {
  const navigate = useNavigate()
  const { branchId } = useAgencyState()
  return (
    <>
      <SectionPanel />
      <TenanciesScreen
        branchId={branchId}
        onOpenProperty={(propertyId) =>
          void navigate({ to: "/properties/$propertyId", params: { propertyId } })
        }
        onOpenTenancy={(tenancyId) =>
          void navigate({ to: "/tenancies/$tenancyId", params: { tenancyId } })
        }
      />
    </>
  )
}

export function TenancyDetailRouteView({ tenancyId }: { tenancyId: string }) {
  const navigate = useNavigate()
  return (
    <>
      <SectionPanel />
      <TenancyDetailScreen
        key={tenancyId}
        onBack={() => void navigate({ to: "/tenancies" })}
        onOpenProperty={(propertyId) =>
          void navigate({ to: "/properties/$propertyId", params: { propertyId } })
        }
        tenancyId={tenancyId}
      />
    </>
  )
}

export function RentIncreasesRouteView() {
  const { branchId } = useAgencyState()
  return (
    <>
      <SectionPanel />
      <RentIncreasesScreen branchId={branchId} />
    </>
  )
}

export function DecantsHubRouteView() {
  const { branchId } = useAgencyState()
  return (
    <>
      <SectionPanel />
      <DecantsHubScreen branchId={branchId} />
    </>
  )
}

export function AccountsOverviewRouteView() {
  const { branchId } = useAgencyState()
  return (
    <>
      <SectionPanel />
      <AccountsOverviewScreen branchId={branchId} />
    </>
  )
}

export function LandlordPayoutsRouteView() {
  const { branchId } = useAgencyState()
  return (
    <>
      <SectionPanel />
      <LandlordPayoutsScreen branchId={branchId} />
    </>
  )
}

export function RentArrearsRouteView() {
  const { branchId } = useAgencyState()
  return (
    <>
      <SectionPanel />
      <RentArrearsScreen branchId={branchId} />
    </>
  )
}

export function ViewingsHubRouteView() {
  const { branchId } = useAgencyState()
  return <ViewingsHubScreen branchId={branchId} />
}

export function ReportsAnalyticsRouteView() {
  const { branchId } = useAgencyState()
  return <ReportsAnalyticsScreen branchId={branchId} />
}

export function DocumentsVaultRouteView() {
  const { branchId } = useAgencyState()
  return <DocumentsVaultScreen branchId={branchId} />
}

export function CommsHubRouteView() {
  const { branchId } = useAgencyState()
  return <CommsHubScreen branchId={branchId} />
}

export function MarketplacePortalsRouteView() {
  const { branchId } = useAgencyState()
  return <MarketplacePortalsScreen branchId={branchId} />
}

export function MaintenanceRouteView() {
  const navigate = useNavigate()
  const { branchId } = useAgencyState()
  return (
    <MaintenanceScreen
      branchId={branchId}
      onOpenIssue={(issueId) => void navigate({ to: "/maintenance/$issueId", params: { issueId } })}
      onOpenProperty={(propertyId) =>
        void navigate({ to: "/properties/$propertyId", params: { propertyId } })
      }
    />
  )
}

export function MaintenanceDetailRouteView({ issueId }: { issueId: string }) {
  const navigate = useNavigate()
  return (
    <MaintenanceDetailScreen
      issueId={issueId}
      key={issueId}
      onBack={() => void navigate({ to: "/maintenance" })}
      onOpenContractor={(contractorId) =>
        void navigate({ to: "/contractors/$contractorId", params: { contractorId } })
      }
      onOpenProperty={(propertyId) =>
        void navigate({ to: "/properties/$propertyId", params: { propertyId } })
      }
    />
  )
}

export function ComplianceRouteView() {
  const navigate = useNavigate()
  const { branchId } = useAgencyState()
  return (
    <>
      <SectionPanel />
      <ComplianceScreen
        branchId={branchId}
        onOpenCompliance={(complianceId) =>
          void navigate({ to: "/compliance/$complianceId", params: { complianceId } })
        }
        onOpenProperty={(propertyId) =>
          void navigate({ to: "/properties/$propertyId", params: { propertyId } })
        }
      />
    </>
  )
}

export function ComplianceDetailRouteView({ complianceId }: { complianceId: string }) {
  const navigate = useNavigate()
  return (
    <ComplianceDetailScreen
      complianceId={complianceId}
      key={complianceId}
      onBack={() => void navigate({ to: "/compliance" })}
      onOpenMaintenance={(issueId) =>
        void navigate({ to: "/maintenance/$issueId", params: { issueId } })
      }
      onOpenProperty={(propertyId) =>
        void navigate({ to: "/properties/$propertyId", params: { propertyId } })
      }
    />
  )
}

export function ContractorsRouteView() {
  const navigate = useNavigate()
  const { branchId } = useAgencyState()
  return (
    <ContractorsScreen
      branchId={branchId}
      onOpenContractor={(contractorId) =>
        void navigate({ to: "/contractors/$contractorId", params: { contractorId } })
      }
    />
  )
}

export function ContractorDetailRouteView({ contractorId }: { contractorId: string }) {
  const navigate = useNavigate()
  return (
    <ContractorDetailScreen
      contractorId={contractorId}
      key={contractorId}
      onBack={() => void navigate({ to: "/contractors" })}
      onOpenProperty={(propertyId) =>
        void navigate({ to: "/properties/$propertyId", params: { propertyId } })
      }
    />
  )
}

export function PeopleRouteView() {
  const navigate = useNavigate()
  const { branchId } = useAgencyState()
  return (
    <PeopleScreen
      branchId={branchId}
      onOpenPerson={(personId) => void navigate({ to: "/people/$personId", params: { personId } })}
      onOpenProperty={(propertyId) =>
        void navigate({ to: "/properties/$propertyId", params: { propertyId } })
      }
    />
  )
}

export function PersonDetailRouteView({ personId }: { personId: string }) {
  const navigate = useNavigate()
  return (
    <PersonDetailScreen
      key={personId}
      onBack={() => void navigate({ to: "/people" })}
      onOpenProperty={(propertyId) =>
        void navigate({ to: "/properties/$propertyId", params: { propertyId } })
      }
      personId={personId}
    />
  )
}

export function TasksRouteView() {
  const navigate = useNavigate()
  const { branchId } = useAgencyState()
  return (
    <TasksScreen
      branchId={branchId}
      onOpenProperty={(propertyId) =>
        void navigate({ to: "/properties/$propertyId", params: { propertyId } })
      }
      onOpenTask={(taskId) => void navigate({ to: "/tasks/$taskId", params: { taskId } })}
    />
  )
}

export function TaskDetailRouteView({ taskId }: { taskId: string }) {
  const navigate = useNavigate()
  return (
    <TaskDetailScreen
      key={taskId}
      onBack={() => void navigate({ to: "/tasks" })}
      onOpenProperty={(propertyId) =>
        void navigate({ to: "/properties/$propertyId", params: { propertyId } })
      }
      taskId={taskId}
    />
  )
}

export function ComplaintsRouteView() {
  const navigate = useNavigate()
  const { branchId } = useAgencyState()
  return (
    <ComplaintsScreen
      branchId={branchId}
      onOpenComplaint={(complaintId) =>
        void navigate({ to: "/complaints/$complaintId", params: { complaintId } })
      }
      onOpenProperty={(propertyId) =>
        void navigate({ to: "/properties/$propertyId", params: { propertyId } })
      }
    />
  )
}

export function ComplaintDetailRouteView({ complaintId }: { complaintId: string }) {
  const navigate = useNavigate()
  return (
    <ComplaintDetailScreen
      complaintId={complaintId}
      key={complaintId}
      onBack={() => void navigate({ to: "/complaints" })}
      onOpenProperty={(propertyId) =>
        void navigate({ to: "/properties/$propertyId", params: { propertyId } })
      }
    />
  )
}
