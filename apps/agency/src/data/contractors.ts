import type { StatusTone } from "@proply/ui/components/status-dot"
import type { BranchId } from "./people"

export type ContractorTrade =
  | "Gas Engineer"
  | "Electrician"
  | "Plumber"
  | "Locksmith"
  | "Builder"
  | "Cleaning Services"
  | "Inventory Clerk"
  | "Solicitor"
  | "Surveyor"
  | "EPC Assessor"

export type ContractorVisibility = "public" | "private"

export type PaymentTerms = "Net 14" | "Net 30" | "On Completion"

export type InsuranceStatus = "valid" | "expiring_soon" | "expired"

export type ContractorJobStatus = "Open" | "Scheduled" | "Invoiced" | "Completed"

export interface ContractorJob {
  id: string
  reference: string
  propertyAddress: string
  summary: string
  status: ContractorJobStatus
  raisedAt: string
}

export interface ContractorRecord {
  id: string
  reference: string
  companyName: string
  contactName: string
  initials: string
  trade: ContractorTrade
  isProfessionalService: boolean
  visibility: ContractorVisibility
  preferred: boolean
  branchId: BranchId
  branchName: string
  phone: string
  email: string
  coverageAreas: string[]
  callOutFeePence: number
  hourlyRatePence: number
  vatRegistered: boolean
  paymentTerms: PaymentTerms
  accreditationBody: string
  accreditationRef: string
  insuranceExpiry: string
  insuranceStatus: InsuranceStatus
  activeWorksOrders: number
  unpaidInvoicesCount: number
  unpaidBalancePence: number
  recentJobs: ContractorJob[]
  accentTone: StatusTone
}

export const CONTRACTOR_TRADES: readonly ContractorTrade[] = [
  "Gas Engineer",
  "Electrician",
  "Plumber",
  "Locksmith",
  "Builder",
  "Cleaning Services",
  "Inventory Clerk",
  "Solicitor",
  "Surveyor",
  "EPC Assessor",
] as const

export const PROFESSIONAL_SERVICE_TRADES: readonly ContractorTrade[] = [
  "Solicitor",
  "Surveyor",
  "EPC Assessor",
  "Inventory Clerk",
] as const

export const PAYMENT_TERMS_OPTIONS: readonly PaymentTerms[] = [
  "Net 14",
  "Net 30",
  "On Completion",
] as const

export const INSURANCE_STATUS_META: Record<InsuranceStatus, { label: string; tone: StatusTone }> = {
  valid: { label: "Valid PLI", tone: "success" },
  expiring_soon: { label: "Expiring soon", tone: "warning" },
  expired: { label: "Expired PLI", tone: "destructive" },
}

export const JOB_STATUS_TONE: Record<ContractorJobStatus, StatusTone> = {
  Open: "warning",
  Scheduled: "info",
  Invoiced: "violet",
  Completed: "success",
}

export const INITIAL_CONTRACTORS: ContractorRecord[] = [
  {
    id: "con-01",
    reference: "CON-201",
    companyName: "Thames Heating & Gas Ltd",
    contactName: "Martin Fletcher",
    initials: "TH",
    trade: "Gas Engineer",
    isProfessionalService: false,
    visibility: "public",
    preferred: true,
    branchId: "mayfair",
    branchName: "Head Office",
    phone: "020 7946 0112",
    email: "dispatch@thamesheating-demo.co.uk",
    coverageAreas: ["W1", "W2", "SW1", "SW3", "W8"],
    callOutFeePence: 9500,
    hourlyRatePence: 8500,
    vatRegistered: true,
    paymentTerms: "Net 14",
    accreditationBody: "Gas Safe",
    accreditationRef: "Gas Safe #641892",
    insuranceExpiry: "14 Sep 2027",
    insuranceStatus: "valid",
    activeWorksOrders: 3,
    unpaidInvoicesCount: 2,
    unpaidBalancePence: 46500,
    recentJobs: [
      {
        id: "cj-01",
        reference: "WO-8841",
        propertyAddress: "Flat 9, 44 Grosvenor Hill",
        summary: "Annual CP12 landlord gas safety certificate & boiler service",
        status: "Scheduled",
        raisedAt: "06 Dec 2026",
      },
      {
        id: "cj-02",
        reference: "WO-8812",
        propertyAddress: "62 Abingdon Road",
        summary: "Pressurise Vaillant combi boiler & bleed ground floor radiators",
        status: "Invoiced",
        raisedAt: "01 Dec 2026",
      },
    ],
    accentTone: "orange",
  },
  {
    id: "con-02",
    reference: "CON-204",
    companyName: "Crown Electrical Compliance",
    contactName: "Rajiv Sharma",
    initials: "CE",
    trade: "Electrician",
    isProfessionalService: false,
    visibility: "public",
    preferred: true,
    branchId: "canary-wharf",
    branchName: "City Centre",
    phone: "020 7946 0229",
    email: "jobs@crownelectrical-demo.co.uk",
    coverageAreas: ["E14", "E1", "E16", "SE10", "EC2"],
    callOutFeePence: 8500,
    hourlyRatePence: 7800,
    vatRegistered: true,
    paymentTerms: "Net 30",
    accreditationBody: "NICEIC",
    accreditationRef: "NICEIC #042918",
    insuranceExpiry: "28 Dec 2026",
    insuranceStatus: "expiring_soon",
    activeWorksOrders: 2,
    unpaidInvoicesCount: 1,
    unpaidBalancePence: 31200,
    recentJobs: [
      {
        id: "cj-03",
        reference: "WO-8854",
        propertyAddress: "18B Pan Peninsula Square",
        summary: "5-year EICR inspection & consumer unit RCD test",
        status: "Open",
        raisedAt: "08 Dec 2026",
      },
    ],
    accentTone: "warning",
  },
  {
    id: "con-03",
    reference: "CON-208",
    companyName: "Kensington Plumbing & Drainage",
    contactName: "Liam O'Connor",
    initials: "KP",
    trade: "Plumber",
    isProfessionalService: false,
    visibility: "public",
    preferred: true,
    branchId: "kensington",
    branchName: "West End",
    phone: "020 7946 0341",
    email: "service@kensingtonplumbing-demo.co.uk",
    coverageAreas: ["W8", "W11", "W14", "SW7"],
    callOutFeePence: 9000,
    hourlyRatePence: 8000,
    vatRegistered: true,
    paymentTerms: "Net 14",
    accreditationBody: "CIPHE",
    accreditationRef: "CIPHE #390412",
    insuranceExpiry: "19 Aug 2027",
    insuranceStatus: "valid",
    activeWorksOrders: 2,
    unpaidInvoicesCount: 1,
    unpaidBalancePence: 24000,
    recentJobs: [
      {
        id: "cj-04",
        reference: "WO-8839",
        propertyAddress: "62 Abingdon Road",
        summary: "Replace leaking concealed cistern valve in en-suite",
        status: "Scheduled",
        raisedAt: "05 Dec 2026",
      },
    ],
    accentTone: "info",
  },
  {
    id: "con-04",
    reference: "CON-211",
    companyName: "Capital Rapid Locksmiths",
    contactName: "Dean Gallagher",
    initials: "CR",
    trade: "Locksmith",
    isProfessionalService: false,
    visibility: "public",
    preferred: false,
    branchId: "mayfair",
    branchName: "Head Office",
    phone: "020 7946 0408",
    email: "24hr@capitalrapidlocks-demo.co.uk",
    coverageAreas: ["W1", "SW1", "WC1", "WC2", "E14"],
    callOutFeePence: 7500,
    hourlyRatePence: 7000,
    vatRegistered: false,
    paymentTerms: "On Completion",
    accreditationBody: "MLA",
    accreditationRef: "MLA #88210",
    insuranceExpiry: "02 Nov 2026",
    insuranceStatus: "expired",
    activeWorksOrders: 0,
    unpaidInvoicesCount: 0,
    unpaidBalancePence: 0,
    recentJobs: [
      {
        id: "cj-05",
        reference: "WO-8760",
        propertyAddress: "14 Mount Street, Mayfair",
        summary: "Cut 3 Banham security keys and lubricate mortice deadlock",
        status: "Completed",
        raisedAt: "14 Nov 2026",
      },
    ],
    accentTone: "destructive",
  },
  {
    id: "con-05",
    reference: "CON-215",
    companyName: "Bespoke Heritage Builders Ltd",
    contactName: "Gareth Pritchard",
    initials: "BH",
    trade: "Builder",
    isProfessionalService: false,
    visibility: "public",
    preferred: false,
    branchId: "kensington",
    branchName: "West End",
    phone: "020 7946 0517",
    email: "estimates@heritagebuilders-demo.co.uk",
    coverageAreas: ["W8", "W11", "SW3", "W1"],
    callOutFeePence: 12000,
    hourlyRatePence: 6800,
    vatRegistered: true,
    paymentTerms: "Net 30",
    accreditationBody: "FMB",
    accreditationRef: "FMB #114902",
    insuranceExpiry: "30 Jun 2027",
    insuranceStatus: "valid",
    activeWorksOrders: 1,
    unpaidInvoicesCount: 1,
    unpaidBalancePence: 148000,
    recentJobs: [
      {
        id: "cj-06",
        reference: "WO-8827",
        propertyAddress: "7B Holland Park Mews",
        summary: "Repoint rear parapet flashing and make good ceiling plaster",
        status: "Invoiced",
        raisedAt: "29 Nov 2026",
      },
    ],
    accentTone: "teal",
  },
  {
    id: "con-06",
    reference: "CON-219",
    companyName: "Pristine End-of-Tenancy Cleaning",
    contactName: "Agnieszka Nowak",
    initials: "PE",
    trade: "Cleaning Services",
    isProfessionalService: false,
    visibility: "public",
    preferred: true,
    branchId: "canary-wharf",
    branchName: "City Centre",
    phone: "020 7946 0623",
    email: "bookings@pristineeot-demo.co.uk",
    coverageAreas: ["E14", "E1", "W1", "W8", "SW1"],
    callOutFeePence: 0,
    hourlyRatePence: 3400,
    vatRegistered: true,
    paymentTerms: "Net 14",
    accreditationBody: "BICSc",
    accreditationRef: "BICSc #77412",
    insuranceExpiry: "11 May 2027",
    insuranceStatus: "valid",
    activeWorksOrders: 2,
    unpaidInvoicesCount: 2,
    unpaidBalancePence: 54000,
    recentJobs: [
      {
        id: "cj-07",
        reference: "WO-8849",
        propertyAddress: "104 Westferry Road",
        summary: "Full end-of-tenancy deep clean including oven and carpets",
        status: "Scheduled",
        raisedAt: "07 Dec 2026",
      },
    ],
    accentTone: "success",
  },
  {
    id: "con-07",
    reference: "CON-224",
    companyName: "London Check-In Inventories",
    contactName: "Sophie Alderman",
    initials: "LC",
    trade: "Inventory Clerk",
    isProfessionalService: true,
    visibility: "public",
    preferred: true,
    branchId: "mayfair",
    branchName: "Head Office",
    phone: "020 7946 0702",
    email: "reports@londoncheckin-demo.co.uk",
    coverageAreas: ["W1", "W8", "W11", "E14", "SW3"],
    callOutFeePence: 14500,
    hourlyRatePence: 6500,
    vatRegistered: true,
    paymentTerms: "Net 14",
    accreditationBody: "AIIC",
    accreditationRef: "AIIC #29481",
    insuranceExpiry: "22 Oct 2027",
    insuranceStatus: "valid",
    activeWorksOrders: 3,
    unpaidInvoicesCount: 1,
    unpaidBalancePence: 18500,
    recentJobs: [
      {
        id: "cj-08",
        reference: "WO-8852",
        propertyAddress: "Flat 9, 44 Grosvenor Hill",
        summary: "Mid-term inspection report with time-stamped photographic schedule",
        status: "Open",
        raisedAt: "08 Dec 2026",
      },
    ],
    accentTone: "violet",
  },
  {
    id: "con-08",
    reference: "CON-229",
    companyName: "Harrington & Blake Solicitors LLP",
    contactName: "Eleanor Vance",
    initials: "HB",
    trade: "Solicitor",
    isProfessionalService: true,
    visibility: "public",
    preferred: true,
    branchId: "mayfair",
    branchName: "Head Office",
    phone: "020 7946 0815",
    email: "e.vance@harringtonblake-demo.co.uk",
    coverageAreas: ["England & Wales"],
    callOutFeePence: 0,
    hourlyRatePence: 32000,
    vatRegistered: true,
    paymentTerms: "Net 30",
    accreditationBody: "SRA",
    accreditationRef: "SRA #518220",
    insuranceExpiry: "01 Oct 2027",
    insuranceStatus: "valid",
    activeWorksOrders: 4,
    unpaidInvoicesCount: 0,
    unpaidBalancePence: 0,
    recentJobs: [
      {
        id: "cj-09",
        reference: "LEG-419",
        propertyAddress: "14 Mount Street, Mayfair",
        summary: "Sales progression contract pack & leasehold enquiries review",
        status: "Open",
        raisedAt: "02 Dec 2026",
      },
    ],
    accentTone: "info",
  },
  {
    id: "con-09",
    reference: "CON-234",
    companyName: "Sterling RICS Building Surveyors",
    contactName: "Richard Holloway",
    initials: "SR",
    trade: "Surveyor",
    isProfessionalService: true,
    visibility: "private",
    preferred: false,
    branchId: "kensington",
    branchName: "West End",
    phone: "020 7946 0892",
    email: "r.holloway@sterlingsurveyors-demo.co.uk",
    coverageAreas: ["W8", "W11", "SW7", "SW3", "W1"],
    callOutFeePence: 65000,
    hourlyRatePence: 19500,
    vatRegistered: true,
    paymentTerms: "Net 30",
    accreditationBody: "RICS",
    accreditationRef: "RICS #0094812",
    insuranceExpiry: "18 Dec 2026",
    insuranceStatus: "expiring_soon",
    activeWorksOrders: 1,
    unpaidInvoicesCount: 0,
    unpaidBalancePence: 0,
    recentJobs: [
      {
        id: "cj-10",
        reference: "SUR-118",
        propertyAddress: "28 Kensington Park Road",
        summary: "Level 3 RICS Building Survey prior to exchange",
        status: "Scheduled",
        raisedAt: "04 Dec 2026",
      },
    ],
    accentTone: "violet",
  },
  {
    id: "con-10",
    reference: "CON-238",
    companyName: "GreenCert Domestic Energy Assessors",
    contactName: "Nadia Begum",
    initials: "GC",
    trade: "EPC Assessor",
    isProfessionalService: true,
    visibility: "private",
    preferred: false,
    branchId: "canary-wharf",
    branchName: "City Centre",
    phone: "020 7946 0931",
    email: "nadia@greencert-demo.co.uk",
    coverageAreas: ["E14", "E1", "E2", "E3", "SE16"],
    callOutFeePence: 8500,
    hourlyRatePence: 6000,
    vatRegistered: false,
    paymentTerms: "On Completion",
    accreditationBody: "Elmhurst Energy",
    accreditationRef: "Elmhurst #EES-021844",
    insuranceExpiry: "05 Jul 2027",
    insuranceStatus: "valid",
    activeWorksOrders: 1,
    unpaidInvoicesCount: 1,
    unpaidBalancePence: 8500,
    recentJobs: [
      {
        id: "cj-11",
        reference: "EPC-512",
        propertyAddress: "35 Narrow Street, Limehouse",
        summary: "RdSAP domestic EPC assessment and floorplan measurement",
        status: "Invoiced",
        raisedAt: "03 Dec 2026",
      },
    ],
    accentTone: "success",
  },
]
