import { Building2Icon, LayoutTemplateIcon, PlugIcon, QuoteIcon, UserRoundIcon } from "lucide-react"

import type { ShellNavGroup } from "@proply/ui/components/app-shell"

type AppraisalSettingsNavId =
  | "appraisal-settings-branch"
  | "appraisal-settings-pack-templates"
  | "appraisal-settings-valuers"
  | "appraisal-settings-testimonials"
  | "appraisal-settings-integrations"

const APPRAISAL_SETTINGS_PAGES: ReadonlyArray<{
  id: AppraisalSettingsNavId
  path: string
  label: string
}> = [
  { id: "appraisal-settings-branch", path: "/settings/appraisal-branch", label: "Branch rules" },
  {
    id: "appraisal-settings-pack-templates",
    path: "/settings/appraisal-pack-templates",
    label: "Pack templates",
  },
  {
    id: "appraisal-settings-valuers",
    path: "/settings/appraisal-valuers",
    label: "Valuer profiles",
  },
  {
    id: "appraisal-settings-testimonials",
    path: "/settings/appraisal-testimonials",
    label: "Testimonials",
  },
  {
    id: "appraisal-settings-integrations",
    path: "/settings/appraisal-integrations",
    label: "Data and ID providers",
  },
]

const ICONS = {
  "appraisal-settings-branch": Building2Icon,
  "appraisal-settings-pack-templates": LayoutTemplateIcon,
  "appraisal-settings-valuers": UserRoundIcon,
  "appraisal-settings-testimonials": QuoteIcon,
  "appraisal-settings-integrations": PlugIcon,
} as const

export const APPRAISAL_SETTINGS_NAV_GROUP: ShellNavGroup = {
  id: "settings-valuations",
  label: "Valuations",
  items: APPRAISAL_SETTINGS_PAGES.map((page) => ({
    id: page.id,
    label: page.label,
    icon: ICONS[page.id],
  })),
}

export function appraisalSettingsPageForPath(pathname: string) {
  return APPRAISAL_SETTINGS_PAGES.find((page) => pathname.startsWith(page.path)) ?? null
}

export function appraisalSettingsPathForNavId(navId: string): string | null {
  return APPRAISAL_SETTINGS_PAGES.find((page) => page.id === navId)?.path ?? null
}
