import {
  BellIcon,
  CreditCardIcon,
  KeyRoundIcon,
  PaletteIcon,
  PlugIcon,
  Settings2Icon,
  ShieldCheckIcon,
  UserRoundIcon,
  UsersIcon,
} from "lucide-react"
import type React from "react"
import type { ShellNavGroup } from "@proply/ui/components/app-shell"
import { AppearanceSettings } from "@proply/ui/components/appearance-settings"
import { Connectors } from "@proply/ui/components/connectors"
import { DeveloperSettings } from "@proply/ui/components/developer-settings"
import { NotificationSettings } from "@proply/ui/components/notification-settings"
import { ProfileSettings } from "@proply/ui/components/profile-settings"
import { SecuritySettings } from "@proply/ui/components/security-settings"
import { SettingsAndPlans } from "@proply/ui/components/settings-and-plans"
import { useTheme } from "@proply/ui/hooks/use-theme"
import { TeamRoles } from "@proply/ui/components/team-roles"

import { APPRAISAL_SETTINGS_NAV_GROUP } from "./appraisal-settings/nav"

export type SettingsSection =
  | "profile"
  | "appearance"
  | "notifications"
  | "security"
  | "general"
  | "team"
  | "billing"
  | "integrations"
  | "developer"

export const SETTINGS_ROUTES: Record<SettingsSection, string> = {
  profile: "/settings/profile",
  appearance: "/settings/appearance",
  notifications: "/settings/notifications",
  security: "/settings/security",
  general: "/settings/general",
  team: "/settings/team",
  billing: "/settings/billing",
  integrations: "/settings/integrations",
  developer: "/settings/developer",
}

export const SETTINGS_LABELS: Record<SettingsSection, string> = {
  profile: "Profile",
  appearance: "Appearance",
  notifications: "Notifications",
  security: "Security",
  general: "General",
  team: "Members & Roles",
  billing: "Billing",
  integrations: "Integrations",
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
      { id: "settings-general", label: "General", icon: Settings2Icon },
      { id: "settings-team", label: "Members & Roles", icon: UsersIcon },
      { id: "settings-billing", label: "Billing", icon: CreditCardIcon },
      { id: "settings-integrations", label: "Integrations", icon: PlugIcon },
      { id: "settings-developer", label: "API Keys & Webhooks", icon: KeyRoundIcon },
    ],
  },
  APPRAISAL_SETTINGS_NAV_GROUP,
]

export function settingsSectionFromPath(pathname: string): SettingsSection {
  if (pathname.startsWith("/settings/appearance")) return "appearance"
  if (pathname.startsWith("/settings/notifications")) return "notifications"
  if (pathname.startsWith("/settings/security")) return "security"
  if (pathname.startsWith("/settings/general")) return "general"
  if (pathname.startsWith("/settings/team")) return "team"
  if (pathname.startsWith("/settings/billing")) return "billing"
  if (pathname.startsWith("/settings/integrations")) return "integrations"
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
    case "settings-general":
      return "general"
    case "settings-team":
      return "team"
    case "settings-billing":
      return "billing"
    case "settings-integrations":
      return "integrations"
    case "settings-developer":
      return "developer"
    default:
      return null
  }
}

const PROPLY_WORKSPACE = {
  domain: "proply.app",
  workspace: { name: "Proply", slug: "proply", region: "eu-central" },
} as const

const APPEARANCE_DEFAULTS = {
  accent: "indigo",
  density: "default",
  textSize: 14,
  reduceMotion: false,
  sidebarIcons: true,
} as const

export interface SettingsAreaProps {
  section: SettingsSection
}

export function SettingsArea({ section }: SettingsAreaProps): React.ReactElement {
  if (section === "appearance") {
    return <AppearanceRoute />
  }

  if (section === "notifications") {
    return <NotificationSettings embedded />
  }

  if (section === "security") {
    return <SecuritySettings embedded />
  }

  if (section === "general" || section === "billing") {
    return (
      <SettingsAndPlans
        key={section}
        defaultTab={section === "general" ? "workspace" : "billing"}
        domain={PROPLY_WORKSPACE.domain}
        embedded
        workspace={PROPLY_WORKSPACE.workspace}
      />
    )
  }

  if (section === "integrations") {
    return <Connectors embedded />
  }

  if (section === "team") {
    return <TeamRoles embedded />
  }

  if (section === "developer") {
    return <DeveloperSettings embedded />
  }

  return <ProfileSettings embedded />
}

function AppearanceRoute(): React.ReactElement {
  const { preference, setPreference } = useTheme()
  return (
    <AppearanceSettings
      defaultPrefs={{ ...APPEARANCE_DEFAULTS, theme: preference }}
      embedded
      onChange={(prefs) => setPreference(prefs.theme)}
    />
  )
}
