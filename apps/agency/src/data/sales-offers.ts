import type { StatusTone } from "@proply/ui/components/status-dot"
import type { BranchId, BuyingPosition, StaffMember } from "./sales-applicants"

export type OfferStatus = "pending" | "accepted" | "declined" | "withdrawn" | "contracts_exchanged"

export type ProgressionStatus = "in_progress" | "completed" | "fallen_through"

export type MilestoneKey =
  | "draft_contract"
  | "survey"
  | "mortgage_offer"
  | "local_searches"
  | "exchange"
  | "completion"

export interface ProgressionMilestone {
  key: MilestoneKey
  label: string
  completedDate: string | null
}

export interface SolicitorFirm {
  firmName: string
  contactName: string
  email: string
  phone: string
}

export type ChainPosition = "upper" | "subject" | "lower"

export interface SalesChainLink {
  id: string
  position: ChainPosition
  address: string
  pricePence: number
  agencyName: string
  completedMilestones: number
  totalMilestones: number
  statusLabel: string
}

export type FeeStructure =
  | { kind: "percentage"; ratePercent: number }
  | { kind: "fixed"; fixedPence: number }

export interface SalesProgression {
  status: ProgressionStatus
  fee: FeeStructure
  projectedFeePence: number
  memorandumIssued: boolean
  memorandumIssuedDate: string | null
  milestones: ProgressionMilestone[]
  chain: SalesChainLink[]
  fallenThroughReason: string | null
}

export interface OfferActivityEntry {
  id: string
  summary: string
  detail: string
  user: string
  when: string
}

export interface SalesOfferRecord {
  id: string
  reference: string
  propertyId: string
  propertyRef: string
  propertyAddress: string
  postcode: string
  branchId: BranchId
  branchName: string
  status: OfferStatus
  offerAmountPence: number
  askingPricePence: number
  purchaserName: string
  purchaserEmail: string
  buyingPosition: BuyingPosition
  financingProof: string
  submittedAt: string
  targetCompletionDate: string
  vendorSolicitor: SolicitorFirm
  purchaserSolicitor: SolicitorFirm
  specialConditions: string
  notes: string
  assignedUser: StaffMember
  progression: SalesProgression | null
  timeline: OfferActivityEntry[]
}

export const PROGRESSION_CONFIG = {
  percentBase: 100,
  defaultFeePercent: 1.5,
  milestoneCount: 6,
} as const

export const OFFER_STATUS_META: Record<OfferStatus, { label: string; tone: StatusTone }> = {
  pending: { label: "Pending", tone: "warning" },
  accepted: { label: "Accepted", tone: "info" },
  contracts_exchanged: { label: "Contracts Exchanged", tone: "success" },
  declined: { label: "Declined", tone: "destructive" },
  withdrawn: { label: "Withdrawn", tone: "neutral" },
}

export const PROGRESSION_STATUS_META: Record<
  ProgressionStatus,
  { label: string; tone: StatusTone }
> = {
  in_progress: { label: "In Progression", tone: "orange" },
  completed: { label: "Completed", tone: "teal" },
  fallen_through: { label: "Fallen Through", tone: "destructive" },
}

export const CHAIN_POSITION_LABELS: Record<ChainPosition, { label: string; tone: StatusTone }> = {
  upper: { label: "Upper chain", tone: "violet" },
  subject: { label: "Subject sale", tone: "teal" },
  lower: { label: "Lower chain", tone: "info" },
}

export const MILESTONE_TEMPLATES: readonly { key: MilestoneKey; label: string }[] = [
  { key: "draft_contract", label: "Draft contract issued" },
  { key: "survey", label: "Survey completed" },
  { key: "mortgage_offer", label: "Mortgage offer received" },
  { key: "local_searches", label: "Local searches returned" },
  { key: "exchange", label: "Contracts exchanged" },
  { key: "completion", label: "Completion" },
] as const

export function computeAskingPercent(offerPence: number, askingPence: number): number {
  if (askingPence <= 0) return PROGRESSION_CONFIG.percentBase
  return Math.round((offerPence / askingPence) * PROGRESSION_CONFIG.percentBase * 10) / 10
}

export function computeMilestoneProgress(milestones: ProgressionMilestone[]): {
  completed: number
  total: number
  percent: number
} {
  const total = milestones.length
  if (total === 0) {
    return { completed: 0, total: 0, percent: 0 }
  }
  const completed = milestones.filter((milestone) => milestone.completedDate !== null).length
  const percent = Math.round((completed / total) * PROGRESSION_CONFIG.percentBase)
  return { completed, total, percent }
}

export function formatFeeStructure(fee: FeeStructure): string {
  if (fee.kind === "percentage") {
    return `${fee.ratePercent}% + VAT`
  }
  return "Fixed fee"
}

export function createInitialProgression(
  offerAmountPence: number,
  propertyAddress: string,
  ratePercent: number = PROGRESSION_CONFIG.defaultFeePercent,
): SalesProgression {
  const projectedFeePence = Math.round(
    (offerAmountPence * ratePercent) / PROGRESSION_CONFIG.percentBase,
  )
  return {
    status: "in_progress",
    fee: { kind: "percentage", ratePercent },
    projectedFeePence,
    memorandumIssued: false,
    memorandumIssuedDate: null,
    milestones: MILESTONE_TEMPLATES.map((template) => ({
      key: template.key,
      label: template.label,
      completedDate: null,
    })),
    chain: [
      {
        id: `chain-subject-${Date.now()}`,
        position: "subject",
        address: propertyAddress,
        pricePence: offerAmountPence,
        agencyName: "Our instruction",
        completedMilestones: 0,
        totalMilestones: PROGRESSION_CONFIG.milestoneCount,
        statusLabel: "Offer accepted",
      },
    ],
    fallenThroughReason: null,
  }
}

export const INITIAL_SALES_OFFERS: SalesOfferRecord[] = [
  {
    id: "ofr-01",
    reference: "OFR-4012",
    propertyId: "prop-01",
    propertyRef: "PRP-1042",
    propertyAddress: "14 Mount Street, Mayfair",
    postcode: "W1K 2TH",
    branchId: "mayfair",
    branchName: "Head Office",
    status: "pending",
    offerAmountPence: 277500000,
    askingPricePence: 285000000,
    purchaserName: "Jonathan Hargreaves",
    purchaserEmail: "j.hargreaves@hargreavescapital.co.uk",
    buyingPosition: "cash_buyer",
    financingProof: "Coutts liquidity letter verified (£3.2m available)",
    submittedAt: "09 Dec 2026",
    targetCompletionDate: "12 Feb 2027",
    vendorSolicitor: {
      firmName: "Farrer & Co LLP",
      contactName: "Eleanor Finch",
      email: "efinch@farrer.co.uk",
      phone: "020 3375 7000",
    },
    purchaserSolicitor: {
      firmName: "Forsters LLP",
      contactName: "Simon Cartwright",
      email: "scartwright@forsters.co.uk",
      phone: "020 7863 8333",
    },
    specialConditions: "Subject to management pack review and 14-day exclusivity upon acceptance.",
    notes: "Cash buyer ready for rapid exchange; vendor reviewing against competing offer.",
    assignedUser: { name: "Charlotte Davies", initials: "CD" },
    progression: null,
    timeline: [
      {
        id: "ot-01-1",
        summary: "Offer received at £2,775,000 (97.4% of asking)",
        detail: "Proof of funds verified; presented to Alistair & Claire Pemberton",
        user: "Charlotte Davies",
        when: "Today",
      },
    ],
  },
  {
    id: "ofr-02",
    reference: "OFR-4015",
    propertyId: "prop-01",
    propertyRef: "PRP-1042",
    propertyAddress: "14 Mount Street, Mayfair",
    postcode: "W1K 2TH",
    branchId: "mayfair",
    branchName: "Head Office",
    status: "pending",
    offerAmountPence: 281000000,
    askingPricePence: 285000000,
    purchaserName: "Claire Whittaker",
    purchaserEmail: "claire.whittaker@med-partners.co.uk",
    buyingPosition: "relocation",
    financingProof: "Investec relocation mortgage AIP confirmed (£3.6m limit)",
    submittedAt: "09 Dec 2026",
    targetCompletionDate: "05 Mar 2027",
    vendorSolicitor: {
      firmName: "Farrer & Co LLP",
      contactName: "Eleanor Finch",
      email: "efinch@farrer.co.uk",
      phone: "020 3375 7000",
    },
    purchaserSolicitor: {
      firmName: "Boodle Hatfield LLP",
      contactName: "Victoria Hale",
      email: "vhale@boodlehatfield.co.uk",
      phone: "020 7629 7411",
    },
    specialConditions: "Includes bespoke dining room light fittings and fitted wardrobes.",
    notes:
      "Higher headline price than OFR-4012 but requires mortgage valuation and longer completion.",
    assignedUser: { name: "Tom Harrison", initials: "TH" },
    progression: null,
    timeline: [
      {
        id: "ot-02-1",
        summary: "Competing offer logged at £2,810,000",
        detail: "Relocation buyer with AIP; awaiting vendor decision by Friday",
        user: "Tom Harrison",
        when: "Today",
      },
    ],
  },
  {
    id: "ofr-03",
    reference: "OFR-4008",
    propertyId: "prop-02",
    propertyRef: "PRP-1048",
    propertyAddress: "28 Kensington Park Road",
    postcode: "W11 3BU",
    branchId: "kensington",
    branchName: "West End",
    status: "accepted",
    offerAmountPence: 420000000,
    askingPricePence: 425000000,
    purchaserName: "Amelia Kensington",
    purchaserEmail: "amelia@kensingtonstudio.co.uk",
    buyingPosition: "property_sold_stc",
    financingProof: "Barclays Premier AIP £2.6m + equity from Chelsea sale",
    submittedAt: "05 Dec 2026",
    targetCompletionDate: "19 Mar 2027",
    vendorSolicitor: {
      firmName: "Charles Russell Speechlys",
      contactName: "David Whitaker",
      email: "d.whitaker@crsblaw.com",
      phone: "020 7203 5000",
    },
    purchaserSolicitor: {
      firmName: "Mishcon de Reya LLP",
      contactName: "Harriet Lawson",
      email: "harriet.lawson@mishcon.com",
      phone: "020 3321 7000",
    },
    specialConditions: "Vendor to provide boiler service history and garden wall party wall award.",
    notes:
      "Offer accepted subject to contract; awaiting Memorandum of Sale sign-off from solicitors.",
    assignedUser: { name: "Oliver Bennett", initials: "OB" },
    progression: {
      status: "in_progress",
      fee: { kind: "percentage", ratePercent: 1.5 },
      projectedFeePence: 6300000,
      memorandumIssued: false,
      memorandumIssuedDate: null,
      milestones: [
        { key: "draft_contract", label: "Draft contract issued", completedDate: "07 Dec 2026" },
        { key: "survey", label: "Survey completed", completedDate: "09 Dec 2026" },
        { key: "mortgage_offer", label: "Mortgage offer received", completedDate: null },
        { key: "local_searches", label: "Local searches returned", completedDate: null },
        { key: "exchange", label: "Contracts exchanged", completedDate: null },
        { key: "completion", label: "Completion", completedDate: null },
      ],
      chain: [
        {
          id: "ch-03-1",
          position: "upper",
          address: "The Old Rectory, Henley-on-Thames",
          pricePence: 310000000,
          agencyName: "Thames Valley Country Homes",
          completedMilestones: 2,
          totalMilestones: 6,
          statusLabel: "Draft contract issued",
        },
        {
          id: "ch-03-2",
          position: "subject",
          address: "28 Kensington Park Road, W11",
          pricePence: 420000000,
          agencyName: "Our instruction",
          completedMilestones: 2,
          totalMilestones: 6,
          statusLabel: "Survey completed",
        },
        {
          id: "ch-03-3",
          position: "lower",
          address: "Flat 3, 19 Cadogan Gardens, SW3",
          pricePence: 195000000,
          agencyName: "Sloane Residential",
          completedMilestones: 3,
          totalMilestones: 6,
          statusLabel: "Searches in progress",
        },
      ],
      fallenThroughReason: null,
    },
    timeline: [
      {
        id: "ot-03-1",
        summary: "RICS Level 3 building survey completed",
        detail: "No structural defects flagged; minor roof flashing note",
        user: "Oliver Bennett",
        when: "Today",
      },
      {
        id: "ot-03-2",
        summary: "Draft contract pack issued by vendor solicitor",
        detail: "TA6, TA10 and title plan sent to Mishcon de Reya",
        user: "Oliver Bennett",
        when: "07 Dec",
      },
      {
        id: "ot-03-3",
        summary: "Offer accepted at £4,200,000",
        detail: "Sale progression opened (1.5% sole agency fee)",
        user: "Oliver Bennett",
        when: "06 Dec",
      },
    ],
  },
  {
    id: "ofr-04",
    reference: "OFR-3991",
    propertyId: "prop-04",
    propertyRef: "PRP-1055",
    propertyAddress: "7B Holland Park Mews",
    postcode: "W11 3SU",
    branchId: "kensington",
    branchName: "West End",
    status: "accepted",
    offerAmountPence: 232500000,
    askingPricePence: 235000000,
    purchaserName: "Sophie Beaumont",
    purchaserEmail: "sophie.beaumont@chambers-london.co.uk",
    buyingPosition: "nothing_to_sell",
    financingProof: "Handelsbanken formal mortgage offer £1.4m received",
    submittedAt: "18 Nov 2026",
    targetCompletionDate: "29 Jan 2027",
    vendorSolicitor: {
      firmName: "Payne Hicks Beach LLP",
      contactName: "Martin Alderton",
      email: "malderton@phb.co.uk",
      phone: "020 7465 4300",
    },
    purchaserSolicitor: {
      firmName: "Bishop & Sewell LLP",
      contactName: "Claire Greenwood",
      email: "cgreenwood@bishopandsewell.co.uk",
      phone: "020 7631 4141",
    },
    specialConditions: "Vacant possession on completion; mews parking permit transfer.",
    notes: "Four of six milestones complete. Only final enquiries before exchange next week.",
    assignedUser: { name: "Oliver Bennett", initials: "OB" },
    progression: {
      status: "in_progress",
      fee: { kind: "percentage", ratePercent: 1.75 },
      projectedFeePence: 4068750,
      memorandumIssued: true,
      memorandumIssuedDate: "22 Nov 2026",
      milestones: [
        { key: "draft_contract", label: "Draft contract issued", completedDate: "24 Nov 2026" },
        { key: "survey", label: "Survey completed", completedDate: "29 Nov 2026" },
        { key: "mortgage_offer", label: "Mortgage offer received", completedDate: "03 Dec 2026" },
        { key: "local_searches", label: "Local searches returned", completedDate: "06 Dec 2026" },
        { key: "exchange", label: "Contracts exchanged", completedDate: null },
        { key: "completion", label: "Completion", completedDate: null },
      ],
      chain: [
        {
          id: "ch-04-1",
          position: "upper",
          address: "No upper chain (vendor relocating abroad)",
          pricePence: 0,
          agencyName: "Chain-free",
          completedMilestones: 6,
          totalMilestones: 6,
          statusLabel: "Chain-free",
        },
        {
          id: "ch-04-2",
          position: "subject",
          address: "7B Holland Park Mews, W11",
          pricePence: 232500000,
          agencyName: "Our instruction",
          completedMilestones: 4,
          totalMilestones: 6,
          statusLabel: "Ready for exchange",
        },
      ],
      fallenThroughReason: null,
    },
    timeline: [
      {
        id: "ot-04-1",
        summary: "RBKC local searches returned clear",
        detail: "Enquiries reduced to 2 final points on drainage indemnity",
        user: "Oliver Bennett",
        when: "06 Dec",
      },
      {
        id: "ot-04-2",
        summary: "Formal mortgage offer issued",
        detail: "Handelsbanken offer received by Bishop & Sewell",
        user: "Oliver Bennett",
        when: "03 Dec",
      },
      {
        id: "ot-04-3",
        summary: "Memorandum of Sale issued",
        detail: "Distributed to both parties and solicitors",
        user: "Hannah Brooks",
        when: "22 Nov",
      },
    ],
  },
  {
    id: "ofr-05",
    reference: "OFR-4014",
    propertyId: "prop-03",
    propertyRef: "PRP-1051",
    propertyAddress: "Apt 412, Wardian East Tower",
    postcode: "E14 9TP",
    branchId: "canary-wharf",
    branchName: "City Centre",
    status: "pending",
    offerAmountPence: 87500000,
    askingPricePence: 89500000,
    purchaserName: "Dev Malhotra",
    purchaserEmail: "dev.malhotra@canaryfin.co.uk",
    buyingPosition: "first_time_buyer",
    financingProof: "HSBC Premier AIP £925k + 25% deposit statement",
    submittedAt: "08 Dec 2026",
    targetCompletionDate: "26 Feb 2027",
    vendorSolicitor: {
      firmName: "Taylor Rose MW",
      contactName: "Anil Sharma",
      email: "asharma@taylor-rose.co.uk",
      phone: "020 3540 4444",
    },
    purchaserSolicitor: {
      firmName: "Bolt Burdon LLP",
      contactName: "Rachel Simmons",
      email: "rsimmons@boltburdon.co.uk",
      phone: "020 7288 4700",
    },
    specialConditions: "Subject to EWS1 B1 certificate confirmation and gym membership transfer.",
    notes: "First-time buyer keen to complete before lease service charge quarter date.",
    assignedUser: { name: "Priya Patel", initials: "PP" },
    progression: null,
    timeline: [
      {
        id: "ot-05-1",
        summary: "Offer submitted at £875,000 (97.8% of asking)",
        detail: "Awaiting response from Kenji Takahashi in Tokyo",
        user: "Priya Patel",
        when: "Yesterday",
      },
    ],
  },
  {
    id: "ofr-06",
    reference: "OFR-4011",
    propertyId: "prop-06",
    propertyRef: "PRP-1063",
    propertyAddress: "35 Narrow Street, Limehouse",
    postcode: "E14 8DP",
    branchId: "canary-wharf",
    branchName: "City Centre",
    status: "pending",
    offerAmountPence: 145000000,
    askingPricePence: 147500000,
    purchaserName: "Richard Pemberton",
    purchaserEmail: "r.pemberton@thamesadvisory.co.uk",
    buyingPosition: "property_under_offer",
    financingProof: "Savills Private Finance broker confirmation, Greenwich sale under offer",
    submittedAt: "08 Dec 2026",
    targetCompletionDate: "26 Mar 2027",
    vendorSolicitor: {
      firmName: "Howard Kennedy LLP",
      contactName: "Lucy Prescott",
      email: "lucy.prescott@howardkennedy.com",
      phone: "020 3755 6000",
    },
    purchaserSolicitor: {
      firmName: "Womble Bond Dickinson",
      contactName: "Gavin Hughes",
      email: "gavin.hughes@wbd-uk.com",
      phone: "020 7788 2300",
    },
    specialConditions: "Subject to purchaser's Greenwich buyer completing memorandum of sale.",
    notes: "Strong offer within 1.7% of reduced guide price. Vendor asking for chain verification.",
    assignedUser: { name: "Priya Patel", initials: "PP" },
    progression: null,
    timeline: [
      {
        id: "ot-06-1",
        summary: "Offer received at £1,450,000",
        detail: "Following recent price reduction from £1,550,000 to £1,475,000",
        user: "Priya Patel",
        when: "Yesterday",
      },
    ],
  },
  {
    id: "ofr-07",
    reference: "OFR-3842",
    propertyId: "prop-13",
    propertyRef: "PRP-0988",
    propertyAddress: "12 St James's Place",
    postcode: "SW1A 1NP",
    branchId: "mayfair",
    branchName: "Head Office",
    status: "contracts_exchanged",
    offerAmountPence: 192500000,
    askingPricePence: 195000000,
    purchaserName: "Edward Sterling",
    purchaserEmail: "edward.sterling@sterlinglaw.co.uk",
    buyingPosition: "cash_buyer",
    financingProof: "Cash funds cleared via C. Hoare & Co",
    submittedAt: "14 Jul 2026",
    targetCompletionDate: "15 Oct 2026",
    vendorSolicitor: {
      firmName: "Macfarlanes LLP",
      contactName: "Philippa Grant",
      email: "philippa.grant@macfarlanes.com",
      phone: "020 7831 9222",
    },
    purchaserSolicitor: {
      firmName: "Wedlake Bell LLP",
      contactName: "Andrew Croft",
      email: "acroft@wedlakebell.com",
      phone: "020 7395 3000",
    },
    specialConditions: "10% deposit held as stakeholder; keys released at 13:00 on completion.",
    notes: "Completed cleanly on schedule. Agency invoice settled in full.",
    assignedUser: { name: "Charlotte Davies", initials: "CD" },
    progression: {
      status: "completed",
      fee: { kind: "fixed", fixedPence: 2850000 },
      projectedFeePence: 2850000,
      memorandumIssued: true,
      memorandumIssuedDate: "18 Jul 2026",
      milestones: [
        { key: "draft_contract", label: "Draft contract issued", completedDate: "22 Jul 2026" },
        { key: "survey", label: "Survey completed", completedDate: "04 Aug 2026" },
        { key: "mortgage_offer", label: "Mortgage offer received", completedDate: "05 Aug 2026" },
        { key: "local_searches", label: "Local searches returned", completedDate: "28 Aug 2026" },
        { key: "exchange", label: "Contracts exchanged", completedDate: "24 Sep 2026" },
        { key: "completion", label: "Completion", completedDate: "15 Oct 2026" },
      ],
      chain: [
        {
          id: "ch-07-1",
          position: "subject",
          address: "12 St James's Place, SW1A",
          pricePence: 192500000,
          agencyName: "Our instruction",
          completedMilestones: 6,
          totalMilestones: 6,
          statusLabel: "Completed",
        },
      ],
      fallenThroughReason: null,
    },
    timeline: [
      {
        id: "ot-07-1",
        summary: "Sale completed at £1,925,000",
        detail: "Keys released to Edward Sterling, fee £28,500 invoiced",
        user: "Charlotte Davies",
        when: "15 Oct",
      },
      {
        id: "ot-07-2",
        summary: "Contracts exchanged",
        detail: "Completion locked for 15 Oct 2026",
        user: "Charlotte Davies",
        when: "24 Sep",
      },
    ],
  },
  {
    id: "ofr-08",
    reference: "OFR-3988",
    propertyId: "prop-02",
    propertyRef: "PRP-1048",
    propertyAddress: "28 Kensington Park Road",
    postcode: "W11 3BU",
    branchId: "kensington",
    branchName: "West End",
    status: "declined",
    offerAmountPence: 392500000,
    askingPricePence: 425000000,
    purchaserName: "Nadia Al-Mansoor",
    purchaserEmail: "nadia.almansoor@gulf-office.co.uk",
    buyingPosition: "cash_buyer",
    financingProof: "UBS private banking cash confirmation",
    submittedAt: "24 Nov 2026",
    targetCompletionDate: "15 Jan 2027",
    vendorSolicitor: {
      firmName: "Charles Russell Speechlys",
      contactName: "David Whitaker",
      email: "d.whitaker@crsblaw.com",
      phone: "020 7203 5000",
    },
    purchaserSolicitor: {
      firmName: "Fladgate LLP",
      contactName: "Samira Khan",
      email: "skhan@fladgate.com",
      phone: "020 3036 7000",
    },
    specialConditions: "Required 14-day lock-out agreement.",
    notes: "Declined by Dr. Hannah Lindqvist as too far below offers-over level.",
    assignedUser: { name: "Oliver Bennett", initials: "OB" },
    progression: null,
    timeline: [
      {
        id: "ot-08-1",
        summary: "Offer declined by vendor",
        detail: "£3,925,000 rejected; vendor waited for stronger offer",
        user: "Oliver Bennett",
        when: "26 Nov",
      },
    ],
  },
  {
    id: "ofr-09",
    reference: "OFR-3940",
    propertyId: "prop-06",
    propertyRef: "PRP-1063",
    propertyAddress: "35 Narrow Street, Limehouse",
    postcode: "E14 8DP",
    branchId: "canary-wharf",
    branchName: "City Centre",
    status: "withdrawn",
    offerAmountPence: 151000000,
    askingPricePence: 155000000,
    purchaserName: "Daniel Mercer",
    purchaserEmail: "daniel.mercer@mercerpartners.co.uk",
    buyingPosition: "property_sold_stc",
    financingProof: "NatWest Premier AIP",
    submittedAt: "12 Oct 2026",
    targetCompletionDate: "18 Dec 2026",
    vendorSolicitor: {
      firmName: "Howard Kennedy LLP",
      contactName: "Lucy Prescott",
      email: "lucy.prescott@howardkennedy.com",
      phone: "020 3755 6000",
    },
    purchaserSolicitor: {
      firmName: "Irwin Mitchell LLP",
      contactName: "Pauline Grant",
      email: "pauline.grant@irwinmitchell.com",
      phone: "020 7400 8700",
    },
    specialConditions: "Subject to lower chain exchange.",
    notes:
      "Sale fell through after purchaser's lower chain buyer withdrew due to mortgage rate rise.",
    assignedUser: { name: "Priya Patel", initials: "PP" },
    progression: {
      status: "fallen_through",
      fee: { kind: "percentage", ratePercent: 1.5 },
      projectedFeePence: 2265000,
      memorandumIssued: true,
      memorandumIssuedDate: "15 Oct 2026",
      milestones: [
        { key: "draft_contract", label: "Draft contract issued", completedDate: "18 Oct 2026" },
        { key: "survey", label: "Survey completed", completedDate: "26 Oct 2026" },
        { key: "mortgage_offer", label: "Mortgage offer received", completedDate: null },
        { key: "local_searches", label: "Local searches returned", completedDate: null },
        { key: "exchange", label: "Contracts exchanged", completedDate: null },
        { key: "completion", label: "Completion", completedDate: null },
      ],
      chain: [
        {
          id: "ch-09-1",
          position: "subject",
          address: "35 Narrow Street, Limehouse",
          pricePence: 151000000,
          agencyName: "Our instruction",
          completedMilestones: 2,
          totalMilestones: 6,
          statusLabel: "Fallen through",
        },
        {
          id: "ch-09-2",
          position: "lower",
          address: "11 Rotherhithe Street, SE16",
          pricePence: 88000000,
          agencyName: "Docklands Property Co",
          completedMilestones: 1,
          totalMilestones: 6,
          statusLabel: "Buyer withdrew",
        },
      ],
      fallenThroughReason: "Lower chain collapsed prior to mortgage offer.",
    },
    timeline: [
      {
        id: "ot-09-1",
        summary: "Sale marked Fallen Through",
        detail: "Lower chain collapsed; property re-listed on 01 Dec",
        user: "Priya Patel",
        when: "28 Nov",
      },
    ],
  },
]
