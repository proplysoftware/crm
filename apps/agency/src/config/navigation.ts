import {
  ArchiveIcon,
  ContactRoundIcon,
  FileSignatureIcon,
  FlagIcon,
  HandCoinsIcon,
  HardHatIcon,
  HouseIcon,
  KanbanIcon,
  KeyRoundIcon,
  DoorOpenIcon,
  LayoutDashboardIcon,
  LayoutGridIcon,
  type LucideIcon,
  MessageSquareWarningIcon,
  PhoneIncomingIcon,
  ShieldCheckIcon,
  SignpostIcon,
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
    subtitle: "Mayfair · Canary Wharf · Kensington",
    initials: "PR",
    tone: "info",
  },
  {
    id: "mayfair",
    name: "Head Office",
    subtitle: "Mayfair · W1K",
    initials: "HO",
    tone: "teal",
  },
  {
    id: "canary-wharf",
    name: "City Centre",
    subtitle: "Canary Wharf · E14",
    initials: "CC",
    tone: "violet",
  },
  {
    id: "kensington",
    name: "West End",
    subtitle: "Kensington · W8",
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
]

export function buildAgencyNavGroups(counts: {
  sales: number
  lettings: number
  boards: number
  archived: number
}): ShellNavGroup[] {
  return [
    {
      id: "sales",
      label: "Sales",
      icon: SignpostIcon,
      items: [
        { id: "sales-properties", label: "Properties", icon: HouseIcon, count: counts.sales },
        { id: "sales-pipeline", label: "Valuation pipeline", icon: KanbanIcon },
        { id: "sales-applicants", label: "Applicants", icon: UserSearchIcon },
        { id: "sales-offers", label: "Offers", icon: HandCoinsIcon, count: 3 },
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
      ],
    },
    section("maintenance", "Maintenance", WrenchIcon, 4),
    section("compliance", "Compliance", ShieldCheckIcon),
    section("tenancies", "Tenancies", FileSignatureIcon),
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
    section("keys", "Keys", KeyRoundIcon),
    section("complaints", "Complaints", MessageSquareWarningIcon),
  ]
}

function section(id: string, label: string, icon: LucideIcon, count?: number): ShellNavGroup {
  return { id, label, icon, items: [{ id, label, icon, count }] }
}
