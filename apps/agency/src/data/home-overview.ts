import { Building2Icon, KeyRoundIcon, LandmarkIcon, TagIcon, TrendingUpIcon } from "lucide-react"

import type { SalesOverviewCopy, SalesYear } from "@proply/ui/components/sales-overview"

export const HOME_OVERVIEW_SETTINGS = {
  title: "Agency overview",
  currency: "£",
} as const

export const HOME_OVERVIEW_COPY: Partial<SalesOverviewCopy> = {
  metrics: {
    revenue: { label: "Fees earned", hint: "Completed sales and new lets" },
    orders: { label: "Instructions", hint: "New properties taken on" },
    aov: { label: "Average fee", hint: "Fees per instruction" },
    customers: { label: "Applicants", hint: "New buyers and tenants" },
  },
  productsTitle: "Top negotiators",
  channelsTitle: "Lead sources",
  unitsLabel: "instructions",
  revenueLabel: "fees",
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]

function months(fees: number[], instructions: number[], applicants: number[]) {
  return MONTHS.map((month, index) => ({
    month,
    revenue: fees[index] ?? 0,
    orders: instructions[index] ?? 0,
    customers: applicants[index] ?? 0,
  }))
}

export const HOME_OVERVIEW_YEARS: SalesYear[] = [
  {
    label: "2026",
    months: months(
      [
        182_400, 196_800, 241_500, 268_900, 289_300, 301_700, 276_200, 248_600, 271_900, 263_400,
        238_100, 192_700,
      ],
      [46, 52, 68, 74, 79, 81, 72, 61, 70, 66, 58, 39],
      [412, 438, 521, 566, 594, 602, 548, 497, 553, 531, 476, 352],
    ),
    products: [
      {
        name: "Charlotte Davies",
        category: "Head Office",
        icon: LandmarkIcon,
        revenue: 612_400,
        units: 148,
      },
      { name: "Oliver Grant", category: "West End", icon: TagIcon, revenue: 538_900, units: 131 },
      {
        name: "Priya Shah",
        category: "City Centre",
        icon: Building2Icon,
        revenue: 471_200,
        units: 126,
      },
      {
        name: "Liam O'Connor",
        category: "Head Office",
        icon: KeyRoundIcon,
        revenue: 389_600,
        units: 119,
      },
      {
        name: "Ella Morris",
        category: "West End",
        icon: TrendingUpIcon,
        revenue: 297_100,
        units: 93,
      },
    ],
    channels: [
      { name: "Rightmove", revenueShare: 0.38, orderShare: 0.34 },
      { name: "Zoopla", revenueShare: 0.21, orderShare: 0.24 },
      { name: "Website", revenueShare: 0.17, orderShare: 0.15 },
      { name: "Referral", revenueShare: 0.15, orderShare: 0.12 },
      { name: "Walk-in", revenueShare: 0.09, orderShare: 0.15 },
    ],
  },
  {
    label: "2025",
    months: months(
      [
        161_200, 172_500, 209_800, 231_400, 248_700, 259_300, 241_600, 219_900, 233_100, 228_500,
        207_300, 171_800,
      ],
      [41, 45, 59, 64, 69, 71, 63, 54, 61, 57, 51, 35],
      [371, 389, 462, 498, 521, 533, 487, 442, 489, 471, 418, 318],
    ),
    products: [
      {
        name: "Charlotte Davies",
        category: "Head Office",
        icon: LandmarkIcon,
        revenue: 541_300,
        units: 131,
      },
      { name: "Oliver Grant", category: "West End", icon: TagIcon, revenue: 476_800, units: 117 },
      {
        name: "Priya Shah",
        category: "City Centre",
        icon: Building2Icon,
        revenue: 402_500,
        units: 109,
      },
      {
        name: "Liam O'Connor",
        category: "Head Office",
        icon: KeyRoundIcon,
        revenue: 344_900,
        units: 104,
      },
      {
        name: "Ella Morris",
        category: "West End",
        icon: TrendingUpIcon,
        revenue: 248_600,
        units: 81,
      },
    ],
    channels: [
      { name: "Rightmove", revenueShare: 0.41, orderShare: 0.37 },
      { name: "Zoopla", revenueShare: 0.23, orderShare: 0.25 },
      { name: "Website", revenueShare: 0.14, orderShare: 0.13 },
      { name: "Referral", revenueShare: 0.13, orderShare: 0.11 },
      { name: "Walk-in", revenueShare: 0.09, orderShare: 0.14 },
    ],
  },
]
