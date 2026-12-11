import {
  ArchiveIcon,
  ArchiveRestoreIcon,
  ArrowUpRightIcon,
  BedDoubleIcon,
  CheckCircle2Icon,
  EllipsisIcon,
  EyeIcon,
  MailIcon,
  MessageSquareIcon,
  PauseCircleIcon,
  PhoneIcon,
  PlayCircleIcon,
  PlusIcon,
  SendIcon,
  ShieldAlertIcon,
  ShieldCheckIcon,
  SlidersHorizontalIcon,
  SparklesIcon,
  UserPlusIcon,
  UsersIcon,
  XIcon,
} from "lucide-react"
import type React from "react"
import { useCallback, useMemo, useState } from "react"
import { Avatar, AvatarFallback } from "@proply/ui/components/avatar"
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
  MenuCheckboxItem,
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
import { StatusDot, StatusPill, type StatusTone } from "@proply/ui/components/status-dot"
import { Textarea } from "@proply/ui/components/textarea"
import { toastManager } from "@proply/ui/components/toast"
import { cn } from "@proply/ui/lib/utils"
import { formatPence, INITIAL_PROPERTIES, type PropertyRecord } from "../data/properties"
import {
  AGENCY_STAFF,
  AML_STATUS_META,
  BRANCH_NAMES,
  type BranchId,
  BUYING_POSITION_META,
  BUYING_POSITIONS,
  type BuyingPosition,
  FINANCING_STATUS_META,
  FINANCING_STATUSES,
  type FinancingStatus,
  MATCH_STATE_META,
  type SalesApplicantRecord,
} from "../data/sales-applicants"
import { useAgencyWorkflows } from "../state/agency-store"

type ApplicantTab = "active" | "inactive" | "archived"

const APPLICANT_CONFIG = {
  pencePerPound: 100,
  defaultMinBudgetPounds: 850000,
  defaultMaxBudgetPounds: 1500000,
  referenceBase: 3080,
  maxBedroomsInput: 10,
  defaultNewMatchScore: 88,
  todayLabel: "09 Dec 2026",
} as const

const BEDROOM_FILTER_OPTIONS = [
  { value: "any", label: "Any beds" },
  { value: "1", label: "1+ beds" },
  { value: "2", label: "2+ beds" },
  { value: "3", label: "3+ beds" },
  { value: "4", label: "4+ beds" },
  { value: "5", label: "5+ beds" },
] as const

const avatarToneClasses: Record<StatusTone, string> = {
  neutral: "bg-muted text-muted-foreground",
  info: "bg-sky-500/12 text-sky-700 dark:text-sky-300",
  success: "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300",
  warning: "bg-amber-500/14 text-amber-800 dark:text-amber-300",
  destructive: "bg-red-500/12 text-red-700 dark:text-red-300",
  violet: "bg-violet-500/12 text-violet-700 dark:text-violet-300",
  teal: "bg-teal-500/12 text-teal-700 dark:text-teal-300",
  orange: "bg-orange-500/12 text-orange-700 dark:text-orange-300",
}

function getInitials(firstName: string, lastName: string): string {
  const first = firstName.trim()[0]?.toUpperCase() ?? ""
  const last = lastName.trim()[0]?.toUpperCase() ?? ""
  return `${first}${last}` || "AP"
}

function resolveBranchId(branchId: string): BranchId {
  if (branchId === "canary-wharf" || branchId === "kensington") {
    return branchId
  }
  return "mayfair"
}

function isBuyingPosition(value: string): value is BuyingPosition {
  return BUYING_POSITIONS.some((item) => item === value)
}

function isFinancingStatus(value: string): value is FinancingStatus {
  return FINANCING_STATUSES.some((item) => item === value)
}

function isApplicantTab(value: string): value is ApplicantTab {
  return value === "active" || value === "inactive" || value === "archived"
}

function showSuccessToast(title: string, description?: string): void {
  toastManager.add({ title, description, type: "success" })
}

function showWarningToast(title: string, description?: string): void {
  toastManager.add({ title, description, type: "warning" })
}

function findPropertyById(propertyId: string): PropertyRecord | undefined {
  return INITIAL_PROPERTIES.find((property) => property.id === propertyId)
}

function buildApplicantColumns(params: {
  onSelect: (id: string) => void
  onOpenApplicant?: (id: string) => void
  onToggleRequirement: (applicant: SalesApplicantRecord) => void
  onToggleArchive: (applicant: SalesApplicantRecord) => void
  onRunAml: (applicant: SalesApplicantRecord) => void
  onSendMatches: (applicant: SalesApplicantRecord) => void
}): DataTableColumnDef<SalesApplicantRecord>[] {
  const {
    onSelect,
    onOpenApplicant,
    onToggleRequirement,
    onToggleArchive,
    onRunAml,
    onSendMatches,
  } = params
  return [
    {
      accessorKey: "fullName",
      header: ({ column }) => <DataTableColumnHeader column={column} title="Applicant" />,
      cell: ({ row }) => {
        const applicant = row.original
        return (
          <div className="flex min-w-52 items-center gap-3">
            <Avatar className="[--avatar-size:--spacing(8)]">
              <AvatarFallback
                className={cn("font-medium text-xs", avatarToneClasses[applicant.accentTone])}
              >
                {getInitials(applicant.firstName, applicant.lastName)}
              </AvatarFallback>
            </Avatar>
            <div className="flex min-w-0 flex-col">
              <span className="truncate font-medium text-foreground">{applicant.fullName}</span>
              <div className="flex items-center gap-x-2.5 truncate text-muted-foreground text-xs">
                <span className="shrink-0 font-mono text-[11px]">{applicant.reference}</span>
                <span className="truncate">{applicant.email}</span>
              </div>
            </div>
          </div>
        )
      },
    },
    {
      accessorKey: "buyingPosition",
      header: ({ column }) => <DataTableColumnHeader column={column} title="Position & Finance" />,
      cell: ({ row }) => {
        const applicant = row.original
        const position = BUYING_POSITION_META[applicant.buyingPosition]
        const finance = FINANCING_STATUS_META[applicant.financingStatus]
        return (
          <div className="flex flex-col gap-1">
            <div>
              <StatusPill label={position.label} tone={position.tone} />
            </div>
            <span className="text-muted-foreground text-xs">{finance.label}</span>
          </div>
        )
      },
    },
    {
      accessorKey: "maxBudgetPence",
      header: ({ column }) => <DataTableColumnHeader column={column} title="Budget & Criteria" />,
      cell: ({ row }) => {
        const applicant = row.original
        return (
          <div className="flex min-w-44 flex-col">
            <span className="font-medium text-foreground tabular-nums">
              {formatPence(applicant.minBudgetPence)} – {formatPence(applicant.maxBudgetPence)}
            </span>
            <div className="flex items-center gap-x-2.5 truncate text-muted-foreground text-xs">
              <span className="shrink-0 tabular-nums">{applicant.minBedrooms}+ bed</span>
              <span className="truncate">{applicant.targetAreas.slice(0, 2).join(", ")}</span>
            </div>
          </div>
        )
      },
    },
    {
      id: "matches",
      header: "Matches",
      cell: ({ row }) => {
        const applicant = row.original
        const unsentCount = applicant.matches.filter((match) => match.matchState === "new").length
        const activeCount = applicant.matches.filter(
          (match) => match.matchState !== "dismissed",
        ).length
        return (
          <div className="flex items-center gap-2">
            {unsentCount > 0 ? (
              <StatusPill label={`${unsentCount} unsent`} tone="warning" />
            ) : activeCount > 0 ? (
              <StatusDot label={`${activeCount} sent`} tone="success" />
            ) : (
              <span className="text-muted-foreground text-xs">No matches</span>
            )}
          </div>
        )
      },
    },
    {
      accessorKey: "amlStatus",
      header: "AML",
      cell: ({ row }) => {
        const meta = AML_STATUS_META[row.original.amlStatus]
        return <StatusDot label={meta.label} tone={meta.tone} />
      },
    },
    {
      accessorKey: "lastContactedAt",
      header: "Negotiator",
      cell: ({ row }) => {
        const applicant = row.original
        return (
          <div className="flex flex-col">
            <span className="text-foreground text-xs">{applicant.assignedUser.name}</span>
            <span className="text-muted-foreground text-xs">{applicant.lastContactedAt}</span>
          </div>
        )
      },
    },
    {
      id: "actions",
      header: "",
      cell: ({ row }) => {
        const applicant = row.original
        const hasUnsent = applicant.matches.some((match) => match.matchState === "new")
        return (
          <div className="flex items-center justify-end gap-1">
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
                    <ArrowUpRightIcon />
                    Open full case
                  </MenuItem>
                )}
                <MenuItem onClick={() => onSelect(applicant.id)}>
                  <EyeIcon />
                  Quick peek drawer
                </MenuItem>
                {hasUnsent && (
                  <MenuItem onClick={() => onSendMatches(applicant)}>
                    <SendIcon />
                    Send unsent matches
                  </MenuItem>
                )}
                {applicant.amlStatus !== "verified" && (
                  <MenuItem onClick={() => onRunAml(applicant)}>
                    <ShieldCheckIcon />
                    Run AML check
                  </MenuItem>
                )}
                {applicant.recordStatus === "in_use" && (
                  <MenuItem onClick={() => onToggleRequirement(applicant)}>
                    {applicant.requirementStatus === "active" ? (
                      <PauseCircleIcon />
                    ) : (
                      <PlayCircleIcon />
                    )}
                    {applicant.requirementStatus === "active" ? "Mark inactive" : "Mark active"}
                  </MenuItem>
                )}
                <MenuSeparator />
                <MenuItem
                  onClick={() => onToggleArchive(applicant)}
                  variant={applicant.recordStatus === "archived" ? "default" : "destructive"}
                >
                  {applicant.recordStatus === "archived" ? <ArchiveRestoreIcon /> : <ArchiveIcon />}
                  {applicant.recordStatus === "archived"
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

export interface SalesApplicantsScreenProps {
  branchId: string
  onOpenProperty: (propertyId: string) => void
  onOpenApplicant?: (applicantId: string) => void
}

export function SalesApplicantsScreen({
  branchId,
  onOpenProperty,
  onOpenApplicant,
}: SalesApplicantsScreenProps): React.ReactElement {
  const { salesApplicants: applicants, setSalesApplicants: setApplicants } = useAgencyWorkflows()
  const [activeTab, setActiveTab] = useState<ApplicantTab>("active")
  const [search, setSearch] = useState("")
  const [positionFilter, setPositionFilter] = useState<BuyingPosition[]>([])
  const [minBedsFilter, setMinBedsFilter] = useState("any")
  const [sorting, setSorting] = useState<SortingState>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [noteDraft, setNoteDraft] = useState("")

  const [addOpen, setAddOpen] = useState(false)
  const [newFirstName, setNewFirstName] = useState("")
  const [newLastName, setNewLastName] = useState("")
  const [newEmail, setNewEmail] = useState("")
  const [newPhone, setNewPhone] = useState("")
  const [newPosition, setNewPosition] = useState<BuyingPosition>("cash_buyer")
  const [newFinancing, setNewFinancing] = useState<FinancingStatus>("aip_confirmed")
  const [newMinBudget, setNewMinBudget] = useState("")
  const [newMaxBudget, setNewMaxBudget] = useState("")
  const [newMinBeds, setNewMinBeds] = useState("2")
  const [newAreas, setNewAreas] = useState("")

  const branchScoped = useMemo(() => {
    if (branchId === "all") return applicants
    return applicants.filter((applicant) => applicant.branchId === branchId)
  }, [applicants, branchId])

  const tabCounts = useMemo(() => {
    let active = 0
    let inactive = 0
    let archived = 0
    for (const applicant of branchScoped) {
      if (applicant.recordStatus === "archived") {
        archived += 1
      } else if (applicant.requirementStatus === "active") {
        active += 1
      } else {
        inactive += 1
      }
    }
    return { active, inactive, archived }
  }, [branchScoped])

  const stats = useMemo((): StatBandItem[] => {
    const activeBuyers = branchScoped.filter(
      (applicant) =>
        applicant.recordStatus === "in_use" && applicant.requirementStatus === "active",
    )
    const chainFreeCount = activeBuyers.filter(
      (applicant) => BUYING_POSITION_META[applicant.buyingPosition].chainFree,
    ).length
    const unsentMatches = activeBuyers.reduce(
      (total, applicant) =>
        total + applicant.matches.filter((match) => match.matchState === "new").length,
      0,
    )
    const amlPendingCount = activeBuyers.filter(
      (applicant) => applicant.amlStatus !== "verified",
    ).length

    return [
      {
        id: "active-buyers",
        label: "Active buyers",
        value: activeBuyers.length,
        caption: `${tabCounts.inactive} inactive, ${tabCounts.archived} archived`,
        meter: {
          filled: activeBuyers.length,
          total: Math.max(1, branchScoped.length),
          tone: "primary",
        },
      },
      {
        id: "chain-free",
        label: "Cash / chain-free",
        value: chainFreeCount,
        hint:
          activeBuyers.length > 0
            ? `${Math.round((chainFreeCount / activeBuyers.length) * 100)}%`
            : "0%",
        caption: "Ready to proceed without sale chain",
        meter: {
          filled: chainFreeCount,
          total: Math.max(1, activeBuyers.length),
          tone: "success",
        },
      },
      {
        id: "unsent-matches",
        label: "Unsent matches",
        value: unsentMatches,
        caption: "Matched stock waiting to be emailed",
        icon: <SparklesIcon className="size-4 text-amber-600 dark:text-amber-400" />,
      },
      {
        id: "aml-pending",
        label: "AML pending",
        value: amlPendingCount,
        caption: "Pending, refer, or not started checks",
        icon: <ShieldAlertIcon className="size-4 text-muted-foreground" />,
      },
    ]
  }, [branchScoped, tabCounts.archived, tabCounts.inactive])

  const filteredApplicants = useMemo(() => {
    const query = search.trim().toLowerCase()
    const bedsThreshold = minBedsFilter === "any" ? 0 : Number(minBedsFilter)

    return branchScoped.filter((applicant) => {
      if (activeTab === "archived") {
        if (applicant.recordStatus !== "archived") return false
      } else {
        if (applicant.recordStatus !== "in_use") return false
        if (applicant.requirementStatus !== activeTab) return false
      }

      if (positionFilter.length > 0 && !positionFilter.includes(applicant.buyingPosition)) {
        return false
      }

      if (bedsThreshold > 0 && applicant.minBedrooms < bedsThreshold) {
        return false
      }

      if (query.length > 0) {
        const haystack = [
          applicant.fullName,
          applicant.reference,
          applicant.email,
          applicant.phone,
          applicant.assignedUser.name,
          ...applicant.targetAreas,
        ]
          .join(" ")
          .toLowerCase()
        if (!haystack.includes(query)) return false
      }

      return true
    })
  }, [activeTab, branchScoped, minBedsFilter, positionFilter, search])

  const selectedApplicant = useMemo(
    () => applicants.find((applicant) => applicant.id === selectedId) ?? null,
    [applicants, selectedId],
  )

  const duplicateSurnameMatch = useMemo(() => {
    const trimmed = newLastName.trim().toLowerCase()
    if (trimmed.length < 2) return null
    return applicants.find((applicant) => applicant.lastName.toLowerCase() === trimmed) ?? null
  }, [applicants, newLastName])

  const activeFilterCount = (positionFilter.length > 0 ? 1 : 0) + (minBedsFilter !== "any" ? 1 : 0)

  function resetFilters(): void {
    setSearch("")
    setPositionFilter([])
    setMinBedsFilter("any")
  }

  function togglePositionFilter(position: BuyingPosition): void {
    setPositionFilter((current) =>
      current.includes(position)
        ? current.filter((item) => item !== position)
        : [...current, position],
    )
  }

  const updateApplicant = useCallback(
    (
      applicantId: string,
      updater: (current: SalesApplicantRecord) => SalesApplicantRecord,
    ): void => {
      setApplicants((current) =>
        current.map((applicant) => (applicant.id === applicantId ? updater(applicant) : applicant)),
      )
    },
    [setApplicants],
  )

  const handleRunAml = useCallback(
    (applicant: SalesApplicantRecord): void => {
      updateApplicant(applicant.id, (current) => ({
        ...current,
        amlStatus: "verified",
        amlCheckedAt: APPLICANT_CONFIG.todayLabel,
        lastContactedAt: "Just now",
        timeline: [
          {
            id: `at-aml-${Date.now()}`,
            summary: "AML identity & sanctions check verified",
            detail: "Electronic KYC check passed with no PEP or sanctions matches",
            user: "Hannah Brooks",
            when: "Just now",
          },
          ...current.timeline,
        ],
      }))
      showSuccessToast("AML check verified", `${applicant.fullName} cleared for offers`)
    },
    [updateApplicant],
  )

  const handleSendMatches = useCallback(
    (applicant: SalesApplicantRecord): void => {
      const unsent = applicant.matches.filter((match) => match.matchState === "new")
      if (unsent.length === 0) return

      const propertyLabels = unsent
        .map((match) => findPropertyById(match.propertyId)?.displayAddress ?? match.propertyId)
        .join(", ")

      updateApplicant(applicant.id, (current) => ({
        ...current,
        lastContactedAt: "Just now",
        matches: current.matches.map((match) =>
          match.matchState === "new"
            ? { ...match, matchState: "sent", sentAt: APPLICANT_CONFIG.todayLabel }
            : match,
        ),
        timeline: [
          {
            id: `at-match-${Date.now()}`,
            summary: `Sent ${unsent.length} matched propert${unsent.length === 1 ? "y" : "ies"}`,
            detail: propertyLabels,
            user: current.assignedUser.name,
            when: "Just now",
          },
          ...current.timeline,
        ],
      }))
      showSuccessToast(
        `Sent ${unsent.length} match${unsent.length === 1 ? "" : "es"}`,
        `Property particulars emailed to ${applicant.fullName}`,
      )
    },
    [updateApplicant],
  )

  function handleDismissMatch(applicantId: string, propertyId: string): void {
    updateApplicant(applicantId, (current) => ({
      ...current,
      matches: current.matches.map((match) =>
        match.propertyId === propertyId
          ? {
              ...match,
              matchState: match.matchState === "dismissed" ? "new" : "dismissed",
            }
          : match,
      ),
    }))
  }

  const handleToggleRequirement = useCallback(
    (applicant: SalesApplicantRecord): void => {
      const nextStatus = applicant.requirementStatus === "active" ? "inactive" : "active"
      updateApplicant(applicant.id, (current) => ({
        ...current,
        requirementStatus: nextStatus,
        lastContactedAt: "Just now",
        timeline: [
          {
            id: `at-req-${Date.now()}`,
            summary: `Requirement marked ${nextStatus}`,
            detail:
              nextStatus === "active"
                ? "Re-enabled for automatic property matching"
                : "Paused from automatic property matching",
            user: current.assignedUser.name,
            when: "Just now",
          },
          ...current.timeline,
        ],
      }))
      showSuccessToast(
        applicant.fullName,
        nextStatus === "active" ? "Applicant marked active" : "Applicant marked inactive",
      )
    },
    [updateApplicant],
  )

  const handleToggleArchive = useCallback(
    (applicant: SalesApplicantRecord): void => {
      const nextRecordStatus = applicant.recordStatus === "archived" ? "in_use" : "archived"
      updateApplicant(applicant.id, (current) => ({
        ...current,
        recordStatus: nextRecordStatus,
        requirementStatus: nextRecordStatus === "archived" ? "inactive" : current.requirementStatus,
        timeline: [
          {
            id: `at-arc-${Date.now()}`,
            summary: nextRecordStatus === "archived" ? "Applicant archived" : "Applicant restored",
            detail:
              nextRecordStatus === "archived"
                ? "Moved out of active buyer list"
                : "Returned to active workspace",
            user: current.assignedUser.name,
            when: "Just now",
          },
          ...current.timeline,
        ],
      }))
      showSuccessToast(
        applicant.fullName,
        nextRecordStatus === "archived" ? "Archived applicant record" : "Restored applicant record",
      )
    },
    [updateApplicant],
  )

  function handleAddNote(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault()
    if (!selectedApplicant) return
    const trimmed = noteDraft.trim()
    if (!trimmed) return

    updateApplicant(selectedApplicant.id, (current) => ({
      ...current,
      lastContactedAt: "Just now",
      timeline: [
        {
          id: `at-note-${Date.now()}`,
          summary: "Negotiator note logged",
          detail: trimmed,
          user: current.assignedUser.name,
          when: "Just now",
        },
        ...current.timeline,
      ],
    }))
    setNoteDraft("")
    showSuccessToast("Note added", `Logged against ${selectedApplicant.fullName}`)
  }

  function handleAddApplicant(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault()
    const first = newFirstName.trim()
    const last = newLastName.trim()
    if (!first || !last) return

    const existingDuplicate = applicants.find(
      (applicant) => applicant.lastName.toLowerCase() === last.toLowerCase(),
    )
    if (existingDuplicate) {
      showWarningToast(
        "Duplicate surname detected",
        `${existingDuplicate.fullName} (${existingDuplicate.reference}) shares the surname "${last}".`,
      )
    }

    const parsedMin = Number(newMinBudget.replaceAll(/[^0-9]/g, ""))
    const parsedMax = Number(newMaxBudget.replaceAll(/[^0-9]/g, ""))
    const minPounds = parsedMin > 0 ? parsedMin : APPLICANT_CONFIG.defaultMinBudgetPounds
    const maxPounds =
      parsedMax >= minPounds
        ? parsedMax
        : Math.max(minPounds, APPLICANT_CONFIG.defaultMaxBudgetPounds)
    const bedsNumber = Math.max(1, Number(newMinBeds) || 2)
    const targetBranch = resolveBranchId(branchId)
    const areas = newAreas
      .split(",")
      .map((item) => item.trim())
      .filter((item) => item.length > 0)
    const matchedSaleProperty = INITIAL_PROPERTIES.find(
      (property) =>
        property.kind === "sale" &&
        property.status === "available" &&
        property.bedrooms >= bedsNumber &&
        property.pricePence <= maxPounds * APPLICANT_CONFIG.pencePerPound,
    )
    const defaultStaff = AGENCY_STAFF[0]
    const reference = `APP-${APPLICANT_CONFIG.referenceBase + applicants.length}`

    const created: SalesApplicantRecord = {
      id: `app-new-${Date.now()}`,
      reference,
      firstName: first,
      lastName: last,
      fullName: `${first} ${last}`,
      email: newEmail.trim() || `${first.toLowerCase()}.${last.toLowerCase()}@example.co.uk`,
      phone: newPhone.trim() || "07700 900199",
      branchId: targetBranch,
      branchName: BRANCH_NAMES[targetBranch],
      requirementStatus: "active",
      recordStatus: "in_use",
      buyingPosition: newPosition,
      financingStatus: newFinancing,
      financingDetail: FINANCING_STATUS_META[newFinancing].label,
      minBudgetPence: minPounds * APPLICANT_CONFIG.pencePerPound,
      maxBudgetPence: maxPounds * APPLICANT_CONFIG.pencePerPound,
      minBedrooms: bedsNumber,
      preferredTypes: ["Flat / Apartment", "Terraced"],
      targetAreas: areas.length > 0 ? areas : [BRANCH_NAMES[targetBranch]],
      mustHaves: ["Period"],
      gdpr: { email: true, sms: true, phone: true, post: false, doNotEmail: false },
      amlStatus: "not_started",
      amlCheckedAt: null,
      matches: matchedSaleProperty
        ? [
            {
              propertyId: matchedSaleProperty.id,
              matchState: "new",
              matchScore: APPLICANT_CONFIG.defaultNewMatchScore,
              sentAt: null,
            },
          ]
        : [],
      lastContactedAt: "Just now",
      registeredAt: APPLICANT_CONFIG.todayLabel,
      assignedUser: defaultStaff ?? { name: "Charlotte Davies", initials: "CD" },
      accentTone: "teal",
      notes: "Newly registered sales applicant.",
      timeline: [
        {
          id: `at-create-${Date.now()}`,
          summary: "Applicant registered",
          detail: `${reference}, ${BUYING_POSITION_META[newPosition].label}`,
          user: defaultStaff?.name ?? "Charlotte Davies",
          when: "Just now",
        },
      ],
    }

    setApplicants((current) => [created, ...current])
    setActiveTab("active")
    setSelectedId(created.id)
    showSuccessToast("Applicant created", `${created.fullName} (${reference})`)
    setNewFirstName("")
    setNewLastName("")
    setNewEmail("")
    setNewPhone("")
    setNewMinBudget("")
    setNewMaxBudget("")
    setNewAreas("")
    setAddOpen(false)
  }

  const columns = useMemo(
    () =>
      buildApplicantColumns({
        onSelect: setSelectedId,
        onOpenApplicant,
        onToggleRequirement: handleToggleRequirement,
        onToggleArchive: handleToggleArchive,
        onRunAml: handleRunAml,
        onSendMatches: handleSendMatches,
      }),
    [
      handleRunAml,
      handleSendMatches,
      handleToggleArchive,
      handleToggleRequirement,
      onOpenApplicant,
    ],
  )

  const filterTabs: FilterTabOption[] = [
    { id: "active", label: "Active", count: tabCounts.active },
    { id: "inactive", label: "Inactive", count: tabCounts.inactive },
    { id: "archived", label: "Archived", count: tabCounts.archived },
  ]

  const unsentForSelected = selectedApplicant
    ? selectedApplicant.matches.filter((match) => match.matchState === "new").length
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
            {branchScoped.length}
          </Badge>
        }
        description="Registered UK property buyers, funding verification, AML compliance, and property matching."
        title="Sales applicants"
      />

      <StatBand ariaLabel="Sales applicants overview" items={stats} />

      <FilterBar
        activeFilterCount={activeFilterCount}
        activeTab={activeTab}
        filters={
          <>
            <Menu>
              <MenuTrigger
                render={
                  <Button size="sm" variant={positionFilter.length > 0 ? "secondary" : "outline"} />
                }
              >
                <SlidersHorizontalIcon />
                Buying position
                {positionFilter.length > 0 && (
                  <Badge size="sm" variant="default">
                    {positionFilter.length}
                  </Badge>
                )}
              </MenuTrigger>
              <MenuPopup align="start" className="w-56">
                <MenuGroup>
                  <MenuGroupLabel>Buying position</MenuGroupLabel>
                  {BUYING_POSITIONS.map((position) => (
                    <MenuCheckboxItem
                      checked={positionFilter.includes(position)}
                      key={position}
                      onCheckedChange={() => togglePositionFilter(position)}
                    >
                      {BUYING_POSITION_META[position].label}
                    </MenuCheckboxItem>
                  ))}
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
                {BEDROOM_FILTER_OPTIONS.find((item) => item.value === minBedsFilter)?.label ??
                  "Min beds"}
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
        onTabChange={(next) => {
          if (isApplicantTab(next)) {
            setActiveTab(next)
          }
        }}
        search={search}
        searchPlaceholder="Search buyer, ref, area, negotiator..."
        tabs={filterTabs}
      />

      <DataTable
        activeRowId={selectedId}
        columns={columns}
        data={filteredApplicants}
        emptyState={{
          icon: <UsersIcon />,
          title: "No sales applicants match these filters",
          description: "Try resetting active filters or register a new buyer requirement.",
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
        onRowClick={(row) => {
          if (onOpenApplicant) {
            onOpenApplicant(row.id)
          } else {
            setSelectedId(row.id)
          }
        }}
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
                    setSelectedId(null)
                    onOpenApplicant(selectedApplicant.id)
                  }}
                  size="sm"
                >
                  <ArrowUpRightIcon />
                  Open full case
                </Button>
              )}
              {selectedApplicant.amlStatus !== "verified" && (
                <Button
                  onClick={() => handleRunAml(selectedApplicant)}
                  size="sm"
                  variant={onOpenApplicant ? "outline" : "default"}
                >
                  <ShieldCheckIcon />
                  Run AML check
                </Button>
              )}
              {selectedApplicant.recordStatus === "in_use" && (
                <Button
                  onClick={() => handleToggleRequirement(selectedApplicant)}
                  size="sm"
                  variant="outline"
                >
                  {selectedApplicant.requirementStatus === "active" ? (
                    <PauseCircleIcon />
                  ) : (
                    <PlayCircleIcon />
                  )}
                  {selectedApplicant.requirementStatus === "active"
                    ? "Mark inactive"
                    : "Mark active"}
                </Button>
              )}
              <Button
                onClick={() => handleToggleArchive(selectedApplicant)}
                size="sm"
                variant="outline"
              >
                {selectedApplicant.recordStatus === "archived" ? (
                  <ArchiveRestoreIcon />
                ) : (
                  <ArchiveIcon />
                )}
                {selectedApplicant.recordStatus === "archived" ? "Restore" : "Archive"}
              </Button>
            </>
          ) : undefined
        }
        badges={
          selectedApplicant ? (
            <>
              <StatusPill
                label={
                  selectedApplicant.recordStatus === "archived"
                    ? "Archived"
                    : selectedApplicant.requirementStatus === "active"
                      ? "Active"
                      : "Inactive"
                }
                tone={
                  selectedApplicant.recordStatus === "archived"
                    ? "neutral"
                    : selectedApplicant.requirementStatus === "active"
                      ? "success"
                      : "warning"
                }
              />
              <StatusPill
                label={BUYING_POSITION_META[selectedApplicant.buyingPosition].label}
                tone={BUYING_POSITION_META[selectedApplicant.buyingPosition].tone}
              />
              <StatusPill
                label={`AML: ${AML_STATUS_META[selectedApplicant.amlStatus].label}`}
                tone={AML_STATUS_META[selectedApplicant.amlStatus].tone}
              />
            </>
          ) : undefined
        }
        leading={
          selectedApplicant ? (
            <Avatar className="[--avatar-size:--spacing(10)]">
              <AvatarFallback
                className={cn(
                  "font-semibold text-sm",
                  avatarToneClasses[selectedApplicant.accentTone],
                )}
              >
                {getInitials(selectedApplicant.firstName, selectedApplicant.lastName)}
              </AvatarFallback>
            </Avatar>
          ) : undefined
        }
        onOpenChange={(open) => {
          if (!open) {
            setSelectedId(null)
            setNoteDraft("")
          }
        }}
        open={selectedApplicant !== null}
        subtitle={
          selectedApplicant
            ? `${selectedApplicant.reference}, ${selectedApplicant.branchName} (${selectedApplicant.phone})`
            : undefined
        }
        title={selectedApplicant?.fullName ?? ""}
      >
        {selectedApplicant && (
          <>
            <RecordSection title="Buying Position & Financing">
              <RecordMetaGrid
                items={[
                  {
                    label: "Buying position",
                    value: BUYING_POSITION_META[selectedApplicant.buyingPosition].label,
                  },
                  {
                    label: "Financing",
                    value: (
                      <StatusDot
                        label={FINANCING_STATUS_META[selectedApplicant.financingStatus].label}
                        tone={FINANCING_STATUS_META[selectedApplicant.financingStatus].tone}
                      />
                    ),
                  },
                  {
                    label: "AML status",
                    value: (
                      <StatusDot
                        label={
                          selectedApplicant.amlCheckedAt
                            ? `${AML_STATUS_META[selectedApplicant.amlStatus].label} (${selectedApplicant.amlCheckedAt})`
                            : AML_STATUS_META[selectedApplicant.amlStatus].label
                        }
                        tone={AML_STATUS_META[selectedApplicant.amlStatus].tone}
                      />
                    ),
                  },
                  {
                    label: "Negotiator",
                    value: selectedApplicant.assignedUser.name,
                  },
                  {
                    label: "Email",
                    value: selectedApplicant.email,
                  },
                  {
                    label: "Last contacted",
                    value: selectedApplicant.lastContactedAt,
                  },
                ]}
              />
              <div className="rounded-xl border bg-card px-3.5 py-2.5 text-muted-foreground text-xs leading-relaxed">
                <span className="font-medium text-foreground">Funding notes: </span>
                {selectedApplicant.financingDetail}. {selectedApplicant.notes}
              </div>
            </RecordSection>

            <RecordSection title="Search Criteria">
              <RecordMetaGrid
                items={[
                  {
                    label: "Budget range",
                    value: (
                      <span className="tabular-nums">
                        {formatPence(selectedApplicant.minBudgetPence)} –{" "}
                        {formatPence(selectedApplicant.maxBudgetPence)}
                      </span>
                    ),
                  },
                  {
                    label: "Minimum bedrooms",
                    value: `${selectedApplicant.minBedrooms}+ bedrooms`,
                  },
                  {
                    label: "Property types",
                    value: selectedApplicant.preferredTypes.join(", "),
                  },
                  {
                    label: "Target areas",
                    value: selectedApplicant.targetAreas.join(", "),
                  },
                ]}
              />
              {selectedApplicant.mustHaves.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {selectedApplicant.mustHaves.map((feature) => (
                    <Badge key={feature} size="sm" variant="secondary">
                      {feature}
                    </Badge>
                  ))}
                </div>
              )}
            </RecordSection>

            <RecordSection
              action={
                unsentForSelected > 0 ? (
                  <Button
                    onClick={() => handleSendMatches(selectedApplicant)}
                    size="xs"
                    variant="default"
                  >
                    <SendIcon />
                    Send matches ({unsentForSelected})
                  </Button>
                ) : undefined
              }
              title="Matched Properties"
            >
              {selectedApplicant.matches.length === 0 ? (
                <div className="rounded-xl border bg-card px-3.5 py-4 text-center text-muted-foreground text-xs">
                  No current stock matches this applicant&apos;s criteria.
                </div>
              ) : (
                <div className="flex flex-col divide-y rounded-xl border bg-card">
                  {selectedApplicant.matches.map((match) => {
                    const property = findPropertyById(match.propertyId)
                    const stateMeta = MATCH_STATE_META[match.matchState]
                    return (
                      <div
                        className="flex items-center justify-between gap-3 px-3.5 py-2.5"
                        key={match.propertyId}
                      >
                        <button
                          className="flex min-w-0 flex-1 cursor-pointer flex-col text-left outline-none hover:text-primary"
                          onClick={() => onOpenProperty(match.propertyId)}
                          type="button"
                        >
                          <span className="flex items-center gap-1 truncate font-medium text-foreground text-xs">
                            <span className="truncate">
                              {property?.displayAddress ?? match.propertyId}
                            </span>
                            <ArrowUpRightIcon className="size-3 shrink-0 text-muted-foreground" />
                          </span>
                          <span className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-muted-foreground text-xs tabular-nums">
                            <span>{property ? formatPence(property.pricePence) : "Price TBC"}</span>
                            <span>{match.matchScore}% match</span>
                            {match.sentAt && <span>Sent {match.sentAt}</span>}
                          </span>
                        </button>
                        <div className="flex shrink-0 items-center gap-1.5">
                          <StatusPill label={stateMeta.label} tone={stateMeta.tone} />
                          <Button
                            aria-label={
                              match.matchState === "dismissed" ? "Restore match" : "Dismiss match"
                            }
                            onClick={() =>
                              handleDismissMatch(selectedApplicant.id, match.propertyId)
                            }
                            size="icon-xs"
                            variant="ghost"
                          >
                            <XIcon />
                          </Button>
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </RecordSection>

            <RecordSection title="GDPR Marketing Consents">
              <div className="flex flex-wrap items-center gap-1.5 rounded-xl border bg-card p-3">
                <StatusPill
                  icon={<MailIcon className="size-3" />}
                  label={selectedApplicant.gdpr.email ? "Email: Opted in" : "Email: No"}
                  tone={selectedApplicant.gdpr.email ? "success" : "neutral"}
                />
                <StatusPill
                  icon={<MessageSquareIcon className="size-3" />}
                  label={selectedApplicant.gdpr.sms ? "SMS: Opted in" : "SMS: No"}
                  tone={selectedApplicant.gdpr.sms ? "success" : "neutral"}
                />
                <StatusPill
                  icon={<PhoneIcon className="size-3" />}
                  label={selectedApplicant.gdpr.phone ? "Phone: Opted in" : "Phone: No"}
                  tone={selectedApplicant.gdpr.phone ? "success" : "neutral"}
                />
                <StatusPill
                  label={selectedApplicant.gdpr.post ? "Post: Opted in" : "Post: No"}
                  tone={selectedApplicant.gdpr.post ? "success" : "neutral"}
                />
                {selectedApplicant.gdpr.doNotEmail && (
                  <StatusPill label="Do Not Email" tone="destructive" />
                )}
              </div>
            </RecordSection>

            <RecordSection title="Quick Note">
              <form className="flex flex-col gap-2" onSubmit={handleAddNote}>
                <Textarea
                  onChange={(event) => setNoteDraft(event.target.value)}
                  placeholder="Log call summary, viewing feedback, or updated buying position..."
                  size="sm"
                  value={noteDraft}
                />
                <div className="flex justify-end">
                  <Button disabled={noteDraft.trim().length === 0} size="sm" type="submit">
                    <CheckCircle2Icon />
                    Log note
                  </Button>
                </div>
              </form>
            </RecordSection>

            <RecordSection title="Activity Timeline">
              <RecordTimeline
                entries={selectedApplicant.timeline.map((entry) => ({
                  id: entry.id,
                  icon: <UserPlusIcon />,
                  text: entry.summary,
                  detail: `${entry.detail} (${entry.user})`,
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
            <DialogTitle>Add sales applicant</DialogTitle>
            <DialogDescription>
              Register a new buyer requirement with funding position and matching criteria.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleAddApplicant}>
            <DialogPanel className="flex flex-col gap-4">
              <div className="grid grid-cols-2 gap-3">
                <Field>
                  <FieldLabel>First name</FieldLabel>
                  <Input
                    onChange={(event) => setNewFirstName(event.target.value)}
                    placeholder="e.g. Alistair"
                    required
                    value={newFirstName}
                  />
                </Field>
                <Field>
                  <FieldLabel>Surname</FieldLabel>
                  <Input
                    onChange={(event) => setNewLastName(event.target.value)}
                    placeholder="e.g. Hargreaves"
                    required
                    value={newLastName}
                  />
                </Field>
              </div>

              {duplicateSurnameMatch && (
                <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-amber-900 text-xs dark:text-amber-200">
                  Possible duplicate surname: {duplicateSurnameMatch.fullName} (
                  {duplicateSurnameMatch.reference}) is already registered.
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <Field>
                  <FieldLabel>Email</FieldLabel>
                  <Input
                    onChange={(event) => setNewEmail(event.target.value)}
                    placeholder="buyer@domain.co.uk"
                    type="email"
                    value={newEmail}
                  />
                </Field>
                <Field>
                  <FieldLabel>Mobile</FieldLabel>
                  <Input
                    onChange={(event) => setNewPhone(event.target.value)}
                    placeholder="07700 900123"
                    value={newPhone}
                  />
                </Field>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <Field>
                  <FieldLabel>Buying position</FieldLabel>
                  <Select
                    onValueChange={(value) => {
                      if (value && isBuyingPosition(value)) {
                        setNewPosition(value)
                      }
                    }}
                    value={newPosition}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectPopup>
                      {BUYING_POSITIONS.map((position) => (
                        <SelectItem key={position} value={position}>
                          {BUYING_POSITION_META[position].label}
                        </SelectItem>
                      ))}
                    </SelectPopup>
                  </Select>
                </Field>
                <Field>
                  <FieldLabel>Financing status</FieldLabel>
                  <Select
                    onValueChange={(value) => {
                      if (value && isFinancingStatus(value)) {
                        setNewFinancing(value)
                      }
                    }}
                    value={newFinancing}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectPopup>
                      {FINANCING_STATUSES.map((status) => (
                        <SelectItem key={status} value={status}>
                          {FINANCING_STATUS_META[status].label}
                        </SelectItem>
                      ))}
                    </SelectPopup>
                  </Select>
                </Field>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <Field>
                  <FieldLabel>Min budget (£)</FieldLabel>
                  <Input
                    onChange={(event) => setNewMinBudget(event.target.value)}
                    placeholder="900000"
                    value={newMinBudget}
                  />
                </Field>
                <Field>
                  <FieldLabel>Max budget (£)</FieldLabel>
                  <Input
                    onChange={(event) => setNewMaxBudget(event.target.value)}
                    placeholder="1500000"
                    value={newMaxBudget}
                  />
                </Field>
                <Field>
                  <FieldLabel>Min beds</FieldLabel>
                  <Input
                    max={APPLICANT_CONFIG.maxBedroomsInput}
                    min={1}
                    onChange={(event) => setNewMinBeds(event.target.value)}
                    type="number"
                    value={newMinBeds}
                  />
                </Field>
              </div>

              <Field>
                <FieldLabel>Target areas</FieldLabel>
                <Input
                  onChange={(event) => setNewAreas(event.target.value)}
                  placeholder="Mayfair, Kensington, Canary Wharf"
                  value={newAreas}
                />
              </Field>
            </DialogPanel>
            <DialogFooter>
              <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
              <Button type="submit">Register applicant</Button>
            </DialogFooter>
          </form>
        </DialogPopup>
      </Dialog>
    </div>
  )
}
