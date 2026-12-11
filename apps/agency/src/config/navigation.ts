import {
  ArchiveIcon,
  BarChart3Icon,
  CalendarCheckIcon,
  ContactRoundIcon,
  DoorOpenIcon,
  FileCheckIcon,
  FileSignatureIcon,
  FlagIcon,
  FolderOpenIcon,
  GaugeIcon,
  HandCoinsIcon,
  HardHatIcon,
  HomeIcon,
  HouseIcon,
  InboxIcon,
  KanbanIcon,
  KeyRoundIcon,
  LandmarkIcon,
  LayoutDashboardIcon,
  LayoutGridIcon,
  LockIcon,
  type LucideIcon,
  MessageSquareWarningIcon,
  PhoneCallIcon,
  PhoneIncomingIcon,
  PlugIcon,
  PoundSterlingIcon,
  ReceiptIcon,
  ScaleIcon,
  ShieldAlertIcon,
  ShieldCheckIcon,
  SignpostIcon,
  TrendingUpIcon,
  UserSearchIcon,
  WrenchIcon,
} from "lucide-react"
import type {
  ShellNavGroup,
  ShellNavItem,
  ShellUser,
  ShellWorkspace,
} from "@proply/ui/components/app-shell"

export const AGENCY_BRANCHES: ShellWorkspace[] = [
  {
    id: "all",
    name: "All Branches",
    subtitle: "Mayfair, Canary Wharf, Kensington",
    initials: "PR",
    tone: "info",
  },
  {
    id: "mayfair",
    name: "Head Office",
    subtitle: "Mayfair, W1K",
    initials: "HO",
    tone: "teal",
  },
  {
    id: "canary-wharf",
    name: "City Centre",
    subtitle: "Canary Wharf, E14",
    initials: "CC",
    tone: "violet",
  },
  {
    id: "kensington",
    name: "West End",
    subtitle: "Kensington, W8",
    initials: "WE",
    tone: "orange",
  },
]

export const AGENCY_USER: ShellUser = {
  name: "Charlotte Davies",
  email: "charlotte@proply.co.uk",
  role: "Branch Manager",
  initials: "CD",
}

export const AGENCY_PRIMARY_NAV: ShellNavItem[] = [
  { id: "today", label: "Home", icon: LayoutDashboardIcon },
  { id: "enquiries", label: "Enquiries", icon: PhoneIncomingIcon, count: 5 },
  { id: "reports", label: "Reports", icon: BarChart3Icon },
]

export interface AgencyNavAccess {
  complianceHolds: boolean
}

export function buildAgencyNavGroups(
  counts: {
    sales: number
    lettings: number
    boards: number
    archived: number
  },
  access: AgencyNavAccess = { complianceHolds: false },
): ShellNavGroup[] {
  return [
    {
      id: "sales",
      label: "Sales",
      icon: SignpostIcon,
      items: [
        { id: "sales-properties", label: "Properties", icon: HouseIcon, count: counts.sales },
        { id: "sales-pipeline", label: "Valuation pipeline", icon: KanbanIcon },
        { id: "sales-applicants", label: "Applicants", icon: UserSearchIcon },
        { id: "sales-offers", label: "Offers", icon: HandCoinsIcon },
        { id: "property-sales", label: "Progression", icon: FileSignatureIcon },
        { id: "sales-report", label: "Sales reports", icon: BarChart3Icon },
      ],
    },
    {
      id: "lettings",
      label: "Lettings",
      icon: DoorOpenIcon,
      items: [
        {
          id: "lettings-properties",
          label: "Properties",
          icon: HouseIcon,
          count: counts.lettings,
        },
        { id: "lettings-applicants", label: "Applicants", icon: UserSearchIcon },
        { id: "lettings-offers", label: "Offers", icon: HandCoinsIcon },
        { id: "lettings-applications", label: "Applications", icon: FileCheckIcon },
      ],
    },
    {
      id: "valuations",
      label: "Valuations",
      icon: ScaleIcon,
      items: [
        { id: "valuations", label: "All valuations", icon: ScaleIcon },
        { id: "appraisal-queues", label: "Queues", icon: InboxIcon },
        { id: "instructions", label: "Instructions", icon: FileCheckIcon },
        { id: "appraisal-dashboard", label: "Dashboard", icon: GaugeIcon },
      ],
    },
    section("viewings", "Viewings", CalendarCheckIcon, 6),
    {
      id: "tenancies",
      label: "Tenancies",
      icon: FileSignatureIcon,
      items: [
        { id: "tenancies", label: "All tenancies", icon: FileSignatureIcon },
        { id: "tenancies-rent-increases", label: "Rent increases", icon: TrendingUpIcon },
        { id: "tenancies-decants", label: "Decants", icon: HomeIcon },
      ],
    },
    {
      id: "accounts",
      label: "Client Accounts",
      icon: LandmarkIcon,
      items: [
        { id: "accounts", label: "Ledger & balances", icon: PoundSterlingIcon },
        { id: "accounts-payouts", label: "Landlord payouts", icon: ReceiptIcon, count: 3 },
        { id: "accounts-arrears", label: "Rent arrears", icon: ShieldAlertIcon, count: 4 },
      ],
    },
    section("maintenance", "Maintenance", WrenchIcon),
    access.complianceHolds
      ? {
          id: "compliance",
          label: "Compliance",
          icon: ShieldCheckIcon,
          items: [
            { id: "compliance", label: "Certificates", icon: ShieldCheckIcon },
            { id: "compliance-holds", label: "AML holds", icon: LockIcon },
          ],
        }
      : section("compliance", "Compliance", ShieldCheckIcon),
    section("contractors", "Contractors", HardHatIcon),
    section("people", "People", ContactRoundIcon),
    {
      id: "properties",
      label: "Properties",
      icon: HouseIcon,
      items: [
        { id: "properties", label: "All properties", icon: LayoutGridIcon },
        { id: "boards", label: "Board status", icon: FlagIcon, count: counts.boards },
        { id: "archived", label: "Archived", icon: ArchiveIcon, count: counts.archived },
      ],
    },
    section("documents", "Documents", FolderOpenIcon),
    section("comms", "Comms & Calls", PhoneCallIcon, 3),
    section("marketplace", "Marketplace", PlugIcon),
    section("keys", "Keys", KeyRoundIcon),
    section("complaints", "Complaints", MessageSquareWarningIcon),
  ]
}

function section(id: string, label: string, icon: LucideIcon, count?: number): ShellNavGroup {
  return { id, label, icon, items: [{ id, label, icon, count }] }
}
