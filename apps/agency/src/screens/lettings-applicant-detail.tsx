import {
  ArchiveIcon,
  ArchiveRestoreIcon,
  CalendarDaysIcon,
  CheckCircle2Icon,
  ExternalLinkIcon,
  FileCheck2Icon,
  HomeIcon,
  MessageSquarePlusIcon,
  RotateCcwIcon,
  SendIcon,
  ShieldAlertIcon,
  ShieldCheckIcon,
  UserCheckIcon,
  UsersIcon,
  XIcon,
} from "lucide-react"
import type React from "react"
import { useState } from "react"
import { Alert, AlertDescription, AlertTitle } from "@proply/ui/components/alert"
import { Badge } from "@proply/ui/components/badge"
import { Button } from "@proply/ui/components/button"
import { ConfirmDialog } from "@proply/ui/components/confirm-dialog"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@proply/ui/components/empty"
import { Field, FieldLabel } from "@proply/ui/components/field"
import { Input } from "@proply/ui/components/input"
import {
  RecordActivity,
  type RecordActivityEntry,
  RecordOverview,
  RecordPerson,
  RecordProgress,
  RecordProgressRing,
  type RecordProperty,
} from "@proply/ui/components/record-overview"
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "@proply/ui/components/select"
import { StatusDot, StatusPill, type StatusTone } from "@proply/ui/components/status-dot"
import { Switch } from "@proply/ui/components/switch"
import { Textarea } from "@proply/ui/components/textarea"
import { toastManager } from "@proply/ui/components/toast"
import {
  AFFORDABILITY_THRESHOLDS,
  APPLICATION_STAGE_META,
  type ApplicationStage,
  affordabilityTone,
  computeMonthlyRentMultiple,
  computeRentToIncomePercent,
  FURNISHING_LABELS,
  type FurnishingPreference,
  type LettingsApplicantRecord,
  MATCH_STATUS_META,
  REFERENCING_STATUS_META,
  type ReferencingStatus,
  REQUIREMENT_STATUS_META,
} from "../data/lettings-applicants"
import { formatPence } from "../data/properties"
import {
  calculateFiveWeekDepositCapPence,
  DEFAULT_CHECKLIST_ITEMS,
  TENANCY_CONFIG,
  type TenancyRecord,
} from "../data/tenancies"
import { useAgencyWorkflows } from "../state/agency-store"

type DetailTab = "overview" | "referencing" | "matches" | "activity"

type ActivityKind = "Note" | "Phone Call" | "Email" | "Viewing Follow-up"

type CheckItemStatus = "pending" | "in_progress" | "passed" | "refer"

interface ReferencingCheckItem {
  id: string
  label: string
  description: string
  status: CheckItemStatus
  optional?: boolean
}

const APPLICANT_DETAIL_CONFIG = {
  todayLabel: "10 Dec 2026",
  defaultEndDate: "09 Dec 2027",
  defaultDaysToExpiry: 365,
  percentFull: 100,
  monthlyMultipleTarget: 2.5,
  maxBedrooms: 10,
  maxCoTenants: 8,
  schemeSeedBase: 892000,
  propertyFurnishingMap: {
    "prop-09": "furnished",
    "prop-10": "furnished",
    "prop-11": "unfurnished",
    "prop-12": "furnished",
  } as const,
} as const

const STAGE_PROGRESS: Record<ApplicationStage, number> = {
  searching: 25,
  application_pending: 50,
  referencing: 75,
  application_accepted: 100,
  declined: 20,
}

const STAGE_ORDER: readonly ApplicationStage[] = [
  "searching",
  "application_pending",
  "referencing",
  "application_accepted",
] as const

const CHECK_STATUS_META: Record<CheckItemStatus, { label: string; tone: StatusTone }> = {
  pending: { label: "Pending", tone: "neutral" },
  in_progress: { label: "In Progress", tone: "violet" },
  passed: { label: "Passed", tone: "success" },
  refer: { label: "Refer", tone: "warning" },
}

const CHECK_STATUS_CYCLE: Record<CheckItemStatus, CheckItemStatus> = {
  pending: "in_progress",
  in_progress: "passed",
  passed: "refer",
  refer: "pending",
}

const ACTIVITY_KINDS: readonly ActivityKind[] = [
  "Note",
  "Phone Call",
  "Email",
  "Viewing Follow-up",
] as const

const FURNISHING_OPTIONS: readonly FurnishingPreference[] = [
  "furnished",
  "part_furnished",
  "unfurnished",
  "either",
] as const

function isDetailTab(value: string): value is DetailTab {
  return (
    value === "overview" || value === "referencing" || value === "matches" || value === "activity"
  )
}

function isFurnishingPreference(value: string): value is FurnishingPreference {
  return FURNISHING_OPTIONS.some((item) => item === value)
}

function isActivityKind(value: string): value is ActivityKind {
  return ACTIVITY_KINDS.some((item) => item === value)
}

function showToast(
  title: string,
  description?: string,
  type: "success" | "info" | "warning" | "error" = "success",
): void {
  toastManager.add({ title, description, type })
}

function buildInitialChecks(applicant: LettingsApplicantRecord): ReferencingCheckItem[] {
  const baseStatus: CheckItemStatus =
    applicant.referencingStatus === "passed"
      ? "passed"
      : applicant.referencingStatus === "in_progress"
        ? "in_progress"
        : applicant.referencingStatus === "refer"
          ? "passed"
          : "pending"

  const incomeStatus: CheckItemStatus =
    applicant.referencingStatus === "refer"
      ? "refer"
      : applicant.referencingStatus === "passed"
        ? "passed"
        : applicant.referencingStatus === "in_progress"
          ? "in_progress"
          : "pending"

  const guarantorStatus: CheckItemStatus = !applicant.guarantorRequired
    ? "passed"
    : applicant.guarantorVerified
      ? "passed"
      : applicant.referencingStatus === "refer"
        ? "refer"
        : applicant.referencingStatus === "in_progress"
          ? "in_progress"
          : "pending"

  return [
    {
      id: "chk-rtr",
      label: "Identity & Right to Rent",
      description: "Passport verification or Home Office online share code check.",
      status: applicant.referencingStatus === "pending" ? "pending" : "passed",
    },
    {
      id: "chk-credit",
      label: "Credit & CCJ Check",
      description: "Adverse credit, CCJ, bankruptcy, and electoral roll verification.",
      status: baseStatus,
    },
    {
      id: "chk-income",
      label: "Employer / Income Verification",
      description: "Employment contract, payslips, or SA302 confirming 30x annual income multiple.",
      status: incomeStatus,
    },
    {
      id: "chk-landlord",
      label: "Previous Landlord Reference",
      description: "Rent payment punctuality, property condition, and deposit return confirmation.",
      status:
        applicant.referencingStatus === "passed"
          ? "passed"
          : applicant.referencingStatus === "in_progress"
            ? "in_progress"
            : "pending",
    },
    {
      id: "chk-guarantor",
      label: "Guarantor Deed",
      description: applicant.guarantorRequired
        ? "UK homeowner guarantor referencing and executed deed of guarantee."
        : "Not required under current affordability ratio.",
      status: guarantorStatus,
      optional: !applicant.guarantorRequired,
    },
  ]
}

function deriveOverallReferencingStatus(checks: ReferencingCheckItem[]): ReferencingStatus {
  const relevant = checks.filter((item) => !item.optional)
  if (relevant.some((item) => item.status === "refer")) {
    return "refer"
  }
  if (relevant.length > 0 && relevant.every((item) => item.status === "passed")) {
    return "passed"
  }
  if (relevant.some((item) => item.status === "in_progress" || item.status === "passed")) {
    return "in_progress"
  }
  return "pending"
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

function furnishingCompatibility(
  preference: FurnishingPreference,
  propertyId: string,
): { label: string; tone: StatusTone } {
  const known =
    propertyId === "prop-09"
      ? APPLICANT_DETAIL_CONFIG.propertyFurnishingMap["prop-09"]
      : propertyId === "prop-10"
        ? APPLICANT_DETAIL_CONFIG.propertyFurnishingMap["prop-10"]
        : propertyId === "prop-11"
          ? APPLICANT_DETAIL_CONFIG.propertyFurnishingMap["prop-11"]
          : propertyId === "prop-12"
            ? APPLICANT_DETAIL_CONFIG.propertyFurnishingMap["prop-12"]
            : null

  if (!known || preference === "either") {
    return { label: "Furnishing flexible", tone: "info" }
  }
  if (known === preference) {
    return { label: `Matches (${FURNISHING_LABELS[known]})`, tone: "success" }
  }
  if (preference === "part_furnished") {
    return { label: `Check (${FURNISHING_LABELS[known]})`, tone: "warning" }
  }
  return { label: `Mismatch (${FURNISHING_LABELS[known]})`, tone: "warning" }
}

function buildAsideProperties(applicant: LettingsApplicantRecord): RecordProperty[] {
  const stageMeta = APPLICATION_STAGE_META[applicant.applicationStage]
  const tags = householdTags(applicant)
  return [
    {
      label: "Stage",
      value: <StatusPill label={stageMeta.label} tone={stageMeta.tone} />,
    },
    {
      label: "Budget",
      value: (
        <span className="tabular-nums">
          {formatPence(applicant.budgetMinPence)}–{formatPence(applicant.budgetMaxPence)} pcm
        </span>
      ),
    },
    {
      label: "Move-in",
      value: (
        <span className="flex items-center gap-1.5 tabular-nums">
          <CalendarDaysIcon className="size-3.5 shrink-0 text-muted-foreground" />
          {applicant.targetMoveInDate}
        </span>
      ),
    },
    {
      label: "Furnishing",
      value: <span>{FURNISHING_LABELS[applicant.furnishing]}</span>,
    },
    {
      label: "Household",
      value:
        tags.length > 0 ? (
          <div className="flex flex-wrap gap-1 py-1">
            {tags.map((tag) => (
              <Badge key={tag} size="sm" variant="secondary">
                {tag}
              </Badge>
            ))}
          </div>
        ) : (
          <span className="text-muted-foreground">Standard</span>
        ),
    },
    {
      label: "Negotiator",
      value: (
        <>
          <RecordPerson initials={applicant.assignedUser.initials} tone={stageMeta.tone} />
          <span className="truncate">{applicant.assignedUser.name}</span>
        </>
      ),
    },
    {
      label: "Branch",
      value: (
        <span className="inline-flex h-6 items-center rounded-md border px-2 text-xs">
          {applicant.branchName}
        </span>
      ),
    },
  ]
}

function nextStepCopy(applicant: LettingsApplicantRecord): { title: string; body: string } {
  if (applicant.requirementStatus === "archived") {
    return {
      title: "Archived",
      body: "Restore applicant to re-enable property matching and application progression.",
    }
  }
  if (applicant.applicationStage === "searching") {
    return {
      title: "Next up",
      body: `Send matched letting units and start an application with ${applicant.assignedUser.name}.`,
    }
  }
  if (applicant.applicationStage === "application_pending") {
    return {
      title: "Next up",
      body: "Collect holding deposit (1 week cap) and advance file into referencing checks.",
    }
  }
  if (applicant.applicationStage === "referencing") {
    return {
      title: "Next up",
      body: "Complete Right to Rent, credit, and income checks to accept and open the tenancy file.",
    }
  }
  if (applicant.applicationStage === "application_accepted") {
    return {
      title: "Ready for tenancy",
      body: "Application accepted. Open tenancy file for AST execution and deposit protection.",
    }
  }
  return {
    title: "Application declined",
    body: "Review alternative properties or verify a UK homeowner guarantor before re-applying.",
  }
}

function LettingsApplicantDetailContent({
  applicant,
  onBack,
  onOpenProperty,
  onOpenTenancy,
}: {
  applicant: LettingsApplicantRecord
  onBack: () => void
  onOpenProperty: (propertyId: string) => void
  onOpenTenancy?: (tenancyId: string) => void
}): React.ReactElement {
  const { setLettingsApplicants, tenancies, setTenancies } = useAgencyWorkflows()

  const [tab, setTab] = useState<DetailTab>("overview")
  const [checks, setChecks] = useState<ReferencingCheckItem[]>(() => buildInitialChecks(applicant))
  const [archiveConfirmOpen, setArchiveConfirmOpen] = useState(false)

  const [budgetMinPounds, setBudgetMinPounds] = useState(
    String(Math.round(applicant.budgetMinPence / AFFORDABILITY_THRESHOLDS.pencePerPound)),
  )
  const [budgetMaxPounds, setBudgetMaxPounds] = useState(
    String(Math.round(applicant.budgetMaxPence / AFFORDABILITY_THRESHOLDS.pencePerPound)),
  )
  const [minBedrooms, setMinBedrooms] = useState(String(applicant.minBedrooms))
  const [furnishing, setFurnishing] = useState<FurnishingPreference>(applicant.furnishing)
  const [preferredAreas, setPreferredAreas] = useState(applicant.preferredAreas)
  const [targetMoveInDate, setTargetMoveInDate] = useState(applicant.targetMoveInDate)
  const [annualIncomePounds, setAnnualIncomePounds] = useState(
    String(Math.round(applicant.annualIncomePence / AFFORDABILITY_THRESHOLDS.pencePerPound)),
  )
  const [coTenantCount, setCoTenantCount] = useState(String(applicant.coTenantCount))

  const [activityKind, setActivityKind] = useState<ActivityKind>("Note")
  const [activityText, setActivityText] = useState("")

  const stageMeta = APPLICATION_STAGE_META[applicant.applicationStage]
  const reqMeta = REQUIREMENT_STATUS_META[applicant.requirementStatus]
  const refMeta = REFERENCING_STATUS_META[applicant.referencingStatus]
  const progress = STAGE_PROGRESS[applicant.applicationStage]
  const completedStages = Math.max(1, STAGE_ORDER.indexOf(applicant.applicationStage) + 1)

  const monthlyIncomePence = Math.round(
    applicant.annualIncomePence / AFFORDABILITY_THRESHOLDS.monthsPerYear,
  )
  const tenantCount = Math.max(1, applicant.coTenantCount)
  const rentSharePerTenantPence = Math.round(applicant.budgetMaxPence / tenantCount)
  const annualMultiple = computeMonthlyRentMultiple(
    applicant.annualIncomePence,
    applicant.budgetMaxPence,
  )
  const monthlyMultiple =
    applicant.budgetMaxPence > 0 ? monthlyIncomePence / applicant.budgetMaxPence : 0
  const rentPercent = computeRentToIncomePercent(
    applicant.budgetMaxPence,
    applicant.annualIncomePence,
  )
  const affTone = affordabilityTone(annualMultiple)
  const affLabel =
    annualMultiple >= AFFORDABILITY_THRESHOLDS.strongMonthlyRentMultiple
      ? "Pass (Strong)"
      : annualMultiple >= AFFORDABILITY_THRESHOLDS.ukMonthlyRentMultiple
        ? "Pass (Meets 30x)"
        : "Refer (Below 30x)"

  const unsentMatchCount = applicant.matches.filter((match) => match.status === "new").length
  const checksPassedCount = checks.filter((item) => item.status === "passed").length
  const nextStep = nextStepCopy(applicant)

  function updateApplicant(
    updater: (current: LettingsApplicantRecord) => LettingsApplicantRecord,
  ): void {
    setLettingsApplicants((previous) =>
      previous.map((item) => (item.id === applicant.id ? updater(item) : item)),
    )
  }

  function handleStartApplication(): void {
    updateApplicant((current) => ({
      ...current,
      requirementStatus: "active",
      applicationStage: "application_pending",
      timeline: [
        {
          id: `at-app-${Date.now()}`,
          text: "Tenancy application opened",
          detail: `Holding deposit request issued by ${current.assignedUser.name}`,
          when: "Just now",
        },
        ...current.timeline,
      ],
    }))
    showToast("Application started", `${applicant.fullName} moved to Application Pending`)
  }

  function handleAdvanceToReferencing(): void {
    setChecks((previous) =>
      previous.map((item) =>
        item.id === "chk-rtr"
          ? { ...item, status: "passed" }
          : item.status === "pending" && !item.optional
            ? { ...item, status: "in_progress" }
            : item,
      ),
    )
    updateApplicant((current) => ({
      ...current,
      requirementStatus: "active",
      applicationStage: "referencing",
      referencingStatus:
        current.referencingStatus === "pending" ? "in_progress" : current.referencingStatus,
      timeline: [
        {
          id: `at-ref-${Date.now()}`,
          text: "Advanced to referencing & Right to Rent verification",
          detail: "Credit, employer, and previous landlord checks initiated",
          when: "Just now",
        },
        ...current.timeline,
      ],
    }))
    setTab("referencing")
    showToast("Referencing started", `${applicant.fullName} moved to Referencing`)
  }

  function handleAcceptAndCreateTenancy(): void {
    const primaryMatch =
      applicant.matches.find((item) => item.status !== "dismissed") ?? applicant.matches[0]
    const rentPence = primaryMatch ? primaryMatch.rentPence : applicant.budgetMaxPence
    const depositPence = calculateFiveWeekDepositCapPence(rentPence)
    const tenancyId = `ten-app-${Date.now()}`
    const tenancyRef = `TEN-${TENANCY_CONFIG.referenceSeed + tenancies.length + 1}`
    const schemeRef = `TDS-EW-${APPLICANT_DETAIL_CONFIG.schemeSeedBase + tenancies.length}`

    const newTenancy: TenancyRecord = {
      id: tenancyId,
      reference: tenancyRef,
      status: "open",
      tenure: applicant.household.sharers ? "HMO" : "AST",
      serviceLevel: "Fully Managed",
      propertyId: primaryMatch?.propertyId ?? "prop-09",
      propertyReference: primaryMatch?.reference ?? "LET-2014",
      propertyAddress: primaryMatch?.displayAddress ?? "Flat 9, 44 Grosvenor Hill",
      postcode: primaryMatch?.postcode ?? "W1K 3QQ",
      branchId: applicant.branchId,
      branchName: applicant.branchName,
      assignedUser: applicant.assignedUser,
      leadTenant: applicant.fullName,
      coTenants: [],
      guarantor: applicant.guarantorRequired ? "UK Homeowner Guarantor (Verified)" : null,
      landlordName: "Grosvenor Estates Ltd",
      rentPence,
      depositPence,
      depositScheme: "TDS",
      depositSchemeRef: schemeRef,
      prescribedInfoServedDate: null,
      startDate: applicant.targetMoveInDate || APPLICANT_DETAIL_CONFIG.todayLabel,
      fixedTermMonths: TENANCY_CONFIG.defaultTermMonths,
      endDate: APPLICANT_DETAIL_CONFIG.defaultEndDate,
      breakClauseDate: null,
      daysToExpiry: APPLICANT_DETAIL_CONFIG.defaultDaysToExpiry,
      managementFeePercent: TENANCY_CONFIG.defaultManagementFeePercent,
      tenantBalancePence: 0,
      checklist: DEFAULT_CHECKLIST_ITEMS.map((item) => ({
        key: item.key,
        label: item.label,
        completed: item.key === "referencing",
      })),
      timeline: [
        {
          id: `tt-from-app-${Date.now()}`,
          text: `Pre-move-in tenancy created from ${applicant.reference}`,
          detail: `${applicant.fullName}, ${formatPence(rentPence)} pcm (5-week deposit ${formatPence(depositPence)})`,
          when: "Just now",
        },
      ],
    }

    setChecks((previous) => previous.map((item) => ({ ...item, status: "passed" })))
    setTenancies((previous) => [newTenancy, ...previous])
    updateApplicant((current) => ({
      ...current,
      requirementStatus: "active",
      applicationStage: "application_accepted",
      referencingStatus: "passed",
      timeline: [
        {
          id: `at-ten-${Date.now()}`,
          text: `Application accepted & tenancy ${tenancyRef} opened`,
          detail: `${newTenancy.propertyAddress} at ${formatPence(rentPence)} pcm`,
          when: "Just now",
        },
        ...current.timeline,
      ],
    }))

    showToast("Tenancy created", `${tenancyRef} opened in Pre-move-in for ${applicant.fullName}`)
    if (onOpenTenancy) {
      onOpenTenancy(tenancyId)
    }
  }

  function handleSendAllMatches(): void {
    if (unsentMatchCount === 0) {
      showToast("All matches sent", "No unsent property matches remaining.", "info")
      return
    }
    updateApplicant((current) => ({
      ...current,
      matches: current.matches.map((match) =>
        match.status === "new"
          ? { ...match, status: "sent", sentAt: APPLICANT_DETAIL_CONFIG.todayLabel }
          : match,
      ),
      timeline: [
        {
          id: `at-send-${Date.now()}`,
          text: `Sent ${unsentMatchCount} matched propert${unsentMatchCount === 1 ? "y" : "ies"}`,
          detail: "Property particulars and viewing availability emailed",
          when: "Just now",
        },
        ...current.timeline,
      ],
    }))
    showToast(
      "Matches sent",
      `${unsentMatchCount} letting unit${unsentMatchCount === 1 ? "" : "s"} sent to ${applicant.fullName}`,
    )
  }

  function handleUpdateMatchStatus(
    propertyId: string,
    nextStatus: "sent" | "dismissed" | "new",
  ): void {
    const match = applicant.matches.find((item) => item.propertyId === propertyId)
    if (!match) return
    updateApplicant((current) => ({
      ...current,
      matches: current.matches.map((item) =>
        item.propertyId === propertyId
          ? {
              ...item,
              status: nextStatus,
              sentAt: nextStatus === "sent" ? APPLICANT_DETAIL_CONFIG.todayLabel : item.sentAt,
            }
          : item,
      ),
      timeline: [
        {
          id: `at-match-${Date.now()}`,
          text:
            nextStatus === "sent"
              ? `Sent property match: ${match.displayAddress}`
              : nextStatus === "dismissed"
                ? `Dismissed match: ${match.displayAddress}`
                : `Restored match: ${match.displayAddress}`,
          detail: `${match.reference} (${formatPence(match.rentPence)} pcm)`,
          when: "Just now",
        },
        ...current.timeline,
      ],
    }))
    showToast(
      nextStatus === "sent"
        ? "Match sent"
        : nextStatus === "dismissed"
          ? "Match dismissed"
          : "Match restored",
      match.displayAddress,
      nextStatus === "dismissed" ? "info" : "success",
    )
  }

  function handleToggleArchive(): void {
    const restoring = applicant.requirementStatus === "archived"
    updateApplicant((current) => ({
      ...current,
      requirementStatus: restoring ? "active" : "archived",
      timeline: [
        {
          id: `at-arch-${Date.now()}`,
          text: restoring ? "Applicant restored to active search" : "Applicant archived",
          detail: restoring
            ? "Matching and workflow actions re-enabled"
            : "Paused from automated letting alerts",
          when: "Just now",
        },
        ...current.timeline,
      ],
    }))
    showToast(restoring ? "Applicant restored" : "Applicant archived", applicant.fullName)
  }

  function handleCycleCheck(checkId: string): void {
    const updatedChecks = checks.map((item) =>
      item.id === checkId ? { ...item, status: CHECK_STATUS_CYCLE[item.status] } : item,
    )
    const changed = updatedChecks.find((item) => item.id === checkId)
    const nextOverall = deriveOverallReferencingStatus(updatedChecks)
    setChecks(updatedChecks)
    if (!changed) return
    updateApplicant((current) => ({
      ...current,
      referencingStatus: nextOverall,
      guarantorVerified:
        checkId === "chk-guarantor" ? changed.status === "passed" : current.guarantorVerified,
      timeline: [
        {
          id: `at-chk-${Date.now()}`,
          text: `${changed.label} marked ${CHECK_STATUS_META[changed.status].label}`,
          detail: `Overall referencing synced to ${REFERENCING_STATUS_META[nextOverall].label}`,
          when: "Just now",
        },
        ...current.timeline,
      ],
    }))
    showToast(
      `${changed.label}: ${CHECK_STATUS_META[changed.status].label}`,
      `Referencing status: ${REFERENCING_STATUS_META[nextOverall].label}`,
      changed.status === "refer" ? "warning" : "success",
    )
  }

  function handleSaveCriteria(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault()
    const parsedMin = Number(budgetMinPounds.replaceAll(/[^0-9]/g, ""))
    const parsedMax = Number(budgetMaxPounds.replaceAll(/[^0-9]/g, ""))
    const parsedIncome = Number(annualIncomePounds.replaceAll(/[^0-9]/g, ""))
    const safeMinPence =
      parsedMin > 0 ? parsedMin * AFFORDABILITY_THRESHOLDS.pencePerPound : applicant.budgetMinPence
    const safeMaxPence = Math.max(
      safeMinPence,
      parsedMax > 0 ? parsedMax * AFFORDABILITY_THRESHOLDS.pencePerPound : applicant.budgetMaxPence,
    )
    const safeIncomePence =
      parsedIncome > 0
        ? parsedIncome * AFFORDABILITY_THRESHOLDS.pencePerPound
        : applicant.annualIncomePence
    const safeBeds = Math.max(
      0,
      Math.min(APPLICANT_DETAIL_CONFIG.maxBedrooms, Number(minBedrooms) || 0),
    )
    const safeCoTenants = Math.max(
      1,
      Math.min(APPLICANT_DETAIL_CONFIG.maxCoTenants, Number(coTenantCount) || 1),
    )

    updateApplicant((current) => ({
      ...current,
      budgetMinPence: safeMinPence,
      budgetMaxPence: safeMaxPence,
      minBedrooms: safeBeds,
      furnishing,
      preferredAreas: preferredAreas.trim() || current.preferredAreas,
      targetMoveInDate: targetMoveInDate.trim() || current.targetMoveInDate,
      annualIncomePence: safeIncomePence,
      coTenantCount: safeCoTenants,
      timeline: [
        {
          id: `at-crit-${Date.now()}`,
          text: "Search criteria & move-in details updated",
          detail: `${formatPence(safeMinPence)}–${formatPence(safeMaxPence)} pcm, ${FURNISHING_LABELS[furnishing]}, move-in ${targetMoveInDate.trim() || current.targetMoveInDate}`,
          when: "Just now",
        },
        ...current.timeline,
      ],
    }))
    showToast("Criteria saved", "Applicant requirements and affordability recalculated")
  }

  function handleToggleHouseholdFlag(
    key: keyof LettingsApplicantRecord["household"],
    checked: boolean,
  ): void {
    updateApplicant((current) => ({
      ...current,
      household: {
        ...current.household,
        [key]: checked,
      },
    }))
  }

  function handleToggleGuarantorFlag(
    field: "guarantorRequired" | "guarantorVerified",
    checked: boolean,
  ): void {
    updateApplicant((current) => ({
      ...current,
      [field]: checked,
      ...(field === "guarantorRequired" && !checked ? { guarantorVerified: false } : {}),
    }))
    if (field === "guarantorRequired") {
      setChecks((previous) =>
        previous.map((item) =>
          item.id === "chk-guarantor"
            ? {
                ...item,
                optional: !checked,
                status: checked ? "pending" : "passed",
                description: checked
                  ? "UK homeowner guarantor referencing and executed deed of guarantee."
                  : "Not required under current affordability ratio.",
              }
            : item,
        ),
      )
    }
  }

  function handleAddActivity(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault()
    const body = activityText.trim()
    if (!body) return
    updateApplicant((current) => ({
      ...current,
      timeline: [
        {
          id: `at-log-${Date.now()}`,
          text: `${activityKind}: ${body}`,
          detail: `Logged by ${current.assignedUser.name}`,
          when: "Just now",
        },
        ...current.timeline,
      ],
    }))
    setActivityText("")
    showToast("Activity logged", `${activityKind} added to ${applicant.reference}`)
  }

  const activityEntries: RecordActivityEntry[] = applicant.timeline.map((entry) => ({
    id: entry.id,
    who: applicant.assignedUser.name,
    initials: applicant.assignedUser.initials,
    tone: stageMeta.tone,
    text: entry.text,
    detail: entry.detail,
    time: entry.when,
  }))

  return (
    <>
      <RecordOverview
        actions={
          <>
            {applicant.applicationStage === "searching" && (
              <Button onClick={handleStartApplication} size="sm">
                <FileCheck2Icon />
                Start Application
              </Button>
            )}
            {applicant.applicationStage === "application_pending" && (
              <Button onClick={handleAdvanceToReferencing} size="sm">
                <ShieldCheckIcon />
                Advance to Referencing
              </Button>
            )}
            {applicant.applicationStage === "referencing" && (
              <Button onClick={handleAcceptAndCreateTenancy} size="sm">
                <CheckCircle2Icon />
                Accept & Create Tenancy
              </Button>
            )}
            {applicant.applicationStage === "application_accepted" && (
              <Button onClick={handleAcceptAndCreateTenancy} size="sm">
                <CheckCircle2Icon />
                Open New Tenancy
              </Button>
            )}
            <Button onClick={handleSendAllMatches} size="sm" variant="outline">
              <SendIcon />
              Send Matches{unsentMatchCount > 0 ? ` (${unsentMatchCount})` : ""}
            </Button>
            <Button
              aria-label={
                applicant.requirementStatus === "archived"
                  ? "Restore applicant"
                  : "Archive applicant"
              }
              onClick={() => setArchiveConfirmOpen(true)}
              size="icon-sm"
              variant="outline"
            >
              {applicant.requirementStatus === "archived" ? (
                <ArchiveRestoreIcon />
              ) : (
                <ArchiveIcon />
              )}
            </Button>
          </>
        }
        activeTab={tab}
        asideFooter={
          <>
            <div className="font-medium text-foreground">{nextStep.title}</div>
            {nextStep.body}
          </>
        }
        asideHeader={
          <div className="flex items-center gap-2 font-medium text-muted-foreground text-xs">
            <RecordProgressRing tone={stageMeta.tone} value={progress} />
            <span className="tabular-nums">{progress}% application stage</span>
          </div>
        }
        back={{ label: "Lettings Applicants", onClick: onBack }}
        badges={
          <>
            <StatusPill label={reqMeta.label} tone={reqMeta.tone} />
            <StatusPill label={stageMeta.label} tone={stageMeta.tone} />
            <StatusPill label={`Ref: ${refMeta.label}`} tone={refMeta.tone} />
            <Badge className="font-mono" size="sm" variant="outline">
              {applicant.reference}
            </Badge>
            <span className="text-muted-foreground text-xs">{applicant.occupation}</span>
          </>
        }
        onTabChange={(id) => {
          if (isDetailTab(id)) {
            setTab(id)
          }
        }}
        properties={buildAsideProperties(applicant)}
        summary={`Seeking ${applicant.minBedrooms === 0 ? "studio+" : `${applicant.minBedrooms}+ bed`} in ${applicant.preferredAreas}. Contact: ${applicant.email}, ${applicant.phone}.`}
        tabs={[
          { id: "overview", label: "Overview" },
          { id: "referencing", label: "Referencing", count: checks.length },
          { id: "matches", label: "Matches", count: applicant.matches.length },
          { id: "activity", label: "Activity", count: applicant.timeline.length },
        ]}
        title={applicant.fullName}
      >
        {tab === "overview" && (
          <>
            <RecordProgress
              meta={`Stage ${completedStages} of ${STAGE_ORDER.length}`}
              stats={[
                {
                  label: "Monthly budget",
                  value: `${formatPence(applicant.budgetMinPence)}–${formatPence(applicant.budgetMaxPence)} pcm`,
                },
                { label: "Annual income", value: formatPence(applicant.annualIncomePence) },
                { label: "UK multiple", value: `${annualMultiple.toFixed(1)}x rent` },
                { label: "Move-in", value: applicant.targetMoveInDate },
              ]}
              title="Application progression"
              tone={stageMeta.tone}
              value={progress}
            />

            <section className="flex flex-col gap-3 rounded-xl border bg-card p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-col">
                  <h2 className="font-heading font-semibold text-sm text-foreground">
                    UK Affordability Assessment
                  </h2>
                  <p className="text-muted-foreground text-xs">
                    Standard UK lettings benchmark: 30x monthly rent annual income (2.5x monthly
                    gross cover).
                  </p>
                </div>
                <StatusPill label={affLabel} tone={affTone} />
              </div>

              {annualMultiple < AFFORDABILITY_THRESHOLDS.ukMonthlyRentMultiple && (
                <Alert variant="warning">
                  <ShieldAlertIcon />
                  <AlertTitle>Below 30x UK affordability threshold</AlertTitle>
                  <AlertDescription>
                    Combined income is {annualMultiple.toFixed(1)}x max monthly rent (
                    {monthlyMultiple.toFixed(2)}x monthly cover). A verified UK homeowner guarantor
                    or advance rent payment is advised before AST issue.
                  </AlertDescription>
                </Alert>
              )}

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="flex flex-col gap-0.5 rounded-lg border bg-background p-3">
                  <span className="text-muted-foreground text-xs">Annual Income</span>
                  <span className="font-semibold text-sm tabular-nums">
                    {formatPence(applicant.annualIncomePence)}
                  </span>
                </div>
                <div className="flex flex-col gap-0.5 rounded-lg border bg-background p-3">
                  <span className="text-muted-foreground text-xs">Monthly Gross</span>
                  <span className="font-semibold text-sm tabular-nums">
                    {formatPence(monthlyIncomePence)}
                  </span>
                </div>
                <div className="flex flex-col gap-0.5 rounded-lg border bg-background p-3">
                  <span className="text-muted-foreground text-xs">
                    Rent Share ({tenantCount} {tenantCount === 1 ? "tenant" : "tenants"})
                  </span>
                  <span className="font-semibold text-sm tabular-nums">
                    {formatPence(rentSharePerTenantPence)} pcm
                  </span>
                </div>
                <div className="flex flex-col gap-0.5 rounded-lg border bg-background p-3">
                  <span className="text-muted-foreground text-xs">30x / 2.5x Multiple</span>
                  <div className="flex flex-wrap items-baseline gap-x-2 font-semibold text-sm tabular-nums">
                    <span>{annualMultiple.toFixed(1)}x</span>
                    <span className="font-normal text-muted-foreground text-xs">
                      {monthlyMultiple.toFixed(2)}x ({rentPercent}%)
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-4 border-t pt-3">
                <div className="flex items-center gap-2">
                  <StatusDot
                    label={
                      applicant.guarantorRequired
                        ? applicant.guarantorVerified
                          ? "UK Guarantor required (Verified)"
                          : "UK Guarantor required (Pending)"
                        : "Guarantor not required"
                    }
                    tone={
                      applicant.guarantorRequired
                        ? applicant.guarantorVerified
                          ? "success"
                          : "warning"
                        : "neutral"
                    }
                  />
                </div>
                <div className="flex flex-wrap items-center gap-4 text-xs">
                  <label className="flex cursor-pointer items-center gap-2">
                    <Switch
                      checked={applicant.guarantorRequired}
                      onCheckedChange={(checked) =>
                        handleToggleGuarantorFlag("guarantorRequired", Boolean(checked))
                      }
                    />
                    <span>Guarantor required</span>
                  </label>
                  {applicant.guarantorRequired && (
                    <label className="flex cursor-pointer items-center gap-2">
                      <Switch
                        checked={applicant.guarantorVerified}
                        onCheckedChange={(checked) =>
                          handleToggleGuarantorFlag("guarantorVerified", Boolean(checked))
                        }
                      />
                      <span>Guarantor verified</span>
                    </label>
                  )}
                </div>
              </div>
            </section>

            <section className="flex flex-col gap-4 rounded-xl border bg-card p-4">
              <div className="flex flex-col">
                <h2 className="font-heading font-semibold text-sm text-foreground">
                  Search Criteria & Move-In Details
                </h2>
                <p className="text-muted-foreground text-xs">
                  Update tenant budget, furnishing requirements, and household preferences.
                </p>
              </div>

              <form className="flex flex-col gap-4" onSubmit={handleSaveCriteria}>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <Field>
                    <FieldLabel>Min budget (£ pcm)</FieldLabel>
                    <Input
                      onChange={(event) => setBudgetMinPounds(event.target.value)}
                      value={budgetMinPounds}
                    />
                  </Field>
                  <Field>
                    <FieldLabel>Max budget (£ pcm)</FieldLabel>
                    <Input
                      onChange={(event) => setBudgetMaxPounds(event.target.value)}
                      value={budgetMaxPounds}
                    />
                  </Field>
                  <Field>
                    <FieldLabel>Annual income (£)</FieldLabel>
                    <Input
                      onChange={(event) => setAnnualIncomePounds(event.target.value)}
                      value={annualIncomePounds}
                    />
                  </Field>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                  <Field>
                    <FieldLabel>Min bedrooms</FieldLabel>
                    <Input
                      max={APPLICANT_DETAIL_CONFIG.maxBedrooms}
                      min={0}
                      onChange={(event) => setMinBedrooms(event.target.value)}
                      type="number"
                      value={minBedrooms}
                    />
                  </Field>
                  <Field>
                    <FieldLabel>Adult tenants</FieldLabel>
                    <Input
                      max={APPLICANT_DETAIL_CONFIG.maxCoTenants}
                      min={1}
                      onChange={(event) => setCoTenantCount(event.target.value)}
                      type="number"
                      value={coTenantCount}
                    />
                  </Field>
                  <Field>
                    <FieldLabel>Furnishing</FieldLabel>
                    <Select
                      onValueChange={(value) => {
                        if (value && isFurnishingPreference(value)) {
                          setFurnishing(value)
                        }
                      }}
                      value={furnishing}
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectPopup>
                        {FURNISHING_OPTIONS.map((option) => (
                          <SelectItem key={option} value={option}>
                            {FURNISHING_LABELS[option]}
                          </SelectItem>
                        ))}
                      </SelectPopup>
                    </Select>
                  </Field>
                  <Field>
                    <FieldLabel>Target move-in</FieldLabel>
                    <Input
                      onChange={(event) => setTargetMoveInDate(event.target.value)}
                      value={targetMoveInDate}
                    />
                  </Field>
                </div>

                <Field>
                  <FieldLabel>Preferred areas</FieldLabel>
                  <Input
                    onChange={(event) => setPreferredAreas(event.target.value)}
                    value={preferredAreas}
                  />
                </Field>

                <div className="flex flex-wrap items-center justify-between gap-4 border-t pt-3">
                  <div className="flex flex-wrap items-center gap-4 text-xs">
                    <label className="flex cursor-pointer items-center gap-2">
                      <Switch
                        checked={applicant.household.pets}
                        onCheckedChange={(checked) =>
                          handleToggleHouseholdFlag("pets", Boolean(checked))
                        }
                      />
                      <span>Pets</span>
                    </label>
                    <label className="flex cursor-pointer items-center gap-2">
                      <Switch
                        checked={applicant.household.sharers}
                        onCheckedChange={(checked) =>
                          handleToggleHouseholdFlag("sharers", Boolean(checked))
                        }
                      />
                      <span>Sharers</span>
                    </label>
                    <label className="flex cursor-pointer items-center gap-2">
                      <Switch
                        checked={applicant.household.students}
                        onCheckedChange={(checked) =>
                          handleToggleHouseholdFlag("students", Boolean(checked))
                        }
                      />
                      <span>Students</span>
                    </label>
                    <label className="flex cursor-pointer items-center gap-2">
                      <Switch
                        checked={applicant.household.parking}
                        onCheckedChange={(checked) =>
                          handleToggleHouseholdFlag("parking", Boolean(checked))
                        }
                      />
                      <span>Parking</span>
                    </label>
                    <label className="flex cursor-pointer items-center gap-2">
                      <Switch
                        checked={applicant.household.garden}
                        onCheckedChange={(checked) =>
                          handleToggleHouseholdFlag("garden", Boolean(checked))
                        }
                      />
                      <span>Garden</span>
                    </label>
                  </div>
                  <Button size="sm" type="submit">
                    Save Criteria
                  </Button>
                </div>
              </form>
            </section>
          </>
        )}

        {tab === "referencing" && (
          <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-col">
                <h2 className="font-heading font-semibold text-sm text-foreground">
                  UK Referencing & Pre-Tenancy Checklist
                </h2>
                <p className="text-muted-foreground text-xs">
                  Click any check to cycle Pending → In Progress → Passed → Refer. Overall
                  referencing status syncs automatically.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Badge size="sm" variant="secondary">
                  {checksPassedCount}/{checks.length} passed
                </Badge>
                <StatusPill label={`Overall: ${refMeta.label}`} tone={refMeta.tone} />
              </div>
            </div>

            <div className="flex flex-col divide-y rounded-xl border bg-card">
              {checks.map((item) => {
                const statusMeta = CHECK_STATUS_META[item.status]
                const nextStatusMeta = CHECK_STATUS_META[CHECK_STATUS_CYCLE[item.status]]
                return (
                  <div
                    className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
                    key={item.id}
                  >
                    <div className="flex min-w-0 flex-1 flex-col gap-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium text-foreground text-sm">{item.label}</span>
                        <StatusPill label={statusMeta.label} tone={statusMeta.tone} />
                        {item.optional && (
                          <Badge size="sm" variant="outline">
                            Optional
                          </Badge>
                        )}
                      </div>
                      <p className="text-muted-foreground text-xs">{item.description}</p>
                    </div>
                    <Button
                      onClick={() => handleCycleCheck(item.id)}
                      size="xs"
                      variant={item.status === "passed" ? "outline" : "default"}
                    >
                      <UserCheckIcon />
                      Mark {nextStatusMeta.label}
                    </Button>
                  </div>
                )
              })}
            </div>
          </div>
        )}

        {tab === "matches" && (
          <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-col">
                <h2 className="font-heading font-semibold text-sm text-foreground">
                  Matched Letting Properties
                </h2>
                <p className="text-muted-foreground text-xs">
                  Review furnishing compatibility, budget alignment, and dispatch property details.
                </p>
              </div>
              {unsentMatchCount > 0 && (
                <Button onClick={handleSendAllMatches} size="sm">
                  <SendIcon />
                  Send all unsent ({unsentMatchCount})
                </Button>
              )}
            </div>

            {applicant.matches.length === 0 ? (
              <Empty className="rounded-xl border bg-card py-14">
                <EmptyMedia variant="icon">
                  <HomeIcon />
                </EmptyMedia>
                <EmptyHeader>
                  <EmptyTitle>No matched properties yet</EmptyTitle>
                  <EmptyDescription>
                    Adjust budget or preferred areas to surface available letting stock.
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
            ) : (
              <div className="flex flex-col divide-y rounded-xl border bg-card">
                {applicant.matches.map((match) => {
                  const statusMeta = MATCH_STATUS_META[match.status]
                  const compat = furnishingCompatibility(applicant.furnishing, match.propertyId)
                  const matchMultiple = computeMonthlyRentMultiple(
                    applicant.annualIncomePence,
                    match.rentPence,
                  )
                  return (
                    <div
                      className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
                      key={match.propertyId}
                    >
                      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            className="font-medium text-foreground text-sm hover:underline"
                            onClick={() => onOpenProperty(match.propertyId)}
                            type="button"
                          >
                            {match.displayAddress}
                          </button>
                          <StatusPill label={statusMeta.label} tone={statusMeta.tone} />
                          <StatusPill label={compat.label} tone={compat.tone} />
                        </div>
                        <div className="flex flex-wrap items-center gap-3 text-muted-foreground text-xs tabular-nums">
                          <span>{match.reference}</span>
                          <span>{match.postcode}</span>
                          <span>{match.bedrooms === 0 ? "Studio" : `${match.bedrooms} bed`}</span>
                          <span className="font-medium text-foreground">
                            {formatPence(match.rentPence)} pcm
                          </span>
                          <span>{matchMultiple.toFixed(1)}x income cover</span>
                          {match.sentAt && <span>Sent {match.sentAt}</span>}
                        </div>
                      </div>
                      <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                        {match.status === "new" && (
                          <Button
                            onClick={() => handleUpdateMatchStatus(match.propertyId, "sent")}
                            size="xs"
                          >
                            <SendIcon />
                            Send Match
                          </Button>
                        )}
                        {match.status !== "dismissed" ? (
                          <Button
                            onClick={() => handleUpdateMatchStatus(match.propertyId, "dismissed")}
                            size="xs"
                            variant="outline"
                          >
                            <XIcon />
                            Dismiss
                          </Button>
                        ) : (
                          <Button
                            onClick={() => handleUpdateMatchStatus(match.propertyId, "new")}
                            size="xs"
                            variant="outline"
                          >
                            <RotateCcwIcon />
                            Restore
                          </Button>
                        )}
                        <Button
                          onClick={() => onOpenProperty(match.propertyId)}
                          size="xs"
                          variant="ghost"
                        >
                          <ExternalLinkIcon />
                          Property
                        </Button>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        )}

        {tab === "activity" && (
          <div className="flex flex-col gap-5">
            <form
              className="flex flex-col gap-3 rounded-xl border bg-card p-4"
              onSubmit={handleAddActivity}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium text-foreground text-sm">Log Note or Call</span>
                <div className="w-44">
                  <Select
                    onValueChange={(value) => {
                      if (value && isActivityKind(value)) {
                        setActivityKind(value)
                      }
                    }}
                    value={activityKind}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectPopup>
                      {ACTIVITY_KINDS.map((kind) => (
                        <SelectItem key={kind} value={kind}>
                          {kind}
                        </SelectItem>
                      ))}
                    </SelectPopup>
                  </Select>
                </div>
              </div>
              <Textarea
                onChange={(event) => setActivityText(event.target.value)}
                placeholder="Record applicant conversation, move-in update, or referencing follow-up..."
                rows={3}
                value={activityText}
              />
              <div className="flex justify-end">
                <Button size="sm" type="submit">
                  <MessageSquarePlusIcon />
                  Add to Timeline
                </Button>
              </div>
            </form>

            <RecordActivity
              empty="No activity logged yet."
              entries={activityEntries}
              title="Applicant Timeline"
            />
          </div>
        )}
      </RecordOverview>

      <ConfirmDialog
        confirmLabel={applicant.requirementStatus === "archived" ? "Restore" : "Archive"}
        description={
          applicant.requirementStatus === "archived"
            ? `Restore ${applicant.fullName} to active lettings search and matching?`
            : `Archive ${applicant.fullName}? Automated property match alerts will be paused.`
        }
        destructive={applicant.requirementStatus !== "archived"}
        onConfirm={handleToggleArchive}
        onOpenChange={setArchiveConfirmOpen}
        open={archiveConfirmOpen}
        title={
          applicant.requirementStatus === "archived" ? "Restore applicant?" : "Archive applicant?"
        }
      />
    </>
  )
}

export interface LettingsApplicantDetailScreenProps {
  applicantId: string
  onBack: () => void
  onOpenProperty: (propertyId: string) => void
  onOpenTenancy?: (tenancyId: string) => void
}

export function LettingsApplicantDetailScreen({
  applicantId,
  onBack,
  onOpenProperty,
  onOpenTenancy,
}: LettingsApplicantDetailScreenProps): React.ReactElement {
  const { lettingsApplicants } = useAgencyWorkflows()
  const applicant = lettingsApplicants.find((item) => item.id === applicantId) ?? null

  if (!applicant) {
    return (
      <div className="p-6">
        <Empty className="rounded-2xl border bg-card py-20">
          <EmptyMedia variant="icon">
            <UsersIcon />
          </EmptyMedia>
          <EmptyHeader>
            <EmptyTitle>Applicant not found</EmptyTitle>
            <EmptyDescription>
              The lettings applicant record may have been removed or the link is out of date.
            </EmptyDescription>
          </EmptyHeader>
          <Button onClick={onBack} size="sm">
            Back to Lettings Applicants
          </Button>
        </Empty>
      </div>
    )
  }

  return (
    <LettingsApplicantDetailContent
      applicant={applicant}
      key={applicant.id}
      onBack={onBack}
      onOpenProperty={onOpenProperty}
      onOpenTenancy={onOpenTenancy}
    />
  )
}
