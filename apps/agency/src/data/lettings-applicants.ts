import type { StatusTone } from "@proply/ui/components/status-dot"

export type BranchId = "mayfair" | "canary-wharf" | "kensington"

export type RequirementStatus = "active" | "inactive" | "archived"

export type ApplicationStage =
  | "searching"
  | "application_pending"
  | "referencing"
  | "application_accepted"
  | "declined"

export type FurnishingPreference = "furnished" | "part_furnished" | "unfurnished" | "either"

export type ReferencingStatus = "passed" | "in_progress" | "pending" | "refer"

export type PropertyMatchStatus = "new" | "sent" | "dismissed"

export interface HouseholdFlags {
  pets: boolean
  sharers: boolean
  students: boolean
  parking: boolean
  garden: boolean
}

export interface ApplicantPropertyMatch {
  propertyId: string
  reference: string
  displayAddress: string
  postcode: string
  rentPence: number
  bedrooms: number
  status: PropertyMatchStatus
  sentAt: string | null
}

export interface ApplicantTimelineEntry {
  id: string
  text: string
  detail: string
  when: string
}

export interface LettingsApplicantRecord {
  id: string
  reference: string
  fullName: string
  initials: string
  email: string
  phone: string
  branchId: BranchId
  branchName: string
  assignedUser: {
    name: string
    initials: string
  }
  requirementStatus: RequirementStatus
  applicationStage: ApplicationStage
  budgetMinPence: number
  budgetMaxPence: number
  minBedrooms: number
  furnishing: FurnishingPreference
  preferredAreas: string
  targetMoveInDate: string
  moveInWithinDays: number
  household: HouseholdFlags
  annualIncomePence: number
  occupation: string
  coTenantCount: number
  guarantorRequired: boolean
  guarantorVerified: boolean
  referencingStatus: ReferencingStatus
  matches: ApplicantPropertyMatch[]
  timeline: ApplicantTimelineEntry[]
  createdAt: string
}

export const AFFORDABILITY_THRESHOLDS = {
  ukMonthlyRentMultiple: 30,
  strongMonthlyRentMultiple: 36,
  monthsPerYear: 12,
  readyToMoveDays: 30,
  pencePerPound: 100,
} as const

export const BRANCH_LABELS: Record<BranchId, string> = {
  mayfair: "Head Office",
  "canary-wharf": "City Centre",
  kensington: "West End",
}

export const REQUIREMENT_STATUS_META: Record<
  RequirementStatus,
  { label: string; tone: StatusTone }
> = {
  active: { label: "Active", tone: "success" },
  inactive: { label: "Inactive", tone: "neutral" },
  archived: { label: "Archived", tone: "neutral" },
}

export const APPLICATION_STAGE_META: Record<ApplicationStage, { label: string; tone: StatusTone }> =
  {
    searching: { label: "Searching", tone: "info" },
    application_pending: { label: "Application Pending", tone: "warning" },
    referencing: { label: "Referencing", tone: "violet" },
    application_accepted: { label: "Application Accepted", tone: "success" },
    declined: { label: "Declined", tone: "destructive" },
  }

export const FURNISHING_LABELS: Record<FurnishingPreference, string> = {
  furnished: "Furnished",
  part_furnished: "Part-furnished",
  unfurnished: "Unfurnished",
  either: "Flexible",
}

export const REFERENCING_STATUS_META: Record<
  ReferencingStatus,
  { label: string; tone: StatusTone }
> = {
  passed: { label: "Passed", tone: "success" },
  in_progress: { label: "In progress", tone: "violet" },
  pending: { label: "Not started", tone: "neutral" },
  refer: { label: "Refer / Guarantor", tone: "warning" },
}

export const MATCH_STATUS_META: Record<PropertyMatchStatus, { label: string; tone: StatusTone }> = {
  new: { label: "Unsent", tone: "warning" },
  sent: { label: "Sent", tone: "info" },
  dismissed: { label: "Dismissed", tone: "neutral" },
}

export function computeMonthlyRentMultiple(
  annualIncomePence: number,
  monthlyRentPence: number,
): number {
  if (monthlyRentPence <= 0) {
    return 0
  }
  return annualIncomePence / monthlyRentPence
}

export function computeRentToIncomePercent(
  monthlyRentPence: number,
  annualIncomePence: number,
): number {
  if (annualIncomePence <= 0) {
    return 0
  }
  const annualRentPence = monthlyRentPence * AFFORDABILITY_THRESHOLDS.monthsPerYear
  return Math.round((annualRentPence / annualIncomePence) * 100)
}

export function affordabilityTone(multiple: number): StatusTone {
  if (multiple >= AFFORDABILITY_THRESHOLDS.strongMonthlyRentMultiple) {
    return "success"
  }
  if (multiple >= AFFORDABILITY_THRESHOLDS.ukMonthlyRentMultiple) {
    return "info"
  }
  return "warning"
}

export const INITIAL_LETTINGS_APPLICANTS: LettingsApplicantRecord[] = [
  {
    id: "app-01",
    reference: "APP-4101",
    fullName: "Amelia Thornton",
    initials: "AT",
    email: "amelia.thornton@meridiancapital.co.uk",
    phone: "07712 489 201",
    branchId: "mayfair",
    branchName: "Head Office",
    assignedUser: { name: "Charlotte Davies", initials: "CD" },
    requirementStatus: "active",
    applicationStage: "referencing",
    budgetMinPence: 420000,
    budgetMaxPence: 500000,
    minBedrooms: 2,
    furnishing: "furnished",
    preferredAreas: "Mayfair, Marylebone",
    targetMoveInDate: "15 Dec 2026",
    moveInWithinDays: 5,
    household: {
      pets: false,
      sharers: false,
      students: false,
      parking: true,
      garden: false,
    },
    annualIncomePence: 19500000,
    occupation: "Private Equity Vice President",
    coTenantCount: 1,
    guarantorRequired: false,
    guarantorVerified: false,
    referencingStatus: "in_progress",
    matches: [
      {
        propertyId: "prop-09",
        reference: "LET-2014",
        displayAddress: "Flat 9, 44 Grosvenor Hill",
        postcode: "W1K 3QQ",
        rentPence: 465000,
        bedrooms: 2,
        status: "sent",
        sentAt: "04 Dec 2026",
      },
    ],
    timeline: [
      {
        id: "at-101",
        text: "Employer & landlord references requested",
        detail: "HomeLet reference #HL-892104 (Charlotte Davies)",
        when: "Yesterday",
      },
      {
        id: "at-102",
        text: "Holding deposit received (1 week)",
        detail: "£1,073 cleared for Flat 9, 44 Grosvenor Hill",
        when: "3d ago",
      },
      {
        id: "at-103",
        text: "Second viewing completed",
        detail: "Applicant requested 24-month AST with 12-month break",
        when: "5d ago",
      },
    ],
    createdAt: "25 Nov 2026",
  },
  {
    id: "app-02",
    reference: "APP-4104",
    fullName: "James & Sophie Whitaker",
    initials: "JW",
    email: "j.whitaker@whitakerlaw.co.uk",
    phone: "07845 310 944",
    branchId: "kensington",
    branchName: "West End",
    assignedUser: { name: "Oliver Bennett", initials: "OB" },
    requirementStatus: "active",
    applicationStage: "application_accepted",
    budgetMinPence: 520000,
    budgetMaxPence: 600000,
    minBedrooms: 3,
    furnishing: "unfurnished",
    preferredAreas: "Kensington, Holland Park",
    targetMoveInDate: "01 Jan 2027",
    moveInWithinDays: 22,
    household: {
      pets: true,
      sharers: false,
      students: false,
      parking: true,
      garden: true,
    },
    annualIncomePence: 26500000,
    occupation: "Corporate Solicitor & Architect",
    coTenantCount: 2,
    guarantorRequired: false,
    guarantorVerified: false,
    referencingStatus: "passed",
    matches: [
      {
        propertyId: "prop-11",
        reference: "LET-2023",
        displayAddress: "62 Abingdon Road",
        postcode: "W8 6AP",
        rentPence: 580000,
        bedrooms: 3,
        status: "sent",
        sentAt: "18 Nov 2026",
      },
    ],
    timeline: [
      {
        id: "at-201",
        text: "Application formally accepted by landlord",
        detail: "Fiona McAllister approved 12-month AST with pet clause",
        when: "Today",
      },
      {
        id: "at-202",
        text: "Referencing & Right to Rent passed",
        detail: "Combined income verified at 45.7x monthly rent",
        when: "2d ago",
      },
    ],
    createdAt: "12 Nov 2026",
  },
  {
    id: "app-03",
    reference: "APP-4109",
    fullName: "Rohan Deshmukh",
    initials: "RD",
    email: "rohan.deshmukh@barclays-ib.co.uk",
    phone: "07921 674 118",
    branchId: "canary-wharf",
    branchName: "City Centre",
    assignedUser: { name: "Priya Patel", initials: "PP" },
    requirementStatus: "active",
    applicationStage: "searching",
    budgetMinPence: 195000,
    budgetMaxPence: 235000,
    minBedrooms: 0,
    furnishing: "furnished",
    preferredAreas: "Canary Wharf, South Quay",
    targetMoveInDate: "20 Dec 2026",
    moveInWithinDays: 10,
    household: {
      pets: false,
      sharers: false,
      students: false,
      parking: false,
      garden: false,
    },
    annualIncomePence: 8800000,
    occupation: "Quantitative Analyst",
    coTenantCount: 1,
    guarantorRequired: false,
    guarantorVerified: false,
    referencingStatus: "pending",
    matches: [
      {
        propertyId: "prop-10",
        reference: "LET-2019",
        displayAddress: "18B Pan Peninsula Square",
        postcode: "E14 9HN",
        rentPence: 215000,
        bedrooms: 0,
        status: "new",
        sentAt: null,
      },
    ],
    timeline: [
      {
        id: "at-301",
        text: "Matched to 18B Pan Peninsula Square",
        detail: "Meets furnished studio & immediate availability criteria",
        when: "3h ago",
      },
      {
        id: "at-302",
        text: "Applicant registered via portal enquiry",
        detail: "Relocating from Manchester office (Priya Patel)",
        when: "2d ago",
      },
    ],
    createdAt: "08 Dec 2026",
  },
  {
    id: "app-04",
    reference: "APP-4112",
    fullName: "Chloe Barker & Group (4)",
    initials: "CB",
    email: "chloe.barker@ucl-grad.ac.uk",
    phone: "07590 223 812",
    branchId: "canary-wharf",
    branchName: "City Centre",
    assignedUser: { name: "Tom Harrison", initials: "TH" },
    requirementStatus: "active",
    applicationStage: "referencing",
    budgetMinPence: 400000,
    budgetMaxPence: 460000,
    minBedrooms: 4,
    furnishing: "furnished",
    preferredAreas: "Isle of Dogs, Limehouse",
    targetMoveInDate: "22 Dec 2026",
    moveInWithinDays: 12,
    household: {
      pets: false,
      sharers: true,
      students: true,
      parking: false,
      garden: true,
    },
    annualIncomePence: 11200000,
    occupation: "Postgraduate Fellows & Junior Analysts",
    coTenantCount: 4,
    guarantorRequired: true,
    guarantorVerified: true,
    referencingStatus: "refer",
    matches: [
      {
        propertyId: "prop-12",
        reference: "LET-2027",
        displayAddress: "104 Westferry Road",
        postcode: "E14 8QB",
        rentPence: 440000,
        bedrooms: 5,
        status: "sent",
        sentAt: "06 Dec 2026",
      },
    ],
    timeline: [
      {
        id: "at-401",
        text: "UK homeowner guarantors verified for 2 student sharers",
        detail: "Guarantor deed drafts issued by Tom Harrison",
        when: "Yesterday",
      },
      {
        id: "at-402",
        text: "Group viewing attended at 104 Westferry Road",
        detail: "All 4 co-tenants attended with HMO licence confirmed",
        when: "4d ago",
      },
    ],
    createdAt: "03 Dec 2026",
  },
  {
    id: "app-05",
    reference: "APP-4115",
    fullName: "Henrik Lindholm",
    initials: "HL",
    email: "h.lindholm@nordicventures.se",
    phone: "07700 901 442",
    branchId: "mayfair",
    branchName: "Head Office",
    assignedUser: { name: "Charlotte Davies", initials: "CD" },
    requirementStatus: "active",
    applicationStage: "application_pending",
    budgetMinPence: 430000,
    budgetMaxPence: 520000,
    minBedrooms: 2,
    furnishing: "part_furnished",
    preferredAreas: "Mayfair, St James's",
    targetMoveInDate: "05 Jan 2027",
    moveInWithinDays: 26,
    household: {
      pets: false,
      sharers: false,
      students: false,
      parking: false,
      garden: false,
    },
    annualIncomePence: 21000000,
    occupation: "Managing Director, Venture Capital",
    coTenantCount: 1,
    guarantorRequired: false,
    guarantorVerified: false,
    referencingStatus: "pending",
    matches: [
      {
        propertyId: "prop-09",
        reference: "LET-2014",
        displayAddress: "Flat 9, 44 Grosvenor Hill",
        postcode: "W1K 3QQ",
        rentPence: 465000,
        bedrooms: 2,
        status: "new",
        sentAt: null,
      },
    ],
    timeline: [
      {
        id: "at-501",
        text: "Offer submitted at asking rent (£4,650 pcm)",
        detail: "Company let option requested, awaiting landlord decision",
        when: "Today",
      },
    ],
    createdAt: "04 Dec 2026",
  },
  {
    id: "app-06",
    reference: "APP-4118",
    fullName: "Nadia Al-Mansoor",
    initials: "NA",
    email: "nadia.almansoor@imperialhealth.nhs.uk",
    phone: "07811 540 319",
    branchId: "kensington",
    branchName: "West End",
    assignedUser: { name: "Hannah Brooks", initials: "HB" },
    requirementStatus: "active",
    applicationStage: "searching",
    budgetMinPence: 380000,
    budgetMaxPence: 480000,
    minBedrooms: 2,
    furnishing: "either",
    preferredAreas: "South Kensington, Earl's Court, Mayfair",
    targetMoveInDate: "15 Jan 2027",
    moveInWithinDays: 36,
    household: {
      pets: false,
      sharers: false,
      students: false,
      parking: false,
      garden: true,
    },
    annualIncomePence: 16200000,
    occupation: "Consultant Cardiologist",
    coTenantCount: 1,
    guarantorRequired: false,
    guarantorVerified: false,
    referencingStatus: "pending",
    matches: [
      {
        propertyId: "prop-09",
        reference: "LET-2014",
        displayAddress: "Flat 9, 44 Grosvenor Hill",
        postcode: "W1K 3QQ",
        rentPence: 465000,
        bedrooms: 2,
        status: "new",
        sentAt: null,
      },
    ],
    timeline: [
      {
        id: "at-601",
        text: "Search criteria refined to 2+ beds with quiet street aspect",
        detail: "Hannah Brooks updated match alert preferences",
        when: "1d ago",
      },
    ],
    createdAt: "01 Dec 2026",
  },
  {
    id: "app-07",
    reference: "APP-4121",
    fullName: "Callum Fraser",
    initials: "CF",
    email: "callum.fraser@fintechcore.io",
    phone: "07488 992 104",
    branchId: "canary-wharf",
    branchName: "City Centre",
    assignedUser: { name: "Priya Patel", initials: "PP" },
    requirementStatus: "active",
    applicationStage: "application_pending",
    budgetMinPence: 200000,
    budgetMaxPence: 240000,
    minBedrooms: 0,
    furnishing: "furnished",
    preferredAreas: "Canary Wharf, Docklands",
    targetMoveInDate: "18 Dec 2026",
    moveInWithinDays: 8,
    household: {
      pets: false,
      sharers: false,
      students: false,
      parking: false,
      garden: false,
    },
    annualIncomePence: 9200000,
    occupation: "Senior Staff Engineer",
    coTenantCount: 1,
    guarantorRequired: false,
    guarantorVerified: false,
    referencingStatus: "in_progress",
    matches: [
      {
        propertyId: "prop-10",
        reference: "LET-2019",
        displayAddress: "18B Pan Peninsula Square",
        postcode: "E14 9HN",
        rentPence: 215000,
        bedrooms: 0,
        status: "sent",
        sentAt: "07 Dec 2026",
      },
    ],
    timeline: [
      {
        id: "at-701",
        text: "Application form & passport share code uploaded",
        detail: "18B Pan Peninsula Square at £2,150 pcm for 12 months",
        when: "5h ago",
      },
    ],
    createdAt: "06 Dec 2026",
  },
  {
    id: "app-08",
    reference: "APP-4124",
    fullName: "Lucia Moretti",
    initials: "LM",
    email: "lucia.moretti@ateliermoretti.co.uk",
    phone: "07739 112 650",
    branchId: "kensington",
    branchName: "West End",
    assignedUser: { name: "Oliver Bennett", initials: "OB" },
    requirementStatus: "inactive",
    applicationStage: "searching",
    budgetMinPence: 480000,
    budgetMaxPence: 590000,
    minBedrooms: 3,
    furnishing: "unfurnished",
    preferredAreas: "Kensington, Notting Hill",
    targetMoveInDate: "01 Mar 2027",
    moveInWithinDays: 81,
    household: {
      pets: true,
      sharers: false,
      students: false,
      parking: true,
      garden: true,
    },
    annualIncomePence: 19800000,
    occupation: "Interior Design Director",
    coTenantCount: 2,
    guarantorRequired: false,
    guarantorVerified: false,
    referencingStatus: "pending",
    matches: [
      {
        propertyId: "prop-11",
        reference: "LET-2023",
        displayAddress: "62 Abingdon Road",
        postcode: "W8 6AP",
        rentPence: 580000,
        bedrooms: 3,
        status: "dismissed",
        sentAt: "20 Nov 2026",
      },
    ],
    timeline: [
      {
        id: "at-801",
        text: "Search paused until Q1 2027",
        detail: "Current lease extended by 3 months (Oliver Bennett)",
        when: "1w ago",
      },
    ],
    createdAt: "15 Nov 2026",
  },
  {
    id: "app-09",
    reference: "APP-4127",
    fullName: "Daniel Okafor & Priya Nair",
    initials: "DO",
    email: "d.okafor@harbourshipping.co.uk",
    phone: "07904 881 290",
    branchId: "canary-wharf",
    branchName: "City Centre",
    assignedUser: { name: "Tom Harrison", initials: "TH" },
    requirementStatus: "active",
    applicationStage: "searching",
    budgetMinPence: 390000,
    budgetMaxPence: 455000,
    minBedrooms: 3,
    furnishing: "part_furnished",
    preferredAreas: "Canary Wharf, Westferry, Greenwich",
    targetMoveInDate: "28 Dec 2026",
    moveInWithinDays: 18,
    household: {
      pets: false,
      sharers: true,
      students: false,
      parking: true,
      garden: false,
    },
    annualIncomePence: 17400000,
    occupation: "Maritime Broker & Product Manager",
    coTenantCount: 2,
    guarantorRequired: false,
    guarantorVerified: false,
    referencingStatus: "pending",
    matches: [
      {
        propertyId: "prop-12",
        reference: "LET-2027",
        displayAddress: "104 Westferry Road",
        postcode: "E14 8QB",
        rentPence: 440000,
        bedrooms: 5,
        status: "new",
        sentAt: null,
      },
    ],
    timeline: [
      {
        id: "at-901",
        text: "New match flagged: 104 Westferry Road",
        detail: "Within max rent budget (Tom Harrison)",
        when: "Yesterday",
      },
    ],
    createdAt: "05 Dec 2026",
  },
  {
    id: "app-10",
    reference: "APP-4092",
    fullName: "Matthew Gallagher",
    initials: "MG",
    email: "matt.gallagher@northbridge.co.uk",
    phone: "07764 008 511",
    branchId: "mayfair",
    branchName: "Head Office",
    assignedUser: { name: "Hannah Brooks", initials: "HB" },
    requirementStatus: "archived",
    applicationStage: "declined",
    budgetMinPence: 320000,
    budgetMaxPence: 400000,
    minBedrooms: 2,
    furnishing: "furnished",
    preferredAreas: "Mayfair, Soho",
    targetMoveInDate: "01 Dec 2026",
    moveInWithinDays: 0,
    household: {
      pets: false,
      sharers: false,
      students: false,
      parking: false,
      garden: false,
    },
    annualIncomePence: 9400000,
    occupation: "Independent Consultant",
    coTenantCount: 1,
    guarantorRequired: true,
    guarantorVerified: false,
    referencingStatus: "refer",
    matches: [
      {
        propertyId: "prop-09",
        reference: "LET-2014",
        displayAddress: "Flat 9, 44 Grosvenor Hill",
        postcode: "W1K 3QQ",
        rentPence: 465000,
        bedrooms: 2,
        status: "dismissed",
        sentAt: "26 Nov 2026",
      },
    ],
    timeline: [
      {
        id: "at-1001",
        text: "Archived after referencing declined",
        detail: "Affordability below 30x threshold without UK guarantor",
        when: "2w ago",
      },
    ],
    createdAt: "04 Nov 2026",
  },
]
