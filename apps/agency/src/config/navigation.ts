import {
  ArchiveIcon,
  BriefcaseIcon,
  Building2Icon,
  CalendarDaysIcon,
  ClipboardCheckIcon,
  FileTextIcon,
  FlagIcon,
  HandshakeIcon,
  HomeIcon,
  InboxIcon,
  KeyRoundIcon,
  LandmarkIcon,
  SettingsIcon,
  ShieldCheckIcon,
  UsersIcon,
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
  { id: "today", label: "Today", icon: HomeIcon },
  { id: "enquiries", label: "Enquiries", icon: InboxIcon, count: 5 },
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
      items: [
        { id: "sales-properties", label: "Properties", icon: Building2Icon, count: counts.sales },
        { id: "sales-applicants", label: "Applicants", icon: UsersIcon },
        { id: "sales-offers", label: "Offers", icon: HandshakeIcon, count: 3 },
      ],
    },
    {
      id: "lettings",
      label: "Lettings",
      items: [
        {
          id: "lettings-properties",
          label: "Properties",
          icon: KeyRoundIcon,
          count: counts.lettings,
        },
        { id: "lettings-tenancies", label: "Tenancies", icon: ClipboardCheckIcon },
        { id: "lettings-issues", label: "Maintenance", icon: WrenchIcon, count: 4 },
      ],
    },
    {
      id: "portfolio",
      label: "Operations",
      items: [
        { id: "boards", label: "Board Status", icon: FlagIcon, count: counts.boards },
        { id: "contacts", label: "Contacts", icon: BriefcaseIcon },
        { id: "diary", label: "Diary", icon: CalendarDaysIcon },
        { id: "accounts", label: "Accounts", icon: LandmarkIcon },
        { id: "documents", label: "Documents", icon: FileTextIcon },
        { id: "compliance", label: "Compliance", icon: ShieldCheckIcon },
        { id: "archived", label: "Archived", icon: ArchiveIcon, count: counts.archived },
        { id: "settings", label: "Settings", icon: SettingsIcon },
      ],
    },
  ]
}
