import {
  ArchiveIcon,
  ArchiveRestoreIcon,
  BedDoubleIcon,
  CheckCircle2Icon,
  ClockIcon,
  EllipsisIcon,
  ExternalLinkIcon,
  EyeIcon,
  FileCheck2Icon,
  HomeIcon,
  MailIcon,
  PlusIcon,
  SendIcon,
  ShieldCheckIcon,
  SofaIcon,
  SparklesIcon,
  UsersIcon,
  XIcon,
} from "lucide-react"
import type React from "react"
import { useCallback, useMemo, useState } from "react"
import { Alert, AlertDescription, AlertTitle } from "@proply/ui/components/alert"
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
import { StatBand, type StatBandItem } from "@proply/ui/components/stat-band"
import { StatusDot, StatusPill } from "@proply/ui/components/status-dot"
import { toastManager } from "@proply/ui/components/toast"
import {
  AFFORDABILITY_THRESHOLDS,
  APPLICATION_STAGE_META,
  type ApplicationStage,
  affordabilityTone,
  BRANCH_LABELS,
  type BranchId,
  computeMonthlyRentMultiple,
  computeRentToIncomePercent,
  FURNISHING_LABELS,
  type FurnishingPreference,
  type LettingsApplicantRecord,
  MATCH_STATUS_META,
  REFERENCING_STATUS_META,
  REQUIREMENT_STATUS_META,
} from "../data/lettings-applicants"
import { formatPence } from "../data/properties"
import { useAgencyWorkflows } from "../state/agency-store"

const BEDROOM_FILTER_OPTIONS = [
  { value: "any", label: "Any beds" },
  { value: "0", label: "Studio+" },
  { value: "1", label: "1+ beds" },
  { value: "2", label: "2+ beds" },
  { value: "3", label: "3+ beds" },
  { value: "4", label: "4+ beds" },
] as const

const FURNISHING_FILTER_OPTIONS: { value: "any" | FurnishingPreference; label: string }[] = [
  { value: "any", label: "Any furnishing" },
  { value: "furnished", label: "Furnished" },
  { value: "part_furnished", label: "Part-furnished" },
  { value: "unfurnished", label: "Unfurnished" },
  { value: "either", label: "Flexible" },
]

const FORM_DEFAULTS = {
  fallbackBudgetMinPounds: 2400,
  fallbackBudgetMaxPounds: 3000,
  fallbackAnnualIncomePounds: 110000,
  defaultMoveInDays: 21,
  referenceSeed: 4130,
  maxBedrooms: 10,
} as const

const IN_APPLICATION_STAGES: ApplicationStage[] = [
  "application_pending",
  "referencing",
  "application_accepted",
]

function showToast(
  title: string,
  description?: string,
  type: "success" | "info" | "warning" = "success",
): void {
  toastManager.add({ title, description, type })
}

function resolveBranchId(branchId: string): BranchId {
  if (branchId === "canary-wharf" || branchId === "kensington") {
    return branchId
  }
  return "mayfair"
}

function getInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter((part) => part.length > 0)
  const first = parts[0]
  if (!first) return "NA"
  if (parts.length === 1) return first.slice(0, 2).toUpperCase()
  const last = parts[parts.length - 1] ?? ""
  return `${first[0] ?? ""}${last[0] ?? ""}`.toUpperCase()
}

function householdTags(applicant: LettingsApplicantRecord): string[] {
  const tags: string[] = []
  if (applicant.household.pets) tags.push("Pets")
  if (applicant.household.sharers) tags.push("Sharers")
  if (applicant.household.students) tags.push("Students")
  if (applicant.household.parking) tags.push("Parking")
  if (applicant.household.garden) tags.push("Garden")
  return tags
}

function buildColumns(params: {
  onSelect: (id: string) => void
  onOpenApplicant?: (id: string) => void
  onSendMatches: (id: string) => void
  onStartApplication: (id: string) => void
  onAcceptApplication: (id: string) => void
  onRequestArchive: (id: string) => void
}): DataTableColumnDef<LettingsApplicantRecord>[] {
  const {
    onSelect,
    onOpenApplicant,
    onSendMatches,
    onStartApplication,
    onAcceptApplication,
    onRequestArchive,
  } = params
  return [
    {
      accessorKey: "fullName",
      header: ({ column }) => <DataTableColumnHeader column={column} title="Applicant" />,
      cell: ({ row }) => {
        const applicant = row.original
        return (
          <div className="flex min-w-52 items-center gap-3">
            <Avatar className="size-8 shrink-0">
              <AvatarFallback className="text-xs">{applicant.initials}</AvatarFallback>
            </Avatar>
            <div className="flex min-w-0 flex-col">
              <span className="truncate font-medium text-foreground">{applicant.fullName}</span>
              <div className="flex min-w-0 items-center gap-x-2 text-muted-foreground text-xs">
                <span className="shrink-0 font-mono text-[11px]">{applicant.reference}</span>
                <span className="shrink-0">{applicant.branchName}</span>
                <span className="truncate">{applicant.preferredAreas}</span>
              </div>
            </div>
          </div>
        )
      },
    },
    {
      accessorKey: "budgetMaxPence",
      header: ({ column }) => <DataTableColumnHeader column={column} title="Budget & Specs" />,
      cell: ({ row }) => {
        const applicant = row.original
        const bedLabel = applicant.minBedrooms === 0 ? "Studio+" : `${applicant.minBedrooms}+ bed`
        return (
          <div className="flex flex-col">
            <span className="font-medium text-foreground tabular-nums">
              {formatPence(applicant.budgetMinPence)}–{formatPence(applicant.budgetMaxPence)} pcm
            </span>
            <div className="flex items-center gap-x-2 text-muted-foreground text-xs">
              <span>{bedLabel}</span>
              <span>{FURNISHING_LABELS[applicant.furnishing]}</span>
            </div>
          </div>
        )
      },
    },
    {
      accessorKey: "moveInWithinDays",
      header: ({ column }) => <DataTableColumnHeader column={column} title="Move-in & Income" />,
      cell: ({ row }) => {
        const applicant = row.original
        const multiple = computeMonthlyRentMultiple(
          applicant.annualIncomePence,
          applicant.budgetMaxPence,
        )
        return (
          <div className="flex flex-col">
            <span className="text-foreground text-sm tabular-nums">
              {applicant.targetMoveInDate}
            </span>
            <div className="flex items-center gap-x-2 text-muted-foreground text-xs tabular-nums">
              <span>{formatPence(applicant.annualIncomePence)}/yr</span>
              <span>{multiple.toFixed(1)}x rent</span>
            </div>
          </div>
        )
      },
    },
    {
      accessorKey: "applicationStage",
      header: ({ column }) => <DataTableColumnHeader column={column} title="Stage" />,
      cell: ({ row }) => {
        const applicant = row.original
        const stageMeta = APPLICATION_STAGE_META[applicant.applicationStage]
        const refMeta = REFERENCING_STATUS_META[applicant.referencingStatus]
        return (
          <div className="flex flex-col gap-1">
            <StatusPill label={stageMeta.label} tone={stageMeta.tone} />
            <StatusDot label={`Ref: ${refMeta.label}`} tone={refMeta.tone} />
          </div>
        )
      },
    },
    {
      id: "matches",
      header: "Matches",
      cell: ({ row }) => {
        const applicant = row.original
        const unsentCount = applicant.matches.filter((item) => item.status === "new").length
        const activeCount = applicant.matches.filter((item) => item.status !== "dismissed").length
        if (activeCount === 0) {
          return <span className="text-muted-foreground text-xs">None</span>
        }
        return (
          <div className="flex items-center gap-1.5">
            <Badge size="sm" variant="secondary">
              {activeCount}
            </Badge>
            {unsentCount > 0 && <StatusPill label={`${unsentCount} unsent`} tone="warning" />}
          </div>
        )
      },
    },
    {
      id: "negotiator",
      header: "Negotiator",
      cell: ({ row }) => {
        const user = row.original.assignedUser
        return (
          <div className="flex items-center gap-2">
            <Avatar className="size-6">
              <AvatarFallback className="text-[10px]">{user.initials}</AvatarFallback>
            </Avatar>
            <span className="text-muted-foreground text-xs">{user.name}</span>
          </div>
        )
      },
    },
    {
      id: "actions",
      header: "",
      cell: ({ row }) => {
        const applicant = row.original
        const hasUnsent = applicant.matches.some((match) => match.status === "new")
        return (
          <div className="flex items-center justify-end gap-0.5">
            <Button
              aria-label={`Quick peek ${applicant.fullName}`}
              onClick={(event) => {
                event.stopPropagation()
                onSelect(applicant.id)
              }}
              size="icon-sm"
              variant="ghost"
            >
              <EyeIcon />
            </Button>
            <Menu>
              <MenuTrigger
                aria-label={`Actions for ${applicant.fullName}`}
                onClick={(event) => event.stopPropagation()}
                render={<Button size="icon-sm" variant="ghost" />}
              >
                <EllipsisIcon />
              </MenuTrigger>
              <MenuPopup align="end" className="w-52">
                {onOpenApplicant && (
                  <MenuItem onClick={() => onOpenApplicant(applicant.id)}>
                    <ExternalLinkIcon />
                    Open full case
                  </MenuItem>
                )}
                <MenuItem onClick={() => onSelect(applicant.id)}>
                  <EyeIcon />
                  Quick peek
                </MenuItem>
                {hasUnsent && (
                  <MenuItem onClick={() => onSendMatches(applicant.id)}>
                    <SendIcon />
                    Send matched properties
                  </MenuItem>
                )}
                {applicant.applicationStage === "searching" &&
                  applicant.requirementStatus === "active" && (
                    <MenuItem onClick={() => onStartApplication(applicant.id)}>
                      <FileCheck2Icon />
                      Start tenancy application
                    </MenuItem>
                  )}
                {(applicant.applicationStage === "application_pending" ||
                  applicant.applicationStage === "referencing") && (
                  <MenuItem onClick={() => onAcceptApplication(applicant.id)}>
                    <CheckCircle2Icon />
                    Accept application
                  </MenuItem>
                )}
                <MenuSeparator />
                <MenuItem
                  onClick={() => onRequestArchive(applicant.id)}
                  variant={applicant.requirementStatus === "archived" ? "default" : "destructive"}
                >
                  {applicant.requirementStatus === "archived" ? (
                    <ArchiveRestoreIcon />
                  ) : (
                    <ArchiveIcon />
                  )}
                  {applicant.requirementStatus === "archived"
                    ? "Restore applicant"
                    : "Archive applicant"}
                </MenuItem>
              </MenuPopup>
            </Menu>
          </div>
        )
      },
    },
  ]
}

export interface LettingsApplicantsScreenProps {
  branchId: string
  onOpenProperty: (propertyId: string) => void
  onOpenApplicant?: (applicantId: string) => void
}

export function LettingsApplicantsScreen({
  branchId,
  onOpenProperty,
  onOpenApplicant,
}: LettingsApplicantsScreenProps): React.ReactElement {
  const { lettingsApplicants: applicants, setLettingsApplicants: setApplicants } =
    useAgencyWorkflows()
  const [activeTab, setActiveTab] = useState<string>("active")
  const [search, setSearch] = useState("")
  const [furnishingFilter, setFurnishingFilter] = useState<"any" | FurnishingPreference>("any")
  const [minBedsFilter, setMinBedsFilter] = useState<string>("any")
  const [sorting, setSorting] = useState<SortingState>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [archiveTargetId, setArchiveTargetId] = useState<string | null>(null)
  const [addOpen, setAddOpen] = useState(false)

  const [newName, setNewName] = useState("")
  const [newEmail, setNewEmail] = useState("")
  const [newPhone, setNewPhone] = useState("")
  const [newBudgetMin, setNewBudgetMin] = useState("")
  const [newBudgetMax, setNewBudgetMax] = useState("")
  const [newMinBeds, setNewMinBeds] = useState("2")
  const [newFurnishing, setNewFurnishing] = useState<FurnishingPreference>("furnished")
  const [newMoveIn, setNewMoveIn] = useState("01 Jan 2027")
  const [newIncome, setNewIncome] = useState("")
  const [newOccupation, setNewOccupation] = useState("")

  const scopedApplicants = useMemo(() => {
    return applicants.filter((item) => branchId === "all" || item.branchId === branchId)
  }, [applicants, branchId])

  const counts = useMemo(() => {
    let active = 0
    let inApplication = 0
    let inactive = 0
    let archived = 0
    let referencingCount = 0
    let readyToMove = 0
    let unsentMatches = 0

    for (const item of scopedApplicants) {
      if (item.requirementStatus === "active") {
        active += 1
        if (IN_APPLICATION_STAGES.includes(item.applicationStage)) {
          inApplication += 1
        }
        if (item.applicationStage === "referencing") {
          referencingCount += 1
        }
        if (
          item.moveInWithinDays > 0 &&
          item.moveInWithinDays <= AFFORDABILITY_THRESHOLDS.readyToMoveDays
        ) {
          readyToMove += 1
        }
        unsentMatches += item.matches.filter((match) => match.status === "new").length
      } else if (item.requirementStatus === "inactive") {
        inactive += 1
      } else {
        archived += 1
      }
    }

    return {
      active,
      inApplication,
      inactive,
      archived,
      referencingCount,
      readyToMove,
      unsentMatches,
    }
  }, [scopedApplicants])

  const filteredRows = useMemo(() => {
    const query = search.trim().toLowerCase()
    const bedsNumber = minBedsFilter === "any" ? null : Number(minBedsFilter)

    return scopedApplicants.filter((item) => {
      if (activeTab === "active" && item.requirementStatus !== "active") {
        return false
      }
      if (
        activeTab === "in_application" &&
        (item.requirementStatus !== "active" ||
          !IN_APPLICATION_STAGES.includes(item.applicationStage))
      ) {
        return false
      }
      if (activeTab === "inactive" && item.requirementStatus !== "inactive") {
        return false
      }
      if (activeTab === "archived" && item.requirementStatus !== "archived") {
        return false
      }
      if (furnishingFilter !== "any" && item.furnishing !== furnishingFilter) {
        return false
      }
      if (bedsNumber !== null && item.minBedrooms < bedsNumber) {
        return false
      }
      if (query.length > 0) {
        const haystack =
          `${item.fullName} ${item.reference} ${item.email} ${item.occupation} ${item.preferredAreas} ${item.assignedUser.name}`.toLowerCase()
        if (!haystack.includes(query)) {
          return false
        }
      }
      return true
    })
  }, [scopedApplicants, activeTab, furnishingFilter, minBedsFilter, search])

  const selectedApplicant = useMemo(() => {
    return applicants.find((item) => item.id === selectedId) ?? null
  }, [applicants, selectedId])

  const archiveTarget = useMemo(() => {
    return applicants.find((item) => item.id === archiveTargetId) ?? null
  }, [applicants, archiveTargetId])

  const activeFilterCount = (furnishingFilter !== "any" ? 1 : 0) + (minBedsFilter !== "any" ? 1 : 0)

  const resetFilters = () => {
    setSearch("")
    setFurnishingFilter("any")
    setMinBedsFilter("any")
  }

  const updateApplicant = (
    id: string,
    updater: (current: LettingsApplicantRecord) => LettingsApplicantRecord,
  ) => {
    setApplicants((previous) => previous.map((item) => (item.id === id ? updater(item) : item)))
  }

  const handleSendMatches = useCallback(
    (id: string) => {
      setApplicants((previous) => {
        const target = previous.find((item) => item.id === id)
        if (!target) return previous
        const unsentCount = target.matches.filter((match) => match.status === "new").length
        if (unsentCount === 0) {
          showToast(
            "No unsent matches",
            `All matches have already been sent to ${target.fullName}.`,
            "info",
          )
          return previous
        }
        showToast(
          "Matches sent",
          `Sent ${unsentCount} property match${unsentCount === 1 ? "" : "es"} to ${target.fullName}`,
        )
        return previous.map((current) =>
          current.id === id
            ? {
                ...current,
                matches: current.matches.map((match) =>
                  match.status === "new"
                    ? { ...match, status: "sent", sentAt: "10 Dec 2026" }
                    : match,
                ),
                timeline: [
                  {
                    id: `at-send-${Date.now()}`,
                    text: `Sent ${unsentCount} matched propert${unsentCount === 1 ? "y" : "ies"}`,
                    detail: "Brochure links & viewing slots emailed",
                    when: "Just now",
                  },
                  ...current.timeline,
                ],
              }
            : current,
        )
      })
    },
    [setApplicants],
  )

  const handleDismissMatch = useCallback(
    (applicantId: string, propertyId: string) => {
      setApplicants((previous) =>
        previous.map((current) =>
          current.id === applicantId
            ? {
                ...current,
                matches: current.matches.map((match) =>
                  match.propertyId === propertyId ? { ...match, status: "dismissed" } : match,
                ),
              }
            : current,
        ),
      )
      showToast("Match dismissed", "Property removed from active suggestions", "info")
    },
    [setApplicants],
  )

  const handleStartApplication = useCallback(
    (id: string) => {
      setApplicants((previous) => {
        const target = previous.find((item) => item.id === id)
        if (!target) return previous
        showToast("Tenancy application started", `${target.fullName} moved to Referencing`)
        return previous.map((current) =>
          current.id === id
            ? {
                ...current,
                requirementStatus: "active",
                applicationStage: "referencing",
                referencingStatus:
                  current.referencingStatus === "pending"
                    ? "in_progress"
                    : current.referencingStatus,
                timeline: [
                  {
                    id: `at-start-${Date.now()}`,
                    text: "Tenancy application & referencing started",
                    detail: "Holding deposit request & reference invite issued",
                    when: "Just now",
                  },
                  ...current.timeline,
                ],
              }
            : current,
        )
      })
    },
    [setApplicants],
  )

  const handleAcceptApplication = useCallback(
    (id: string) => {
      setApplicants((previous) => {
        const target = previous.find((item) => item.id === id)
        if (!target) return previous
        showToast("Application accepted", `${target.fullName} cleared for tenancy move-in`)
        return previous.map((current) =>
          current.id === id
            ? {
                ...current,
                requirementStatus: "active",
                applicationStage: "application_accepted",
                referencingStatus: "passed",
                timeline: [
                  {
                    id: `at-accept-${Date.now()}`,
                    text: "Application accepted",
                    detail: "Ready for tenancy creation & AST issue",
                    when: "Just now",
                  },
                  ...current.timeline,
                ],
              }
            : current,
        )
      })
    },
    [setApplicants],
  )

  const handleConfirmArchive = () => {
    if (!archiveTarget) return
    const restoring = archiveTarget.requirementStatus === "archived"
    updateApplicant(archiveTarget.id, (current) => ({
      ...current,
      requirementStatus: restoring ? "active" : "archived",
      timeline: [
        {
          id: `at-arch-${Date.now()}`,
          text: restoring ? "Applicant restored to active search" : "Applicant archived",
          detail: restoring ? "Re-enabled property matching" : "Removed from active matching",
          when: "Just now",
        },
        ...current.timeline,
      ],
    }))
    showToast(restoring ? "Applicant restored" : "Applicant archived", archiveTarget.fullName)
    setArchiveTargetId(null)
  }

  const handleAddApplicant = (event: React.FormEvent) => {
    event.preventDefault()
    const trimmedName = newName.trim()
    if (!trimmedName) return

    const minPounds =
      Number(newBudgetMin.replaceAll(/[^0-9]/g, "")) || FORM_DEFAULTS.fallbackBudgetMinPounds
    const maxPounds = Math.max(
      minPounds,
      Number(newBudgetMax.replaceAll(/[^0-9]/g, "")) || FORM_DEFAULTS.fallbackBudgetMaxPounds,
    )
    const incomePounds =
      Number(newIncome.replaceAll(/[^0-9]/g, "")) || FORM_DEFAULTS.fallbackAnnualIncomePounds
    const resolvedBranch = resolveBranchId(branchId)
    const reference = `APP-${FORM_DEFAULTS.referenceSeed + applicants.length}`

    const record: LettingsApplicantRecord = {
      id: `app-new-${Date.now()}`,
      reference,
      fullName: trimmedName,
      initials: getInitials(trimmedName),
      email: newEmail.trim() || "applicant@example.co.uk",
      phone: newPhone.trim() || "07700 900 123",
      branchId: resolvedBranch,
      branchName: BRANCH_LABELS[resolvedBranch],
      assignedUser: { name: "Charlotte Davies", initials: "CD" },
      requirementStatus: "active",
      applicationStage: "searching",
      budgetMinPence: minPounds * AFFORDABILITY_THRESHOLDS.pencePerPound,
      budgetMaxPence: maxPounds * AFFORDABILITY_THRESHOLDS.pencePerPound,
      minBedrooms: Number(newMinBeds) || 0,
      furnishing: newFurnishing,
      preferredAreas: BRANCH_LABELS[resolvedBranch],
      targetMoveInDate: newMoveIn.trim() || "01 Jan 2027",
      moveInWithinDays: FORM_DEFAULTS.defaultMoveInDays,
      household: {
        pets: false,
        sharers: false,
        students: false,
        parking: false,
        garden: false,
      },
      annualIncomePence: incomePounds * AFFORDABILITY_THRESHOLDS.pencePerPound,
      occupation: newOccupation.trim() || "Salaried Professional",
      coTenantCount: 1,
      guarantorRequired: false,
      guarantorVerified: false,
      referencingStatus: "pending",
      matches: [
        {
          propertyId: resolvedBranch === "canary-wharf" ? "prop-10" : "prop-09",
          reference: resolvedBranch === "canary-wharf" ? "LET-2019" : "LET-2014",
          displayAddress:
            resolvedBranch === "canary-wharf"
              ? "18B Pan Peninsula Square"
              : "Flat 9, 44 Grosvenor Hill",
          postcode: resolvedBranch === "canary-wharf" ? "E14 9HN" : "W1K 3QQ",
          rentPence: resolvedBranch === "canary-wharf" ? 215000 : 465000,
          bedrooms: resolvedBranch === "canary-wharf" ? 0 : 2,
          status: "new",
          sentAt: null,
        },
      ],
      timeline: [
        {
          id: `at-new-${Date.now()}`,
          text: "Applicant registered",
          detail: `${reference}, ${BRANCH_LABELS[resolvedBranch]}`,
          when: "Just now",
        },
      ],
      createdAt: "10 Dec 2026",
    }

    setApplicants((previous) => [record, ...previous])
    setSelectedId(record.id)
    setActiveTab("active")
    showToast("Applicant added", `${trimmedName} (${reference})`)
    setNewName("")
    setNewEmail("")
    setNewPhone("")
    setNewBudgetMin("")
    setNewBudgetMax("")
    setNewIncome("")
    setNewOccupation("")
    setAddOpen(false)
  }

  const statItems: StatBandItem[] = [
    {
      id: "active",
      label: "Active applicants",
      value: counts.active,
      caption: `${counts.inApplication} currently in application`,
      active: activeTab === "active",
      onClick: () => setActiveTab("active"),
    },
    {
      id: "referencing",
      label: "Referencing in progress",
      value: counts.referencingCount,
      caption: "Credit, employer & Right to Rent checks",
      active: activeTab === "in_application",
      onClick: () => setActiveTab("in_application"),
    },
    {
      id: "ready",
      label: "Ready to move <30d",
      value: counts.readyToMove,
      caption: "Target move-in within 30 days",
    },
    {
      id: "matches",
      label: "Unsent matches",
      value: counts.unsentMatches,
      caption: "Suggested letting units awaiting send",
    },
  ]

  const filterTabs: FilterTabOption[] = [
    { id: "active", label: "Active", count: counts.active },
    { id: "in_application", label: "In Application", count: counts.inApplication },
    { id: "inactive", label: "Inactive", count: counts.inactive },
    { id: "archived", label: "Archived", count: counts.archived },
  ]

  const columns = useMemo(
    () =>
      buildColumns({
        onSelect: setSelectedId,
        onOpenApplicant,
        onSendMatches: handleSendMatches,
        onStartApplication: handleStartApplication,
        onAcceptApplication: handleAcceptApplication,
        onRequestArchive: setArchiveTargetId,
      }),
    [onOpenApplicant, handleSendMatches, handleStartApplication, handleAcceptApplication],
  )

  const selectedMultiple = selectedApplicant
    ? computeMonthlyRentMultiple(
        selectedApplicant.annualIncomePence,
        selectedApplicant.budgetMaxPence,
      )
    : 0
  const selectedRentPercent = selectedApplicant
    ? computeRentToIncomePercent(
        selectedApplicant.budgetMaxPence,
        selectedApplicant.annualIncomePence,
      )
    : 0
  const selectedUnsentMatches = selectedApplicant
    ? selectedApplicant.matches.filter((match) => match.status === "new").length
    : 0

  return (
    <div className="flex h-full flex-col gap-5 p-6">
      <PageHeader
        actions={
          <Button onClick={() => setAddOpen(true)} size="sm">
            <PlusIcon />
            Add applicant
          </Button>
        }
        badge={
          <Badge size="sm" variant="secondary">
            {scopedApplicants.length}
          </Badge>
        }
        description="Tenant requirements, affordability ratios, referencing checks, and matched rental properties."
        title="Lettings Applicants"
      />

      <StatBand ariaLabel="Lettings applicant summary" items={statItems} />

      <FilterBar
        activeFilterCount={activeFilterCount}
        activeTab={activeTab}
        filters={
          <>
            <Menu>
              <MenuTrigger
                render={
                  <Button
                    size="sm"
                    variant={furnishingFilter !== "any" ? "secondary" : "outline"}
                  />
                }
              >
                <SofaIcon />
                {FURNISHING_FILTER_OPTIONS.find((opt) => opt.value === furnishingFilter)?.label ??
                  "Furnishing"}
              </MenuTrigger>
              <MenuPopup align="start" className="w-48">
                <MenuGroup>
                  <MenuGroupLabel>Furnishing preference</MenuGroupLabel>
                  <MenuRadioGroup
                    onValueChange={(value) => {
                      if (
                        value === "any" ||
                        value === "furnished" ||
                        value === "part_furnished" ||
                        value === "unfurnished" ||
                        value === "either"
                      ) {
                        setFurnishingFilter(value)
                      }
                    }}
                    value={furnishingFilter}
                  >
                    {FURNISHING_FILTER_OPTIONS.map((option) => (
                      <MenuRadioItem key={option.value} value={option.value}>
                        {option.label}
                      </MenuRadioItem>
                    ))}
                  </MenuRadioGroup>
                </MenuGroup>
              </MenuPopup>
            </Menu>

            <Menu>
              <MenuTrigger
                render={
                  <Button size="sm" variant={minBedsFilter !== "any" ? "secondary" : "outline"} />
                }
              >
                <BedDoubleIcon />
                {BEDROOM_FILTER_OPTIONS.find((opt) => opt.value === minBedsFilter)?.label ??
                  "Bedrooms"}
              </MenuTrigger>
              <MenuPopup align="start" className="w-44">
                <MenuGroup>
                  <MenuGroupLabel>Minimum bedrooms</MenuGroupLabel>
                  <MenuRadioGroup onValueChange={setMinBedsFilter} value={minBedsFilter}>
                    {BEDROOM_FILTER_OPTIONS.map((option) => (
                      <MenuRadioItem key={option.value} value={option.value}>
                        {option.label}
                      </MenuRadioItem>
                    ))}
                  </MenuRadioGroup>
                </MenuGroup>
              </MenuPopup>
            </Menu>
          </>
        }
        onClearFilters={resetFilters}
        onSearchChange={setSearch}
        onTabChange={setActiveTab}
        search={search}
        searchPlaceholder="Search name, ref, email, area, occupation..."
        tabs={filterTabs}
      />

      <DataTable
        activeRowId={selectedId}
        columns={columns}
        data={filteredRows}
        emptyState={{
          icon: <UsersIcon />,
          title: "No applicants match these filters",
          description: "Clear your active filters or register a new tenant applicant.",
          action: (
            <div className="flex items-center gap-2">
              <Button onClick={resetFilters} size="sm" variant="outline">
                Clear filters
              </Button>
              <Button onClick={() => setAddOpen(true)} size="sm">
                <PlusIcon />
                Add applicant
              </Button>
            </div>
          ),
        }}
        fill
        getRowId={(row) => row.id}
        onRowClick={(row) => (onOpenApplicant ? onOpenApplicant(row.id) : setSelectedId(row.id))}
        onSortingChange={setSorting}
        sorting={sorting}
      />

      <RecordDrawer
        actions={
          selectedApplicant ? (
            <>
              {onOpenApplicant && (
                <Button
                  onClick={() => {
                    const id = selectedApplicant.id
                    setSelectedId(null)
                    onOpenApplicant(id)
                  }}
                  size="sm"
                  variant="outline"
                >
                  <ExternalLinkIcon />
                  Open full case
                </Button>
              )}
              {selectedApplicant.applicationStage === "searching" &&
                selectedApplicant.requirementStatus === "active" && (
                  <Button onClick={() => handleStartApplication(selectedApplicant.id)} size="sm">
                    <FileCheck2Icon />
                    Start tenancy application
                  </Button>
                )}
              {(selectedApplicant.applicationStage === "application_pending" ||
                selectedApplicant.applicationStage === "referencing") && (
                <Button onClick={() => handleAcceptApplication(selectedApplicant.id)} size="sm">
                  <CheckCircle2Icon />
                  Accept application
                </Button>
              )}
              {selectedUnsentMatches > 0 && (
                <Button
                  onClick={() => handleSendMatches(selectedApplicant.id)}
                  size="sm"
                  variant="outline"
                >
                  <SendIcon />
                  Send matches ({selectedUnsentMatches})
                </Button>
              )}
              <Button
                onClick={() => setArchiveTargetId(selectedApplicant.id)}
                size="sm"
                variant="outline"
              >
                {selectedApplicant.requirementStatus === "archived" ? (
                  <ArchiveRestoreIcon />
                ) : (
                  <ArchiveIcon />
                )}
                {selectedApplicant.requirementStatus === "archived" ? "Restore" : "Archive"}
              </Button>
            </>
          ) : undefined
        }
        badges={
          selectedApplicant ? (
            <>
              <StatusPill
                label={REQUIREMENT_STATUS_META[selectedApplicant.requirementStatus].label}
                tone={REQUIREMENT_STATUS_META[selectedApplicant.requirementStatus].tone}
              />
              <StatusPill
                label={APPLICATION_STAGE_META[selectedApplicant.applicationStage].label}
                tone={APPLICATION_STAGE_META[selectedApplicant.applicationStage].tone}
              />
              <StatusPill
                label={`Ref: ${REFERENCING_STATUS_META[selectedApplicant.referencingStatus].label}`}
                tone={REFERENCING_STATUS_META[selectedApplicant.referencingStatus].tone}
              />
            </>
          ) : undefined
        }
        leading={
          selectedApplicant ? (
            <Avatar className="size-10 shrink-0">
              <AvatarFallback>{selectedApplicant.initials}</AvatarFallback>
            </Avatar>
          ) : undefined
        }
        onOpenChange={(open) => {
          if (!open) setSelectedId(null)
        }}
        open={selectedApplicant !== null}
        subtitle={
          selectedApplicant
            ? `${selectedApplicant.reference}, ${selectedApplicant.branchName} (${selectedApplicant.email})`
            : undefined
        }
        title={selectedApplicant?.fullName ?? ""}
      >
        {selectedApplicant && (
          <>
            <RecordSection title="Requirements & Household">
              <RecordMetaGrid
                items={[
                  {
                    label: "Monthly budget",
                    value: (
                      <span className="tabular-nums">
                        {formatPence(selectedApplicant.budgetMinPence)}–
                        {formatPence(selectedApplicant.budgetMaxPence)} pcm
                      </span>
                    ),
                  },
                  {
                    label: "Target move-in",
                    value: selectedApplicant.targetMoveInDate,
                  },
                  {
                    label: "Bedrooms & furnishing",
                    value: `${selectedApplicant.minBedrooms === 0 ? "Studio+" : `${selectedApplicant.minBedrooms}+ beds`}, ${FURNISHING_LABELS[selectedApplicant.furnishing]}`,
                  },
                  {
                    label: "Preferred areas",
                    value: selectedApplicant.preferredAreas,
                  },
                  {
                    label: "Contact phone",
                    value: selectedApplicant.phone,
                  },
                  {
                    label: "Negotiator",
                    value: selectedApplicant.assignedUser.name,
                  },
                ]}
              />
              <div className="flex flex-wrap items-center gap-1.5">
                {householdTags(selectedApplicant).length > 0 ? (
                  householdTags(selectedApplicant).map((tag) => (
                    <Badge key={tag} size="sm" variant="secondary">
                      {tag}
                    </Badge>
                  ))
                ) : (
                  <span className="text-muted-foreground text-xs">
                    Standard single/couple household, no special household flags
                  </span>
                )}
              </div>
            </RecordSection>

            <RecordSection title="Referencing & Affordability">
              {selectedMultiple < AFFORDABILITY_THRESHOLDS.ukMonthlyRentMultiple && (
                <Alert variant="warning">
                  <ShieldCheckIcon />
                  <AlertTitle>Below 30x UK affordability threshold</AlertTitle>
                  <AlertDescription>
                    Income is {selectedMultiple.toFixed(1)}x max monthly rent.{" "}
                    {selectedApplicant.guarantorVerified
                      ? "UK homeowner guarantor has been verified."
                      : "A verified UK guarantor or advance rent is required."}
                  </AlertDescription>
                </Alert>
              )}
              <RecordMetaGrid
                items={[
                  {
                    label: "Annual income",
                    value: (
                      <span className="tabular-nums">
                        {formatPence(selectedApplicant.annualIncomePence)}
                      </span>
                    ),
                  },
                  {
                    label: "Affordability ratio",
                    value: (
                      <StatusPill
                        label={`${selectedMultiple.toFixed(1)}x rent (${selectedRentPercent}% of income)`}
                        tone={affordabilityTone(selectedMultiple)}
                      />
                    ),
                  },
                  {
                    label: "Occupation",
                    value: selectedApplicant.occupation,
                  },
                  {
                    label: "Adult tenants",
                    value: `${selectedApplicant.coTenantCount} ${selectedApplicant.coTenantCount === 1 ? "tenant" : "co-tenants"}`,
                  },
                  {
                    label: "Guarantor",
                    value: selectedApplicant.guarantorRequired
                      ? selectedApplicant.guarantorVerified
                        ? "Required (Verified)"
                        : "Required (Pending)"
                      : "Not required",
                  },
                  {
                    label: "Credit & ID check",
                    value: (
                      <StatusDot
                        label={REFERENCING_STATUS_META[selectedApplicant.referencingStatus].label}
                        tone={REFERENCING_STATUS_META[selectedApplicant.referencingStatus].tone}
                      />
                    ),
                  },
                ]}
              />
            </RecordSection>

            <RecordSection
              action={
                selectedUnsentMatches > 0 ? (
                  <Button
                    onClick={() => handleSendMatches(selectedApplicant.id)}
                    size="xs"
                    variant="outline"
                  >
                    <SendIcon />
                    Send all unsent
                  </Button>
                ) : undefined
              }
              title={`Matched Properties (${selectedApplicant.matches.length})`}
            >
              <div className="flex flex-col divide-y rounded-xl border bg-card">
                {selectedApplicant.matches.map((match) => (
                  <div
                    className="flex items-center justify-between gap-3 px-3.5 py-2.5"
                    key={match.propertyId}
                  >
                    <button
                      className="flex min-w-0 flex-1 items-center gap-2.5 text-left hover:underline"
                      onClick={() => onOpenProperty(match.propertyId)}
                      type="button"
                    >
                      <span className="flex size-7 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground">
                        <HomeIcon className="size-3.5" />
                      </span>
                      <div className="flex min-w-0 flex-col">
                        <span className="truncate font-medium text-foreground text-xs">
                          {match.displayAddress}
                        </span>
                        <div className="flex min-w-0 items-center gap-x-2 text-muted-foreground text-xs tabular-nums">
                          <span className="shrink-0 font-mono text-[11px]">{match.reference}</span>
                          <span className="shrink-0">{match.postcode}</span>
                          <span className="truncate font-medium text-foreground/80">
                            {formatPence(match.rentPence)} pcm
                          </span>
                        </div>
                      </div>
                    </button>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <StatusPill
                        label={MATCH_STATUS_META[match.status].label}
                        tone={MATCH_STATUS_META[match.status].tone}
                      />
                      <Button
                        aria-label={`Open ${match.displayAddress}`}
                        onClick={() => onOpenProperty(match.propertyId)}
                        size="icon-xs"
                        variant="ghost"
                      >
                        <ExternalLinkIcon />
                      </Button>
                      {match.status !== "dismissed" && (
                        <Button
                          aria-label={`Dismiss ${match.displayAddress}`}
                          onClick={() => handleDismissMatch(selectedApplicant.id, match.propertyId)}
                          size="icon-xs"
                          variant="ghost"
                        >
                          <XIcon />
                        </Button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </RecordSection>

            <RecordSection title="Activity">
              <RecordTimeline
                entries={selectedApplicant.timeline.map((entry) => ({
                  id: entry.id,
                  icon: entry.text.toLowerCase().includes("match") ? (
                    <SparklesIcon />
                  ) : entry.text.toLowerCase().includes("email") ||
                    entry.text.toLowerCase().includes("sent") ? (
                    <MailIcon />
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

      <ConfirmDialog
        confirmLabel={archiveTarget?.requirementStatus === "archived" ? "Restore" : "Archive"}
        description={
          archiveTarget?.requirementStatus === "archived"
            ? `Restore ${archiveTarget.fullName} to active lettings search and property matching?`
            : `Archive ${archiveTarget?.fullName ?? "this applicant"}? They will stop receiving automatic property match alerts.`
        }
        destructive={archiveTarget?.requirementStatus !== "archived"}
        onConfirm={handleConfirmArchive}
        onOpenChange={(open) => {
          if (!open) setArchiveTargetId(null)
        }}
        open={archiveTarget !== null}
        title={
          archiveTarget?.requirementStatus === "archived"
            ? "Restore applicant?"
            : "Archive applicant?"
        }
      />

      <Dialog onOpenChange={setAddOpen} open={addOpen}>
        <DialogPopup>
          <DialogHeader>
            <DialogTitle>Add lettings applicant</DialogTitle>
            <DialogDescription>
              Register a prospective tenant with monthly rent budget, move-in target, and income
              details.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleAddApplicant}>
            <DialogPanel className="flex flex-col gap-4">
              <Field>
                <FieldLabel>Full name</FieldLabel>
                <Input
                  onChange={(event) => setNewName(event.target.value)}
                  placeholder="e.g. Eleanor Vance"
                  required
                  value={newName}
                />
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field>
                  <FieldLabel>Email</FieldLabel>
                  <Input
                    onChange={(event) => setNewEmail(event.target.value)}
                    placeholder="eleanor@company.co.uk"
                    type="email"
                    value={newEmail}
                  />
                </Field>
                <Field>
                  <FieldLabel>Phone</FieldLabel>
                  <Input
                    onChange={(event) => setNewPhone(event.target.value)}
                    placeholder="07700 900 412"
                    value={newPhone}
                  />
                </Field>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <Field>
                  <FieldLabel>Min budget (£ pcm)</FieldLabel>
                  <Input
                    onChange={(event) => setNewBudgetMin(event.target.value)}
                    placeholder="2400"
                    value={newBudgetMin}
                  />
                </Field>
                <Field>
                  <FieldLabel>Max budget (£ pcm)</FieldLabel>
                  <Input
                    onChange={(event) => setNewBudgetMax(event.target.value)}
                    placeholder="3200"
                    value={newBudgetMax}
                  />
                </Field>
                <Field>
                  <FieldLabel>Min bedrooms</FieldLabel>
                  <Input
                    max={FORM_DEFAULTS.maxBedrooms}
                    min={0}
                    onChange={(event) => setNewMinBeds(event.target.value)}
                    type="number"
                    value={newMinBeds}
                  />
                </Field>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <Field>
                  <FieldLabel>Furnishing</FieldLabel>
                  <Select
                    onValueChange={(value) => {
                      if (
                        value === "furnished" ||
                        value === "part_furnished" ||
                        value === "unfurnished" ||
                        value === "either"
                      ) {
                        setNewFurnishing(value)
                      }
                    }}
                    value={newFurnishing}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectPopup>
                      <SelectItem value="furnished">Furnished</SelectItem>
                      <SelectItem value="part_furnished">Part-furnished</SelectItem>
                      <SelectItem value="unfurnished">Unfurnished</SelectItem>
                      <SelectItem value="either">Flexible</SelectItem>
                    </SelectPopup>
                  </Select>
                </Field>
                <Field>
                  <FieldLabel>Target move-in</FieldLabel>
                  <Input
                    onChange={(event) => setNewMoveIn(event.target.value)}
                    placeholder="01 Jan 2027"
                    value={newMoveIn}
                  />
                </Field>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <Field>
                  <FieldLabel>Annual income (£)</FieldLabel>
                  <Input
                    onChange={(event) => setNewIncome(event.target.value)}
                    placeholder="115000"
                    value={newIncome}
                  />
                </Field>
                <Field>
                  <FieldLabel>Occupation</FieldLabel>
                  <Input
                    onChange={(event) => setNewOccupation(event.target.value)}
                    placeholder="e.g. Senior Consultant"
                    value={newOccupation}
                  />
                </Field>
              </div>
            </DialogPanel>
            <DialogFooter>
              <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
              <Button type="submit">Add applicant</Button>
            </DialogFooter>
          </form>
        </DialogPopup>
      </Dialog>
    </div>
  )
}
