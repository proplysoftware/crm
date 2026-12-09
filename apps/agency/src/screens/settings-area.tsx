import {
  BellIcon,
  KeyRoundIcon,
  PaletteIcon,
  ShieldCheckIcon,
  UserRoundIcon,
  UsersIcon,
} from "lucide-react"
import type React from "react"
import type { ShellNavGroup } from "@proply/ui/components/app-shell"
import { AppearanceSettings } from "@proply/ui/components/appearance-settings"
import { DeveloperSettings } from "@proply/ui/components/developer-settings"
import { NotificationSettings } from "@proply/ui/components/notification-settings"
import { ProfileSettings } from "@proply/ui/components/profile-settings"
import { SecuritySettings } from "@proply/ui/components/security-settings"
import { TeamRoles } from "@proply/ui/components/team-roles"

export type SettingsSection =
  | "profile"
  | "appearance"
  | "notifications"
  | "security"
  | "team"
  | "developer"

export const SETTINGS_ROUTES: Record<SettingsSection, string> = {
  profile: "/settings/profile",
  appearance: "/settings/appearance",
  notifications: "/settings/notifications",
  security: "/settings/security",
  team: "/settings/team",
  developer: "/settings/developer",
}

export const SETTINGS_LABELS: Record<SettingsSection, string> = {
  profile: "Profile",
  appearance: "Appearance",
  notifications: "Notifications",
  security: "Security",
  team: "Members & Roles",
  developer: "API Keys & Webhooks",
}

export const SETTINGS_NAV_GROUPS: ShellNavGroup[] = [
  {
    id: "settings-account",
    label: "Account",
    items: [
      { id: "settings-profile", label: "Profile", icon: UserRoundIcon },
      { id: "settings-appearance", label: "Appearance", icon: PaletteIcon },
      { id: "settings-notifications", label: "Notifications", icon: BellIcon },
      { id: "settings-security", label: "Security", icon: ShieldCheckIcon },
    ],
  },
  {
    id: "settings-workspace",
    label: "Workspace",
    items: [
      { id: "settings-team", label: "Members & Roles", icon: UsersIcon },
      { id: "settings-developer", label: "API Keys & Webhooks", icon: KeyRoundIcon },
    ],
  },
]

export function settingsSectionFromPath(pathname: string): SettingsSection {
  if (pathname.startsWith("/settings/appearance")) return "appearance"
  if (pathname.startsWith("/settings/notifications")) return "notifications"
  if (pathname.startsWith("/settings/security")) return "security"
  if (pathname.startsWith("/settings/team")) return "team"
  if (pathname.startsWith("/settings/developer")) return "developer"
  return "profile"
}

export function settingsSectionFromNavId(navId: string): SettingsSection | null {
  switch (navId) {
    case "settings-profile":
      return "profile"
    case "settings-appearance":
      return "appearance"
    case "settings-notifications":
      return "notifications"
    case "settings-security":
      return "security"
    case "settings-team":
      return "team"
    case "settings-developer":
      return "developer"
    default:
      return null
  }
}

export interface SettingsAreaProps {
  section: SettingsSection
}

export function SettingsArea({ section }: SettingsAreaProps): React.ReactElement {
  if (section === "appearance") {
    return <AppearanceSettings embedded />
  }

  if (section === "notifications") {
    return <NotificationSettings embedded />
  }

  if (section === "security") {
    return <SecuritySettings embedded />
  }

  if (section === "team") {
    return <TeamRoles embedded />
  }

  if (section === "developer") {
    return <DeveloperSettings embedded />
  }

  return <ProfileSettings embedded />
}
