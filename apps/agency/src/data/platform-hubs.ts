import {
  Building2Icon,
  CameraIcon,
  FileSignatureIcon,
  GitBranchIcon,
  HandCoinsIcon,
  LandmarkIcon,
  MessageCircleIcon,
  PhoneCallIcon,
  ShieldCheckIcon,
  ClipboardCheckIcon,
} from "lucide-react"

import type { ConnectorApp } from "@proply/ui/components/connectors"
import type { DashboardDay } from "@proply/ui/components/dashboard-header"
import type { DonutSlice } from "@proply/ui/components/donut-legend"
import type { FileFolder, FileTemplate } from "@proply/ui/components/drive"
import type { EmailAttachment, EmailRecipient } from "@proply/ui/components/draft-review"
import type { FolderFile, SubFolder } from "@proply/ui/components/folder-view"
import type { LeaderboardEntry } from "@proply/ui/components/leaderboard"
import type { NotificationItem } from "@proply/ui/components/notification-centre"
import type {
  RevenueChannel,
  RevenueDay,
  RevenueMoment,
} from "@proply/ui/components/revenue-overview"
import type { SinceYouLeftMetric, SinceYouLeftPeriod } from "@proply/ui/components/since-you-left"
import type { SplitPeriod } from "@proply/ui/components/split-card"
import type { ExplorerData } from "@proply/ui/components/stacked-explorer"
import type { UploadTrayFile } from "@proply/ui/components/upload-tray"
import type { UptimeService } from "@proply/ui/components/uptime-bars"
import type { VoiceNoteSender, VoiceNoteWord } from "@proply/ui/components/voice-note"
import type { WebhookDelivery } from "@proply/ui/components/webhook-inspector"

const DAY_MS = 86_400_000

const AGENCY_DAY_COUNT = 180
const STORY_DAY_COUNT = 728
const ANALYTICS_END_UTC = Date.UTC(2026, 11, 10)

function createSeededRandom(initialSeed: number): () => number {
  let seed = initialSeed
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296
  }
}

function padTwo(value: number): string {
  return String(value).padStart(2, "0")
}

function formatUtcIso(timestamp: number): string {
  const date = new Date(timestamp)
  return `${date.getUTCFullYear()}-${padTwo(date.getUTCMonth() + 1)}-${padTwo(date.getUTCDate())}`
}

export const ANALYTICS_CONFIG = {
  currency: "£",
  locale: "en-GB",
  dailyFeeGoalGbp: 9_400,
  endDateIso: "2026-12-10",
  store: {
    name: "Proply Residential",
    plan: "Multi-Branch Group",
  },
  user: {
    name: "Charlotte Davies",
    email: "charlotte@proply.co.uk",
  },
} as const

export function buildAgencyDashboardDays(): DashboardDay[] {
  const rand = createSeededRandom(20261210)
  return Array.from({ length: AGENCY_DAY_COUNT }, (_, index) => {
    const date = new Date(ANALYTICS_END_UTC - (AGENCY_DAY_COUNT - 1 - index) * DAY_MS)
    const dayOfWeek = date.getUTCDay()
    const growthFactor = 1 + (index / AGENCY_DAY_COUNT) * 0.24
    const weekendFactor = dayOfWeek === 0 ? 0.42 : dayOfWeek === 6 ? 0.78 : 1
    const seasonalWave = 1 + 0.11 * Math.sin(index / 11 + 0.6)
    const revenue = Math.round(
      9_150 * growthFactor * weekendFactor * seasonalWave * (0.86 + rand() * 0.28),
    )
    const users = Math.round(
      148 * growthFactor * (weekendFactor * 0.55 + 0.45) * (0.9 + rand() * 0.2),
    )
    const orders = Math.max(1, Math.round((revenue / 2_450) * (0.88 + rand() * 0.26)))
    return {
      label: date.toLocaleDateString("en-GB", {
        day: "numeric",
        month: "short",
        timeZone: "UTC",
      }),
      weekday: date.toLocaleDateString("en-GB", {
        weekday: "short",
        timeZone: "UTC",
      }),
      revenue,
      users,
      orders,
    }
  })
}

export const AGENCY_DASHBOARD_DAYS: DashboardDay[] = buildAgencyDashboardDays()

export const REVENUE_STORY_CHANNELS: RevenueChannel[] = [
  { key: "sales", label: "Sales Completions" },
  { key: "managed", label: "Fully Managed Lettings" },
  { key: "rent_collection", label: "Rent Collection & Let Only" },
  { key: "referrals", label: "Office Referral Commission" },
]

export const REVENUE_STORY_MOMENTS: RevenueMoment[] = [
  {
    id: "spring-valuation-drive",
    date: "2026-04-14",
    endDate: "2026-04-21",
    kind: "promo",
    title: "Spring Mayfair valuation drive",
    short: "Spring valuation drive",
    phrase: "the spring valuation drive",
    note: "Direct mail and digital valuation campaign across W1K and W8 generated 38 market appraisals.",
    weight: 2,
  },
  {
    id: "managed-fee-tier",
    date: "2026-06-08",
    kind: "pricing",
    channel: "managed",
    title: "Fully Managed fee tier revised to 12.5%",
    short: "Managed fee revision",
    note: "New landlord instructions moved to the revised 12.5% plus VAT Fully Managed management rate.",
    weight: 2,
  },
  {
    id: "autumn-student-intake",
    date: "2026-09-07",
    endDate: "2026-09-16",
    kind: "promo",
    title: "Autumn Canary Wharf corporate lets",
    short: "Corporate relocation peak",
    phrase: "the corporate relocation peak",
    note: "Relocation desk placed 19 executive tenancies across Canary Wharf and Limehouse towers.",
    weight: 2,
  },
  {
    id: "conveyancing-partner-go-live",
    date: "2026-11-18",
    kind: "partner",
    channel: "referrals",
    title: "Consented conveyancing referral rail live",
    short: "Referral rail live",
    note: "GDPR-verified conveyancing and survey handoffs lifted office-account referral receivables.",
    weight: 3,
  },
  {
    id: "portal-feed-degradation",
    date: "2026-11-29",
    endDate: "2026-12-01",
    kind: "incident",
    title: "National Portal Feed A queue delay",
    short: "Portal feed delay",
    phrase: "the portal feed delay",
    note: "Batch syndication delayed new listing updates by 4 hours before auto-replay cleared the outbox.",
    weight: 3,
  },
  {
    id: "december-exchange-sprint",
    date: "2026-12-05",
    endDate: "2026-12-09",
    kind: "promo",
    title: "Pre-Christmas exchange completions",
    short: "Exchange sprint",
    phrase: "the pre-Christmas exchange sprint",
    note: "Six Mayfair and Kensington sales chains exchanged ahead of year-end conveyancing cut-offs.",
    weight: 3,
  },
]

const STORY_EFFECTS: ReadonlyArray<{
  from: string
  to: string
  channels: readonly string[]
  multipliers: readonly number[]
}> = [
  {
    from: "2026-04-14",
    to: "2026-04-21",
    channels: ["sales", "managed"],
    multipliers: [1.32, 1.24, 1.2, 1.16, 1.12],
  },
  {
    from: "2026-06-08",
    to: "2026-12-10",
    channels: ["managed"],
    multipliers: [1.09],
  },
  {
    from: "2026-09-07",
    to: "2026-09-16",
    channels: ["managed", "rent_collection"],
    multipliers: [1.38, 1.32, 1.26, 1.22, 1.18],
  },
  {
    from: "2026-11-18",
    to: "2026-12-10",
    channels: ["referrals"],
    multipliers: [1.55, 1.8, 1.65],
  },
  {
    from: "2026-11-29",
    to: "2026-12-01",
    channels: ["sales", "rent_collection"],
    multipliers: [0.76, 0.72, 0.84],
  },
  {
    from: "2026-12-05",
    to: "2026-12-09",
    channels: ["sales", "referrals"],
    multipliers: [1.46, 1.38, 1.42, 1.34, 1.28],
  },
]

export function buildRevenueStoryDays(): RevenueDay[] {
  const rand = createSeededRandom(4481)
  const season = [0.85, 0.88, 0.98, 1.04, 1.08, 1.12, 1.05, 0.96, 1.06, 1.03, 0.99, 0.94]
  const week = [0.55, 1.04, 1.08, 1.1, 1.07, 1.14, 0.86]
  const days: RevenueDay[] = []

  for (let index = 0; index < STORY_DAY_COUNT; index++) {
    const timestamp = ANALYTICS_END_UTC - (STORY_DAY_COUNT - 1 - index) * DAY_MS
    const isoDate = formatUtcIso(timestamp)
    const utcDate = new Date(timestamp)
    const progress = index / (STORY_DAY_COUNT - 1)
    const baseLevel =
      8_400 *
      (1 + 0.28 * progress) *
      (season[utcDate.getUTCMonth()] ?? 1) *
      (week[utcDate.getUTCDay()] ?? 1)

    const shares: Record<string, number> = {
      sales: 0.44 + 0.02 * progress,
      managed: 0.34 - 0.01 * progress,
      rent_collection: 0.14 - 0.02 * progress,
      referrals: 0.08 + 0.01 * progress,
    }

    const byChannel: Record<string, number> = {}
    for (const key of Object.keys(shares)) {
      let boost = 1
      for (const effect of STORY_EFFECTS) {
        if (isoDate < effect.from || isoDate > effect.to || !effect.channels.includes(key)) {
          continue
        }
        const offsetDays = Math.max(
          0,
          Math.round((timestamp - Date.parse(`${effect.from}T00:00:00Z`)) / DAY_MS),
        )
        const factor = effect.multipliers[Math.min(offsetDays, effect.multipliers.length - 1)] ?? 1
        boost *= factor
      }
      const variance = key === "sales" ? 0.34 : 0.16
      byChannel[key] = Math.round(
        baseLevel * (shares[key] ?? 0) * boost * (1 + (rand() - 0.5) * variance),
      )
    }
    days.push({ date: isoDate, byChannel })
  }

  return days
}

export const REVENUE_STORY_DAYS: RevenueDay[] = buildRevenueStoryDays()

export const STACKED_FEE_EXPLORER_DATA: ExplorerData = {
  periods: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
  measures: [
    {
      id: "fee_revenue",
      label: "Fee revenue",
      format: {
        style: "currency",
        currency: "GBP",
        notation: "compact",
        minimumFractionDigits: 0,
        maximumFractionDigits: 1,
      },
    },
    {
      id: "instructions",
      label: "Instructions",
      format: { maximumFractionDigits: 0 },
    },
    {
      id: "completions",
      label: "Completions",
      format: { maximumFractionDigits: 0 },
    },
  ],
  slices: [
    {
      id: "department",
      label: "Fee stream",
      series: ["Sales", "Fully Managed", "Rent Collection", "Let Only", "Office Referrals"],
    },
    {
      id: "branch",
      label: "Branch",
      series: ["Head Office (Mayfair)", "City Centre (Canary Wharf)", "West End (Kensington)"],
    },
  ],
  values: {
    fee_revenue: {
      department: [
        [
          78_400, 84_200, 108_600, 121_400, 134_800, 142_200, 128_500, 112_900, 124_300, 119_800,
          109_400, 96_200,
        ],
        [
          62_800, 65_400, 69_200, 72_600, 76_100, 79_800, 81_200, 82_900, 88_400, 86_200, 84_700,
          83_500,
        ],
        [
          19_200, 20_800, 24_100, 26_400, 28_200, 29_100, 27_400, 25_800, 30_200, 28_600, 26_900,
          23_400,
        ],
        [
          13_600, 15_900, 22_800, 26_100, 28_900, 27_400, 22_300, 18_400, 21_700, 19_800, 16_200,
          14_100,
        ],
        [
          8_400, 10_500, 16_800, 22_400, 21_300, 23_200, 16_800, 14_600, 17_300, 19_000, 21_900,
          24_500,
        ],
      ],
      branch: [
        [
          81_200, 88_400, 109_600, 121_800, 132_400, 138_900, 125_100, 114_200, 126_800, 122_400,
          117_200, 109_800,
        ],
        [
          56_800, 61_200, 74_800, 83_400, 88_900, 92_600, 85_400, 78_900, 89_200, 84_100, 79_600,
          73_200,
        ],
        [
          44_400, 47_200, 57_100, 63_700, 68_000, 70_200, 65_700, 61_500, 65_900, 66_900, 62_300,
          58_700,
        ],
      ],
    },
    instructions: {
      department: [
        [16, 18, 24, 27, 29, 31, 26, 22, 25, 24, 21, 16],
        [14, 16, 19, 21, 23, 22, 21, 19, 24, 21, 19, 15],
        [7, 8, 10, 11, 12, 12, 11, 9, 10, 9, 8, 6],
        [6, 7, 11, 10, 10, 11, 9, 7, 8, 8, 6, 5],
        [3, 3, 4, 5, 5, 5, 5, 4, 5, 4, 4, 4],
      ],
      branch: [
        [20, 23, 30, 33, 35, 36, 32, 27, 32, 29, 26, 21],
        [15, 17, 22, 24, 26, 27, 24, 20, 24, 22, 19, 15],
        [11, 12, 16, 17, 18, 18, 16, 14, 16, 15, 13, 10],
      ],
    },
    completions: {
      department: [
        [7, 8, 10, 12, 13, 14, 12, 10, 11, 11, 10, 9],
        [13, 14, 16, 18, 19, 20, 19, 18, 22, 20, 18, 16],
        [6, 7, 8, 9, 10, 10, 9, 8, 10, 9, 8, 7],
        [5, 6, 9, 9, 10, 9, 8, 6, 7, 7, 6, 5],
        [11, 13, 19, 24, 23, 25, 19, 16, 20, 21, 24, 26],
      ],
      branch: [
        [19, 21, 28, 32, 33, 35, 30, 26, 31, 30, 29, 28],
        [13, 15, 19, 23, 24, 25, 22, 18, 23, 22, 21, 19],
        [10, 12, 15, 17, 18, 18, 15, 14, 16, 16, 16, 16],
      ],
    },
  },
}

export const PORTFOLIO_MIX_SLICES: DonutSlice[] = [
  {
    id: "sales-fees",
    label: "Sales Completions",
    value: 1_360_700,
    hint: "126 exchanged and completed",
  },
  {
    id: "fully-managed",
    label: "Fully Managed",
    value: 932_800,
    hint: "318 active managed tenancies",
  },
  {
    id: "rent-collection",
    label: "Rent Collection",
    value: 310_100,
    hint: "114 rent collection portfolios",
  },
  {
    id: "let-only",
    label: "Let Only",
    value: 249_600,
    hint: "96 tenant-find lets YTD",
  },
  {
    id: "office-referrals",
    label: "Office Referrals",
    value: 216_700,
    hint: "Strictly office account ledger",
  },
]

export const BRIEFING_PERIODS: SinceYouLeftPeriod[] = [
  { id: "overnight", label: "Since 18:00", caption: "Overnight portal, VoIP & tenancy activity" },
  { id: "7d", label: "7 days", caption: "Rolling 7-day branch operational pulse" },
  { id: "30d", label: "30 days", caption: "Monthly pipeline, arrears & compliance" },
]

const gbpCompact = (value: number): string =>
  new Intl.NumberFormat("en-GB", {
    style: "currency",
    currency: "GBP",
    notation: value >= 10_000 ? "compact" : "standard",
    maximumFractionDigits: value >= 10_000 ? 1 : 0,
  }).format(value)

const percentFormat = (value: number): string => `${value.toFixed(1)}%`

const wholeNumberFormat = (value: number): string =>
  new Intl.NumberFormat("en-GB", { maximumFractionDigits: 0 }).format(value)

export const BRIEFING_METRICS: SinceYouLeftMetric[] = [
  {
    id: "fees-booked",
    label: "Recognised fees",
    good: "up",
    format: gbpCompact,
    series: {
      overnight: [14_200, 14_800, 15_600, 16_900, 18_450],
      "7d": [54_200, 58_900, 62_100, 66_400, 71_850],
      "30d": [238_100, 246_400, 254_900, 261_200, 274_600],
    },
  },
  {
    id: "valuation-conversion",
    label: "Instruction conversion",
    good: "up",
    format: percentFormat,
    series: {
      overnight: [41.2, 41.8, 42.1, 42.9, 43.6],
      "7d": [39.8, 40.4, 41.5, 42.4, 43.6],
      "30d": [38.2, 39.5, 41.0, 42.1, 43.6],
    },
  },
  {
    id: "rent-arrears",
    label: "Rent arrears 30+ days",
    good: "down",
    format: gbpCompact,
    series: {
      overnight: [11_400, 11_100, 10_650, 9_800, 9_150],
      "7d": [13_900, 12_800, 11_600, 10_200, 9_150],
      "30d": [16_400, 14_900, 13_200, 11_050, 9_150],
    },
  },
  {
    id: "fall-through-rate",
    label: "Sales fall-through rate",
    good: "down",
    format: percentFormat,
    series: {
      overnight: [14.2, 14.2, 14.1, 14.1, 14.0],
      "7d": [15.4, 15.1, 14.7, 14.3, 14.0],
      "30d": [17.8, 16.9, 15.8, 14.9, 14.0],
    },
  },
  {
    id: "viewings-booked",
    label: "Confirmed viewings",
    good: "up",
    format: wholeNumberFormat,
    series: {
      overnight: [18, 21, 24, 27, 31],
      "7d": [96, 104, 112, 118, 126],
      "30d": [388, 412, 436, 459, 482],
    },
  },
  {
    id: "compliance-expiring",
    label: "CP12 & EICR due in 14d",
    good: "down",
    format: wholeNumberFormat,
    series: {
      overnight: [9, 8, 8, 7, 6],
      "7d": [14, 12, 10, 8, 6],
      "30d": [19, 16, 13, 9, 6],
    },
  },
]

export const NEGOTIATOR_LEADERBOARD: LeaderboardEntry[] = [
  {
    id: "cd",
    name: "Charlotte Davies",
    detail: "Head Office Mayfair",
    score: 612_400,
    previousRank: 1,
  },
  {
    id: "og",
    name: "Oliver Grant",
    detail: "West End Kensington",
    score: 538_900,
    previousRank: 3,
  },
  {
    id: "ps",
    name: "Priya Shah",
    detail: "City Centre Canary Wharf",
    score: 471_200,
    previousRank: 2,
  },
  {
    id: "lo",
    name: "Liam O'Connor",
    detail: "Head Office Mayfair",
    score: 389_600,
    previousRank: 4,
  },
  {
    id: "em",
    name: "Ella Morris",
    detail: "West End Kensington",
    score: 297_100,
    previousRank: 6,
  },
  {
    id: "mr",
    name: "Marcus Reid",
    detail: "City Centre Canary Wharf",
    score: 264_800,
    previousRank: 5,
  },
]

export const BRANCH_LEADERBOARD: LeaderboardEntry[] = [
  {
    id: "mayfair",
    name: "Head Office Mayfair",
    detail: "184 instructions YTD",
    score: 1_387_900,
    previousRank: 1,
  },
  {
    id: "canary-wharf",
    name: "City Centre Canary Wharf",
    detail: "149 instructions YTD",
    score: 948_100,
    previousRank: 2,
  },
  {
    id: "kensington",
    name: "West End Kensington",
    detail: "112 instructions YTD",
    score: 733_900,
    previousRank: 3,
  },
]

export const VAULT_MERGE_TEMPLATES: FileTemplate[] = [
  { id: "tpl-tob", name: "Terms of Business", kind: "doc" },
  { id: "tpl-ast", name: "Assured Shorthold Tenancy", kind: "brief" },
  { id: "tpl-form4a", name: "Form 4A Rent Notice", kind: "sheet" },
  { id: "tpl-mos", name: "Memorandum of Sale", kind: "roadmap" },
  { id: "tpl-pi", name: "Deposit Prescribed Info", kind: "board" },
  { id: "tpl-mi", name: "Material Info Pack", kind: "moodboard" },
]

export const VAULT_FOLDERS: FileFolder[] = [
  {
    id: "folder-mount-st",
    name: "14 Mount Street, W1K",
    files: 28,
    sizeMb: 146,
    tone: "blue",
    editedMinutesAgo: 18,
    members: ["CD", "LO", "OG"],
    shared: true,
    starred: true,
  },
  {
    id: "folder-wardian",
    name: "Apt 412, Wardian East Tower",
    files: 19,
    sizeMb: 84,
    tone: "teal",
    editedMinutesAgo: 55,
    members: ["PS", "MR"],
    shared: true,
    starred: true,
  },
  {
    id: "folder-compliance",
    name: "Statutory Compliance (CP12, EICR, EPC)",
    files: 164,
    sizeMb: 612,
    tone: "lime",
    editedMinutesAgo: 120,
    members: ["CD", "PS", "EM", "LO"],
    shared: true,
    starred: true,
  },
  {
    id: "folder-tenancies",
    name: "Executed AST & Prescribed Info",
    files: 92,
    sizeMb: 348,
    tone: "violet",
    editedMinutesAgo: 260,
    members: ["PS", "LO", "CD"],
    shared: true,
  },
  {
    id: "folder-form4a",
    name: "Section 13 & Form 4A Notices",
    files: 24,
    sizeMb: 31,
    tone: "orange",
    editedMinutesAgo: 420,
    members: ["CD", "EM"],
  },
  {
    id: "folder-kensington",
    name: "28 Kensington Park Road, W11",
    files: 41,
    sizeMb: 285,
    tone: "rose",
    editedMinutesAgo: 1440,
    members: ["OG", "EM"],
    shared: true,
  },
  {
    id: "folder-tob",
    name: "Landlord & Vendor TOB Agreements",
    files: 67,
    sizeMb: 118,
    tone: "slate",
    editedMinutesAgo: 2880,
    members: ["CD", "OG"],
  },
  {
    id: "folder-inventories",
    name: "Check-In & Check-Out Inventories",
    files: 112,
    sizeMb: 1890,
    tone: "yellow",
    editedMinutesAgo: 4320,
    members: ["MR", "PS", "LO"],
    shared: true,
  },
]

export interface VaultFolderDetail {
  path: string[]
  name: string
  members: string[]
  files: FolderFile[]
  subfolders: SubFolder[]
}

export const VAULT_FOLDER_DETAILS: Record<string, VaultFolderDetail> = {
  "folder-mount-st": {
    path: ["Document Vault", "Head Office Mayfair"],
    name: "14 Mount Street, W1K",
    members: ["CD", "LO", "OG"],
    files: [
      {
        id: "ms-1",
        name: "Sole Agency Terms of Business (Signed).pdf",
        kind: "pdf",
        size: "1.4 MB",
        editedBy: "CD",
        edited: "18m ago",
      },
      {
        id: "ms-2",
        name: "Memorandum of Sale - £2.45m.pdf",
        kind: "pdf",
        size: "820 KB",
        editedBy: "LO",
        edited: "2h ago",
      },
      {
        id: "ms-3",
        name: "Material Information Parts A-C.doc",
        kind: "doc",
        size: "240 KB",
        editedBy: "CD",
        edited: "Yesterday",
      },
      {
        id: "ms-4",
        name: "EPC Rating C Certificate.pdf",
        kind: "pdf",
        size: "610 KB",
        editedBy: "OG",
        edited: "3d ago",
      },
      {
        id: "ms-5",
        name: "Drawing Room & Terrace Photography",
        kind: "image",
        size: "18.4 MB",
        editedBy: "OG",
        edited: "4d ago",
        art: "photo",
      },
      {
        id: "ms-6",
        name: "Ground Floor & First Floor Plans",
        kind: "slides",
        size: "4.6 MB",
        editedBy: "LO",
        edited: "5d ago",
      },
    ],
    subfolders: [
      {
        id: "ms-aml",
        name: "AML & Title Verification",
        files: [
          {
            id: "ms-aml-1",
            name: "HM Land Registry Title Register NGL884120.pdf",
            kind: "pdf",
            size: "412 KB",
            editedBy: "CD",
            edited: "4d ago",
          },
          {
            id: "ms-aml-2",
            name: "Vendor Identity & Source of Funds Pack.pdf",
            kind: "pdf",
            size: "1.9 MB",
            editedBy: "CD",
            edited: "4d ago",
          },
        ],
      },
      {
        id: "ms-brochure",
        name: "Portal & Print Media",
        files: [
          {
            id: "ms-br-1",
            name: "Brochure Walkthrough Cut 2.mp4",
            kind: "video",
            size: "112 MB",
            editedBy: "OG",
            edited: "6d ago",
          },
        ],
      },
    ],
  },
  "folder-compliance": {
    path: ["Document Vault", "Statutory Register"],
    name: "Statutory Compliance (CP12, EICR, EPC)",
    members: ["CD", "PS", "EM", "LO"],
    files: [
      {
        id: "comp-1",
        name: "CP12 Gas Safety - 7B Holland Park Mews.pdf",
        kind: "pdf",
        size: "540 KB",
        editedBy: "EM",
        edited: "2h ago",
      },
      {
        id: "comp-2",
        name: "EICR 5-Year Satisfactory - Apt 412 Wardian.pdf",
        kind: "pdf",
        size: "1.8 MB",
        editedBy: "PS",
        edited: "4h ago",
      },
      {
        id: "comp-3",
        name: "EPC Band B - Flat 9 Grosvenor Hill.pdf",
        kind: "pdf",
        size: "490 KB",
        editedBy: "CD",
        edited: "Yesterday",
      },
      {
        id: "comp-4",
        name: "Q4 Compliance Renewal Matrix.xlsx",
        kind: "sheet",
        size: "148 KB",
        editedBy: "LO",
        edited: "Yesterday",
      },
      {
        id: "comp-5",
        name: "Legionella Risk Assessment - 35 Narrow St.pdf",
        kind: "pdf",
        size: "780 KB",
        editedBy: "PS",
        edited: "3d ago",
      },
    ],
    subfolders: [
      {
        id: "comp-remedials",
        name: "C2 Remedial Sign-Offs",
        files: [
          {
            id: "comp-r1",
            name: "Consumer Unit RCBO Upgrade Certificate.pdf",
            kind: "pdf",
            size: "920 KB",
            editedBy: "EM",
            edited: "5d ago",
          },
        ],
      },
    ],
  },
  "folder-wardian": {
    path: ["Document Vault", "City Centre Canary Wharf"],
    name: "Apt 412, Wardian East Tower",
    members: ["PS", "MR"],
    files: [
      {
        id: "wd-1",
        name: "Assured Shorthold Tenancy (12 Months).pdf",
        kind: "pdf",
        size: "1.6 MB",
        editedBy: "PS",
        edited: "55m ago",
      },
      {
        id: "wd-2",
        name: "Deposit Prescribed Information Pack.pdf",
        kind: "pdf",
        size: "980 KB",
        editedBy: "PS",
        edited: "2h ago",
      },
      {
        id: "wd-3",
        name: "How to Rent Guide (Current Edition).pdf",
        kind: "pdf",
        size: "740 KB",
        editedBy: "MR",
        edited: "Yesterday",
      },
      {
        id: "wd-4",
        name: "Check-In Inventory Photographic Schedule",
        kind: "image",
        size: "24.2 MB",
        editedBy: "MR",
        edited: "Yesterday",
        art: "moodboard",
      },
    ],
    subfolders: [],
  },
}

export const INITIAL_VAULT_UPLOADS: UploadTrayFile[] = [
  { name: "CP12-Gas-Safety-44-Grosvenor-Hill.pdf", size: 1_840_000 },
  { name: "EICR-Satisfactory-Apt-412-Wardian.pdf", size: 3_120_000 },
  { name: "EPC-Certificate-28-Kensington-Park.pdf", size: 920_000 },
]

export type EnvelopeStatus = "completed" | "in_progress" | "created"

export interface EnvelopeSigner {
  id: string
  name: string
  role: string
  order: number
  status: "signed" | "pending"
  signedAt: string | null
  ipAddress: string | null
}

export interface EsignEnvelopeRecord {
  id: string
  reference: string
  title: string
  documentType: "TOB" | "AST" | "Form 4A" | "Prescribed Info" | "MoS"
  propertyAddress: string
  routingMode: "Sequential" | "Parallel"
  status: EnvelopeStatus
  sha256: string
  createdAt: string
  completedAt: string | null
  activeSignerName: string
  activeSignerRole: string
  signers: EnvelopeSigner[]
}

export const INITIAL_ESIGN_ENVELOPES: EsignEnvelopeRecord[] = [
  {
    id: "env-01",
    reference: "ENV-2026-4108",
    title: "Assured Shorthold Tenancy & Prescribed Info",
    documentType: "AST",
    propertyAddress: "Apt 412, Wardian East Tower, E14",
    routingMode: "Sequential",
    status: "in_progress",
    sha256: "8f4e2a9c1b7d3e60f4a812c9d5e37b01a4f62c8e910d3b7f6e2a1c4d8b9e5f12",
    createdAt: "10 Dec 2026 09:15",
    completedAt: null,
    activeSignerName: "Charlotte Davies",
    activeSignerRole: "Agency Counter-Signatory (On Behalf of Landlord)",
    signers: [
      {
        id: "sig-1",
        name: "Hannah Abbott",
        role: "Lead Tenant",
        order: 1,
        status: "signed",
        signedAt: "10 Dec 2026 09:42",
        ipAddress: "81.149.42.118",
      },
      {
        id: "sig-2",
        name: "Daniel Abbott",
        role: "Joint Tenant",
        order: 2,
        status: "signed",
        signedAt: "10 Dec 2026 10:08",
        ipAddress: "81.149.42.118",
      },
      {
        id: "sig-3",
        name: "Charlotte Davies",
        role: "Agency Counter-Signatory",
        order: 3,
        status: "pending",
        signedAt: null,
        ipAddress: null,
      },
    ],
  },
  {
    id: "env-02",
    reference: "ENV-2026-4094",
    title: "Sole Agency Terms of Business (1.75% + VAT)",
    documentType: "TOB",
    propertyAddress: "14 Mount Street, Mayfair, W1K",
    routingMode: "Parallel",
    status: "completed",
    sha256: "3d91b6e4c8a27f50e194d3b8a6c2f7401e5d8b2a9c6f3e07d4a1b8c5e2f90a3c",
    createdAt: "09 Dec 2026 14:20",
    completedAt: "09 Dec 2026 15:04",
    activeSignerName: "Alistair Finch",
    activeSignerRole: "Vendor",
    signers: [
      {
        id: "sig-4",
        name: "Alistair Finch",
        role: "Vendor",
        order: 1,
        status: "signed",
        signedAt: "09 Dec 2026 14:48",
        ipAddress: "86.174.19.204",
      },
      {
        id: "sig-5",
        name: "Victoria Finch",
        role: "Joint Vendor",
        order: 1,
        status: "signed",
        signedAt: "09 Dec 2026 15:04",
        ipAddress: "86.174.19.204",
      },
    ],
  },
  {
    id: "env-03",
    reference: "ENV-2026-4087",
    title: "Form 4A Statutory Rent Increase Notice",
    documentType: "Form 4A",
    propertyAddress: "Flat 9, 44 Grosvenor Hill, W1K",
    routingMode: "Sequential",
    status: "in_progress",
    sha256: "c7a5f1e29d4b8036a1f2e9c4b7d85023e6f1a9c4b2d7e805a3c6f1d9e4b28a71",
    createdAt: "09 Dec 2026 11:05",
    completedAt: null,
    activeSignerName: "Priya Shah",
    activeSignerRole: "Authorised Lettings Manager",
    signers: [
      {
        id: "sig-6",
        name: "Priya Shah",
        role: "Authorised Lettings Manager",
        order: 1,
        status: "pending",
        signedAt: null,
        ipAddress: null,
      },
      {
        id: "sig-7",
        name: "Sophie Bennett",
        role: "Tenant Acknowledgement",
        order: 2,
        status: "pending",
        signedAt: null,
        ipAddress: null,
      },
    ],
  },
  {
    id: "env-04",
    reference: "ENV-2026-4079",
    title: "Deposit Prescribed Information Certificate",
    documentType: "Prescribed Info",
    propertyAddress: "7B Holland Park Mews, W11",
    routingMode: "Parallel",
    status: "completed",
    sha256: "9b2e4d7a1c5f8034e6a9b1d2c7f40853a2e6d9b4c1f70835e9a2c4b6d1f8032a",
    createdAt: "08 Dec 2026 16:40",
    completedAt: "08 Dec 2026 17:19",
    activeSignerName: "Edward Sterling",
    activeSignerRole: "Landlord",
    signers: [
      {
        id: "sig-8",
        name: "Edward Sterling",
        role: "Landlord",
        order: 1,
        status: "signed",
        signedAt: "08 Dec 2026 17:02",
        ipAddress: "92.24.118.67",
      },
      {
        id: "sig-9",
        name: "Maya Patel",
        role: "Lead Tenant",
        order: 1,
        status: "signed",
        signedAt: "08 Dec 2026 17:19",
        ipAddress: "31.94.68.12",
      },
    ],
  },
]

function buildWordTimings(text: string, startOffset = 0.25): VoiceNoteWord[] {
  let cursor = startOffset
  return text.split(" ").map((word) => {
    const start = Math.round(cursor * 100) / 100
    cursor += 0.16 + word.length * 0.042 + (/[.,?!]$/.test(word) ? 0.28 : 0)
    return { text: word, start }
  })
}

export type CallDirection = "inbound" | "outbound" | "missed"

export interface VoipCallRecord {
  id: string
  reference: string
  callerName: string
  callerRole: string
  phoneNumber: string
  direction: CallDirection
  branchName: string
  handledBy: string
  propertyAddress: string
  startedAt: string
  durationSec: number
  aiSummary: string
  screenPopMatched: boolean
  enquiryConverted: boolean
  sender: VoiceNoteSender
  transcript: VoiceNoteWord[]
}

export const INITIAL_VOIP_CALLS: VoipCallRecord[] = [
  {
    id: "call-01",
    reference: "CALL-8824",
    callerName: "Alistair Finch",
    callerRole: "Vendor",
    phoneNumber: "+44 7700 900412",
    direction: "inbound",
    branchName: "Head Office",
    handledBy: "Charlotte Davies",
    propertyAddress: "14 Mount Street, Mayfair",
    startedAt: "10:18",
    durationSec: 46,
    aiSummary:
      "Confirmed buyer solicitor received management pack; approved Friday 14:00 exchange target subject to deposit transfer.",
    screenPopMatched: true,
    enquiryConverted: false,
    sender: {
      name: "Alistair Finch",
      initials: "AF",
      avatarClassName: "bg-sky-500/15 text-sky-700 dark:text-sky-300",
    },
    transcript: buildWordTimings(
      "Good morning Charlotte, quick update on fourteen Mount Street. Our solicitor confirmed the lease management pack landed this morning and all enquiries are satisfied. We are happy to target Friday at two o'clock for formal exchange once the buyer's ten percent deposit clears.",
    ),
  },
  {
    id: "call-02",
    reference: "CALL-8823",
    callerName: "Hannah Abbott",
    callerRole: "Tenant",
    phoneNumber: "+44 7700 900688",
    direction: "inbound",
    branchName: "City Centre",
    handledBy: "Priya Shah",
    propertyAddress: "Apt 412, Wardian East Tower",
    startedAt: "09:54",
    durationSec: 38,
    aiSummary:
      "Requested boiler pressure check before weekend; granted key-holder access permission for Thursday morning slot.",
    screenPopMatched: true,
    enquiryConverted: false,
    sender: {
      name: "Hannah Abbott",
      initials: "HA",
      avatarClassName: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
    },
    transcript: buildWordTimings(
      "Hi Priya, calling from apartment four twelve at Wardian East Tower. The heating pressure dropped again this morning. If the approved heating engineer can attend Thursday between nine and twelve, we give full permission to use management keys.",
    ),
  },
  {
    id: "call-03",
    reference: "CALL-8822",
    callerName: "Unmatched Caller (+44 7700 900951)",
    callerRole: "Prospective Landlord",
    phoneNumber: "+44 7700 900951",
    direction: "missed",
    branchName: "West End",
    handledBy: "Unanswered (Queue)",
    propertyAddress: "Enquiry pending qualification",
    startedAt: "09:31",
    durationSec: 26,
    aiSummary:
      "Voicemail left regarding a 3-bed mansion flat on Kensington High Street seeking Fully Managed valuation.",
    screenPopMatched: false,
    enquiryConverted: false,
    sender: {
      name: "Prospective Landlord",
      initials: "PL",
      avatarClassName: "bg-amber-500/15 text-amber-800 dark:text-amber-300",
    },
    transcript: buildWordTimings(
      "Hello, I own a three bedroom flat just off Kensington High Street and my current tenants vacate at the end of January. Could your lettings manager call me back to arrange a rental valuation and discuss your fully managed fee?",
    ),
  },
  {
    id: "call-04",
    reference: "CALL-8821",
    callerName: "Edward Sterling",
    callerRole: "Landlord",
    phoneNumber: "+44 7700 900215",
    direction: "outbound",
    branchName: "West End",
    handledBy: "Oliver Grant",
    propertyAddress: "7B Holland Park Mews",
    startedAt: "09:05",
    durationSec: 34,
    aiSummary:
      "Approved £420 works authorisation limit override for EICR C2 consumer unit remedial works with local electrician.",
    screenPopMatched: true,
    enquiryConverted: false,
    sender: {
      name: "Edward Sterling",
      initials: "ES",
      avatarClassName: "bg-violet-500/15 text-violet-700 dark:text-violet-300",
    },
    transcript: buildWordTimings(
      "Yes Oliver, go ahead and instruct the electrician on seven B Holland Park Mews. Four hundred and twenty pounds plus VAT is fine so we keep the EICR certificate compliant ahead of renewal next month.",
    ),
  },
  {
    id: "call-05",
    reference: "CALL-8820",
    callerName: "Dr Kavita Menon",
    callerRole: "Sales Applicant",
    phoneNumber: "+44 7700 900774",
    direction: "missed",
    branchName: "Head Office",
    handledBy: "Unanswered (Queue)",
    propertyAddress: "28 Kensington Park Road",
    startedAt: "08:47",
    durationSec: 22,
    aiSummary:
      "Cash buyer requesting second viewing at 28 Kensington Park Road this Saturday morning with her architect.",
    screenPopMatched: true,
    enquiryConverted: true,
    sender: {
      name: "Dr Kavita Menon",
      initials: "KM",
      avatarClassName: "bg-rose-500/15 text-rose-700 dark:text-rose-300",
    },
    transcript: buildWordTimings(
      "Hi team, Kavita Menon calling. We viewed twenty eight Kensington Park Road yesterday and would love a second viewing Saturday at eleven with our architect to review the garden studio potential.",
    ),
  },
]

export const AGENCY_NOTIFICATIONS: NotificationItem[] = [
  {
    id: "ntf-01",
    kind: "access",
    actor: { name: "Edward Sterling", tone: "violet" },
    action: "submitted a WAL quote approval request for",
    target: "£420 EICR C2 Consumer Unit Remedial",
    snippet: "7B Holland Park Mews exceeds standard £250 WAL. Contractor ready for Thursday 09:00.",
    time: "4m ago",
    place: "Maintenance",
    group: "Action required",
    read: false,
    request: true,
  },
  {
    id: "ntf-02",
    kind: "access",
    actor: { name: "Dr Kavita Menon", tone: "rose" },
    action: "requested an accompanied second viewing at",
    target: "28 Kensington Park Road, W11",
    snippet:
      "Cash buyer with proof of funds verified. Saturday 11:00 slot requires vendor confirmation.",
    time: "19m ago",
    place: "Viewings",
    group: "Action required",
    read: false,
    request: true,
  },
  {
    id: "ntf-03",
    kind: "mention",
    actor: { name: "Priya Shah", tone: "teal" },
    action: "mentioned you on",
    target: "Apt 412, Wardian East Tower AST",
    snippet: "Both tenants have signed ENV-2026-4108. Ready for your agency counter-signature.",
    time: "32m ago",
    place: "Document Vault",
    group: "Today",
    read: false,
  },
  {
    id: "ntf-04",
    kind: "comment",
    actor: { name: "Hannah Abbott", tone: "emerald" },
    action: "replied via WhatsApp Business on",
    target: "Heating pressure job WO-3091",
    snippet: "Confirmed management key access for Thursday 09:00 to 12:00 window.",
    time: "48m ago",
    place: "WhatsApp Inbox",
    group: "Today",
    read: false,
  },
  {
    id: "ntf-05",
    kind: "assign",
    actor: { name: "Oliver Grant", tone: "amber" },
    action: "converted missed call CALL-8820 into enquiry",
    target: "ENQ-2026-1194",
    snippet: "Matched to existing cash buyer profile and scheduled follow-up call.",
    time: "1h ago",
    place: "VoIP Telephony",
    group: "Today",
    read: true,
  },
  {
    id: "ntf-06",
    kind: "deploy",
    actor: { name: "Portal Sync Worker", tone: "sky" },
    action: "completed 90-day health recovery on",
    target: "National Portal Feed A",
    snippet:
      "All 412 active sales and lettings listings verified in sync with Material Information.",
    time: "2h ago",
    place: "Portals",
    group: "Earlier",
    read: true,
  },
]

export type DraftChannelId = "whatsapp" | "email"

export interface CommsDraftTemplate {
  id: DraftChannelId
  label: string
  channelBadge: string
  templateCategory: string
  recipients: EmailRecipient[]
  subject: string
  bodies: Record<"concise" | "warm" | "formal", string>
  attachment: EmailAttachment
}

export const COMMS_DRAFT_TEMPLATES: Record<DraftChannelId, CommsDraftTemplate> = {
  whatsapp: {
    id: "whatsapp",
    label: "WhatsApp Business",
    channelBadge: "24h Session Window Open (21h 14m left)",
    templateCategory: "Utility Template: viewing_access_confirm_v2",
    recipients: [
      { name: "Hannah Abbott", email: "+44 7700 900688", firstName: "Hannah" },
      { name: "Edward Sterling", email: "+44 7700 900215", firstName: "Edward" },
      { name: "Dr Kavita Menon", email: "+44 7700 900774", firstName: "Kavita" },
    ],
    subject: "WhatsApp: Thursday heating engineer access at Apt 412 Wardian",
    bodies: {
      concise:
        "Hi {name}, our approved heating engineer is confirmed for Thursday 12 Dec between 09:00 and 12:00 at Apt 412, Wardian East Tower. Management keys will be signed out under our key log as agreed. Reply here if anything changes.",
      warm: "Hi {name}, thank you for speaking with Priya earlier. We have booked our Gas Safe engineer for Thursday 12 Dec (09:00 to 12:00) at Apt 412, Wardian East Tower and noted your permission for management key access. We will message you once the boiler pressure is restored.",
      formal:
        "Dear {name}, this confirms contractor attendance at Apt 412, Wardian East Tower on Thursday 12 December 2026 between 09:00 and 12:00 in accordance with the 24-hour statutory access notice. Management keys will be used with your recorded authorisation.",
    },
    attachment: { name: "Access-Notice-WO-3091.pdf", size: "184 KB" },
  },
  email: {
    id: "email",
    label: "Email Template",
    channelBadge: "Verified Agency Domain (DKIM + SPF)",
    templateCategory: "Sales Progression Update",
    recipients: [
      {
        name: "Alistair Finch",
        email: "alistair.finch@mayfair-holdings.co.uk",
        firstName: "Alistair",
      },
      {
        name: "Edward Sterling",
        email: "e.sterling@kensington-estates.co.uk",
        firstName: "Edward",
      },
      { name: "Dr Kavita Menon", email: "k.menon@harley-clinic.co.uk", firstName: "Kavita" },
    ],
    subject: "14 Mount Street, W1K - Target Exchange Confirmation for Friday 14:00",
    bodies: {
      concise:
        "Dear {name},\n\nFollowing our call, both solicitors have confirmed all management pack enquiries are satisfied for 14 Mount Street. We are aligned for formal exchange on Friday at 14:00 once the cleared 10% deposit reaches your solicitor's client account.\n\nKind regards,\nCharlotte Davies",
      warm: "Hi {name},\n\nLovely speaking with you this morning. Great news that all enquiries on the management pack are now cleared for 14 Mount Street. I have spoken with the buyer's conveyancer and everyone is working towards formal exchange this Friday at 14:00.\n\nBest wishes,\nCharlotte Davies",
      formal:
        "Dear {name},\n\nWe write to confirm receipt of satisfactory replies to all leasehold enquiries regarding 14 Mount Street, Mayfair, W1K. Subject to receipt of cleared deposit funds by the buyer's conveyancer, exchange of contracts is scheduled for Friday 13 December 2026 at 14:00.\n\nYours sincerely,\nCharlotte Davies\nBranch Manager, Head Office",
    },
    attachment: { name: "Memorandum-of-Sale-14-Mount-St.pdf", size: "820 KB" },
  },
}

export const PORTAL_UPTIME_SERVICES: UptimeService[] = [
  {
    id: "portal-feed-a",
    name: "National Property Portal Feed A",
    detail: "Real-time REST push (412 live listings)",
    incidents: [
      { daysAgo: 68, title: "Image CDN timeout on batch sync", minutes: 14 },
      { daysAgo: 11, title: "Outbox queue delay during peak upload", minutes: 24 },
    ],
  },
  {
    id: "portal-feed-b",
    name: "UK Portal Feed B",
    detail: "Real-time JSON delta syndication (408 live)",
    incidents: [{ daysAgo: 42, title: "Schema validation retry on tenure qualifier", minutes: 11 }],
  },
  {
    id: "portal-feed-c",
    name: "Regional Portal Feed C",
    detail: "Scheduled 15m batch export (389 live)",
    incidents: [
      { daysAgo: 53, title: "Scheduled partner maintenance window", minutes: 35 },
      { daysAgo: 0, title: "Elevated latency on floorplan media push", minutes: 9 },
    ],
    current: "degraded",
  },
  {
    id: "website-feed",
    name: "Public Website Property Feed",
    detail: "Cached JSON/XML feed with Material Info Parts A-C",
    incidents: [],
  },
  {
    id: "voip-adapter",
    name: "VoIP Telephony Adapter",
    detail: "Screen-pop & recording webhook ingress",
    incidents: [{ daysAgo: 27, title: "Brief SIP trunk failover in UK South", minutes: 6 }],
  },
  {
    id: "open-banking-rail",
    name: "Open Banking AISP/PISP Rail",
    detail: "Client account statement sync & BACS reconciliation",
    incidents: [{ daysAgo: 34, title: "Bank consent token refresh delay", minutes: 16 }],
  },
]

export const MARKETPLACE_ADAPTERS: ConnectorApp[] = [
  {
    id: "telephony-voip",
    name: "VoIP Telephony Adapter",
    blurb: "Inbound screen-pop, recordings and missed-call enquiries.",
    description:
      "Connects branch desk phones to Proply for instant caller screen-pop, call recordings, synced AI transcripts and automatic missed-call-to-enquiry intake. Falls back cleanly to manual call logging if disconnected.",
    category: "Communications",
    icon: PhoneCallIcon,
    tone: "info",
    tag: "Popular",
    installs: 1_840,
    addedDaysAgo: 210,
    connected: true,
    permissions: [
      "Log CallRecord metadata",
      "Read Party caller lookup",
      "Create missed-call enquiries",
    ],
  },
  {
    id: "whatsapp-business",
    name: "WhatsApp Business Cloud",
    blurb: "Shared branch inbox with 24-hour window enforcement.",
    description:
      "Routes tenant, applicant and landlord WhatsApp conversations into the unified comms timeline with approved template enforcement and 24-hour customer service window tracking.",
    category: "Communications",
    icon: MessageCircleIcon,
    tone: "success",
    tag: "Popular",
    installs: 1_620,
    addedDaysAgo: 185,
    connected: true,
    permissions: [
      "Receive verified inbound webhooks",
      "Send approved templates",
      "Attach media to jobs",
    ],
  },
  {
    id: "open-banking-payments",
    name: "Open Banking AISP/PISP Rail",
    blurb: "Automated client account bank feeds and rent matching.",
    description:
      "Imports cleared client-account transactions and triggers payment initiation links for holding deposits and rent arrears. Degrades gracefully to manual CSV statement import.",
    category: "Finance & Accounts",
    icon: LandmarkIcon,
    tone: "teal",
    tag: "Popular",
    installs: 1_490,
    addedDaysAgo: 240,
    connected: true,
    permissions: ["Read client account feeds", "Post unmatched receipts", "Generate PISP links"],
  },
  {
    id: "referencing-aml",
    name: "Tenant Referencing & AML Provider",
    blurb: "Right to Rent, credit referencing and sanctions screening.",
    description:
      "Dispatches applicant referencing checks and digital AML / PEP / sanctions verification directly from Module 3 and Module 8, recording verified outcomes and expiry dates.",
    category: "Compliance & Legal",
    icon: ShieldCheckIcon,
    tone: "violet",
    tag: "Popular",
    installs: 1_910,
    addedDaysAgo: 260,
    connected: true,
    permissions: [
      "Request referencing checks",
      "Receive verification webhooks",
      "Update AML & Right to Rent",
    ],
  },
  {
    id: "esign-material-info",
    name: "E-Sign & Material Info Engine",
    blurb: "SHA-256 stamped envelopes and NTS Parts A-C data enrichment.",
    description:
      "Powers multi-party sequential and parallel signing envelopes alongside automated title, council tax band and broadband lookups for UK NTS Material Information.",
    category: "Compliance & Legal",
    icon: FileSignatureIcon,
    tone: "orange",
    installs: 1_310,
    addedDaysAgo: 150,
    connected: true,
    permissions: [
      "Create signing envelopes",
      "Store stamped PDF certificates",
      "Enrich property material info",
    ],
  },
  {
    id: "inspections-inventories",
    name: "External Inventory Clerk App",
    blurb: "Independent check-in, mid-term and check-out reports.",
    description:
      "Syncs scheduled tenancy inspections to field inventory clerks and imports completed photographic PDFs and meter readings directly into the tenancy document vault.",
    category: "Property Operations",
    icon: ClipboardCheckIcon,
    tone: "amber",
    tag: "New",
    installs: 840,
    addedDaysAgo: 28,
    connected: false,
    permissions: [
      "Create inspection bookings",
      "Upload signed inventory PDFs",
      "Sync utility meter readings",
    ],
  },
  {
    id: "media-floorplans",
    name: "Media, Photography & Floorplans",
    blurb: "Commission studio shoots, 3D tours and measured floorplans.",
    description:
      "Orders photography, EPC assessments and 2D/3D floorplans straight from a property record and publishes ordered media assets directly to active portal feeds.",
    category: "Property Operations",
    icon: CameraIcon,
    tone: "rose",
    installs: 970,
    addedDaysAgo: 120,
    connected: false,
    permissions: [
      "Submit media orders",
      "Import ordered gallery images",
      "Attach floorplan diagrams",
    ],
  },
  {
    id: "chain-intelligence",
    name: "Conveyancing Chain Intelligence",
    blurb: "Real-time solicitor milestone updates and chain delay alerts.",
    description:
      "Ingests verified conveyancing milestone updates across linked sales chains and surfaces early delay alerts inside Module 7 sales progression.",
    category: "Sales & Portals",
    icon: GitBranchIcon,
    tone: "info",
    tag: "Beta",
    installs: 520,
    addedDaysAgo: 19,
    connected: false,
    authError: "Partner API key requires branch conveyancing desk scope before activation.",
    permissions: ["Read sales progression milestones", "Post chain delay alerts"],
  },
  {
    id: "compliance-fulfilment",
    name: "National Compliance Fulfilment",
    blurb: "Nationwide CP12, EICR, EPC and PAT booking network.",
    description:
      "Auto-dispatches statutory certificate renewals when local branch contractors are unavailable and files completed PDF certificates directly to Module 11.",
    category: "Compliance & Legal",
    icon: Building2Icon,
    tone: "warning",
    installs: 760,
    addedDaysAgo: 92,
    connected: true,
    permissions: [
      "Book statutory inspections",
      "Upload compliance certificates",
      "Update certificate expiry dates",
    ],
  },
  {
    id: "referral-network",
    name: "Ancillary Referral Network",
    blurb: "Consented survey, mortgage, utility and deposit replacement handoffs.",
    description:
      "Dispatches GDPR-consented client referrals to approved ancillary partners and posts earned agency commission receivables strictly to the office account.",
    category: "Revenue & Referrals",
    icon: HandCoinsIcon,
    tone: "success",
    tag: "New",
    installs: 1_120,
    addedDaysAgo: 14,
    connected: true,
    permissions: [
      "Verify GDPR referral_partners consent",
      "Dispatch consented referrals",
      "Post office_account receivables",
    ],
  },
]

export const OUTBOUND_WEBHOOK_ENDPOINT = "https://hooks.branch-ops.proply-partner.uk/v1/cloudevents"
export const INBOUND_WEBHOOK_ENDPOINT =
  "https://api.proply.co.uk/api/v1/integrations/inbound/{providerKey}"

export const INITIAL_OUTBOUND_DELIVERIES: WebhookDelivery[] = [
  {
    id: "del-out-01",
    event: "sales.exchanged",
    status: 200,
    latencyMs: 142,
    sentAt: new Date(Date.now() - 95_000).toISOString(),
    attempt: 1,
    request: {
      headers: {
        "Content-Type": "application/cloudevents+json",
        "X-Proply-Signature": "t=1765461805,v1=7d92e8f4b10c4a39d6e5f2018c7b4a9d",
        "X-Proply-Timestamp": "1765461805",
        "X-Proply-Delivery-Id": "evt_01JFMX84K2Q9",
      },
      body: {
        specversion: "1.0",
        id: "evt_01JFMX84K2Q9",
        source: "/organisations/proply-residential",
        type: "uk.co.proply.sales.exchanged",
        time: "2026-12-10T10:12:45Z",
        subject: "/api/v1/sales/offers/off-2041",
        data: {
          entityId: "off-2041",
          propertyId: "prop-01",
          branchId: "mayfair",
          agreedPriceGbp: 2_450_000,
          changedFields: ["status", "exchangedAt", "completionDate"],
        },
      },
    },
    response: {
      headers: { "Content-Type": "application/json", "X-Request-Id": "req_9914a" },
      body: JSON.stringify(
        { received: true, idempotent: false, queuedAt: "2026-12-10T10:12:45Z" },
        null,
        2,
      ),
    },
  },
  {
    id: "del-out-02",
    event: "esign.envelope.completed",
    status: 200,
    latencyMs: 188,
    sentAt: new Date(Date.now() - 420_000).toISOString(),
    attempt: 1,
    request: {
      headers: {
        "Content-Type": "application/cloudevents+json",
        "X-Proply-Signature": "t=1765461480,v1=3b81f2c9a40d7e62c8f1a5d903e2b6c4",
        "X-Proply-Timestamp": "1765461480",
        "X-Proply-Delivery-Id": "evt_01JFMX21M8R4",
      },
      body: {
        specversion: "1.0",
        id: "evt_01JFMX21M8R4",
        source: "/organisations/proply-residential",
        type: "uk.co.proply.esign.envelope.completed",
        time: "2026-12-10T10:07:10Z",
        subject: "/api/v1/envelopes/env-02",
        data: {
          entityId: "env-02",
          branchId: "mayfair",
          documentType: "TOB",
          sha256: "3d91b6e4c8a27f50e194d3b8a6c2f740",
        },
      },
    },
    response: {
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ received: true, archivedToDms: true }, null, 2),
    },
  },
  {
    id: "del-out-03",
    event: "listing.market_state_changed",
    status: 502,
    latencyMs: 4_812,
    sentAt: new Date(Date.now() - 1_140_000).toISOString(),
    attempt: 2,
    request: {
      headers: {
        "Content-Type": "application/cloudevents+json",
        "X-Proply-Signature": "t=1765460760,v1=9e40c7a1d5b28f63e1a9d4c7b0f283e5",
        "X-Proply-Timestamp": "1765460760",
        "X-Proply-Delivery-Id": "evt_01JFMWT9P3V2",
      },
      body: {
        specversion: "1.0",
        id: "evt_01JFMWT9P3V2",
        source: "/organisations/proply-residential",
        type: "uk.co.proply.listing.market_state_changed",
        time: "2026-12-10T09:55:20Z",
        subject: "/api/v1/properties/prop-03",
        data: {
          entityId: "prop-03",
          branchId: "canary-wharf",
          previousState: "available",
          nextState: "let_agreed",
        },
      },
    },
    response: {
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ error: "Upstream portal gateway timeout", retryable: true }, null, 2),
    },
  },
  {
    id: "del-out-04",
    event: "accounts.bank.reconciled",
    status: 200,
    latencyMs: 119,
    sentAt: new Date(Date.now() - 2_600_000).toISOString(),
    attempt: 1,
    request: {
      headers: {
        "Content-Type": "application/cloudevents+json",
        "X-Proply-Signature": "t=1765459300,v1=5a18d9c4f2b76e30a8d5c2f9b1e470a6",
        "X-Proply-Timestamp": "1765459300",
        "X-Proply-Delivery-Id": "evt_01JFMW11L7N8",
      },
      body: {
        specversion: "1.0",
        id: "evt_01JFMW11L7N8",
        source: "/organisations/proply-residential",
        type: "uk.co.proply.accounts.bank.reconciled",
        time: "2026-12-10T09:30:12Z",
        subject: "/api/v1/accounts/reconciliations/rec-409",
        data: {
          entityId: "rec-409",
          branchId: "mayfair",
          accountType: "client_account",
          matchedReceipts: 34,
          variancePence: 0,
        },
      },
    },
    response: {
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ received: true, auditLedgerSynced: true }, null, 2),
    },
  },
  {
    id: "del-out-05",
    event: "compliance.expiring_soon",
    status: "timeout",
    latencyMs: 30_000,
    sentAt: new Date(Date.now() - 5_200_000).toISOString(),
    attempt: 3,
    request: {
      headers: {
        "Content-Type": "application/cloudevents+json",
        "X-Proply-Signature": "t=1765456700,v1=1f63b9e2d8a45c70f2e1b8d4c9a360f5",
        "X-Proply-Timestamp": "1765456700",
        "X-Proply-Delivery-Id": "evt_01JFMV44H5C1",
      },
      body: {
        specversion: "1.0",
        id: "evt_01JFMV44H5C1",
        source: "/organisations/proply-residential",
        type: "uk.co.proply.compliance.expiring_soon",
        time: "2026-12-10T08:48:00Z",
        subject: "/api/v1/compliance/comp-108",
        data: {
          entityId: "comp-108",
          branchId: "kensington",
          certificateType: "CP12",
          daysRemaining: 12,
        },
      },
    },
  },
]

export const INITIAL_INBOUND_DELIVERIES: WebhookDelivery[] = [
  {
    id: "del-in-01",
    event: "telephony_voip.call.completed",
    status: 200,
    latencyMs: 64,
    sentAt: new Date(Date.now() - 180_000).toISOString(),
    attempt: 1,
    request: {
      headers: {
        "X-Provider-Key": "telephony_voip",
        "X-Provider-Signature": "sha256=9c4a1f8b2e7d0531c6a8e4b9d2f70135",
        "Idempotency-Key": "voip-call-8824-completed",
      },
      body: {
        providerKey: "telephony_voip",
        callExternalId: "CALL-8824",
        direction: "inbound",
        fromE164: "+447700900412",
        durationSec: 46,
        recordingReady: true,
        transcriptAvailable: true,
      },
    },
    response: {
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(
        { verified: true, dispatchedCommand: "comms.logCall", matchedPartyId: "party-104" },
        null,
        2,
      ),
    },
  },
  {
    id: "del-in-02",
    event: "open_banking_payments.credit.settled",
    status: 200,
    latencyMs: 82,
    sentAt: new Date(Date.now() - 960_000).toISOString(),
    attempt: 1,
    request: {
      headers: {
        "X-Provider-Key": "open_banking_payments",
        "X-Provider-Signature": "sha256=4e2b8d6a1f9c0375a2e8d4b6c1f90537",
        "Idempotency-Key": "ob-tx-9942018",
      },
      body: {
        providerKey: "open_banking_payments",
        bankAccountScope: "client_account",
        amountPence: 285_000,
        reference: "WARDIAN-412-RENT-DEC",
        settledAt: "2026-12-10T09:58:14Z",
      },
    },
    response: {
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(
        {
          verified: true,
          dispatchedCommand: "accounts.recordReceipt",
          allocatedTenancyId: "ten-03",
        },
        null,
        2,
      ),
    },
  },
  {
    id: "del-in-03",
    event: "referencing_and_aml.check.passed",
    status: 200,
    latencyMs: 71,
    sentAt: new Date(Date.now() - 2_100_000).toISOString(),
    attempt: 1,
    request: {
      headers: {
        "X-Provider-Key": "referencing_and_aml",
        "X-Provider-Signature": "sha256=2a7c9e5d1b8f0463e9a2c5d7b1f80463",
        "Idempotency-Key": "ref-chk-60421",
      },
      body: {
        providerKey: "referencing_and_aml",
        partyId: "party-218",
        rightToRentStatus: "unlimited",
        affordabilityMultiple: 3.4,
        amlResult: "verified",
      },
    },
    response: {
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(
        { verified: true, dispatchedCommand: "people.recordVerification", status: "verified" },
        null,
        2,
      ),
    },
  },
  {
    id: "del-in-04",
    event: "whatsapp_business.message.inbound",
    status: 200,
    latencyMs: 53,
    sentAt: new Date(Date.now() - 3_100_000).toISOString(),
    attempt: 1,
    request: {
      headers: {
        "X-Provider-Key": "whatsapp_business",
        "X-Provider-Signature": "sha256=8f1d5b9c3e7a0246b8f1d5c9e3a70246",
        "Idempotency-Key": "wa-msg-773190",
      },
      body: {
        providerKey: "whatsapp_business",
        fromE164: "+447700900688",
        windowExpiresAt: "2026-12-11T09:16:00Z",
        text: "Confirmed management key access for Thursday 09:00 to 12:00 window.",
      },
    },
    response: {
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(
        { verified: true, dispatchedCommand: "comms.ingestWhatsApp", threadId: "thr-412" },
        null,
        2,
      ),
    },
  },
]

export const REFERRAL_COMMISSION_PERIODS: SplitPeriod[] = [
  {
    id: "month",
    label: "Dec",
    previousTotal: 21_900,
    parts: [
      { id: "conveyancing", label: "Conveyancing", value: 8_400 },
      { id: "mortgage", label: "Mortgage Broker", value: 6_950 },
      { id: "rics_survey", label: "RICS Survey", value: 3_600 },
      { id: "insurance", label: "Landlord & Tenant Insurance", value: 2_950 },
      { id: "utilities", label: "Utility & Deposit Replacement", value: 2_600 },
    ],
  },
  {
    id: "quarter",
    label: "Q4",
    previousTotal: 57_800,
    parts: [
      { id: "conveyancing", label: "Conveyancing", value: 22_800 },
      { id: "mortgage", label: "Mortgage Broker", value: 18_400 },
      { id: "rics_survey", label: "RICS Survey", value: 10_200 },
      { id: "insurance", label: "Landlord & Tenant Insurance", value: 8_100 },
      { id: "utilities", label: "Utility & Deposit Replacement", value: 5_900 },
    ],
  },
  {
    id: "ytd",
    label: "YTD",
    previousTotal: 184_200,
    parts: [
      { id: "conveyancing", label: "Conveyancing", value: 78_500 },
      { id: "mortgage", label: "Mortgage Broker", value: 61_200 },
      { id: "rics_survey", label: "RICS Survey", value: 33_400 },
      { id: "insurance", label: "Landlord & Tenant Insurance", value: 24_800 },
      { id: "utilities", label: "Utility & Deposit Replacement", value: 18_800 },
    ],
  },
]

export type ReferralCategory =
  | "conveyancing"
  | "mortgage_broker"
  | "rics_survey"
  | "landlord_or_tenant_insurance"
  | "utility_void_switch"
  | "deposit_replacement"
  | "removals"
  | "out_of_area_agent"

export type ReferralLifecycleStatus =
  | "consent_requested"
  | "consented"
  | "sent_to_partner"
  | "partner_accepted"
  | "completed"
  | "commission_due"
  | "commission_paid"
  | "declined"

export interface ReferralRecord {
  id: string
  reference: string
  partyName: string
  partyRole: string
  propertyAddress: string
  category: ReferralCategory
  categoryLabel: string
  partnerDesk: string
  gdprReferralConsent: boolean
  consentRecordedAt: string | null
  status: ReferralLifecycleStatus
  commissionGbp: number
  ledgerAccount: "office_account"
  updatedAt: string
}

export const INITIAL_REFERRALS: ReferralRecord[] = [
  {
    id: "ref-01",
    reference: "REF-2026-312",
    partyName: "Dr Kavita Menon",
    partyRole: "Buyer",
    propertyAddress: "28 Kensington Park Road, W11",
    category: "conveyancing",
    categoryLabel: "Conveyancing",
    partnerDesk: "Regional Conveyancing Panel",
    gdprReferralConsent: true,
    consentRecordedAt: "08 Dec 2026",
    status: "commission_due",
    commissionGbp: 450,
    ledgerAccount: "office_account",
    updatedAt: "10 Dec 2026",
  },
  {
    id: "ref-02",
    reference: "REF-2026-311",
    partyName: "Alistair Finch",
    partyRole: "Vendor",
    propertyAddress: "14 Mount Street, Mayfair, W1K",
    category: "rics_survey",
    categoryLabel: "RICS Survey",
    partnerDesk: "Chartered Building Surveyors Panel",
    gdprReferralConsent: true,
    consentRecordedAt: "04 Dec 2026",
    status: "commission_paid",
    commissionGbp: 275,
    ledgerAccount: "office_account",
    updatedAt: "09 Dec 2026",
  },
  {
    id: "ref-03",
    reference: "REF-2026-310",
    partyName: "Hannah Abbott",
    partyRole: "Tenant",
    propertyAddress: "Apt 412, Wardian East Tower, E14",
    category: "deposit_replacement",
    categoryLabel: "Deposit Replacement",
    partnerDesk: "Deposit Replacement Provider",
    gdprReferralConsent: true,
    consentRecordedAt: "07 Dec 2026",
    status: "consented",
    commissionGbp: 185,
    ledgerAccount: "office_account",
    updatedAt: "10 Dec 2026",
  },
  {
    id: "ref-04",
    reference: "REF-2026-309",
    partyName: "Edward Sterling",
    partyRole: "Landlord",
    propertyAddress: "7B Holland Park Mews, W11",
    category: "landlord_or_tenant_insurance",
    categoryLabel: "Landlord Insurance",
    partnerDesk: "Specialist Property Insurance Desk",
    gdprReferralConsent: false,
    consentRecordedAt: null,
    status: "consent_requested",
    commissionGbp: 320,
    ledgerAccount: "office_account",
    updatedAt: "10 Dec 2026",
  },
  {
    id: "ref-05",
    reference: "REF-2026-308",
    partyName: "Sophie Bennett",
    partyRole: "Buyer",
    propertyAddress: "35 Narrow Street, Limehouse, E14",
    category: "mortgage_broker",
    categoryLabel: "Mortgage Broker",
    partnerDesk: "Whole-of-Market Mortgage Desk",
    gdprReferralConsent: true,
    consentRecordedAt: "02 Dec 2026",
    status: "partner_accepted",
    commissionGbp: 680,
    ledgerAccount: "office_account",
    updatedAt: "09 Dec 2026",
  },
  {
    id: "ref-06",
    reference: "REF-2026-307",
    partyName: "James Gallagher",
    partyRole: "Tenant",
    propertyAddress: "Flat 9, 44 Grosvenor Hill, W1K",
    category: "utility_void_switch",
    categoryLabel: "Utility & Void Switch",
    partnerDesk: "Tenancy Utility Concierge",
    gdprReferralConsent: true,
    consentRecordedAt: "01 Dec 2026",
    status: "completed",
    commissionGbp: 95,
    ledgerAccount: "office_account",
    updatedAt: "08 Dec 2026",
  },
]
