import {
  CheckCircle2Icon,
  GlobeIcon,
  HandCoinsIcon,
  PlugIcon,
  RefreshCwIcon,
  SendIcon,
  ShieldAlertIcon,
  ShieldCheckIcon,
  WebhookIcon,
} from "lucide-react"
import type React from "react"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"

import { Badge } from "@proply/ui/components/badge"
import { Button } from "@proply/ui/components/button"
import { Card, CardDescription, CardHeader, CardPanel, CardTitle } from "@proply/ui/components/card"
import { Connectors } from "@proply/ui/components/connectors"
import {
  DataTable,
  type DataTableColumnDef,
  DataTableColumnHeader,
} from "@proply/ui/components/data-table"
import { PageHeader } from "@proply/ui/components/page-header"
import { SplitCard } from "@proply/ui/components/split-card"
import { Tabs, TabsList, TabsPanel, TabsTab } from "@proply/ui/components/tabs"
import { toastManager } from "@proply/ui/components/toast"
import { UptimeBars } from "@proply/ui/components/uptime-bars"
import { type WebhookDelivery, WebhookInspector } from "@proply/ui/components/webhook-inspector"

import {
  ANALYTICS_CONFIG,
  INBOUND_WEBHOOK_ENDPOINT,
  INITIAL_INBOUND_DELIVERIES,
  INITIAL_OUTBOUND_DELIVERIES,
  INITIAL_REFERRALS,
  MARKETPLACE_ADAPTERS,
  OUTBOUND_WEBHOOK_ENDPOINT,
  PORTAL_UPTIME_SERVICES,
  REFERRAL_COMMISSION_PERIODS,
  type ReferralLifecycleStatus,
  type ReferralRecord,
} from "../data/platform-hubs"

export interface MarketplacePortalsScreenProps {
  branchId?: string
}

type HubTab = "marketplace" | "portals" | "webhooks" | "referrals"
type WebhookStream = "outbound" | "inbound"

const REDELIVERY_SETTLE_MS = 650

const formatGbp = (value: number): string =>
  new Intl.NumberFormat("en-GB", {
    style: "currency",
    currency: "GBP",
    maximumFractionDigits: 0,
  }).format(value)

const REFERRAL_STATUS_LABELS: Record<
  ReferralLifecycleStatus,
  { label: string; variant: "secondary" | "info" | "success" | "warning" | "error" }
> = {
  consent_requested: { label: "Consent requested", variant: "warning" },
  consented: { label: "Consented", variant: "info" },
  sent_to_partner: { label: "Sent to partner", variant: "info" },
  partner_accepted: { label: "Partner accepted", variant: "info" },
  completed: { label: "Completed", variant: "success" },
  commission_due: { label: "Commission due", variant: "warning" },
  commission_paid: { label: "Commission paid", variant: "success" },
  declined: { label: "Declined", variant: "error" },
}

const PORTAL_CHANNELS = [
  {
    id: "channel-a",
    name: "National Property Portal Feed A",
    mode: "Real-time REST push",
    activeListings: 412,
    optOuts: 6,
    lastSync: "2m ago",
    status: "Operational" as const,
  },
  {
    id: "channel-b",
    name: "UK Portal Feed B",
    mode: "Real-time JSON delta",
    activeListings: 408,
    optOuts: 10,
    lastSync: "4m ago",
    status: "Operational" as const,
  },
  {
    id: "channel-c",
    name: "Regional Portal Feed C",
    mode: "Scheduled 15m batch export",
    activeListings: 389,
    optOuts: 29,
    lastSync: "11m ago",
    status: "Degraded" as const,
  },
  {
    id: "channel-web",
    name: "Public Website Property Feed",
    mode: "Cached JSON/XML with NTS Material Info",
    activeListings: 418,
    optOuts: 0,
    lastSync: "Live edge cache",
    status: "Operational" as const,
  },
] as const

function triggerPortalResync(channelName: string) {
  toastManager.add({
    title: "Manual portal re-sync triggered",
    description: `Queued outbox delta push for ${channelName}.`,
    type: "success",
  })
}

function buildReferralColumns(
  onDispatchReferral: (referral: ReferralRecord) => void,
  onRecordConsent: (referral: ReferralRecord) => void,
): DataTableColumnDef<ReferralRecord>[] {
  return [
    {
      accessorKey: "reference",
      header: ({ column }) => <DataTableColumnHeader column={column} title="Referral Ref" />,
      cell: ({ row }) => (
        <div className="flex flex-col">
          <span className="font-mono font-medium text-xs">{row.original.reference}</span>
          <span className="text-[11px] text-muted-foreground">{row.original.updatedAt}</span>
        </div>
      ),
    },
    {
      accessorKey: "partyName",
      header: ({ column }) => <DataTableColumnHeader column={column} title="Client & Property" />,
      cell: ({ row }) => (
        <div className="flex flex-col">
          <span className="font-medium text-sm">{row.original.partyName}</span>
          <span className="text-muted-foreground text-xs">{row.original.propertyAddress}</span>
        </div>
      ),
    },
    {
      accessorKey: "categoryLabel",
      header: "Category & Partner Desk",
      cell: ({ row }) => (
        <div className="flex flex-col gap-0.5">
          <span className="font-medium text-xs">{row.original.categoryLabel}</span>
          <span className="text-muted-foreground text-xs">{row.original.partnerDesk}</span>
        </div>
      ),
    },
    {
      accessorKey: "gdprReferralConsent",
      header: "GDPR Consent",
      cell: ({ row }) =>
        row.original.gdprReferralConsent ? (
          <Badge size="sm" variant="success">
            <ShieldCheckIcon />
            referral_partners
          </Badge>
        ) : (
          <Badge size="sm" variant="error">
            <ShieldAlertIcon />
            Consent missing
          </Badge>
        ),
    },
    {
      accessorKey: "status",
      header: "Lifecycle",
      cell: ({ row }) => {
        const meta = REFERRAL_STATUS_LABELS[row.original.status]
        return (
          <Badge size="sm" variant={meta.variant}>
            {meta.label}
          </Badge>
        )
      },
    },
    {
      accessorKey: "commissionGbp",
      header: ({ column }) => <DataTableColumnHeader column={column} title="Office Fee" />,
      cell: ({ row }) => (
        <div className="flex flex-col items-end">
          <span className="font-medium text-sm tabular-nums">
            {formatGbp(row.original.commissionGbp)}
          </span>
          <span className="font-mono text-[10px] text-muted-foreground">
            {row.original.ledgerAccount}
          </span>
        </div>
      ),
    },
    {
      id: "actions",
      header: "Partner Dispatch",
      enableSorting: false,
      cell: ({ row }) => {
        const item = row.original
        if (!item.gdprReferralConsent) {
          return (
            <Button onClick={() => onRecordConsent(item)} size="xs" variant="outline">
              Record consent
            </Button>
          )
        }
        if (item.status === "consented") {
          return (
            <Button onClick={() => onDispatchReferral(item)} size="xs">
              <SendIcon />
              Dispatch
            </Button>
          )
        }
        return (
          <span className="inline-flex items-center gap-1 text-muted-foreground text-xs">
            <CheckCircle2Icon className="size-3.5 text-success" />
            Active
          </span>
        )
      },
    },
  ]
}

export function MarketplacePortalsScreen(
  _props: MarketplacePortalsScreenProps,
): React.ReactElement {
  const [activeTab, setActiveTab] = useState<HubTab>("marketplace")
  const [webhookStream, setWebhookStream] = useState<WebhookStream>("outbound")
  const [outboundDeliveries, setOutboundDeliveries] = useState<WebhookDelivery[]>(
    INITIAL_OUTBOUND_DELIVERIES,
  )
  const [inboundDeliveries, setInboundDeliveries] = useState<WebhookDelivery[]>(
    INITIAL_INBOUND_DELIVERIES,
  )
  const [referrals, setReferrals] = useState<ReferralRecord[]>(INITIAL_REFERRALS)
  const timersRef = useRef<number[]>([])

  useEffect(() => {
    const timers = timersRef.current
    return () => {
      for (const timerId of timers) {
        window.clearTimeout(timerId)
      }
    }
  }, [])

  const connectedAdaptersCount = MARKETPLACE_ADAPTERS.filter((app) => app.connected).length
  const consentedReferralsCount = referrals.filter((item) => item.gdprReferralConsent).length

  const handleRedeliver = useCallback(
    (delivery: WebhookDelivery) => {
      const replayId = `${delivery.id}-retry-${Date.now()}`
      const pendingEntry: WebhookDelivery = {
        ...delivery,
        id: replayId,
        status: "pending",
        latencyMs: undefined,
        sentAt: new Date().toISOString(),
        attempt: delivery.attempt + 1,
        redeliveryOf: delivery.id,
      }

      const updateList = webhookStream === "outbound" ? setOutboundDeliveries : setInboundDeliveries

      updateList((current) => [pendingEntry, ...current])

      const timerId = window.setTimeout(() => {
        updateList((current) =>
          current.map((item) =>
            item.id === replayId
              ? {
                  ...item,
                  status: 200,
                  latencyMs: 118,
                  response: {
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify(
                      { received: true, replayedFrom: delivery.id, verified: true },
                      null,
                      2,
                    ),
                  },
                }
              : item,
          ),
        )
        toastManager.add({
          title: "Webhook redelivered",
          description: `${delivery.event} returned HTTP 200 in 118 ms.`,
          type: "success",
        })
      }, REDELIVERY_SETTLE_MS)

      timersRef.current.push(timerId)
    },
    [webhookStream],
  )

  const handleDispatchReferral = useCallback((referral: ReferralRecord) => {
    if (!referral.gdprReferralConsent) {
      toastManager.add({
        title: "GDPR referral_partners consent required",
        description: `Partner dispatch blocked for ${referral.partyName} until active consent is recorded.`,
        type: "error",
      })
      return
    }
    setReferrals((current) =>
      current.map((item) =>
        item.id === referral.id
          ? { ...item, status: "sent_to_partner", updatedAt: "Just now" }
          : item,
      ),
    )
    toastManager.add({
      title: "Consented referral dispatched",
      description: `${referral.reference} sent to ${referral.partnerDesk}. Receivable mapped to office_account.`,
      type: "success",
    })
  }, [])

  const handleRecordConsent = useCallback((referral: ReferralRecord) => {
    setReferrals((current) =>
      current.map((item) =>
        item.id === referral.id
          ? {
              ...item,
              gdprReferralConsent: true,
              consentRecordedAt: "10 Dec 2026",
              status: "consented",
              updatedAt: "Just now",
            }
          : item,
      ),
    )
    toastManager.add({
      title: "GDPR referral_partners consent logged",
      description: `${referral.partyName} is now cleared for partner handoff.`,
      type: "success",
    })
  }, [])

  const referralColumns = useMemo(
    () => buildReferralColumns(handleDispatchReferral, handleRecordConsent),
    [handleDispatchReferral, handleRecordConsent],
  )

  return (
    <div className="flex flex-col gap-6 p-6">
      <PageHeader
        actions={
          <Button
            onClick={() => triggerPortalResync("All active UK portal feeds")}
            size="sm"
            variant="outline"
          >
            <RefreshCwIcon />
            Force portal sync
          </Button>
        }
        badge={
          <div className="flex items-center gap-1.5">
            <Badge size="sm" variant="success">
              {connectedAdaptersCount} of {MARKETPLACE_ADAPTERS.length} adapters active
            </Badge>
            <Badge size="sm" variant="info">
              Graceful fallback verified
            </Badge>
          </div>
        }
        description="Pluggable UK adapter marketplace, 90-day portal syndication uptime, CloudEvents webhook inspector and GDPR-gated referral ledger."
        title="Portals, Marketplace & Webhooks"
      />

      <Tabs onValueChange={(value) => setActiveTab(value as HubTab)} value={activeTab}>
        <TabsList>
          <TabsTab value="marketplace">
            <PlugIcon className="size-3.5" />
            Integration Marketplace
          </TabsTab>
          <TabsTab value="portals">
            <GlobeIcon className="size-3.5" />
            Portals & Uptime
          </TabsTab>
          <TabsTab value="webhooks">
            <WebhookIcon className="size-3.5" />
            Webhooks Inspector
          </TabsTab>
          <TabsTab value="referrals">
            <HandCoinsIcon className="size-3.5" />
            Referral Network
          </TabsTab>
        </TabsList>

        <TabsPanel className="mt-4 flex flex-col gap-4" value="marketplace">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border bg-card px-4 py-3 text-xs">
            <div className="flex items-center gap-2">
              <ShieldCheckIcon className="size-4 text-success" />
              <span className="font-medium text-foreground">Graceful Degradation Invariant</span>
              <span className="text-muted-foreground">
                Every adapter is opt-in. Disabled connections fall back cleanly to manual branch
                workflows with zero core throws.
              </span>
            </div>
            <Badge size="sm" variant="outline">
              10 typed adapter categories
            </Badge>
          </div>

          <div className="overflow-hidden rounded-2xl border">
            <Connectors
              apps={MARKETPLACE_ADAPTERS}
              className="h-[680px]"
              description="Scoped to Organisation or Branch with live capability health checks and verified inbound ingress."
              title="Integration Marketplace"
            />
          </div>
        </TabsPanel>

        <TabsPanel className="mt-4 flex flex-col gap-6" value="portals">
          <div className="grid gap-6 xl:grid-cols-12">
            <div className="xl:col-span-7">
              <UptimeBars
                className="max-w-none"
                days={90}
                endDate={ANALYTICS_CONFIG.endDateIso}
                locale={ANALYTICS_CONFIG.locale}
                services={PORTAL_UPTIME_SERVICES}
              />
            </div>

            <div className="flex flex-col gap-4 xl:col-span-5">
              <Card>
                <CardHeader className="border-b">
                  <CardTitle>Portal Syndication Channels</CardTitle>
                  <CardDescription>
                    Per-branch channel configuration with canonical property-type mapping and
                    opt-out governance.
                  </CardDescription>
                </CardHeader>
                <CardPanel className="flex flex-col gap-3">
                  {PORTAL_CHANNELS.map((channel) => (
                    <div
                      className="flex flex-col gap-2 rounded-xl border bg-muted/20 p-3"
                      key={channel.id}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium text-sm">{channel.name}</span>
                        <Badge
                          size="sm"
                          variant={channel.status === "Operational" ? "success" : "warning"}
                        >
                          {channel.status}
                        </Badge>
                      </div>
                      <span className="text-muted-foreground text-xs">{channel.mode}</span>
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
                        <div className="flex items-center gap-3 text-muted-foreground tabular-nums">
                          <span>{channel.activeListings} live</span>
                          <span>{channel.optOuts} opted out</span>
                          <span>Synced {channel.lastSync}</span>
                        </div>
                        <Button
                          onClick={() => triggerPortalResync(channel.name)}
                          size="xs"
                          variant="outline"
                        >
                          <RefreshCwIcon />
                          Re-sync
                        </Button>
                      </div>
                    </div>
                  ))}
                </CardPanel>
              </Card>
            </div>
          </div>
        </TabsPanel>

        <TabsPanel className="mt-4 flex flex-col gap-4" value="webhooks">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border bg-card px-4 py-3">
            <div className="flex flex-col gap-0.5">
              <span className="font-medium text-sm">
                {webhookStream === "outbound"
                  ? "Outbound CloudEvents 1.0 Deliveries"
                  : "Verified Inbound Partner Webhook Ingress"}
              </span>
              <span className="text-muted-foreground text-xs">
                {webhookStream === "outbound"
                  ? "Signed with X-Proply-Signature HMAC-SHA256 and 5-minute replay window."
                  : "Deduplicated by Idempotency-Key and decoded once through @proply/contracts schemas."}
              </span>
            </div>
            <div className="flex items-center gap-1 rounded-lg bg-muted p-0.5">
              <Button
                onClick={() => setWebhookStream("outbound")}
                size="xs"
                variant={webhookStream === "outbound" ? "secondary" : "ghost"}
              >
                Outbound CloudEvents
              </Button>
              <Button
                onClick={() => setWebhookStream("inbound")}
                size="xs"
                variant={webhookStream === "inbound" ? "secondary" : "ghost"}
              >
                Inbound Partner Ingress
              </Button>
            </div>
          </div>

          <WebhookInspector
            className="max-w-none"
            deliveries={webhookStream === "outbound" ? outboundDeliveries : inboundDeliveries}
            endpoint={
              webhookStream === "outbound" ? OUTBOUND_WEBHOOK_ENDPOINT : INBOUND_WEBHOOK_ENDPOINT
            }
            key={webhookStream}
            onRedeliver={handleRedeliver}
          />
        </TabsPanel>

        <TabsPanel className="mt-4 flex flex-col gap-6" value="referrals">
          <div className="grid gap-6 xl:grid-cols-12">
            <div className="xl:col-span-4">
              <SplitCard
                className="h-full max-w-none"
                defaultPeriod="month"
                format={formatGbp}
                good="up"
                periods={REFERRAL_COMMISSION_PERIODS}
                title="Office referral commission"
              />
            </div>

            <Card className="xl:col-span-8">
              <CardHeader className="border-b">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <CardTitle>Client Accounting Isolation & GDPR Guards</CardTitle>
                    <CardDescription>
                      Strict ARLA / CMP separation guarantees referral commission never commingles
                      with client or deposit funds.
                    </CardDescription>
                  </div>
                  <Badge size="sm" variant="success">
                    {consentedReferralsCount} of {referrals.length} GDPR cleared
                  </Badge>
                </div>
              </CardHeader>
              <CardPanel className="grid gap-4 sm:grid-cols-3">
                <div className="rounded-xl border bg-muted/20 p-4">
                  <span className="text-muted-foreground text-xs">Target Ledger Account</span>
                  <p className="mt-1 font-mono font-semibold text-base">office_account</p>
                  <span className="mt-1 block text-muted-foreground text-xs">
                    Never posted to client_account or deposit_account
                  </span>
                </div>
                <div className="rounded-xl border bg-muted/20 p-4">
                  <span className="text-muted-foreground text-xs">Hard Dispatch Gate</span>
                  <p className="mt-1 font-mono font-semibold text-base">referral_partners</p>
                  <span className="mt-1 block text-muted-foreground text-xs">
                    Active GDPR consent mandatory before partner handoff
                  </span>
                </div>
                <div className="rounded-xl border bg-muted/20 p-4">
                  <span className="text-muted-foreground text-xs">Commission Pipeline</span>
                  <p className="mt-1 font-semibold text-base tabular-nums">
                    {formatGbp(referrals.reduce((sum, item) => sum + item.commissionGbp, 0))}
                  </p>
                  <span className="mt-1 block text-muted-foreground text-xs">
                    Across {referrals.length} tracked branch referrals
                  </span>
                </div>
              </CardPanel>
            </Card>
          </div>

          <section aria-label="Consented referral register" className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-heading font-semibold text-base tracking-tight">
                  Consented Referral Register
                </h2>
                <p className="text-muted-foreground text-xs">
                  Ancillary referrals gated on GDPR referral_partners consent with receivables
                  tracked to office_account.
                </p>
              </div>
              <Badge size="sm" variant="outline">
                office_account receivables only
              </Badge>
            </div>

            <DataTable columns={referralColumns} data={referrals} getRowId={(row) => row.id} />
          </section>
        </TabsPanel>
      </Tabs>
    </div>
  )
}
