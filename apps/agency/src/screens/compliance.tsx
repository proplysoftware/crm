import {
  AlertTriangleIcon,
  BellIcon,
  CheckCircle2Icon,
  ClockIcon,
  EllipsisIcon,
  ExternalLinkIcon,
  EyeIcon,
  FileCheck2Icon,
  PlusIcon,
  SendIcon,
  ShieldAlertIcon,
  ShieldCheckIcon,
  UploadIcon,
  WrenchIcon,
} from "lucide-react"
import type React from "react"
import { useCallback, useMemo, useState } from "react"
import { Alert, AlertDescription, AlertTitle } from "@proply/ui/components/alert"
import { Badge } from "@proply/ui/components/badge"
import { Button } from "@proply/ui/components/button"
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
import {
  RecordDrawer,
  RecordMetaGrid,
  RecordSection,
  RecordTimeline,
} from "@proply/ui/components/record-drawer"
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "@proply/ui/components/select"
import { SplitCard, type SplitPart, type SplitPeriod } from "@proply/ui/components/split-card"
import { StatBand, type StatBandItem } from "@proply/ui/components/stat-band"
import { StatusDot, StatusPill } from "@proply/ui/components/status-dot"
import { Textarea } from "@proply/ui/components/textarea"
import { toastManager } from "@proply/ui/components/toast"
import {
  ALL_CERTIFICATE_TYPES,
  CERTIFICATE_TYPE_META,
  COMPLIANCE_CONFIG,
  COMPLIANCE_STATUS_META,
  type ComplianceCertificateType,
  type ComplianceRecord,
  formatDaysRemaining,
  sortComplianceByUrgency,
} from "../data/compliance"
import { BRANCH_LABELS, type BranchId } from "../data/lettings-applicants"
import { useAgencyWorkflows } from "../state/agency-store"

const PROPERTY_CHOICES = [
  {
    id: "prop-09",
    reference: "LET-2014",
    address: "Flat 9, 44 Grosvenor Hill",
    postcode: "W1K 3QQ",
    branchId: "mayfair" as BranchId,
    owner: "Grosvenor Estates Ltd",
  },
  {
    id: "prop-10",
    reference: "LET-2019",
    address: "18B Pan Peninsula Square",
    postcode: "E14 9HN",
    branchId: "canary-wharf" as BranchId,
    owner: "Daniel & Mei Chen",
  },
  {
    id: "prop-11",
    reference: "LET-2023",
    address: "62 Abingdon Road",
    postcode: "W8 6AP",
    branchId: "kensington" as BranchId,
    owner: "Fiona McAllister",
  },
  {
    id: "prop-12",
    reference: "LET-2027",
    address: "104 Westferry Road",
    postcode: "E14 8QB",
    branchId: "canary-wharf" as BranchId,
    owner: "Thames Residential Holdings",
  },
  {
    id: "prop-05",
    reference: "PRP-1060",
    address: "92 Chiswick Mall",
    postcode: "W4 2PR",
    branchId: "kensington" as BranchId,
    owner: "Edward Whitmore",
  },
  {
    id: "prop-07",
    reference: "PRP-1068",
    address: "19 Connaught Square",
    postcode: "W2 2HG",
    branchId: "mayfair" as BranchId,
    owner: "Giles & Philippa Turner",
  },
] as const

const CERT_FILTER_OPTIONS: { value: "all" | ComplianceCertificateType; label: string }[] = [
  { value: "all", label: "All certificates" },
  ...ALL_CERTIFICATE_TYPES.map((certType) => ({
    value: certType,
    label: CERTIFICATE_TYPE_META[certType].label,
  })),
]

const RENEWAL_EXPIRY_DATE: Record<ComplianceCertificateType, string> = {
  gas_safety: "10 Dec 2027",
  eicr: "10 Dec 2031",
  epc: "10 Dec 2036",
  deposit_protection: "10 Dec 2027",
  right_to_rent: "10 Dec 2027",
  smoke_co: "10 Dec 2027",
  hmo_licence: "10 Dec 2031",
  landlord_insurance: "10 Dec 2027",
}

const HEALTH_BREAKDOWN_CONFIG = {
  maxRows: 5,
} as const

const HEALTH_BRANCH_SCOPES: readonly { id: "all" | BranchId; label: string }[] = [
  { id: "all", label: "All Branches" },
  { id: "mayfair", label: BRANCH_LABELS.mayfair },
  { id: "canary-wharf", label: BRANCH_LABELS["canary-wharf"] },
  { id: "kensington", label: BRANCH_LABELS.kensington },
] as const

const CERTIFICATE_COUNT_FORMATTER = new Intl.NumberFormat("en-GB", {
  maximumFractionDigits: 0,
})

function formatCertificateCount(value: number): string {
  return CERTIFICATE_COUNT_FORMATTER.format(value)
}

function buildHealthSplitParts(items: readonly ComplianceRecord[]): SplitPart[] {
  let valid = 0
  let expiringSoon = 0
  let remedialRequired = 0
  let expired = 0
  let missing = 0

  for (const item of items) {
    if (item.status === "valid") {
      valid += 1
    } else if (item.status === "expiring_soon") {
      expiringSoon += 1
    } else if (item.status === "remedial_required") {
      remedialRequired += 1
    } else if (item.status === "expired") {
      expired += 1
    } else {
      missing += 1
    }
  }

  return [
    { id: "valid", label: "Valid", value: valid },
    { id: "expiring_soon", label: "Expiring Soon", value: expiringSoon },
    { id: "remedial_required", label: "Remedial Required", value: remedialRequired },
    { id: "expired", label: "Expired", value: expired },
    { id: "missing", label: "Missing", value: missing },
  ]
}

function buildHealthSplitPeriods(items: readonly ComplianceRecord[]): SplitPeriod[] {
  return HEALTH_BRANCH_SCOPES.map((scope) => {
    const scoped =
      scope.id === "all" ? items : items.filter((record) => record.branchId === scope.id)
    return {
      id: scope.id,
      label: scope.label,
      parts: buildHealthSplitParts(scoped),
    }
  })
}

function resolveDefaultHealthPeriod(branchId: string): "all" | BranchId {
  const matched = HEALTH_BRANCH_SCOPES.find((scope) => scope.id === branchId)
  return matched ? matched.id : "all"
}

function showToast(
  title: string,
  description?: string,
  type: "success" | "info" | "warning" = "success",
): void {
  toastManager.add({ title, description, type })
}

function buildColumns(params: {
  onSelect: (id: string) => void
  onOpenCompliance?: (id: string) => void
  onOpenProperty: (propertyId: string) => void
  onRenew: (id: string) => void
  onMarkServed: (id: string) => void
  onSendReminder: (id: string) => void
  onRaiseRemedial: (id: string) => void
}): DataTableColumnDef<ComplianceRecord>[] {
  const {
    onSelect,
    onOpenCompliance,
    onOpenProperty,
    onRenew,
    onMarkServed,
    onSendReminder,
    onRaiseRemedial,
  } = params

  return [
    {
      accessorKey: "propertyAddress",
      header: ({ column }) => <DataTableColumnHeader column={column} title="Property & Party" />,
      cell: ({ row }) => {
        const record = row.original
        return (
          <div className="flex min-w-56 flex-col">
            <span className="truncate font-medium text-foreground">{record.propertyAddress}</span>
            <div className="flex min-w-0 items-center gap-x-2 text-muted-foreground text-xs">
              <span className="shrink-0 font-mono text-[11px]">{record.propertyReference}</span>
              <span className="truncate">{record.landlordOrTenant}</span>
              <span className="shrink-0">{record.branchName}</span>
            </div>
          </div>
        )
      },
    },
    {
      accessorKey: "certificateType",
      header: ({ column }) => <DataTableColumnHeader column={column} title="Certificate" />,
      cell: ({ row }) => {
        const record = row.original
        const certMeta = CERTIFICATE_TYPE_META[record.certificateType]
        return (
          <div className="flex flex-col">
            <span className="font-medium text-foreground text-sm">{certMeta.label}</span>
            <span className="truncate text-muted-foreground text-xs tabular-nums">
              {record.certificateRef ?? "No certificate uploaded"}
            </span>
          </div>
        )
      },
    },
    {
      accessorKey: "status",
      header: ({ column }) => <DataTableColumnHeader column={column} title="Status" />,
      cell: ({ row }) => {
        const record = row.original
        const meta = COMPLIANCE_STATUS_META[record.status]
        return <StatusPill label={meta.label} tone={meta.tone} />
      },
    },
    {
      accessorKey: "daysRemaining",
      header: ({ column }) => <DataTableColumnHeader column={column} title="Expiry / Due" />,
      cell: ({ row }) => {
        const record = row.original
        const remainingLabel = formatDaysRemaining(record)
        const isOverdue = record.daysRemaining !== null && record.daysRemaining < 0
        return (
          <div className="flex flex-col">
            <span className="text-foreground text-sm tabular-nums">
              {record.expiryDate ?? "Required"}
            </span>
            <span
              className={
                isOverdue
                  ? "font-medium text-destructive text-xs tabular-nums"
                  : "text-muted-foreground text-xs tabular-nums"
              }
            >
              {remainingLabel}
            </span>
          </div>
        )
      },
    },
    {
      id: "served",
      header: "Served to Tenant",
      cell: ({ row }) => {
        const record = row.original
        if (record.servedToTenantDate) {
          return <StatusDot label={record.servedToTenantDate} tone="success" />
        }
        return <StatusDot label="Not served" tone="neutral" />
      },
    },
    {
      id: "actions",
      header: "",
      cell: ({ row }) => {
        const record = row.original
        return (
          <div className="flex items-center justify-end gap-0.5">
            <Button
              aria-label={`Quick peek ${record.propertyAddress} ${CERTIFICATE_TYPE_META[record.certificateType].shortLabel}`}
              onClick={(event) => {
                event.stopPropagation()
                onSelect(record.id)
              }}
              size="icon-sm"
              variant="ghost"
            >
              <EyeIcon />
            </Button>
            <Menu>
              <MenuTrigger
                aria-label={`Actions for ${record.propertyAddress} ${CERTIFICATE_TYPE_META[record.certificateType].shortLabel}`}
                onClick={(event) => event.stopPropagation()}
                render={<Button size="icon-sm" variant="ghost" />}
              >
                <EllipsisIcon />
              </MenuTrigger>
              <MenuPopup align="end" className="w-56">
                {onOpenCompliance && (
                  <MenuItem onClick={() => onOpenCompliance(record.id)}>
                    <ExternalLinkIcon />
                    Open full case
                  </MenuItem>
                )}
                <MenuItem onClick={() => onSelect(record.id)}>
                  <EyeIcon />
                  Quick peek
                </MenuItem>
                <MenuItem onClick={() => onOpenProperty(record.propertyId)}>
                  <ExternalLinkIcon />
                  Open property
                </MenuItem>
                <MenuSeparator />
                <MenuItem onClick={() => onRenew(record.id)}>
                  <UploadIcon />
                  Renew / upload certificate
                </MenuItem>
                <MenuItem onClick={() => onMarkServed(record.id)}>
                  <SendIcon />
                  Mark served to tenant
                </MenuItem>
                <MenuItem onClick={() => onSendReminder(record.id)}>
                  <BellIcon />
                  Send landlord reminder
                </MenuItem>
                <MenuItem onClick={() => onRaiseRemedial(record.id)}>
                  <WrenchIcon />
                  Raise remedial issue
                </MenuItem>
              </MenuPopup>
            </Menu>
          </div>
        )
      },
    },
  ]
}

export interface ComplianceScreenProps {
  branchId: string
  onOpenProperty: (propertyId: string) => void
  onOpenCompliance?: (complianceId: string) => void
}

export function ComplianceScreen({
  branchId,
  onOpenProperty,
  onOpenCompliance,
}: ComplianceScreenProps): React.ReactElement {
  const { complianceRecords: records, setComplianceRecords: setRecords } = useAgencyWorkflows()
  const [activeTab, setActiveTab] = useState<string>("all")
  const [certFilter, setCertFilter] = useState<"all" | ComplianceCertificateType>("all")
  const [search, setSearch] = useState("")
  const [sorting, setSorting] = useState<SortingState>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [addOpen, setAddOpen] = useState(false)

  const [newPropertyId, setNewPropertyId] = useState<string>(PROPERTY_CHOICES[0].id)
  const [newCertType, setNewCertType] = useState<ComplianceCertificateType>("gas_safety")
  const [newCertRef, setNewCertRef] = useState("")
  const [newAssessor, setNewAssessor] = useState("")
  const [newExpiryDate, setNewExpiryDate] = useState("10 Dec 2027")
  const [newNotes, setNewNotes] = useState("")

  const scopedRecords = useMemo(() => {
    const filtered = records.filter((item) => branchId === "all" || item.branchId === branchId)
    return sortComplianceByUrgency(filtered)
  }, [records, branchId])

  const metrics = useMemo(() => {
    let expiredCount = 0
    let remedialCount = 0
    let expiringSoonCount = 0
    let validCount = 0
    let missingCount = 0

    for (const item of scopedRecords) {
      if (item.status === "expired") {
        expiredCount += 1
      } else if (item.status === "remedial_required") {
        remedialCount += 1
      } else if (item.status === "expiring_soon") {
        expiringSoonCount += 1
      } else if (item.status === "valid") {
        validCount += 1
      } else {
        missingCount += 1
      }
    }

    const compliantCount = validCount + expiringSoonCount
    const complianceRatePercent =
      scopedRecords.length > 0
        ? Math.round((compliantCount / scopedRecords.length) * COMPLIANCE_CONFIG.percentMultiplier)
        : 100

    return {
      allCount: scopedRecords.length,
      expiredCount,
      remedialCount,
      expiredAndRemedialCount: expiredCount + remedialCount,
      expiringSoonCount,
      validCount,
      missingCount,
      compliantCount,
      complianceRatePercent,
    }
  }, [scopedRecords])

  const filteredRows = useMemo(() => {
    const query = search.trim().toLowerCase()
    return scopedRecords.filter((item) => {
      if (
        activeTab === "expired_remedial" &&
        item.status !== "expired" &&
        item.status !== "remedial_required"
      ) {
        return false
      }
      if (activeTab === "expiring_soon" && item.status !== "expiring_soon") {
        return false
      }
      if (activeTab === "valid" && item.status !== "valid") {
        return false
      }
      if (activeTab === "missing" && item.status !== "missing") {
        return false
      }
      if (certFilter !== "all" && item.certificateType !== certFilter) {
        return false
      }
      if (query.length > 0) {
        const certLabel = CERTIFICATE_TYPE_META[item.certificateType].label
        const haystack =
          `${item.propertyAddress} ${item.propertyReference} ${item.postcode} ${item.landlordOrTenant} ${certLabel} ${item.certificateRef ?? ""} ${item.assessorName ?? ""}`.toLowerCase()
        if (!haystack.includes(query)) {
          return false
        }
      }
      return true
    })
  }, [scopedRecords, activeTab, certFilter, search])

  const selectedRecord = useMemo(() => {
    return records.find((item) => item.id === selectedId) ?? null
  }, [records, selectedId])

  const handleRenewCertificate = useCallback(
    (id: string) => {
      let renewedMeta: { label: string; address: string } | null = null
      setRecords((previous) =>
        previous.map((current) => {
          if (current.id !== id) return current
          const certMeta = CERTIFICATE_TYPE_META[current.certificateType]
          const nextExpiry = RENEWAL_EXPIRY_DATE[current.certificateType]
          const generatedRef =
            current.certificateRef ??
            `${certMeta.shortLabel.toUpperCase()}-2026-${Date.now().toString().slice(-4)}`
          renewedMeta = { label: certMeta.label, address: current.propertyAddress }
          return {
            ...current,
            status: "valid",
            certificateRef: generatedRef,
            assessorName: current.assessorName ?? "Accredited UK Assessor",
            lastCheckDate: "10 Dec 2026",
            expiryDate: nextExpiry,
            daysRemaining: certMeta.renewalDays,
            timeline: [
              {
                id: `ct-ren-${Date.now()}`,
                text: `${certMeta.label} renewed & uploaded`,
                detail: `Ref ${generatedRef}, valid until ${nextExpiry}`,
                when: "Just now",
              },
              ...current.timeline,
            ],
          }
        }),
      )
      if (renewedMeta) {
        const info: { label: string; address: string } = renewedMeta
        showToast("Certificate renewed", `${info.label} for ${info.address} is now valid`)
      }
    },
    [setRecords],
  )

  const handleMarkServed = useCallback(
    (id: string) => {
      let servedAddress: string | null = null
      setRecords((previous) =>
        previous.map((current) => {
          if (current.id !== id) return current
          servedAddress = current.propertyAddress
          return {
            ...current,
            servedToTenantDate: "10 Dec 2026",
            timeline: [
              {
                id: `ct-srv-${Date.now()}`,
                text: "Certificate served to tenant & proof of service logged",
                detail: `${CERTIFICATE_TYPE_META[current.certificateType].label} emailed with delivery receipt`,
                when: "Just now",
              },
              ...current.timeline,
            ],
          }
        }),
      )
      if (servedAddress) {
        showToast("Marked served to tenant", `${servedAddress} compliance pack updated`)
      }
    },
    [setRecords],
  )

  const handleSendReminder = useCallback(
    (id: string) => {
      let reminderInfo: { party: string; label: string } | null = null
      setRecords((previous) =>
        previous.map((current) => {
          if (current.id !== id) return current
          const certLabel = CERTIFICATE_TYPE_META[current.certificateType].label
          reminderInfo = { party: current.landlordOrTenant, label: certLabel }
          return {
            ...current,
            timeline: [
              {
                id: `ct-rem-${Date.now()}`,
                text: `Statutory renewal reminder sent to ${current.landlordOrTenant}`,
                detail: `${certLabel} (${formatDaysRemaining(current)})`,
                when: "Just now",
              },
              ...current.timeline,
            ],
          }
        }),
      )
      if (reminderInfo) {
        const info: { party: string; label: string } = reminderInfo
        showToast(
          "Landlord reminder sent",
          `Notified ${info.party} regarding ${info.label}`,
          "info",
        )
      }
    },
    [setRecords],
  )

  const handleRaiseRemedial = useCallback(
    (id: string) => {
      let remedialAddress: string | null = null
      setRecords((previous) =>
        previous.map((current) => {
          if (current.id !== id) return current
          remedialAddress = current.propertyAddress
          return {
            ...current,
            status: "remedial_required",
            timeline: [
              {
                id: `ct-med-${Date.now()}`,
                text: "Remedial works order raised with Maintenance desk",
                detail: `${CERTIFICATE_TYPE_META[current.certificateType].label} flagged for contractor follow-up`,
                when: "Just now",
              },
              ...current.timeline,
            ],
          }
        }),
      )
      if (remedialAddress) {
        showToast(
          "Remedial issue raised",
          `${remedialAddress} flagged as Remedial Required`,
          "warning",
        )
      }
    },
    [setRecords],
  )

  const handleRecordCertificate = (event: React.FormEvent) => {
    event.preventDefault()
    const chosenProperty =
      PROPERTY_CHOICES.find((item) => item.id === newPropertyId) ?? PROPERTY_CHOICES[0]
    const certMeta = CERTIFICATE_TYPE_META[newCertType]
    const refValue =
      newCertRef.trim() || `${certMeta.shortLabel.toUpperCase()}-2026-${records.length + 101}`

    const record: ComplianceRecord = {
      id: `cmp-new-${Date.now()}`,
      certificateType: newCertType,
      status: "valid",
      propertyId: chosenProperty.id,
      propertyReference: chosenProperty.reference,
      propertyAddress: chosenProperty.address,
      postcode: chosenProperty.postcode,
      branchId: chosenProperty.branchId,
      branchName: BRANCH_LABELS[chosenProperty.branchId],
      landlordOrTenant: chosenProperty.owner,
      certificateRef: refValue,
      assessorName: newAssessor.trim() || "Accredited UK Engineer",
      lastCheckDate: "10 Dec 2026",
      expiryDate: newExpiryDate.trim() || RENEWAL_EXPIRY_DATE[newCertType],
      daysRemaining: certMeta.renewalDays,
      servedToTenantDate: null,
      notes: newNotes.trim() || "Certificate recorded via compliance register.",
      timeline: [
        {
          id: `ct-new-${Date.now()}`,
          text: `${certMeta.label} recorded`,
          detail: `Ref ${refValue} for ${chosenProperty.address}`,
          when: "Just now",
        },
      ],
    }

    setRecords((previous) => [record, ...previous])
    setSelectedId(record.id)
    setActiveTab("all")
    showToast("Certificate recorded", `${certMeta.label} logged for ${chosenProperty.address}`)
    setNewCertRef("")
    setNewAssessor("")
    setNewNotes("")
    setAddOpen(false)
  }

  const statItems: StatBandItem[] = [
    {
      id: "rate",
      label: "Compliance rate",
      value: `${metrics.complianceRatePercent}%`,
      caption: `${metrics.compliantCount} of ${metrics.allCount} active certificates in date`,
      meter: {
        filled: metrics.compliantCount,
        total: Math.max(1, metrics.allCount),
        tone: metrics.expiredCount > 0 ? "warning" : "success",
      },
      active: activeTab === "all",
      onClick: () => setActiveTab("all"),
    },
    {
      id: "expired",
      label: "Expired / Overdue",
      value: metrics.expiredCount,
      caption: `${metrics.missingCount} missing certificate${metrics.missingCount === 1 ? "" : "s"}`,
      active: activeTab === "expired_remedial",
      onClick: () => setActiveTab("expired_remedial"),
    },
    {
      id: "expiring",
      label: "Expiring <30 days",
      value: metrics.expiringSoonCount,
      caption: "Statutory renewal window open",
      active: activeTab === "expiring_soon",
      onClick: () => setActiveTab("expiring_soon"),
    },
    {
      id: "remedial",
      label: "Remedial required",
      value: metrics.remedialCount,
      caption: "C2 / safety actions pending",
      onClick: () => setActiveTab("expired_remedial"),
    },
  ]

  const filterTabs: FilterTabOption[] = [
    { id: "all", label: "All", count: metrics.allCount },
    {
      id: "expired_remedial",
      label: "Expired & Remedial",
      count: metrics.expiredAndRemedialCount,
    },
    { id: "expiring_soon", label: "Expiring Soon", count: metrics.expiringSoonCount },
    { id: "valid", label: "Valid", count: metrics.validCount },
    { id: "missing", label: "Missing", count: metrics.missingCount },
  ]

  const healthPeriods = useMemo(() => buildHealthSplitPeriods(records), [records])
  const defaultHealthPeriod = resolveDefaultHealthPeriod(branchId)

  const columns = useMemo(
    () =>
      buildColumns({
        onSelect: setSelectedId,
        onOpenCompliance,
        onOpenProperty,
        onRenew: handleRenewCertificate,
        onMarkServed: handleMarkServed,
        onSendReminder: handleSendReminder,
        onRaiseRemedial: handleRaiseRemedial,
      }),
    [
      onOpenCompliance,
      onOpenProperty,
      handleRenewCertificate,
      handleMarkServed,
      handleSendReminder,
      handleRaiseRemedial,
    ],
  )

  return (
    <div className="flex min-h-full flex-col gap-5 p-6">
      <PageHeader
        actions={
          <Button onClick={() => setAddOpen(true)} size="sm">
            <PlusIcon />
            Record certificate
          </Button>
        }
        badge={
          <Badge size="sm" variant="secondary">
            {scopedRecords.length}
          </Badge>
        }
        description="UK statutory certificates, safety checks, EPC ratings, HMO licences, and tenant proof of service."
        title="Compliance & Certificates"
      />

      <div className="grid grid-cols-1 gap-4">
        <StatBand ariaLabel="Statutory compliance summary" items={statItems} />
        <SplitCard
          className="max-w-none"
          defaultPeriod={defaultHealthPeriod}
          format={formatCertificateCount}
          key={defaultHealthPeriod}
          maxRows={HEALTH_BREAKDOWN_CONFIG.maxRows}
          periods={healthPeriods}
          title="Statutory Health Breakdown"
        />
      </div>

      <FilterBar
        activeFilterCount={certFilter !== "all" ? 1 : 0}
        activeTab={activeTab}
        filters={
          <Menu>
            <MenuTrigger
              render={<Button size="sm" variant={certFilter !== "all" ? "secondary" : "outline"} />}
            >
              <FileCheck2Icon />
              {certFilter === "all"
                ? "Certificate type"
                : CERTIFICATE_TYPE_META[certFilter].shortLabel}
            </MenuTrigger>
            <MenuPopup align="start" className="w-56">
              <MenuGroup>
                <MenuGroupLabel>Certificate type</MenuGroupLabel>
                <MenuRadioGroup
                  onValueChange={(value) => {
                    if (value === "all") {
                      setCertFilter("all")
                      return
                    }
                    const matched = ALL_CERTIFICATE_TYPES.find((item) => item === value)
                    if (matched) setCertFilter(matched)
                  }}
                  value={certFilter}
                >
                  {CERT_FILTER_OPTIONS.map((option) => (
                    <MenuRadioItem key={option.value} value={option.value}>
                      {option.label}
                    </MenuRadioItem>
                  ))}
                </MenuRadioGroup>
              </MenuGroup>
            </MenuPopup>
          </Menu>
        }
        onClearFilters={() => {
          setCertFilter("all")
          setSearch("")
        }}
        onSearchChange={setSearch}
        onTabChange={setActiveTab}
        search={search}
        searchPlaceholder="Search property, postcode, ref, landlord, assessor..."
        tabs={filterTabs}
      />

      <DataTable
        activeRowId={selectedId}
        columns={columns}
        data={filteredRows}
        emptyState={{
          icon: <ShieldCheckIcon />,
          title: "No compliance records match these filters",
          description: "Clear your active filters or record a new statutory certificate.",
          action: (
            <div className="flex items-center gap-2">
              <Button
                onClick={() => {
                  setCertFilter("all")
                  setSearch("")
                  setActiveTab("all")
                }}
                size="sm"
                variant="outline"
              >
                Clear filters
              </Button>
              <Button onClick={() => setAddOpen(true)} size="sm">
                <PlusIcon />
                Record certificate
              </Button>
            </div>
          ),
        }}
        fill
        getRowId={(row) => row.id}
        onRowClick={(row) => (onOpenCompliance ? onOpenCompliance(row.id) : setSelectedId(row.id))}
        onSortingChange={setSorting}
        sorting={sorting}
      />

      <RecordDrawer
        actions={
          selectedRecord ? (
            <>
              {onOpenCompliance && (
                <Button
                  onClick={() => {
                    const id = selectedRecord.id
                    setSelectedId(null)
                    onOpenCompliance(id)
                  }}
                  size="sm"
                  variant="outline"
                >
                  <ExternalLinkIcon />
                  Open full case
                </Button>
              )}
              <Button onClick={() => handleRenewCertificate(selectedRecord.id)} size="sm">
                <UploadIcon />
                Renew / upload
              </Button>
              <Button
                onClick={() => handleMarkServed(selectedRecord.id)}
                size="sm"
                variant="outline"
              >
                <SendIcon />
                Mark served
              </Button>
              <Button
                onClick={() => handleSendReminder(selectedRecord.id)}
                size="sm"
                variant="outline"
              >
                <BellIcon />
                Remind landlord
              </Button>
              <Button
                onClick={() => handleRaiseRemedial(selectedRecord.id)}
                size="sm"
                variant="outline"
              >
                <WrenchIcon />
                Raise remedial
              </Button>
              <Button
                onClick={() => onOpenProperty(selectedRecord.propertyId)}
                size="sm"
                variant="outline"
              >
                <ExternalLinkIcon />
                Property
              </Button>
            </>
          ) : undefined
        }
        badges={
          selectedRecord ? (
            <>
              <StatusPill
                label={COMPLIANCE_STATUS_META[selectedRecord.status].label}
                tone={COMPLIANCE_STATUS_META[selectedRecord.status].tone}
              />
              <Badge size="sm" variant="secondary">
                {CERTIFICATE_TYPE_META[selectedRecord.certificateType].label}
              </Badge>
              <Badge size="sm" variant="outline">
                {formatDaysRemaining(selectedRecord)}
              </Badge>
            </>
          ) : undefined
        }
        onOpenChange={(open) => {
          if (!open) setSelectedId(null)
        }}
        open={selectedRecord !== null}
        subtitle={
          selectedRecord
            ? `${selectedRecord.propertyReference}, ${selectedRecord.postcode} (${selectedRecord.branchName})`
            : undefined
        }
        title={selectedRecord?.propertyAddress ?? ""}
      >
        {selectedRecord && (
          <>
            {(selectedRecord.status === "expired" ||
              selectedRecord.status === "missing" ||
              selectedRecord.status === "remedial_required") && (
              <Alert variant={selectedRecord.status === "remedial_required" ? "warning" : "error"}>
                {selectedRecord.status === "remedial_required" ? (
                  <AlertTriangleIcon />
                ) : (
                  <ShieldAlertIcon />
                )}
                <AlertTitle>
                  {selectedRecord.status === "expired"
                    ? "Statutory certificate expired"
                    : selectedRecord.status === "missing"
                      ? "Certificate missing from property file"
                      : "Statutory remedial action required"}
                </AlertTitle>
                <AlertDescription>{selectedRecord.notes}</AlertDescription>
              </Alert>
            )}

            <RecordSection title="Certificate Details">
              <RecordMetaGrid
                items={[
                  {
                    label: "Certificate type",
                    value: CERTIFICATE_TYPE_META[selectedRecord.certificateType].label,
                  },
                  {
                    label: "Reference",
                    value: selectedRecord.certificateRef ?? "Not uploaded",
                  },
                  {
                    label: "Landlord / Tenant",
                    value: selectedRecord.landlordOrTenant,
                  },
                  {
                    label: "Assessor / Engineer",
                    value: selectedRecord.assessorName ?? "Not assigned",
                  },
                  {
                    label: "Last check date",
                    value: selectedRecord.lastCheckDate ?? "—",
                  },
                  {
                    label: "Expiry / due date",
                    value: (
                      <div className="flex flex-wrap items-baseline gap-x-2 tabular-nums">
                        <span>{selectedRecord.expiryDate ?? "Required"}</span>
                        <span className="font-normal text-muted-foreground text-xs">
                          {formatDaysRemaining(selectedRecord)}
                        </span>
                      </div>
                    ),
                  },
                  {
                    label: "Renewal cycle",
                    value: CERTIFICATE_TYPE_META[selectedRecord.certificateType].renewalPeriodLabel,
                  },
                  {
                    label: "Served to tenant",
                    value: selectedRecord.servedToTenantDate ? (
                      <StatusDot
                        label={`Served ${selectedRecord.servedToTenantDate}`}
                        tone="success"
                      />
                    ) : (
                      <StatusDot label="Not yet served" tone="warning" />
                    ),
                  },
                ]}
              />
            </RecordSection>

            <RecordSection title="Compliance Notes">
              <p className="rounded-xl border bg-card px-3.5 py-2.5 text-foreground text-xs leading-relaxed">
                {selectedRecord.notes}
              </p>
            </RecordSection>

            <RecordSection title="Audit Trail">
              <RecordTimeline
                entries={selectedRecord.timeline.map((entry) => ({
                  id: entry.id,
                  icon: entry.text.toLowerCase().includes("renew") ? (
                    <CheckCircle2Icon />
                  ) : (
                    <ClockIcon />
                  ),
                  text: entry.text,
                  detail: entry.detail,
                  when: entry.when,
                }))}
              />
            </RecordSection>
          </>
        )}
      </RecordDrawer>

      <Dialog onOpenChange={setAddOpen} open={addOpen}>
        <DialogPopup>
          <DialogHeader>
            <DialogTitle>Record statutory certificate</DialogTitle>
            <DialogDescription>
              Log a safety certificate, EPC, licence, or statutory check against a property record.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleRecordCertificate}>
            <DialogPanel className="flex flex-col gap-4">
              <Field>
                <FieldLabel>Property</FieldLabel>
                <Select
                  onValueChange={(value) => {
                    if (value) setNewPropertyId(value)
                  }}
                  value={newPropertyId}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectPopup>
                    {PROPERTY_CHOICES.map((prop) => (
                      <SelectItem key={prop.id} value={prop.id}>
                        {prop.address} ({prop.reference})
                      </SelectItem>
                    ))}
                  </SelectPopup>
                </Select>
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field>
                  <FieldLabel>Certificate type</FieldLabel>
                  <Select
                    onValueChange={(value) => {
                      const matched = ALL_CERTIFICATE_TYPES.find((item) => item === value)
                      if (matched) {
                        setNewCertType(matched)
                        setNewExpiryDate(RENEWAL_EXPIRY_DATE[matched])
                      }
                    }}
                    value={newCertType}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectPopup>
                      {ALL_CERTIFICATE_TYPES.map((certType) => (
                        <SelectItem key={certType} value={certType}>
                          {CERTIFICATE_TYPE_META[certType].label}
                        </SelectItem>
                      ))}
                    </SelectPopup>
                  </Select>
                </Field>
                <Field>
                  <FieldLabel>Expiry / due date</FieldLabel>
                  <Input
                    onChange={(event) => setNewExpiryDate(event.target.value)}
                    placeholder="10 Dec 2027"
                    required
                    value={newExpiryDate}
                  />
                </Field>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <Field>
                  <FieldLabel>Certificate / licence ref</FieldLabel>
                  <Input
                    onChange={(event) => setNewCertRef(event.target.value)}
                    placeholder="e.g. CP12-GS-620194"
                    value={newCertRef}
                  />
                </Field>
                <Field>
                  <FieldLabel>Assessor / engineer</FieldLabel>
                  <Input
                    onChange={(event) => setNewAssessor(event.target.value)}
                    placeholder="e.g. Gas Safe #612489"
                    value={newAssessor}
                  />
                </Field>
              </div>
              <Field>
                <FieldLabel>Notes</FieldLabel>
                <Textarea
                  onChange={(event) => setNewNotes(event.target.value)}
                  placeholder="Inspection outcome, observations, or tenant service notes..."
                  rows={3}
                  value={newNotes}
                />
              </Field>
            </DialogPanel>
            <DialogFooter>
              <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
              <Button type="submit">Save certificate</Button>
            </DialogFooter>
          </form>
        </DialogPopup>
      </Dialog>
    </div>
  )
}
