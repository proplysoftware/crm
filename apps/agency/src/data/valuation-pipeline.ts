import type {
  Deal,
  DealOwner,
  FocusSignal,
  PipelineCopy,
  PipelineStage,
} from "@proply/ui/components/accounts-crm"

const PERCENT = 100

export const VALUATION_PIPELINE_SETTINGS = {
  locale: "en-GB",
  currency: "GBP",
  feeTarget: 250_000,
  forecastLabel: "Q4 weighted instruction fees",
  currentUserId: "charlotte",
} as const

export const VALUATION_PIPELINE_COPY: Partial<PipelineCopy> = {
  won: "Instructed",
  value: "Expected fee",
  closeDate: "Decision due",
  closedDate: "Instructed",
  markWon: "Mark as instructed",
  attentionOne: "valuation needs",
  attentionMany: "valuations need",
  unweighted: "Not yet valued",
}

export const VALUATION_STAGES: PipelineStage[] = [
  { id: "lead", label: "Valuation booked", probability: 0 },
  { id: "qualified", label: "Valued", probability: 0.35 },
  { id: "proposal", label: "Under consideration", probability: 0.55 },
  { id: "negotiation", label: "Terms agreed", probability: 0.85 },
  { id: "won", label: "Instructed", probability: 1 },
]

export const VALUERS: DealOwner[] = [
  { id: "charlotte", name: "Charlotte Davies", role: "Branch manager" },
  { id: "oliver", name: "Oliver Grant", role: "Senior valuer" },
  { id: "priya", name: "Priya Shah", role: "Valuer" },
  { id: "liam", name: "Liam O'Connor", role: "Listings negotiator" },
]

const gbp = new Intl.NumberFormat("en-GB", {
  style: "currency",
  currency: "GBP",
  maximumFractionDigits: 0,
})

function streetName(address: string): string {
  const firstLine =
    address.split(",").find((part) => /[A-Za-z]{3,}/.test(part.replace(/^\s*Flat\s+\w+/i, ""))) ??
    address
  return firstLine
    .replace(/^\s*Flat\s+\w+\s*/i, "")
    .replace(/^\s*[\dA-Z]+\b\s*/, "")
    .trim()
}

function booked(
  base: Omit<Deal, "domain" | "value" | "shortName" | "valueLabel">,
  postcode: string,
): Deal {
  return {
    ...base,
    shortName: streetName(base.company),
    domain: `${postcode} · not yet valued`,
    value: 0,
    valueLabel: "Not valued",
  }
}

function valuation(
  base: Omit<Deal, "domain" | "value" | "shortName">,
  postcode: string,
  suggestedPrice: number,
  feePercent: number,
): Deal {
  return {
    ...base,
    shortName: streetName(base.company),
    domain: `${postcode} · valued at ${gbp.format(suggestedPrice)} · ${feePercent.toFixed(2)}% fee`,
    value: Math.round((suggestedPrice * feePercent) / PERCENT),
  }
}

export const VALUATIONS: Deal[] = [
  booked(
    {
      id: "chiswick-mall",
      company: "92 Chiswick Mall, Chiswick",
      stage: "lead",
      ownerId: "liam",
      daysInStage: 1,
      engagement: "warm",
      lastTouch: "Yesterday",
      closeLabel: "Thu 10:00",
      nextStep: "Pull riverside comparables before Thursday's appointment",
      contacts: [
        {
          name: "Catherine Bell",
          role: "Vendor",
          tag: { label: "Moving abroad", tone: "good" },
        },
      ],
      activity: [{ label: "Valuation booked from portal enquiry", when: "Yesterday" }],
    },
    "W4 2PR",
  ),
  booked(
    {
      id: "st-johns-wood",
      company: "41 Acacia Road, St John's Wood",
      stage: "lead",
      ownerId: "oliver",
      daysInStage: 3,
      engagement: "hot",
      lastTouch: "3d ago",
      closeLabel: "Fri 14:30",
      nextStep: "Confirm both owners will be at the valuation",
      contacts: [{ name: "Daniel & Ruth Stein", role: "Vendors" }],
      activity: [{ label: "Valuation booked by phone", when: "Sat" }],
      note: "Probate sale. Ask about the executors' timetable.",
    },
    "NW8 6AB",
  ),
  booked(
    {
      id: "wapping-wall",
      company: "Flat 8, 72 Wapping Wall",
      stage: "lead",
      ownerId: "priya",
      daysInStage: 0,
      engagement: "warm",
      lastTouch: "Today",
      closeLabel: "Mon 09:30",
      nextStep: "Send the pre-valuation pack with recent sales in the building",
      contacts: [{ name: "Kieran Doyle", role: "Vendor" }],
      activity: [{ label: "Valuation booked online", when: "Today" }],
    },
    "E1W 3SS",
  ),
  valuation(
    {
      id: "connaught-square",
      company: "19 Connaught Square",
      stage: "qualified",
      ownerId: "charlotte",
      daysInStage: 2,
      engagement: "hot",
      lastTouch: "2d ago",
      closeLabel: "12 Dec",
      nextStep: "Call to walk through the valuation letter and fee",
      contacts: [
        { name: "Helena Ward", role: "Vendor" },
        {
          name: "Savills",
          role: "Competing agent",
          tag: { label: "Also valuing", tone: "bad" },
        },
      ],
      activity: [
        { label: "Valuation letter sent: £3,450,000", when: "Mon" },
        { label: "Valuation completed", when: "Mon" },
      ],
    },
    "W2 2HG",
    3_450_000,
    1.25,
  ),
  valuation(
    {
      id: "elgin-crescent",
      company: "21 Elgin Crescent, Notting Hill",
      stage: "qualified",
      ownerId: "oliver",
      daysInStage: 5,
      engagement: "warm",
      lastTouch: "5d ago",
      closeLabel: "15 Dec",
      nextStep: "Send floor plan and marketing proposal",
      contacts: [{ name: "Mira Patel", role: "Vendor" }],
      activity: [
        { label: "Valuation letter sent: £1,650,000", when: "4 Dec" },
        { label: "Valuation completed", when: "3 Dec" },
      ],
    },
    "W11 2JD",
    1_650_000,
    1.5,
  ),
  valuation(
    {
      id: "cheval-place",
      company: "3 Cheval Place, Knightsbridge",
      stage: "qualified",
      ownerId: "liam",
      daysInStage: 1,
      engagement: "hot",
      lastTouch: "Today",
      closeLabel: "11 Dec",
      nextStep: "Vendor asked for the fee in writing. Send terms today",
      contacts: [{ name: "Edward Lyle", role: "Vendor" }],
      activity: [
        { label: "Vendor replied to the valuation letter", when: "Today" },
        { label: "Valuation completed", when: "Tue" },
      ],
    },
    "SW7 1EW",
    2_200_000,
    1.4,
  ),
  valuation(
    {
      id: "ladbroke-grove",
      company: "56 Ladbroke Grove",
      stage: "proposal",
      ownerId: "charlotte",
      daysInStage: 9,
      engagement: "cooling",
      lastTouch: "9d ago",
      closeLabel: "Overdue",
      nextStep: "Follow-up is overdue. Call before the vendor goes elsewhere",
      contacts: [
        {
          name: "Rachel Ford",
          role: "Vendor",
          tag: { label: "Under consideration", tone: "neutral" },
        },
      ],
      activity: [
        { label: "Follow-up: under consideration", when: "30 Nov" },
        { label: "Valuation letter sent: £1,280,000", when: "28 Nov" },
      ],
    },
    "W11 2PB",
    1_280_000,
    1.5,
  ),
  valuation(
    {
      id: "hornton-street",
      company: "18 Hornton Street, Kensington",
      stage: "proposal",
      ownerId: "priya",
      daysInStage: 4,
      engagement: "warm",
      lastTouch: "4d ago",
      closeLabel: "16 Dec",
      nextStep: "Vendor is consulting with her partner. Offer a second visit",
      contacts: [
        {
          name: "Anna Lowell",
          role: "Vendor",
          tag: { label: "Consulting with partner", tone: "neutral" },
        },
        {
          name: "Foxtons",
          role: "Competing agent",
          tag: { label: "Lower fee", tone: "bad" },
        },
      ],
      activity: [
        { label: "Follow-up: consulting with partner", when: "5 Dec" },
        { label: "Valuation completed", when: "1 Dec" },
      ],
    },
    "W8 4NR",
    1_120_000,
    1.5,
  ),
  valuation(
    {
      id: "charles-street",
      company: "11 Charles Street, Mayfair",
      stage: "negotiation",
      ownerId: "charlotte",
      daysInStage: 2,
      engagement: "hot",
      lastTouch: "Yesterday",
      closeLabel: "11 Dec",
      nextStep: "Agency agreement sent. Book photos and the EPC once signed",
      contacts: [
        {
          name: "Lord & Lady Ashworth",
          role: "Vendors",
          tag: { label: "Sole agency", tone: "good" },
        },
      ],
      activity: [
        { label: "Sole agency agreement sent for signature", when: "Yesterday" },
        { label: "Fee agreed at 1.20%", when: "Mon" },
      ],
    },
    "W1J 5DW",
    3_400_000,
    1.2,
  ),
  valuation(
    {
      id: "prince-of-wales-terrace",
      company: "Flat 5, 40 Prince of Wales Terrace",
      stage: "negotiation",
      ownerId: "liam",
      daysInStage: 6,
      engagement: "cooling",
      lastTouch: "6d ago",
      closeLabel: "10 Dec",
      nextStep: "Waiting on ID and AML checks before going live",
      contacts: [
        {
          name: "Victor Laine",
          role: "Vendor",
          tag: { label: "AML outstanding", tone: "bad" },
        },
      ],
      activity: [
        { label: "Agency agreement signed", when: "3 Dec" },
        { label: "Fee agreed at 1.50%", when: "2 Dec" },
      ],
    },
    "W8 5PQ",
    985_000,
    1.5,
  ),
  valuation(
    {
      id: "mount-street",
      company: "14 Mount Street, Mayfair",
      stage: "won",
      ownerId: "charlotte",
      daysInStage: 27,
      engagement: "hot",
      lastTouch: "12 Nov",
      closeLabel: "10 Nov",
      nextStep: "Live on Rightmove and Zoopla. Send the first weekly vendor report",
      contacts: [{ name: "Alistair Pemberton", role: "Vendor" }],
      activity: [
        { label: "Put on market", when: "12 Nov" },
        { label: "Instructed at 1.20%", when: "10 Nov" },
      ],
    },
    "W1K 2TH",
    2_850_000,
    1.2,
  ),
  valuation(
    {
      id: "narrow-street",
      company: "35 Narrow Street, Limehouse",
      stage: "won",
      ownerId: "priya",
      daysInStage: 9,
      engagement: "warm",
      lastTouch: "1 Dec",
      closeLabel: "30 Nov",
      nextStep: "Board installed. Book the open house",
      contacts: [{ name: "Daniel Okoro", role: "Vendor" }],
      activity: [
        { label: "Put on market", when: "1 Dec" },
        { label: "Instructed at 1.50%", when: "30 Nov" },
      ],
    },
    "E14 8DP",
    1_475_000,
    1.5,
  ),
]

export const VALUATION_FOCUS: FocusSignal[] = [
  {
    id: "focus-cheval-place",
    dealId: "cheval-place",
    kind: "replied",
    headline: "vendor asked for terms in writing",
    detail: "They're ready to decide. Send the fee and agency agreement today.",
    contact: "Edward Lyle",
    tag: "Ready for terms",
  },
  {
    id: "focus-ladbroke-grove",
    dealId: "ladbroke-grove",
    kind: "overdue",
    headline: "follow-up is 7 days overdue",
    detail: "Marked under consideration on 30 Nov and no contact since.",
    contact: "Rachel Ford",
    tag: "7 days overdue",
  },
  {
    id: "focus-connaught-square",
    dealId: "connaught-square",
    kind: "champion",
    headline: "is being valued by Savills tomorrow",
    detail: "Call first and walk through our marketing plan and fee.",
    contact: "Helena Ward",
    tag: "Competing agent",
  },
  {
    id: "focus-prince-of-wales-terrace",
    dealId: "prince-of-wales-terrace",
    kind: "quiet",
    headline: "vendor has been quiet for 6 days",
    detail: "The agreement is signed but ID and AML checks are outstanding, so it can't go live.",
    contact: "Victor Laine",
    tag: "Quiet 6 days",
  },
  {
    id: "focus-elgin-crescent",
    dealId: "elgin-crescent",
    kind: "opened",
    headline: "vendor opened the valuation letter twice today",
    detail: "A good moment to call and talk through the price.",
    contact: "Mira Patel",
    tag: "Opened twice",
  },
]
