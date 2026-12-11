import type { StatusTone } from "@proply/ui/components/status-dot"

export type BranchId = "mayfair" | "canary-wharf" | "kensington"

export type PersonRole = "vendor" | "landlord" | "buyer" | "tenant" | "guarantor" | "applicant"

export type PersonStatus = "in_use" | "archived"

export type AmlStatus = "verified" | "pending" | "refer" | "not_started"

export type RightToRentStatus = "unlimited" | "time_limited" | "not_applicable" | "pending"

export interface StaffMember {
  name: string
  initials: string
}

export interface GdprConsents {
  email: boolean
  sms: boolean
  phone: boolean
  post: boolean
  doNotEmail: boolean
  updatedAt: string
}

export interface LinkedPropertyRef {
  propertyId: string
  reference: string
  address: string
  relationship: string
}

export interface PersonNoteEntry {
  id: string
  author: string
  text: string
  when: string
}

export interface PersonRecord {
  id: string
  reference: string
  title: string
  name: string
  initials: string
  company: string | null
  roles: PersonRole[]
  status: PersonStatus
  mobile: string
  email: string
  address: string
  postcode: string
  branchId: BranchId
  branchName: string
  negotiator: StaffMember
  leadSource: string
  moverPosition: string
  amlStatus: AmlStatus
  amlCheckedAt: string | null
  rightToRentStatus: RightToRentStatus
  rightToRentExpiry: string | null
  nonResidentLandlord: boolean
  gdpr: GdprConsents
  linkedProperties: LinkedPropertyRef[]
  notes: PersonNoteEntry[]
  accentTone: StatusTone
}

export const BRANCH_LABELS: Record<BranchId, string> = {
  mayfair: "Head Office",
  "canary-wharf": "City Centre",
  kensington: "West End",
}

export const AGENCY_STAFF: readonly StaffMember[] = [
  { name: "Charlotte Davies", initials: "CD" },
  { name: "Oliver Bennett", initials: "OB" },
  { name: "Priya Patel", initials: "PP" },
  { name: "Tom Harrison", initials: "TH" },
  { name: "Hannah Brooks", initials: "HB" },
] as const

export const PERSON_ROLE_META: Record<PersonRole, { label: string; tone: StatusTone }> = {
  vendor: { label: "Vendor", tone: "teal" },
  landlord: { label: "Landlord", tone: "violet" },
  buyer: { label: "Buyer", tone: "info" },
  tenant: { label: "Tenant", tone: "success" },
  guarantor: { label: "Guarantor", tone: "orange" },
  applicant: { label: "Applicant", tone: "neutral" },
}

export const AML_STATUS_META: Record<AmlStatus, { label: string; tone: StatusTone }> = {
  verified: { label: "Verified", tone: "success" },
  pending: { label: "Pending", tone: "warning" },
  refer: { label: "Refer", tone: "destructive" },
  not_started: { label: "Not started", tone: "neutral" },
}

export const RIGHT_TO_RENT_META: Record<RightToRentStatus, { label: string; tone: StatusTone }> = {
  unlimited: { label: "Unlimited right", tone: "success" },
  time_limited: { label: "Time-limited", tone: "warning" },
  pending: { label: "Check pending", tone: "orange" },
  not_applicable: { label: "Not applicable", tone: "neutral" },
}

export const LEAD_SOURCES = [
  "Portal enquiry",
  "Direct website",
  "Past client referral",
  "Walk-in branch",
  "Board call",
  "Relocation agent",
] as const

export const MOVER_POSITIONS = [
  "Cash buyer",
  "First-time buyer (AIP agreed)",
  "Sold STC (chain of 2)",
  "Property to sell",
  "Portfolio landlord",
  "Corporate relocation tenant",
  "Private tenant",
  "UK homeowner guarantor",
] as const

export const INITIAL_PEOPLE: PersonRecord[] = [
  {
    id: "per-01",
    reference: "CRM-4012",
    title: "Mr & Mrs",
    name: "Alistair & Claire Pemberton",
    initials: "AP",
    company: null,
    roles: ["vendor", "buyer"],
    status: "in_use",
    mobile: "07700 900142",
    email: "a.pemberton@mayfair-private.co.uk",
    address: "14 Mount Street, Mayfair, London",
    postcode: "W1K 2TH",
    branchId: "mayfair",
    branchName: "Head Office",
    negotiator: { name: "Charlotte Davies", initials: "CD" },
    leadSource: "Past client referral",
    moverPosition: "Property to sell",
    amlStatus: "verified",
    amlCheckedAt: "18 Nov 2026",
    rightToRentStatus: "not_applicable",
    rightToRentExpiry: null,
    nonResidentLandlord: false,
    gdpr: {
      email: true,
      sms: true,
      phone: true,
      post: false,
      doNotEmail: false,
      updatedAt: "18 Nov 2026",
    },
    linkedProperties: [
      {
        propertyId: "prop-01",
        reference: "PRP-1042",
        address: "14 Mount Street, Mayfair",
        relationship: "Vendor",
      },
    ],
    notes: [
      {
        id: "pn-01",
        author: "Charlotte Davies",
        text: "Confirmed accompanied viewings only with 24 hours notice. Also searching for a lateral 3-bed in Kensington.",
        when: "08 Dec 2026",
      },
      {
        id: "pn-02",
        author: "Charlotte Davies",
        text: "Electronic AML and source-of-wealth check passed via SmartSearch.",
        when: "18 Nov 2026",
      },
    ],
    accentTone: "teal",
  },
  {
    id: "per-02",
    reference: "CRM-4019",
    title: "Dr",
    name: "Hannah Lindqvist",
    initials: "HL",
    company: null,
    roles: ["vendor"],
    status: "in_use",
    mobile: "07700 900218",
    email: "hannah.lindqvist@imperial-med.org.uk",
    address: "28 Kensington Park Road, London",
    postcode: "W11 3BU",
    branchId: "kensington",
    branchName: "West End",
    negotiator: { name: "Oliver Bennett", initials: "OB" },
    leadSource: "Direct website",
    moverPosition: "Sold STC (chain of 2)",
    amlStatus: "verified",
    amlCheckedAt: "02 Nov 2026",
    rightToRentStatus: "not_applicable",
    rightToRentExpiry: null,
    nonResidentLandlord: false,
    gdpr: {
      email: true,
      sms: false,
      phone: true,
      post: false,
      doNotEmail: false,
      updatedAt: "02 Nov 2026",
    },
    linkedProperties: [
      {
        propertyId: "prop-02",
        reference: "PRP-1048",
        address: "28 Kensington Park Road",
        relationship: "Vendor",
      },
    ],
    notes: [
      {
        id: "pn-03",
        author: "Oliver Bennett",
        text: "Instructed Farrer & Co for conveyancing. Leasehold management pack ordered.",
        when: "05 Dec 2026",
      },
    ],
    accentTone: "teal",
  },
  {
    id: "per-03",
    reference: "CRM-4024",
    title: "Mr",
    name: "Kenji Takahashi",
    initials: "KT",
    company: "Takahashi Capital Partners",
    roles: ["vendor", "landlord"],
    status: "in_use",
    mobile: "07700 900391",
    email: "k.takahashi@takahashicapital.co.uk",
    address: "Apt 412, Wardian East Tower, London",
    postcode: "E14 9TP",
    branchId: "canary-wharf",
    branchName: "City Centre",
    negotiator: { name: "Priya Patel", initials: "PP" },
    leadSource: "Relocation agent",
    moverPosition: "Portfolio landlord",
    amlStatus: "refer",
    amlCheckedAt: "04 Dec 2026",
    rightToRentStatus: "not_applicable",
    rightToRentExpiry: null,
    nonResidentLandlord: true,
    gdpr: {
      email: true,
      sms: true,
      phone: false,
      post: false,
      doNotEmail: false,
      updatedAt: "04 Dec 2026",
    },
    linkedProperties: [
      {
        propertyId: "prop-03",
        reference: "PRP-1051",
        address: "Apt 412, Wardian East Tower",
        relationship: "Vendor",
      },
    ],
    notes: [
      {
        id: "pn-04",
        author: "Priya Patel",
        text: "AML flagged for enhanced due diligence due to overseas residency. HMRC NRL1 exemption certificate requested.",
        when: "07 Dec 2026",
      },
    ],
    accentTone: "violet",
  },
  {
    id: "per-04",
    reference: "CRM-4031",
    title: "Mr & Mrs",
    name: "Marcus & Elena Rossi",
    initials: "MR",
    company: null,
    roles: ["vendor"],
    status: "in_use",
    mobile: "07700 900455",
    email: "marcus.rossi@atelier-rossi.co.uk",
    address: "7B Holland Park Mews, London",
    postcode: "W11 3SP",
    branchId: "kensington",
    branchName: "West End",
    negotiator: { name: "Oliver Bennett", initials: "OB" },
    leadSource: "Board call",
    moverPosition: "Property to sell",
    amlStatus: "verified",
    amlCheckedAt: "21 Nov 2026",
    rightToRentStatus: "not_applicable",
    rightToRentExpiry: null,
    nonResidentLandlord: false,
    gdpr: {
      email: true,
      sms: true,
      phone: true,
      post: true,
      doNotEmail: false,
      updatedAt: "21 Nov 2026",
    },
    linkedProperties: [
      {
        propertyId: "prop-04",
        reference: "PRP-1055",
        address: "7B Holland Park Mews",
        relationship: "Vendor",
      },
    ],
    notes: [
      {
        id: "pn-05",
        author: "Oliver Bennett",
        text: "Happy to consider offers above £2.65m from chain-free buyers.",
        when: "06 Dec 2026",
      },
    ],
    accentTone: "teal",
  },
  {
    id: "per-05",
    reference: "CRM-4037",
    title: "Ms",
    name: "Sonia Patel",
    initials: "SP",
    company: null,
    roles: ["vendor", "applicant"],
    status: "in_use",
    mobile: "07700 900512",
    email: "sonia.patel@docklands-advisory.co.uk",
    address: "35 Narrow Street, Limehouse, London",
    postcode: "E14 8DP",
    branchId: "canary-wharf",
    branchName: "City Centre",
    negotiator: { name: "Tom Harrison", initials: "TH" },
    leadSource: "Direct website",
    moverPosition: "Property to sell",
    amlStatus: "pending",
    amlCheckedAt: null,
    rightToRentStatus: "not_applicable",
    rightToRentExpiry: null,
    nonResidentLandlord: false,
    gdpr: {
      email: true,
      sms: false,
      phone: true,
      post: false,
      doNotEmail: false,
      updatedAt: "01 Dec 2026",
    },
    linkedProperties: [
      {
        propertyId: "prop-06",
        reference: "PRP-1063",
        address: "35 Narrow Street, Limehouse",
        relationship: "Vendor",
      },
    ],
    notes: [
      {
        id: "pn-06",
        author: "Tom Harrison",
        text: "Awaiting certified copy of passport and utility bill before marketing launch.",
        when: "08 Dec 2026",
      },
    ],
    accentTone: "warning",
  },
  {
    id: "per-06",
    reference: "CRM-4042",
    title: "Company",
    name: "Grosvenor Estates Ltd",
    initials: "GE",
    company: "Grosvenor Estates Ltd",
    roles: ["landlord"],
    status: "in_use",
    mobile: "020 7946 0811",
    email: "asset.management@grosvenorestates-demo.co.uk",
    address: "70 Grosvenor Street, Mayfair, London",
    postcode: "W1K 3JP",
    branchId: "mayfair",
    branchName: "Head Office",
    negotiator: { name: "Hannah Brooks", initials: "HB" },
    leadSource: "Past client referral",
    moverPosition: "Portfolio landlord",
    amlStatus: "verified",
    amlCheckedAt: "10 Oct 2026",
    rightToRentStatus: "not_applicable",
    rightToRentExpiry: null,
    nonResidentLandlord: false,
    gdpr: {
      email: true,
      sms: false,
      phone: true,
      post: true,
      doNotEmail: false,
      updatedAt: "10 Oct 2026",
    },
    linkedProperties: [
      {
        propertyId: "prop-09",
        reference: "LET-2014",
        address: "Flat 9, 44 Grosvenor Hill",
        relationship: "Landlord",
      },
    ],
    notes: [
      {
        id: "pn-07",
        author: "Hannah Brooks",
        text: "Beneficial ownership register verified on Companies House. Pre-approved £500 maintenance float.",
        when: "03 Dec 2026",
      },
    ],
    accentTone: "violet",
  },
  {
    id: "per-07",
    reference: "CRM-4048",
    title: "Mr & Mrs",
    name: "Daniel & Mei Chen",
    initials: "DC",
    company: null,
    roles: ["landlord", "buyer"],
    status: "in_use",
    mobile: "07700 900634",
    email: "daniel.chen@pacific-ventures.hk",
    address: "18B Pan Peninsula Square, London",
    postcode: "E14 9HN",
    branchId: "canary-wharf",
    branchName: "City Centre",
    negotiator: { name: "Priya Patel", initials: "PP" },
    leadSource: "Past client referral",
    moverPosition: "Portfolio landlord",
    amlStatus: "verified",
    amlCheckedAt: "12 Nov 2026",
    rightToRentStatus: "not_applicable",
    rightToRentExpiry: null,
    nonResidentLandlord: true,
    gdpr: {
      email: true,
      sms: true,
      phone: false,
      post: false,
      doNotEmail: false,
      updatedAt: "12 Nov 2026",
    },
    linkedProperties: [
      {
        propertyId: "prop-10",
        reference: "LET-2019",
        address: "18B Pan Peninsula Square",
        relationship: "Landlord",
      },
    ],
    notes: [
      {
        id: "pn-08",
        author: "Priya Patel",
        text: "HMRC NRL approval letter on file (ref NRL-882419). Interested in acquiring another 2-bed buy-to-let in E14.",
        when: "05 Dec 2026",
      },
    ],
    accentTone: "violet",
  },
  {
    id: "per-08",
    reference: "CRM-4053",
    title: "Mrs",
    name: "Fiona McAllister",
    initials: "FM",
    company: null,
    roles: ["landlord"],
    status: "in_use",
    mobile: "07700 900701",
    email: "fiona@mcallister-interiors.co.uk",
    address: "62 Abingdon Road, Kensington, London",
    postcode: "W8 6AP",
    branchId: "kensington",
    branchName: "West End",
    negotiator: { name: "Hannah Brooks", initials: "HB" },
    leadSource: "Walk-in branch",
    moverPosition: "Portfolio landlord",
    amlStatus: "verified",
    amlCheckedAt: "29 Oct 2026",
    rightToRentStatus: "not_applicable",
    rightToRentExpiry: null,
    nonResidentLandlord: false,
    gdpr: {
      email: true,
      sms: true,
      phone: true,
      post: false,
      doNotEmail: false,
      updatedAt: "29 Oct 2026",
    },
    linkedProperties: [
      {
        propertyId: "prop-11",
        reference: "LET-2023",
        address: "62 Abingdon Road",
        relationship: "Landlord",
      },
    ],
    notes: [
      {
        id: "pn-09",
        author: "Hannah Brooks",
        text: "Approved annual CP12 boiler inspection renewal before January tenancy anniversary.",
        when: "06 Dec 2026",
      },
    ],
    accentTone: "violet",
  },
  {
    id: "per-09",
    reference: "CRM-4061",
    title: "Mr",
    name: "James Whitfield",
    initials: "JW",
    company: "Whitfield Legal LLP",
    roles: ["buyer", "applicant"],
    status: "in_use",
    mobile: "07700 900814",
    email: "j.whitfield@whitfieldlegal.co.uk",
    address: "19 Cadogan Gardens, Chelsea, London",
    postcode: "SW3 2RJ",
    branchId: "mayfair",
    branchName: "Head Office",
    negotiator: { name: "Charlotte Davies", initials: "CD" },
    leadSource: "Portal enquiry",
    moverPosition: "Cash buyer",
    amlStatus: "pending",
    amlCheckedAt: null,
    rightToRentStatus: "not_applicable",
    rightToRentExpiry: null,
    nonResidentLandlord: false,
    gdpr: {
      email: true,
      sms: true,
      phone: true,
      post: false,
      doNotEmail: false,
      updatedAt: "07 Dec 2026",
    },
    linkedProperties: [
      {
        propertyId: "prop-01",
        reference: "PRP-1042",
        address: "14 Mount Street, Mayfair",
        relationship: "Shortlisted buyer",
      },
    ],
    notes: [
      {
        id: "pn-10",
        author: "Charlotte Davies",
        text: "Proof of funds letter requested from Coutts ahead of second viewing on Thursday.",
        when: "08 Dec 2026",
      },
    ],
    accentTone: "info",
  },
  {
    id: "per-10",
    reference: "CRM-4067",
    title: "Ms",
    name: "Amara Okafor",
    initials: "AO",
    company: "Barclays Investment Bank",
    roles: ["tenant", "applicant"],
    status: "in_use",
    mobile: "07700 900882",
    email: "amara.okafor@finance-mail.co.uk",
    address: "Flat 9, 44 Grosvenor Hill, London",
    postcode: "W1K 3QJ",
    branchId: "mayfair",
    branchName: "Head Office",
    negotiator: { name: "Hannah Brooks", initials: "HB" },
    leadSource: "Relocation agent",
    moverPosition: "Corporate relocation tenant",
    amlStatus: "verified",
    amlCheckedAt: "01 Dec 2026",
    rightToRentStatus: "time_limited",
    rightToRentExpiry: "14 Nov 2027",
    nonResidentLandlord: false,
    gdpr: {
      email: true,
      sms: true,
      phone: false,
      post: false,
      doNotEmail: false,
      updatedAt: "01 Dec 2026",
    },
    linkedProperties: [
      {
        propertyId: "prop-09",
        reference: "LET-2014",
        address: "Flat 9, 44 Grosvenor Hill",
        relationship: "Current tenant",
      },
    ],
    notes: [
      {
        id: "pn-11",
        author: "Hannah Brooks",
        text: "Home Office share code verified. Follow-up Right to Rent check diarised for October 2027.",
        when: "01 Dec 2026",
      },
    ],
    accentTone: "success",
  },
  {
    id: "per-11",
    reference: "CRM-4074",
    title: "Mr",
    name: "David Thornton",
    initials: "DT",
    company: null,
    roles: ["guarantor", "tenant"],
    status: "in_use",
    mobile: "07700 900923",
    email: "d.thornton@surrey-consulting.co.uk",
    address: "11 Oakwood Drive, Guildford",
    postcode: "GU1 2RL",
    branchId: "kensington",
    branchName: "West End",
    negotiator: { name: "Tom Harrison", initials: "TH" },
    leadSource: "Direct website",
    moverPosition: "UK homeowner guarantor",
    amlStatus: "not_started",
    amlCheckedAt: null,
    rightToRentStatus: "unlimited",
    rightToRentExpiry: null,
    nonResidentLandlord: false,
    gdpr: {
      email: false,
      sms: false,
      phone: true,
      post: false,
      doNotEmail: true,
      updatedAt: "05 Dec 2026",
    },
    linkedProperties: [
      {
        propertyId: "prop-11",
        reference: "LET-2023",
        address: "62 Abingdon Road",
        relationship: "Guarantor",
      },
    ],
    notes: [
      {
        id: "pn-12",
        author: "Tom Harrison",
        text: "Signed deed of guarantee for daughter's tenancy renewal. Prefers telephone contact only.",
        when: "05 Dec 2026",
      },
    ],
    accentTone: "orange",
  },
  {
    id: "per-12",
    reference: "CRM-3988",
    title: "Company",
    name: "Thames Residential Holdings",
    initials: "TR",
    company: "Thames Residential Holdings",
    roles: ["landlord"],
    status: "archived",
    mobile: "020 7946 0944",
    email: "lettings@thamesresidential-demo.co.uk",
    address: "104 Westferry Road, Canary Wharf, London",
    postcode: "E14 8QB",
    branchId: "canary-wharf",
    branchName: "City Centre",
    negotiator: { name: "Priya Patel", initials: "PP" },
    leadSource: "Past client referral",
    moverPosition: "Portfolio landlord",
    amlStatus: "verified",
    amlCheckedAt: "14 Jun 2026",
    rightToRentStatus: "not_applicable",
    rightToRentExpiry: null,
    nonResidentLandlord: false,
    gdpr: {
      email: false,
      sms: false,
      phone: false,
      post: false,
      doNotEmail: true,
      updatedAt: "20 Nov 2026",
    },
    linkedProperties: [
      {
        propertyId: "prop-12",
        reference: "LET-2027",
        address: "104 Westferry Road",
        relationship: "Former landlord",
      },
    ],
    notes: [
      {
        id: "pn-13",
        author: "Priya Patel",
        text: "Portfolio transferred to in-house management. Retained in archive for 6-year compliance retention.",
        when: "20 Nov 2026",
      },
    ],
    accentTone: "neutral",
  },
]
