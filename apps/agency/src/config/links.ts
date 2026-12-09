import { BookOpenIcon } from "lucide-react"

import type { ShellMenuLink } from "@proply/ui/components/app-shell"

function parseUrl(value: string | undefined): string | null {
  if (!value || !URL.canParse(value)) return null
  return value
}

const docsUrl = parseUrl(import.meta.env.VITE_DOCS_URL)

export const AGENCY_MENU_LINKS: ShellMenuLink[] = docsUrl
  ? [{ label: "Documentation", href: docsUrl, icon: BookOpenIcon }]
  : []
