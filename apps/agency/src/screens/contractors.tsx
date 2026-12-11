import {
  ArrowUpRightIcon,
  BriefcaseIcon,
  CheckCircle2Icon,
  ClipboardPlusIcon,
  EllipsisIcon,
  EyeIcon,
  GlobeIcon,
  LockIcon,
  PlusIcon,
  PoundSterlingIcon,
  ShieldAlertIcon,
  ShieldCheckIcon,
  StarIcon,
  WrenchIcon,
} from "lucide-react"
import type React from "react"
import { useCallback, useMemo, useState } from "react"
import { Avatar, AvatarFallback } from "@proply/ui/components/avatar"
import { Badge } from "@proply/ui/components/badge"
import { Button } from "@proply/ui/components/button"
import { ConfirmDialog } from "@proply/ui/components/confirm-dialog"
import {
  DataTable,
  type DataTableColumnDef,
  DataTableColumnHeader,
  type SortingState,
} from "@proply/ui/components/data-table"
import {
  Dialog,
  DialogClose,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "@proply/ui/components/dialog"
import { Field, FieldLabel } from "@proply/ui/components/field"
import { FilterBar, type FilterTabOption } from "@proply/ui/components/filter-bar"
import { Input } from "@proply/ui/components/input"
import {
  Menu,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuPopup,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuTrigger,
} from "@proply/ui/components/menu"
import { PageHeader } from "@proply/ui/components/page-header"
import { RecordDrawer, RecordMetaGrid, RecordSection } from "@proply/ui/components/record-drawer"
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "@proply/ui/components/select"
import { StatBand, type StatBandItem } from "@proply/ui/components/stat-band"
import { StatusDot, StatusPill } from "@proply/ui/components/status-dot"
import { Textarea } from "@proply/ui/components/textarea"
import { toastManager } from "@proply/ui/components/toast"
import { cn } from "@proply/ui/lib/utils"
import {
  CONTRACTOR_TRADES,
  type ContractorRecord,
  type ContractorTrade,
  type ContractorVisibility,
  INSURANCE_STATUS_META,
  JOB_STATUS_TONE,
  PAYMENT_TERMS_OPTIONS,
  type PaymentTerms,
  PROFESSIONAL_SERVICE_TRADES,
} from "../data/contractors"
import { BRANCH_LABELS, type BranchId } from "../data/people"
import { formatPence } from "../data/properties"
import { useAgencyWorkflows } from "../state/agency-store"

export interface ContractorsScreenProps {
  branchId: string
  onOpenContractor?: (contractorId: string) => void
}

const PENCE_PER_POUND = 100
const DEFAULT_CALLOUT_POUNDS = 85
const DEFAULT_HOURLY_POUNDS = 75
const CONTRACTOR_REF_BASE = 240
const WORKS_ORDER_REF_BASE = 8860
const REFERENCE_DATE_LABEL = "09 Dec 2026"

const VISIBILITY_FILTER_OPTIONS = [
  { value: "all", label: "All visibility" },
  { value: "public", label: "Public (Agency-wide)" },
  { value: "private", label: "My Contacts" },
] as const

const MANAGED_PROPERTY_OPTIONS = [
  "14 Mount Street, Mayfair",
  "28 Kensington Park Road",
  "Apt 412, Wardian East Tower",
  "7B Holland Park Mews",
  "35 Narrow Street, Limehouse",
  "Flat 9, 44 Grosvenor Hill",
  "18B Pan Peninsula Square",
  "62 Abingdon Road",
  "104 Westferry Road",
] as const

function resolveBranchId(branchId: string): BranchId {
  if (branchId === "canary-wharf" || branchId === "kensington") {
    return branchId
  }
  return "mayfair"
}

function deriveCompanyInitials(company: string): string {
  const words = company
    .trim()
    .split(/\s+/)
    .filter((word) => word.length > 0)
  const first = words[0]?.[0] ?? "C"
  const second = words[1]?.[0] ?? words[0]?.[1] ?? "O"
  return `${first}${second}`.toUpperCase()
}

function isContractorTrade(value: string | null): value is ContractorTrade {
  return value !== null && CONTRACTOR_TRADES.some((trade) => trade === value)
}

function isPaymentTerms(value: string | null): value is PaymentTerms {
  return value !== null && PAYMENT_TERMS_OPTIONS.some((term) => term === value)
}

function buildContractorColumns(params: {
  onSelect: (id: string) => void
  onOpenFullCase?: (id: string) => void
  onTogglePreferred: (contractor: ContractorRecord) => void
  onOpenWorksOrder: (contractor: ContractorRecord) => void
  onRequestPayInvoices: (contractor: ContractorRecord) => void
}): DataTableColumnDef<ContractorRecord>[] {
  const { onSelect, onOpenFullCase, onTogglePreferred, onOpenWorksOrder, onRequestPayInvoices } =
    params
  return [
    {
      accessorKey: "companyName",
      header: ({ column }) => <DataTableColumnHeader column={column} title="Company & Contact" />,
      cell: ({ row }) => {
        const contractor = row.original
        return (
          <div className="flex min-w-56 items-center gap-3">
            <Avatar className="size-8 shrink-0">
              <AvatarFallback className="text-xs font-medium">{contractor.initials}</AvatarFallback>
            </Avatar>
            <div className="flex min-w-0 flex-col">
              <div className="flex items-center gap-1.5">
                <span className="truncate font-medium text-foreground">
                  {contractor.companyName}
                </span>
                {contractor.preferred && (
                  <StarIcon className="size-3.5 shrink-0 fill-amber-400 text-amber-500" />
                )}
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-muted-foreground text-xs">
                <span className="truncate">{contractor.contactName}</span>
                <span className="shrink-0 tabular-nums">{contractor.phone}</span>
              </div>
            </div>
          </div>
        )
      },
    },
    {
      accessorKey: "trade",
      header: ({ column }) => <DataTableColumnHeader column={column} title="Trade & Scope" />,
      cell: ({ row }) => {
        const contractor = row.original
        return (
          <div className="flex flex-col gap-1">
            <span className="font-medium text-foreground text-xs">{contractor.trade}</span>
            <span className="inline-flex items-center gap-1 text-muted-foreground text-[11px]">
              {contractor.visibility === "public" ? (
                <GlobeIcon className="size-3" />
              ) : (
                <LockIcon className="size-3" />
              )}
              {contractor.visibility === "public" ? "Agency-wide" : "My Contacts"}
            </span>
          </div>
        )
      },
    },
    {
      accessorKey: "insuranceStatus",
      header: "Accreditation & PLI",
      cell: ({ row }) => {
        const contractor = row.original
        const meta = INSURANCE_STATUS_META[contractor.insuranceStatus]
        return (
          <div className="flex flex-col gap-0.5">
            <span className="font-medium text-foreground text-xs">
              {contractor.accreditationRef}
            </span>
            <div className="flex items-center gap-2">
              <StatusDot label={meta.label} tone={meta.tone} />
              <span className="text-muted-foreground text-[11px] tabular-nums">
                {contractor.insuranceExpiry}
              </span>
            </div>
          </div>
        )
      },
    },
    {
      accessorKey: "hourlyRatePence",
      header: ({ column }) => <DataTableColumnHeader column={column} title="Rates & Terms" />,
      cell: ({ row }) => {
        const contractor = row.original
        return (
          <div className="flex flex-col gap-0.5 tabular-nums">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 font-medium text-foreground text-xs">
              {contractor.callOutFeePence > 0 && (
                <span>{formatPence(contractor.callOutFeePence)} call-out</span>
              )}
              <span>{formatPence(contractor.hourlyRatePence)}/hr</span>
            </div>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-muted-foreground text-[11px]">
              <span>{contractor.paymentTerms}</span>
              <span>{contractor.vatRegistered ? "VAT reg" : "No VAT"}</span>
            </div>
          </div>
        )
      },
    },
    {
      accessorKey: "unpaidBalancePence",
      header: ({ column }) => <DataTableColumnHeader column={column} title="Ledger & WOs" />,
      cell: ({ row }) => {
        const contractor = row.original
        return (
          <div className="flex flex-col tabular-nums">
            <span className="font-medium text-foreground text-xs">
              {contractor.unpaidBalancePence > 0
                ? formatPence(contractor.unpaidBalancePence)
                : "£0 unpaid"}
            </span>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-muted-foreground text-[11px]">
              <span>{contractor.activeWorksOrders} active WOs</span>
              <span>{contractor.unpaidInvoicesCount} unpaid</span>
            </div>
          </div>
        )
      },
    },
    {
      id: "actions",
      header: "",
      cell: ({ row }) => {
        const contractor = row.original
        return (
          <div className="flex items-center justify-end gap-1">
            <Button
              aria-label={`Quick peek ${contractor.companyName}`}
              onClick={(event) => {
                event.stopPropagation()
                onSelect(contractor.id)
              }}
              size="icon-sm"
              variant="ghost"
            >
              <EyeIcon />
            </Button>
            <Menu>
              <MenuTrigger
                aria-label={`Actions for ${contractor.companyName}`}
                onClick={(event) => event.stopPropagation()}
                render={<Button size="icon-sm" variant="ghost" />}
              >
                <EllipsisIcon />
              </MenuTrigger>
              <MenuPopup align="end" className="w-52">
                {onOpenFullCase && (
                  <MenuItem onClick={() => onOpenFullCase(contractor.id)}>
                    <ArrowUpRightIcon />
                    Open full case
                  </MenuItem>
                )}
                <MenuItem onClick={() => onSelect(contractor.id)}>
                  <EyeIcon />
                  Quick peek drawer
                </MenuItem>
                <MenuItem onClick={() => onTogglePreferred(contractor)}>
                  <StarIcon />
                  {contractor.preferred ? "Remove preferred" : "Mark preferred"}
                </MenuItem>
                <MenuItem onClick={() => onOpenWorksOrder(contractor)}>
                  <ClipboardPlusIcon />
                  Raise works order
                </MenuItem>
                {contractor.unpaidInvoicesCount > 0 && (
                  <>
                    <MenuSeparator />
                    <MenuItem onClick={() => onRequestPayInvoices(contractor)}>
                      <PoundSterlingIcon />
                      Mark invoices paid
                    </MenuItem>
                  </>
                )}
              </MenuPopup>
            </Menu>
          </div>
        )
      },
    },
  ]
}

export function ContractorsScreen({
  branchId,
  onOpenContractor,
}: ContractorsScreenProps): React.ReactElement {
  const { contractors, setContractors } = useAgencyWorkflows()
  const [activeTab, setActiveTab] = useState<string>("all")
  const [visibilityFilter, setVisibilityFilter] = useState<string>("all")
  const [search, setSearch] = useState("")
  const [sorting, setSorting] = useState<SortingState>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [addOpen, setAddOpen] = useState(false)
  const [woTarget, setWoTarget] = useState<ContractorRecord | null>(null)
  const [woProperty, setWoProperty] = useState<string>(MANAGED_PROPERTY_OPTIONS[0])
  const [woSummary, setWoSummary] = useState("")
  const [payTarget, setPayTarget] = useState<ContractorRecord | null>(null)

  const [newCompany, setNewCompany] = useState("")
  const [newContact, setNewContact] = useState("")
  const [newTrade, setNewTrade] = useState<ContractorTrade>("Plumber")
  const [newVisibility, setNewVisibility] = useState<ContractorVisibility>("public")
  const [newPhone, setNewPhone] = useState("")
  const [newEmail, setNewEmail] = useState("")
  const [newCoverage, setNewCoverage] = useState("W1, W8, SW3")
  const [newCallOut, setNewCallOut] = useState(String(DEFAULT_CALLOUT_POUNDS))
  const [newHourly, setNewHourly] = useState(String(DEFAULT_HOURLY_POUNDS))
  const [newTerms, setNewTerms] = useState<PaymentTerms>("Net 14")
  const [newAccreditation, setNewAccreditation] = useState("")
  const [newInsuranceExpiry, setNewInsuranceExpiry] = useState("30 Nov 2027")

  const scopedContractors = useMemo(() => {
    if (branchId === "all") return contractors
    return contractors.filter((contractor) => contractor.branchId === branchId)
  }, [branchId, contractors])

  const counts = useMemo(() => {
    const trades = scopedContractors.filter((item) => !item.isProfessionalService)
    const legalSurvey = scopedContractors.filter((item) => item.isProfessionalService)
    const preferred = scopedContractors.filter((item) => item.preferred)
    const alerts = scopedContractors.filter((item) => item.insuranceStatus !== "valid")
    const unpaidTotalPence = scopedContractors.reduce(
      (sum, item) => sum + item.unpaidBalancePence,
      0,
    )
    const unpaidInvoiceCount = scopedContractors.reduce(
      (sum, item) => sum + item.unpaidInvoicesCount,
      0,
    )
    return {
      all: scopedContractors.length,
      trades: trades.length,
      legalSurvey: legalSurvey.length,
      preferred: preferred.length,
      alerts: alerts.length,
      unpaidTotalPence,
      unpaidInvoiceCount,
    }
  }, [scopedContractors])

  const filteredRows = useMemo(() => {
    const query = search.trim().toLowerCase()
    return scopedContractors.filter((contractor) => {
      if (activeTab === "trades" && contractor.isProfessionalService) return false
      if (activeTab === "legal" && !contractor.isProfessionalService) return false
      if (activeTab === "preferred" && !contractor.preferred) return false
      if (activeTab === "alerts" && contractor.insuranceStatus === "valid") return false
      if (visibilityFilter !== "all" && contractor.visibility !== visibilityFilter) return false

      if (query.length > 0) {
        const haystack =
          `${contractor.companyName} ${contractor.contactName} ${contractor.trade} ${contractor.accreditationRef} ${contractor.coverageAreas.join(" ")} ${contractor.reference}`.toLowerCase()
        if (!haystack.includes(query)) return false
      }
      return true
    })
  }, [activeTab, scopedContractors, search, visibilityFilter])

  const selectedContractor = useMemo(
    () => contractors.find((item) => item.id === selectedId) ?? null,
    [contractors, selectedId],
  )

  const handleTogglePreferred = useCallback(
    (contractor: ContractorRecord) => {
      const nextPreferred = !contractor.preferred
      setContractors((current) =>
        current.map((item) =>
          item.id === contractor.id ? { ...item, preferred: nextPreferred } : item,
        ),
      )
      toastManager.add({
        title: nextPreferred ? "Marked as preferred" : "Removed from preferred",
        description: contractor.companyName,
        type: "success",
      })
    },
    [setContractors],
  )

  const handleRaiseWorksOrder = (event: React.FormEvent) => {
    event.preventDefault()
    if (!woTarget) return
    const trimmedSummary = woSummary.trim()
    if (!trimmedSummary) return

    const jobRef = `WO-${WORKS_ORDER_REF_BASE + contractors.length}`
    setContractors((current) =>
      current.map((item) =>
        item.id === woTarget.id
          ? {
              ...item,
              activeWorksOrders: item.activeWorksOrders + 1,
              recentJobs: [
                {
                  id: `cj-new-${Date.now()}`,
                  reference: jobRef,
                  propertyAddress: woProperty,
                  summary: trimmedSummary,
                  status: "Open",
                  raisedAt: REFERENCE_DATE_LABEL,
                },
                ...item.recentJobs,
              ],
            }
          : item,
      ),
    )
    toastManager.add({
      title: `Works order ${jobRef} raised`,
      description: `Instructed ${woTarget.companyName} for ${woProperty}.`,
      type: "success",
    })
    setWoSummary("")
    setWoTarget(null)
  }

  const handleConfirmPayInvoices = () => {
    if (!payTarget) return
    const paidLabel = formatPence(payTarget.unpaidBalancePence)
    setContractors((current) =>
      current.map((item) =>
        item.id === payTarget.id
          ? {
              ...item,
              unpaidInvoicesCount: 0,
              unpaidBalancePence: 0,
              recentJobs: item.recentJobs.map((job) =>
                job.status === "Invoiced" ? { ...job, status: "Completed" } : job,
              ),
            }
          : item,
      ),
    )
    toastManager.add({
      title: "Contractor invoices paid",
      description: `Settled ${paidLabel} on ${payTarget.companyName} ledger.`,
      type: "success",
    })
    setPayTarget(null)
  }

  const handleAddContractor = (event: React.FormEvent) => {
    event.preventDefault()
    const trimmedCompany = newCompany.trim()
    if (!trimmedCompany) return

    const assignedBranch = resolveBranchId(branchId)
    const callOutPounds = Number(newCallOut.replaceAll(/[^0-9]/g, ""))
    const hourlyPounds = Number(newHourly.replaceAll(/[^0-9]/g, ""))
    const isProf = PROFESSIONAL_SERVICE_TRADES.includes(newTrade)
    const nextRef = `CON-${CONTRACTOR_REF_BASE + contractors.length}`

    const record: ContractorRecord = {
      id: `con-new-${Date.now()}`,
      reference: nextRef,
      companyName: trimmedCompany,
      contactName: newContact.trim() || "Accounts Desk",
      initials: deriveCompanyInitials(trimmedCompany),
      trade: newTrade,
      isProfessionalService: isProf,
      visibility: newVisibility,
      preferred: false,
      branchId: assignedBranch,
      branchName: BRANCH_LABELS[assignedBranch],
      phone: newPhone.trim() || "020 7946 0000",
      email: newEmail.trim() || "jobs@contractor-demo.co.uk",
      coverageAreas: newCoverage
        .split(",")
        .map((part) => part.trim().toUpperCase())
        .filter((part) => part.length > 0),
      callOutFeePence:
        (Number.isFinite(callOutPounds) ? callOutPounds : DEFAULT_CALLOUT_POUNDS) * PENCE_PER_POUND,
      hourlyRatePence:
        (Number.isFinite(hourlyPounds) && hourlyPounds > 0 ? hourlyPounds : DEFAULT_HOURLY_POUNDS) *
        PENCE_PER_POUND,
      vatRegistered: true,
      paymentTerms: newTerms,
      accreditationBody: isProf ? "Professional Body" : "Trade Scheme",
      accreditationRef: newAccreditation.trim() || "Pending ref",
      insuranceExpiry: newInsuranceExpiry.trim() || "30 Nov 2027",
      insuranceStatus: "valid",
      activeWorksOrders: 0,
      unpaidInvoicesCount: 0,
      unpaidBalancePence: 0,
      recentJobs: [],
      accentTone: isProf ? "violet" : "info",
    }

    setContractors((current) => [record, ...current])
    toastManager.add({
      title: "Contractor added",
      description: `${trimmedCompany} (${nextRef}) added to directory.`,
      type: "success",
    })
    setNewCompany("")
    setNewContact("")
    setNewPhone("")
    setNewEmail("")
    setNewAccreditation("")
    setAddOpen(false)
    setSelectedId(record.id)
  }

  const statItems: StatBandItem[] = [
    {
      id: "approved",
      label: "Approved contractors",
      value: counts.all,
      caption: `${counts.trades} trades, ${counts.legalSurvey} legal & survey`,
      active: activeTab === "all",
      onClick: () => setActiveTab("all"),
    },
    {
      id: "preferred",
      label: "Preferred trades",
      value: counts.preferred,
      caption: "Pre-vetted for priority dispatch",
      active: activeTab === "preferred",
      onClick: () => setActiveTab("preferred"),
    },
    {
      id: "alerts",
      label: "Compliance alerts",
      value: counts.alerts,
      caption: "Expiring or expired PL insurance",
      icon: counts.alerts > 0 ? <ShieldAlertIcon className="size-4 text-destructive" /> : undefined,
      active: activeTab === "alerts",
      onClick: () => setActiveTab("alerts"),
    },
    {
      id: "unpaid-ledger",
      label: "Unpaid contractor ledger",
      value: formatPence(counts.unpaidTotalPence),
      caption: `${counts.unpaidInvoiceCount} open supplier invoice${counts.unpaidInvoiceCount === 1 ? "" : "s"}`,
    },
  ]

  const filterTabs: FilterTabOption[] = [
    { id: "all", label: "All", count: counts.all },
    { id: "trades", label: "Trades", count: counts.trades },
    { id: "legal", label: "Legal & Survey", count: counts.legalSurvey },
    { id: "preferred", label: "Preferred", count: counts.preferred },
    { id: "alerts", label: "Compliance Alerts", count: counts.alerts },
  ]

  const columns = useMemo(
    () =>
      buildContractorColumns({
        onSelect: (id) => setSelectedId(id),
        onOpenFullCase: onOpenContractor,
        onTogglePreferred: handleTogglePreferred,
        onOpenWorksOrder: (contractor) => setWoTarget(contractor),
        onRequestPayInvoices: (contractor) => setPayTarget(contractor),
      }),
    [handleTogglePreferred, onOpenContractor],
  )

  const resetFilters = () => {
    setActiveTab("all")
    setVisibilityFilter("all")
    setSearch("")
  }

  return (
    <div className="flex h-full flex-col gap-5 p-6">
      <PageHeader
        actions={
          <Button onClick={() => setAddOpen(true)} size="sm">
            <PlusIcon />
            Add contractor
          </Button>
        }
        badge={
          <Badge size="sm" variant="secondary">
            {counts.all}
          </Badge>
        }
        description="Vetted UK maintenance trades, solicitors, surveyors, and assessors with PL insurance and supplier ledger tracking."
        title="Contractors & Business Contacts"
      />

      <StatBand ariaLabel="Contractors overview" items={statItems} />

      <FilterBar
        activeFilterCount={visibilityFilter !== "all" ? 1 : 0}
        activeTab={activeTab}
        filters={
          <Menu>
            <MenuTrigger
              render={
                <Button size="sm" variant={visibilityFilter !== "all" ? "secondary" : "outline"} />
              }
            >
              <GlobeIcon />
              {VISIBILITY_FILTER_OPTIONS.find((item) => item.value === visibilityFilter)?.label ??
                "Visibility"}
            </MenuTrigger>
            <MenuPopup align="start" className="w-52">
              <MenuGroup>
                <MenuGroupLabel>Directory scope</MenuGroupLabel>
                <MenuRadioGroup onValueChange={setVisibilityFilter} value={visibilityFilter}>
                  {VISIBILITY_FILTER_OPTIONS.map((option) => (
                    <MenuRadioItem key={option.value} value={option.value}>
                      {option.label}
                    </MenuRadioItem>
                  ))}
                </MenuRadioGroup>
              </MenuGroup>
            </MenuPopup>
          </Menu>
        }
        onClearFilters={resetFilters}
        onSearchChange={setSearch}
        onTabChange={setActiveTab}
        search={search}
        searchPlaceholder="Search company, trade, accreditation, postcode..."
        tabs={filterTabs}
      />

      <DataTable
        activeRowId={selectedId}
        columns={columns}
        data={filteredRows}
        emptyState={{
          icon: <WrenchIcon />,
          title: "No contractors match these filters",
          description: "Clear your active filters or register a new trade or professional contact.",
          action: (
            <div className="flex items-center gap-2">
              <Button onClick={resetFilters} size="sm" variant="outline">
                Clear filters
              </Button>
              <Button onClick={() => setAddOpen(true)} size="sm">
                <PlusIcon />
                Add contractor
              </Button>
            </div>
          ),
        }}
        fill
        getRowId={(row) => row.id}
        onRowClick={(row) => (onOpenContractor ? onOpenContractor(row.id) : setSelectedId(row.id))}
        onSortingChange={setSorting}
        sorting={sorting}
      />

      <RecordDrawer
        actions={
          selectedContractor ? (
            <>
              {onOpenContractor && (
                <Button
                  onClick={() => {
                    const id = selectedContractor.id
                    setSelectedId(null)
                    onOpenContractor(id)
                  }}
                  size="sm"
                >
                  <ArrowUpRightIcon />
                  Open full case
                </Button>
              )}
              <Button
                onClick={() => setWoTarget(selectedContractor)}
                size="sm"
                variant={onOpenContractor ? "outline" : "default"}
              >
                <ClipboardPlusIcon />
                Raise works order
              </Button>
              <Button
                onClick={() => handleTogglePreferred(selectedContractor)}
                size="sm"
                variant="outline"
              >
                <StarIcon
                  className={cn(selectedContractor.preferred && "fill-amber-400 text-amber-500")}
                />
                {selectedContractor.preferred ? "Preferred" : "Mark preferred"}
              </Button>
              {selectedContractor.unpaidInvoicesCount > 0 && (
                <Button
                  onClick={() => setPayTarget(selectedContractor)}
                  size="sm"
                  variant="outline"
                >
                  <CheckCircle2Icon />
                  Mark invoices paid
                </Button>
              )}
            </>
          ) : undefined
        }
        badges={
          selectedContractor ? (
            <>
              <StatusPill label={selectedContractor.trade} tone={selectedContractor.accentTone} />
              <StatusPill
                label={INSURANCE_STATUS_META[selectedContractor.insuranceStatus].label}
                tone={INSURANCE_STATUS_META[selectedContractor.insuranceStatus].tone}
              />
              {selectedContractor.preferred && <StatusPill label="Preferred" tone="warning" />}
              <StatusPill
                label={
                  selectedContractor.visibility === "public" ? "Public Directory" : "My Contacts"
                }
                tone="neutral"
              />
            </>
          ) : undefined
        }
        leading={
          selectedContractor ? (
            <Avatar className="size-10 shrink-0">
              <AvatarFallback className="text-sm font-semibold">
                {selectedContractor.initials}
              </AvatarFallback>
            </Avatar>
          ) : undefined
        }
        onOpenChange={(open) => {
          if (!open) setSelectedId(null)
        }}
        open={selectedContractor !== null}
        subtitle={
          selectedContractor
            ? `${selectedContractor.contactName}, ${selectedContractor.branchName} (${selectedContractor.reference})`
            : undefined
        }
        title={selectedContractor?.companyName ?? ""}
      >
        {selectedContractor && (
          <>
            <RecordSection title="Accreditation & Public Liability Compliance">
              <div className="flex flex-col gap-3 rounded-xl border bg-card p-3.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    {selectedContractor.insuranceStatus === "valid" ? (
                      <ShieldCheckIcon className="size-5 shrink-0 text-success" />
                    ) : (
                      <ShieldAlertIcon className="size-5 shrink-0 text-destructive" />
                    )}
                    <div className="flex flex-col">
                      <span className="font-medium text-foreground text-sm">
                        {selectedContractor.accreditationRef}
                      </span>
                      <span className="text-muted-foreground text-xs">
                        {selectedContractor.accreditationBody} registered
                      </span>
                    </div>
                  </div>
                  <StatusPill
                    label={INSURANCE_STATUS_META[selectedContractor.insuranceStatus].label}
                    tone={INSURANCE_STATUS_META[selectedContractor.insuranceStatus].tone}
                  />
                </div>
                <div className="flex items-center justify-between border-t pt-2.5 text-xs">
                  <span className="text-muted-foreground">Public Liability Insurance expiry</span>
                  <span className="font-medium text-foreground tabular-nums">
                    {selectedContractor.insuranceExpiry}
                  </span>
                </div>
              </div>
            </RecordSection>

            <RecordSection title="Rates, Terms & Coverage">
              <RecordMetaGrid
                items={[
                  {
                    label: "Call-out fee",
                    value: (
                      <span className="tabular-nums">
                        {selectedContractor.callOutFeePence > 0
                          ? formatPence(selectedContractor.callOutFeePence)
                          : "None"}
                      </span>
                    ),
                  },
                  {
                    label: "Hourly rate",
                    value: (
                      <span className="tabular-nums">
                        {formatPence(selectedContractor.hourlyRatePence)} / hr
                      </span>
                    ),
                  },
                  {
                    label: "Payment terms",
                    value: selectedContractor.paymentTerms,
                  },
                  {
                    label: "VAT registration",
                    value: selectedContractor.vatRegistered
                      ? "VAT registered (20%)"
                      : "Exempt / Non-VAT",
                  },
                  {
                    label: "Telephone",
                    value: <span className="tabular-nums">{selectedContractor.phone}</span>,
                  },
                  {
                    label: "Email",
                    value: selectedContractor.email,
                  },
                  {
                    label: "Coverage postcodes",
                    value: selectedContractor.coverageAreas.join(", "),
                  },
                  {
                    label: "Unpaid ledger",
                    value: (
                      <span className="tabular-nums">
                        {formatPence(selectedContractor.unpaidBalancePence)} (
                        {selectedContractor.unpaidInvoicesCount} inv)
                      </span>
                    ),
                  },
                ]}
              />
            </RecordSection>

            <RecordSection
              action={
                <Badge size="sm" variant="secondary">
                  {selectedContractor.activeWorksOrders} active
                </Badge>
              }
              title="Active & Recent Jobs"
            >
              {selectedContractor.recentJobs.length === 0 ? (
                <div className="rounded-xl border bg-card p-3.5 text-muted-foreground text-xs">
                  No works orders recorded for this contractor yet.
                </div>
              ) : (
                <div className="flex flex-col gap-2">
                  {selectedContractor.recentJobs.map((job) => (
                    <div
                      className="flex flex-col gap-1.5 rounded-xl border bg-card p-3"
                      key={job.id}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2">
                          <BriefcaseIcon className="size-3.5 shrink-0 text-muted-foreground" />
                          <Badge className="font-mono" size="sm" variant="outline">
                            {job.reference}
                          </Badge>
                          <span className="truncate font-medium text-foreground text-xs">
                            {job.propertyAddress}
                          </span>
                        </div>
                        <StatusPill label={job.status} tone={JOB_STATUS_TONE[job.status]} />
                      </div>
                      <p className="text-muted-foreground text-xs">{job.summary}</p>
                      <span className="text-muted-foreground text-[11px]">
                        Raised {job.raisedAt}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </RecordSection>
          </>
        )}
      </RecordDrawer>

      <Dialog
        onOpenChange={(open) => {
          if (!open) setWoTarget(null)
        }}
        open={woTarget !== null}
      >
        <DialogPopup>
          <DialogHeader>
            <DialogTitle>Raise works order</DialogTitle>
            <DialogDescription>
              Instruct {woTarget?.companyName ?? "contractor"} and add a live job to their works
              ledger.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleRaiseWorksOrder}>
            <DialogPanel className="flex flex-col gap-4">
              <Field>
                <FieldLabel>Property</FieldLabel>
                <Select
                  onValueChange={(value) => {
                    if (value) setWoProperty(value)
                  }}
                  value={woProperty}
                >
                  <SelectTrigger>
                    <SelectValue>{woProperty}</SelectValue>
                  </SelectTrigger>
                  <SelectPopup>
                    {MANAGED_PROPERTY_OPTIONS.map((address) => (
                      <SelectItem key={address} value={address}>
                        {address}
                      </SelectItem>
                    ))}
                  </SelectPopup>
                </Select>
              </Field>
              <Field>
                <FieldLabel>Instruction summary</FieldLabel>
                <Textarea
                  onChange={(event) => setWoSummary(event.target.value)}
                  placeholder="Describe the repair, inspection, or compliance certificate required..."
                  required
                  value={woSummary}
                />
              </Field>
            </DialogPanel>
            <DialogFooter>
              <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
              <Button type="submit">Issue works order</Button>
            </DialogFooter>
          </form>
        </DialogPopup>
      </Dialog>

      <ConfirmDialog
        confirmLabel="Mark paid"
        description={
          payTarget
            ? `Record BACS settlement of ${formatPence(payTarget.unpaidBalancePence)} across ${payTarget.unpaidInvoicesCount} unpaid invoice${payTarget.unpaidInvoicesCount === 1 ? "" : "s"} for ${payTarget.companyName}?`
            : ""
        }
        onConfirm={handleConfirmPayInvoices}
        onOpenChange={(open) => {
          if (!open) setPayTarget(null)
        }}
        open={payTarget !== null}
        title="Mark contractor invoices paid?"
      />

      <Dialog onOpenChange={setAddOpen} open={addOpen}>
        <DialogPopup>
          <DialogHeader>
            <DialogTitle>Add contractor</DialogTitle>
            <DialogDescription>
              Register a trade contractor or professional service contact with accreditation and
              rate card details.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleAddContractor}>
            <DialogPanel className="flex flex-col gap-4">
              <div className="grid grid-cols-2 gap-3">
                <Field>
                  <FieldLabel>Company name</FieldLabel>
                  <Input
                    onChange={(event) => setNewCompany(event.target.value)}
                    placeholder="e.g. West End Heating Ltd"
                    required
                    value={newCompany}
                  />
                </Field>
                <Field>
                  <FieldLabel>Primary contact</FieldLabel>
                  <Input
                    onChange={(event) => setNewContact(event.target.value)}
                    placeholder="e.g. Sarah Collins"
                    required
                    value={newContact}
                  />
                </Field>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <Field>
                  <FieldLabel>Trade / category</FieldLabel>
                  <Select
                    onValueChange={(value) => {
                      if (isContractorTrade(value)) setNewTrade(value)
                    }}
                    value={newTrade}
                  >
                    <SelectTrigger>
                      <SelectValue>{newTrade}</SelectValue>
                    </SelectTrigger>
                    <SelectPopup>
                      {CONTRACTOR_TRADES.map((trade) => (
                        <SelectItem key={trade} value={trade}>
                          {trade}
                        </SelectItem>
                      ))}
                    </SelectPopup>
                  </Select>
                </Field>
                <Field>
                  <FieldLabel>Directory visibility</FieldLabel>
                  <Select
                    onValueChange={(value) => {
                      if (value === "public" || value === "private") {
                        setNewVisibility(value)
                      }
                    }}
                    value={newVisibility}
                  >
                    <SelectTrigger>
                      <SelectValue>
                        {newVisibility === "public" ? "Public (Agency-wide)" : "My Contacts"}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectPopup>
                      <SelectItem value="public">Public (Agency-wide)</SelectItem>
                      <SelectItem value="private">My Contacts</SelectItem>
                    </SelectPopup>
                  </Select>
                </Field>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <Field>
                  <FieldLabel>Telephone</FieldLabel>
                  <Input
                    onChange={(event) => setNewPhone(event.target.value)}
                    placeholder="020 7946 0199"
                    required
                    value={newPhone}
                  />
                </Field>
                <Field>
                  <FieldLabel>Email</FieldLabel>
                  <Input
                    onChange={(event) => setNewEmail(event.target.value)}
                    placeholder="jobs@company.co.uk"
                    required
                    type="email"
                    value={newEmail}
                  />
                </Field>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <Field>
                  <FieldLabel>Call-out (£)</FieldLabel>
                  <Input
                    onChange={(event) => setNewCallOut(event.target.value)}
                    type="number"
                    value={newCallOut}
                  />
                </Field>
                <Field>
                  <FieldLabel>Hourly rate (£)</FieldLabel>
                  <Input
                    onChange={(event) => setNewHourly(event.target.value)}
                    type="number"
                    value={newHourly}
                  />
                </Field>
                <Field>
                  <FieldLabel>Payment terms</FieldLabel>
                  <Select
                    onValueChange={(value) => {
                      if (isPaymentTerms(value)) setNewTerms(value)
                    }}
                    value={newTerms}
                  >
                    <SelectTrigger>
                      <SelectValue>{newTerms}</SelectValue>
                    </SelectTrigger>
                    <SelectPopup>
                      {PAYMENT_TERMS_OPTIONS.map((term) => (
                        <SelectItem key={term} value={term}>
                          {term}
                        </SelectItem>
                      ))}
                    </SelectPopup>
                  </Select>
                </Field>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <Field>
                  <FieldLabel>Coverage postcodes</FieldLabel>
                  <Input
                    onChange={(event) => setNewCoverage(event.target.value)}
                    placeholder="W1, W8, SW3"
                    value={newCoverage}
                  />
                </Field>
                <Field>
                  <FieldLabel>Accreditation ref</FieldLabel>
                  <Input
                    onChange={(event) => setNewAccreditation(event.target.value)}
                    placeholder="Gas Safe #..."
                    value={newAccreditation}
                  />
                </Field>
                <Field>
                  <FieldLabel>PLI expiry</FieldLabel>
                  <Input
                    onChange={(event) => setNewInsuranceExpiry(event.target.value)}
                    placeholder="30 Nov 2027"
                    value={newInsuranceExpiry}
                  />
                </Field>
              </div>
            </DialogPanel>
            <DialogFooter>
              <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
              <Button type="submit">Add contractor</Button>
            </DialogFooter>
          </form>
        </DialogPopup>
      </Dialog>
    </div>
  )
}
