import type {
  CapabilityState,
  MarketCapability,
  VerificationProviderName,
  VerificationProviderState,
} from "@proply/contracts/appraisal"
import { useQuery } from "@tanstack/react-query"
import { BookOpenIcon } from "lucide-react"
import type React from "react"

import { Badge } from "@proply/ui/components/badge"
import { Button } from "@proply/ui/components/button"
import { ErrorAlert } from "@proply/ui/components/instruction-error-alert"
import { PageHeader } from "@proply/ui/components/page-header"
import { SettingsSection } from "@proply/ui/components/settings-section"
import { Skeleton } from "@proply/ui/components/skeleton"
import { StatusPill } from "@proply/ui/components/status-dot"

import { capabilitiesQuery } from "../instructions/queries"
import { describeError } from "../instructions/shared/errors"
import { formatDateTime } from "../instructions/shared/format"
import {
  MARKET_CAPABILITY_LABELS,
  PROVIDER_LABELS,
  VERIFICATION_USE_LABELS,
} from "../instructions/shared/labels"
import { docsLink } from "../instructions/shared/navigation"
import { SETTINGS_PAGE_CLASS } from "./layout"

const DOCS_PATHS = {
  marketData: "/integrations/market-data/",
  identityProviders: "/integrations/identity-providers/",
} as const

const MARKET_ORDER: ReadonlyArray<MarketCapability> = [
  "own_market_history",
  "geocode",
  "address_lookup",
  "sold_prices",
  "house_price_index",
  "epc",
  "planning_constraints",
  "broadband_mobile",
  "asking_market",
  "competitor_listings",
  "council_tax_band",
]

const MARKET_SETUP: Record<MarketCapability, string> = {
  own_market_history: "Always on. Uses your own completed sales and lets.",
  geocode: "On by default. Set POSTCODES_IO_BASE_URL to use your own server.",
  address_lookup: "Set IDEAL_POSTCODES_API_KEY or OS_PLACES_API_KEY.",
  sold_prices: "Set MARKET_DATA_PPD_POSTCODE_AREAS, for example SW,W,NW.",
  house_price_index: "Set MARKET_DATA_HPI_ENABLED to true.",
  epc: "Set EPC_API_TOKEN from your GOV.UK One Login account.",
  planning_constraints: "Set MARKET_DATA_PLANNING_ENABLED to true. England only.",
  broadband_mobile: "Set OFCOM_BROADBAND_API_KEY and OFCOM_MOBILE_API_KEY.",
  asking_market: "Set PROPERTYDATA_API_KEY. Paid service.",
  competitor_listings: "No provider yet. Record competitor listings by hand.",
  council_tax_band: "No official source. Enter bands by hand.",
}

const PROVIDER_ORDER: ReadonlyArray<VerificationProviderName> = ["manual", "didit", "trustid"]

const PROVIDER_SETUP: Record<VerificationProviderName, string> = {
  manual: "Always on. Staff upload evidence and record the outcome.",
  didit: "Set DIDIT_API_KEY, DIDIT_WEBHOOK_SECRET and DIDIT_WORKFLOW_ID.",
  trustid:
    "Set TRUSTID_BASE_URL, TRUSTID_API_KEY, TRUSTID_USERNAME, TRUSTID_PASSWORD and TRUSTID_BRANCH_ID.",
}

function marketStatus(state: CapabilityState | undefined) {
  if (!state || !state.enabled) return { label: "Off", tone: "neutral" as const }
  if (state.lastError) return { label: "Failing", tone: "warning" as const }
  return { label: "On", tone: "success" as const }
}

function DocsButton({ path }: { path: string }) {
  const href = docsLink(path)
  if (!href) return null
  return (
    <Button render={<a href={href} rel="noreferrer" target="_blank" />} size="xs" variant="outline">
      <BookOpenIcon />
      Setup guide
    </Button>
  )
}

export function IntegrationsScreen() {
  const capabilities = useQuery(capabilitiesQuery)

  if (capabilities.isError) {
    const error = describeError(capabilities.error)
    return (
      <div className={SETTINGS_PAGE_CLASS}>
        <ErrorAlert
          message={error.message}
          onRetry={() => void capabilities.refetch()}
          title={error.title}
        />
      </div>
    )
  }

  const data = capabilities.data

  return (
    <div className={SETTINGS_PAGE_CLASS}>
      <PageHeader
        description="Optional services set by your installer in the server's .env file. Anything off falls back to manual entry."
        title="Data and ID providers"
      />

      <SettingsSection action={<DocsButton path={DOCS_PATHS.marketData} />} title="Market data">
        {data ? (
          <ul className="divide-y rounded-xl border">
            {MARKET_ORDER.map((capability) => {
              const state = data.market.find((item) => item.capability === capability)
              const status = marketStatus(state)
              return (
                <CapabilityRow
                  detail={
                    state?.lastError
                      ? `Last error: ${state.lastError}`
                      : state?.lastSuccessAt
                        ? `Last worked ${formatDateTime(state.lastSuccessAt)}`
                        : null
                  }
                  hint={state?.enabled ? null : MARKET_SETUP[capability]}
                  key={capability}
                  label={MARKET_CAPABILITY_LABELS[capability]}
                  provider={state?.provider ?? null}
                  status={status}
                />
              )
            })}
          </ul>
        ) : (
          <Skeleton className="h-64 w-full" />
        )}
      </SettingsSection>

      <SettingsSection
        action={<DocsButton path={DOCS_PATHS.identityProviders} />}
        description="Didit is not certified for Right to Rent. TrustID is."
        title="Identity and AML"
      >
        {data ? (
          <ul className="divide-y rounded-xl border">
            {PROVIDER_ORDER.map((provider) => {
              const state: VerificationProviderState | undefined = data.verification.find(
                (item) => item.provider === provider,
              )
              const enabled = provider === "manual" || (state?.enabled ?? false)
              return (
                <CapabilityRow
                  badges={(state?.certifiedFor ?? []).map((use) => (
                    <Badge key={use} size="sm" variant="secondary">
                      {VERIFICATION_USE_LABELS[use]}
                    </Badge>
                  ))}
                  hint={enabled ? null : PROVIDER_SETUP[provider]}
                  key={provider}
                  label={PROVIDER_LABELS[provider]}
                  provider={null}
                  status={
                    enabled ? { label: "On", tone: "success" } : { label: "Off", tone: "neutral" }
                  }
                />
              )
            })}
          </ul>
        ) : (
          <Skeleton className="h-32 w-full" />
        )}
      </SettingsSection>

      <SettingsSection title="Messages to owners">
        {data ? (
          <ul className="divide-y rounded-xl border">
            <CapabilityRow
              hint={
                data.emailEnabled
                  ? null
                  : "Set the email adapter variables. Until then, copy links by hand."
              }
              label="Email"
              provider={null}
              status={
                data.emailEnabled
                  ? { label: "On", tone: "success" }
                  : { label: "Off", tone: "neutral" }
              }
            />
            <CapabilityRow
              hint={
                data.smsEnabled
                  ? null
                  : "Set the SMS adapter variables. Until then, copy links by hand."
              }
              label="Text messages"
              provider={null}
              status={
                data.smsEnabled
                  ? { label: "On", tone: "success" }
                  : { label: "Off", tone: "neutral" }
              }
            />
          </ul>
        ) : (
          <Skeleton className="h-20 w-full" />
        )}
      </SettingsSection>
    </div>
  )
}

function CapabilityRow({
  label,
  status,
  provider,
  detail,
  hint,
  badges,
}: {
  label: string
  status: { label: string; tone: "neutral" | "success" | "warning" }
  provider: string | null
  detail?: string | null
  hint: string | null
  badges?: React.ReactNode
}) {
  return (
    <li className="flex flex-wrap items-start justify-between gap-3 px-4 py-3">
      <div className="flex min-w-0 flex-col gap-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-medium text-sm">{label}</span>
          {provider && <span className="text-muted-foreground text-xs">{provider}</span>}
          {badges}
        </div>
        {detail && <span className="text-muted-foreground text-xs">{detail}</span>}
        {hint && <span className="text-pretty text-muted-foreground text-xs">{hint}</span>}
      </div>
      <StatusPill label={status.label} tone={status.tone} />
    </li>
  )
}
