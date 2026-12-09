import type { StatusTone } from "@proply/ui/components/status-dot"

export type ListingKind = "sale" | "letting"

export type PropertyStatus =
  | "new_valuation"
  | "valuation_completed"
  | "available"
  | "under_offer"
  | "sold_stc"
  | "let_stc"
  | "sold"
  | "let"
  | "withdrawn"

export type BoardStatus =
  | "not_set"
  | "not_required"
  | "required"
  | "installed"
  | "under_offer"
  | "sold_let"
  | "removed"

export type PropertyTypeName =
  | "Detached"
  | "Semi-Detached"
  | "Terraced"
  | "Flat / Apartment"
  | "Bungalow"
  | "Studio"
  | "HMO"

export type PriceQualifier = "none" | "guide_price" | "offers_over" | "fixed_price" | "poa"

export type TenureKind = "Freehold" | "Leasehold" | "Share of Freehold" | "AST"

export type EpcBand = "A" | "B" | "C" | "D" | "E" | "F" | "G"

export interface PropertyChangeEntry {
  id: string
  field: "price" | "status" | "market_state" | "board_status" | "archive"
  user: string
  summary: string
  detail: string
  when: string
}

export interface PropertyRecord {
  id: string
  reference: string
  kind: ListingKind
  displayAddress: string
  street: string
  town: string
  postcode: string
  propertyType: PropertyTypeName
  bedrooms: number
  bathrooms: number
  receptions: number
  floorAreaSqm: number
  tenure: TenureKind
  tenureUnexpiredYears: number | null
  pricePence: number
  priceQualifier: PriceQualifier
  rentFrequency: "monthly" | "weekly" | null
  status: PropertyStatus
  boardStatus: BoardStatus
  onMarket: boolean
  marketFromDate: string | null
  availableFromDate: string | null
  branchId: "mayfair" | "canary-wharf" | "kensington"
  branchName: string
  assignedUser: {
    name: string
    initials: string
  }
  ownerName: string
  councilTaxBand: "A" | "B" | "C" | "D" | "E" | "F" | "G" | "H"
  epcCurrentRating: number
  epcPotentialRating: number
  epcCurrentBand: EpcBand
  annualGroundRentPence: number | null
  annualServiceChargePence: number | null
  depositPence: number | null
  createdAt: string
  archivedAt: string | null
  accentTone: StatusTone
  history: PropertyChangeEntry[]
}

export const PROPERTY_TYPES: PropertyTypeName[] = [
  "Detached",
  "Semi-Detached",
  "Terraced",
  "Flat / Apartment",
  "Bungalow",
  "Studio",
  "HMO",
]

export const PROPERTY_STATUS_META: Record<
  PropertyStatus,
  { label: string; tone: StatusTone; kind: "both" | ListingKind }
> = {
  new_valuation: { label: "New Valuation", tone: "violet", kind: "both" },
  valuation_completed: { label: "Valuation Done", tone: "info", kind: "both" },
  available: { label: "Available", tone: "success", kind: "both" },
  under_offer: { label: "Under Offer", tone: "warning", kind: "both" },
  sold_stc: { label: "Sold STC", tone: "orange", kind: "sale" },
  let_stc: { label: "Let STC", tone: "orange", kind: "letting" },
  sold: { label: "Sold", tone: "teal", kind: "sale" },
  let: { label: "Let", tone: "teal", kind: "letting" },
  withdrawn: { label: "Withdrawn", tone: "neutral", kind: "both" },
}

export const BOARD_STATUS_META: Record<BoardStatus, { label: string; tone: StatusTone }> = {
  not_set: { label: "Not set", tone: "neutral" },
  not_required: { label: "Not required", tone: "neutral" },
  required: { label: "Required", tone: "warning" },
  installed: { label: "Installed", tone: "success" },
  under_offer: { label: "Under Offer", tone: "info" },
  sold_let: { label: "Sold / Let", tone: "violet" },
  removed: { label: "Removed", tone: "neutral" },
}

export const EPC_BAND_TONE: Record<EpcBand, StatusTone> = {
  A: "success",
  B: "success",
  C: "teal",
  D: "warning",
  E: "orange",
  F: "destructive",
  G: "destructive",
}

export const PRICE_QUALIFIER_LABELS: Record<PriceQualifier, string> = {
  none: "",
  guide_price: "Guide price",
  offers_over: "Offers over",
  fixed_price: "Fixed price",
  poa: "POA",
}

const PENCE_PER_POUND = 100
const gbpFormatter = new Intl.NumberFormat("en-GB", {
  style: "currency",
  currency: "GBP",
  maximumFractionDigits: 0,
})

export function formatPence(pence: number): string {
  return gbpFormatter.format(Math.round(pence / PENCE_PER_POUND))
}

export function formatPropertyPrice(property: PropertyRecord): string {
  if (property.priceQualifier === "poa") {
    return "POA"
  }
  const base = formatPence(property.pricePence)
  if (property.kind === "letting") {
    return property.rentFrequency === "weekly" ? `${base} pw` : `${base} pcm`
  }
  return base
}

export function statusOptionsForKind(kind: ListingKind): PropertyStatus[] {
  if (kind === "sale") {
    return [
      "new_valuation",
      "valuation_completed",
      "available",
      "under_offer",
      "sold_stc",
      "sold",
      "withdrawn",
    ]
  }
  return [
    "new_valuation",
    "valuation_completed",
    "available",
    "under_offer",
    "let_stc",
    "let",
    "withdrawn",
  ]
}

export const INITIAL_PROPERTIES: PropertyRecord[] = [
  {
    id: "prop-01",
    reference: "PRP-1042",
    kind: "sale",
    displayAddress: "14 Mount Street, Mayfair",
    street: "Mount Street",
    town: "London",
    postcode: "W1K 2TH",
    propertyType: "Flat / Apartment",
    bedrooms: 3,
    bathrooms: 3,
    receptions: 2,
    floorAreaSqm: 168,
    tenure: "Leasehold",
    tenureUnexpiredYears: 118,
    pricePence: 285000000,
    priceQualifier: "guide_price",
    rentFrequency: null,
    status: "available",
    boardStatus: "installed",
    onMarket: true,
    marketFromDate: "12 Nov 2026",
    availableFromDate: null,
    branchId: "mayfair",
    branchName: "Head Office",
    assignedUser: { name: "Charlotte Davies", initials: "CD" },
    ownerName: "Alistair & Claire Pemberton",
    councilTaxBand: "H",
    epcCurrentRating: 82,
    epcPotentialRating: 88,
    epcCurrentBand: "B",
    annualGroundRentPence: 50000,
    annualServiceChargePence: 920000,
    depositPence: null,
    createdAt: "10 Nov 2026",
    archivedAt: null,
    accentTone: "teal",
    history: [
      {
        id: "h-101",
        field: "board_status",
        user: "Charlotte Davies",
        summary: "Board status updated to Installed",
        detail: "Required → Installed",
        when: "2d ago",
      },
      {
        id: "h-102",
        field: "market_state",
        user: "Charlotte Davies",
        summary: "Put on market",
        detail: "Rightmove, Zoopla & Website feeds enabled",
        when: "12 Nov",
      },
      {
        id: "h-103",
        field: "price",
        user: "Oliver Grant",
        summary: "Asking price set to £2,850,000",
        detail: "Guide price · Valuation approved",
        when: "10 Nov",
      },
    ],
  },
  {
    id: "prop-02",
    reference: "PRP-1048",
    kind: "sale",
    displayAddress: "28 Kensington Park Road",
    street: "Kensington Park Road",
    town: "London",
    postcode: "W11 3BU",
    propertyType: "Terraced",
    bedrooms: 5,
    bathrooms: 4,
    receptions: 3,
    floorAreaSqm: 284,
    tenure: "Freehold",
    tenureUnexpiredYears: null,
    pricePence: 425000000,
    priceQualifier: "offers_over",
    rentFrequency: null,
    status: "under_offer",
    boardStatus: "under_offer",
    onMarket: true,
    marketFromDate: "03 Oct 2026",
    availableFromDate: null,
    branchId: "kensington",
    branchName: "West End",
    assignedUser: { name: "Oliver Grant", initials: "OG" },
    ownerName: "Dr. Hannah Lindqvist",
    councilTaxBand: "H",
    epcCurrentRating: 74,
    epcPotentialRating: 84,
    epcCurrentBand: "C",
    annualGroundRentPence: null,
    annualServiceChargePence: null,
    depositPence: null,
    createdAt: "01 Oct 2026",
    archivedAt: null,
    accentTone: "orange",
    history: [
      {
        id: "h-201",
        field: "status",
        user: "Oliver Grant",
        summary: "Status changed to Under Offer",
        detail: "Available → Under Offer (£4,200,000)",
        when: "Yesterday",
      },
      {
        id: "h-202",
        field: "board_status",
        user: "Oliver Grant",
        summary: "Board slip requested: Under Offer",
        detail: "Installed → Under Offer",
        when: "Yesterday",
      },
    ],
  },
  {
    id: "prop-03",
    reference: "PRP-1051",
    kind: "sale",
    displayAddress: "Apt 412, Wardian East Tower",
    street: "Marsh Wall",
    town: "London",
    postcode: "E14 9TP",
    propertyType: "Flat / Apartment",
    bedrooms: 2,
    bathrooms: 2,
    receptions: 1,
    floorAreaSqm: 91,
    tenure: "Leasehold",
    tenureUnexpiredYears: 992,
    pricePence: 89500000,
    priceQualifier: "fixed_price",
    rentFrequency: null,
    status: "available",
    boardStatus: "not_required",
    onMarket: true,
    marketFromDate: "28 Nov 2026",
    availableFromDate: null,
    branchId: "canary-wharf",
    branchName: "City Centre",
    assignedUser: { name: "Priya Shah", initials: "PS" },
    ownerName: "Kenji Takahashi",
    councilTaxBand: "F",
    epcCurrentRating: 86,
    epcPotentialRating: 86,
    epcCurrentBand: "B",
    annualGroundRentPence: 0,
    annualServiceChargePence: 640000,
    depositPence: null,
    createdAt: "25 Nov 2026",
    archivedAt: null,
    accentTone: "violet",
    history: [
      {
        id: "h-301",
        field: "market_state",
        user: "Priya Shah",
        summary: "Put on market",
        detail: "Concierge building — board not required",
        when: "28 Nov",
      },
    ],
  },
  {
    id: "prop-04",
    reference: "PRP-1055",
    kind: "sale",
    displayAddress: "7B Holland Park Mews",
    street: "Holland Park Mews",
    town: "London",
    postcode: "W11 3SU",
    propertyType: "Terraced",
    bedrooms: 3,
    bathrooms: 2,
    receptions: 1,
    floorAreaSqm: 142,
    tenure: "Freehold",
    tenureUnexpiredYears: null,
    pricePence: 235000000,
    priceQualifier: "guide_price",
    rentFrequency: null,
    status: "sold_stc",
    boardStatus: "sold_let",
    onMarket: false,
    marketFromDate: "14 Sep 2026",
    availableFromDate: null,
    branchId: "kensington",
    branchName: "West End",
    assignedUser: { name: "Oliver Grant", initials: "OG" },
    ownerName: "Marcus & Elena Rossi",
    councilTaxBand: "G",
    epcCurrentRating: 71,
    epcPotentialRating: 82,
    epcCurrentBand: "C",
    annualGroundRentPence: null,
    annualServiceChargePence: null,
    depositPence: null,
    createdAt: "11 Sep 2026",
    archivedAt: null,
    accentTone: "info",
    history: [
      {
        id: "h-401",
        field: "status",
        user: "Oliver Grant",
        summary: "Memorandum of Sale issued — Sold STC",
        detail: "Under Offer → Sold STC",
        when: "4d ago",
      },
    ],
  },
  {
    id: "prop-05",
    reference: "PRP-1060",
    kind: "sale",
    displayAddress: "92 Chiswick Mall",
    street: "Chiswick Mall",
    town: "London",
    postcode: "W4 2PR",
    propertyType: "Detached",
    bedrooms: 6,
    bathrooms: 5,
    receptions: 3,
    floorAreaSqm: 392,
    tenure: "Freehold",
    tenureUnexpiredYears: null,
    pricePence: 575000000,
    priceQualifier: "poa",
    rentFrequency: null,
    status: "new_valuation",
    boardStatus: "required",
    onMarket: false,
    marketFromDate: null,
    availableFromDate: null,
    branchId: "kensington",
    branchName: "West End",
    assignedUser: { name: "Charlotte Davies", initials: "CD" },
    ownerName: "Edward Whitmore",
    councilTaxBand: "H",
    epcCurrentRating: 66,
    epcPotentialRating: 79,
    epcCurrentBand: "D",
    annualGroundRentPence: null,
    annualServiceChargePence: null,
    depositPence: null,
    createdAt: "07 Dec 2026",
    archivedAt: null,
    accentTone: "warning",
    history: [
      {
        id: "h-501",
        field: "status",
        user: "Charlotte Davies",
        summary: "Market appraisal booked",
        detail: "Awaiting photography and EPC certificate",
        when: "2d ago",
      },
    ],
  },
  {
    id: "prop-06",
    reference: "PRP-1063",
    kind: "sale",
    displayAddress: "35 Narrow Street, Limehouse",
    street: "Narrow Street",
    town: "London",
    postcode: "E14 8DP",
    propertyType: "Semi-Detached",
    bedrooms: 4,
    bathrooms: 3,
    receptions: 2,
    floorAreaSqm: 196,
    tenure: "Share of Freehold",
    tenureUnexpiredYears: 985,
    pricePence: 147500000,
    priceQualifier: "guide_price",
    rentFrequency: null,
    status: "available",
    boardStatus: "required",
    onMarket: true,
    marketFromDate: "01 Dec 2026",
    availableFromDate: null,
    branchId: "canary-wharf",
    branchName: "City Centre",
    assignedUser: { name: "Priya Shah", initials: "PS" },
    ownerName: "Sonia Patel",
    councilTaxBand: "G",
    epcCurrentRating: 78,
    epcPotentialRating: 85,
    epcCurrentBand: "C",
    annualGroundRentPence: 0,
    annualServiceChargePence: 280000,
    depositPence: null,
    createdAt: "29 Nov 2026",
    archivedAt: null,
    accentTone: "success",
    history: [
      {
        id: "h-601",
        field: "price",
        user: "Priya Shah",
        summary: "Price reduced from £1,550,000 to £1,475,000",
        detail: "Vendor agreed pre-Christmas reduction",
        when: "3d ago",
      },
    ],
  },
  {
    id: "prop-07",
    reference: "PRP-1068",
    kind: "sale",
    displayAddress: "19 Connaught Square",
    street: "Connaught Square",
    town: "London",
    postcode: "W2 2HG",
    propertyType: "Terraced",
    bedrooms: 4,
    bathrooms: 4,
    receptions: 2,
    floorAreaSqm: 238,
    tenure: "Freehold",
    tenureUnexpiredYears: null,
    pricePence: 345000000,
    priceQualifier: "none",
    rentFrequency: null,
    status: "valuation_completed",
    boardStatus: "not_set",
    onMarket: false,
    marketFromDate: null,
    availableFromDate: null,
    branchId: "mayfair",
    branchName: "Head Office",
    assignedUser: { name: "Charlotte Davies", initials: "CD" },
    ownerName: "Giles & Philippa Turner",
    councilTaxBand: "H",
    epcCurrentRating: 69,
    epcPotentialRating: 81,
    epcCurrentBand: "C",
    annualGroundRentPence: null,
    annualServiceChargePence: null,
    depositPence: null,
    createdAt: "04 Dec 2026",
    archivedAt: null,
    accentTone: "info",
    history: [
      {
        id: "h-701",
        field: "status",
        user: "Charlotte Davies",
        summary: "Valuation report sent to vendor",
        detail: "New Valuation → Valuation Done",
        when: "5d ago",
      },
    ],
  },
  {
    id: "prop-08",
    reference: "PRP-1071",
    kind: "sale",
    displayAddress: "4B Curzon Place",
    street: "Curzon Place",
    town: "London",
    postcode: "W1J 5NE",
    propertyType: "Flat / Apartment",
    bedrooms: 1,
    bathrooms: 1,
    receptions: 1,
    floorAreaSqm: 58,
    tenure: "Leasehold",
    tenureUnexpiredYears: 94,
    pricePence: 74000000,
    priceQualifier: "none",
    rentFrequency: null,
    status: "withdrawn",
    boardStatus: "removed",
    onMarket: false,
    marketFromDate: "08 Aug 2026",
    availableFromDate: null,
    branchId: "mayfair",
    branchName: "Head Office",
    assignedUser: { name: "Liam O'Connor", initials: "LO" },
    ownerName: "Beatrice Vance",
    councilTaxBand: "E",
    epcCurrentRating: 75,
    epcPotentialRating: 80,
    epcCurrentBand: "C",
    annualGroundRentPence: 35000,
    annualServiceChargePence: 410000,
    depositPence: null,
    createdAt: "05 Aug 2026",
    archivedAt: null,
    accentTone: "neutral",
    history: [
      {
        id: "h-801",
        field: "status",
        user: "Liam O'Connor",
        summary: "Withdrawn by vendor until spring",
        detail: "Available → Withdrawn",
        when: "19 Nov",
      },
    ],
  },
  {
    id: "prop-09",
    reference: "LET-2014",
    kind: "letting",
    displayAddress: "Flat 9, 44 Grosvenor Hill",
    street: "Grosvenor Hill",
    town: "London",
    postcode: "W1K 3QQ",
    propertyType: "Flat / Apartment",
    bedrooms: 2,
    bathrooms: 2,
    receptions: 1,
    floorAreaSqm: 104,
    tenure: "AST",
    tenureUnexpiredYears: null,
    pricePence: 465000,
    priceQualifier: "none",
    rentFrequency: "monthly",
    status: "available",
    boardStatus: "installed",
    onMarket: true,
    marketFromDate: "24 Nov 2026",
    availableFromDate: "15 Dec 2026",
    branchId: "mayfair",
    branchName: "Head Office",
    assignedUser: { name: "Liam O'Connor", initials: "LO" },
    ownerName: "Grosvenor Estates Ltd",
    councilTaxBand: "G",
    epcCurrentRating: 83,
    epcPotentialRating: 87,
    epcCurrentBand: "B",
    annualGroundRentPence: null,
    annualServiceChargePence: null,
    depositPence: 536500,
    createdAt: "21 Nov 2026",
    archivedAt: null,
    accentTone: "teal",
    history: [
      {
        id: "h-901",
        field: "market_state",
        user: "Liam O'Connor",
        summary: "Listed for letting at £4,650 pcm",
        detail: "Available from 15 Dec 2026 · 5 weeks deposit",
        when: "24 Nov",
      },
    ],
  },
  {
    id: "prop-10",
    reference: "LET-2019",
    kind: "letting",
    displayAddress: "18B Pan Peninsula Square",
    street: "Pan Peninsula Square",
    town: "London",
    postcode: "E14 9HN",
    propertyType: "Studio",
    bedrooms: 0,
    bathrooms: 1,
    receptions: 1,
    floorAreaSqm: 44,
    tenure: "AST",
    tenureUnexpiredYears: null,
    pricePence: 215000,
    priceQualifier: "none",
    rentFrequency: "monthly",
    status: "available",
    boardStatus: "not_required",
    onMarket: true,
    marketFromDate: "02 Dec 2026",
    availableFromDate: "Immediate",
    branchId: "canary-wharf",
    branchName: "City Centre",
    assignedUser: { name: "Priya Shah", initials: "PS" },
    ownerName: "Daniel & Mei Chen",
    councilTaxBand: "D",
    epcCurrentRating: 85,
    epcPotentialRating: 85,
    epcCurrentBand: "B",
    annualGroundRentPence: null,
    annualServiceChargePence: null,
    depositPence: 248000,
    createdAt: "01 Dec 2026",
    archivedAt: null,
    accentTone: "violet",
    history: [
      {
        id: "h-1001",
        field: "market_state",
        user: "Priya Shah",
        summary: "Relisted immediately after check-out",
        detail: "Inventory & EICR valid until 2029",
        when: "02 Dec",
      },
    ],
  },
  {
    id: "prop-11",
    reference: "LET-2023",
    kind: "letting",
    displayAddress: "62 Abingdon Road",
    street: "Abingdon Road",
    town: "London",
    postcode: "W8 6AP",
    propertyType: "Terraced",
    bedrooms: 3,
    bathrooms: 2,
    receptions: 2,
    floorAreaSqm: 155,
    tenure: "AST",
    tenureUnexpiredYears: null,
    pricePence: 580000,
    priceQualifier: "none",
    rentFrequency: "monthly",
    status: "let_stc",
    boardStatus: "sold_let",
    onMarket: false,
    marketFromDate: "10 Nov 2026",
    availableFromDate: "01 Jan 2027",
    branchId: "kensington",
    branchName: "West End",
    assignedUser: { name: "Oliver Grant", initials: "OG" },
    ownerName: "Fiona McAllister",
    councilTaxBand: "G",
    epcCurrentRating: 73,
    epcPotentialRating: 83,
    epcCurrentBand: "C",
    annualGroundRentPence: null,
    annualServiceChargePence: null,
    depositPence: 669200,
    createdAt: "08 Nov 2026",
    archivedAt: null,
    accentTone: "orange",
    history: [
      {
        id: "h-1101",
        field: "status",
        user: "Oliver Grant",
        summary: "Holding deposit received — Let STC",
        detail: "Referencing in progress",
        when: "Yesterday",
      },
    ],
  },
  {
    id: "prop-12",
    reference: "LET-2027",
    kind: "letting",
    displayAddress: "104 Westferry Road",
    street: "Westferry Road",
    town: "London",
    postcode: "E14 8QB",
    propertyType: "HMO",
    bedrooms: 5,
    bathrooms: 3,
    receptions: 1,
    floorAreaSqm: 162,
    tenure: "AST",
    tenureUnexpiredYears: null,
    pricePence: 440000,
    priceQualifier: "none",
    rentFrequency: "monthly",
    status: "available",
    boardStatus: "required",
    onMarket: true,
    marketFromDate: "05 Dec 2026",
    availableFromDate: "20 Dec 2026",
    branchId: "canary-wharf",
    branchName: "City Centre",
    assignedUser: { name: "Liam O'Connor", initials: "LO" },
    ownerName: "Thames Residential Holdings",
    councilTaxBand: "E",
    epcCurrentRating: 77,
    epcPotentialRating: 82,
    epcCurrentBand: "C",
    annualGroundRentPence: null,
    annualServiceChargePence: null,
    depositPence: 507600,
    createdAt: "04 Dec 2026",
    archivedAt: null,
    accentTone: "success",
    history: [
      {
        id: "h-1201",
        field: "board_status",
        user: "Liam O'Connor",
        summary: "To Let board requested",
        detail: "Not set → Required",
        when: "4d ago",
      },
    ],
  },
  {
    id: "prop-13",
    reference: "PRP-0988",
    kind: "sale",
    displayAddress: "12 St James's Place",
    street: "St James's Place",
    town: "London",
    postcode: "SW1A 1NP",
    propertyType: "Flat / Apartment",
    bedrooms: 2,
    bathrooms: 2,
    receptions: 1,
    floorAreaSqm: 112,
    tenure: "Leasehold",
    tenureUnexpiredYears: 142,
    pricePence: 195000000,
    priceQualifier: "none",
    rentFrequency: null,
    status: "sold",
    boardStatus: "removed",
    onMarket: false,
    marketFromDate: "12 Apr 2026",
    availableFromDate: null,
    branchId: "mayfair",
    branchName: "Head Office",
    assignedUser: { name: "Charlotte Davies", initials: "CD" },
    ownerName: "Sir Nigel Brooks",
    councilTaxBand: "H",
    epcCurrentRating: 80,
    epcPotentialRating: 84,
    epcCurrentBand: "C",
    annualGroundRentPence: 25000,
    annualServiceChargePence: 720000,
    depositPence: null,
    createdAt: "10 Apr 2026",
    archivedAt: "15 Oct 2026",
    accentTone: "neutral",
    history: [
      {
        id: "h-1301",
        field: "archive",
        user: "Charlotte Davies",
        summary: "Archived after completion",
        detail: "Sale completed at £1,925,000",
        when: "15 Oct",
      },
    ],
  },
]
