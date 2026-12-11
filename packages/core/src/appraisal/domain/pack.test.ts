import { describe, expect, it } from "@effect/vitest"

import type {
  BrandId,
  OwnerQuestionnaire,
  PackBlockKey,
  PackTemplate,
  Pence,
  TransactionKind,
  VisitPatch,
} from "@proply/contracts/appraisal"
import { BrandId as BrandIdSchema, Pence as PenceSchema } from "@proply/contracts/appraisal"

import { DAY_MS, HOUR_MS, MINUTE_MS } from "../../units"
import { addMs } from "./dates"
import {
  emptyLettingsReadiness,
  emptyVisit,
  mergeQuestionnaireIntoVisit,
  packExpiresAt,
  packReminderDue,
  packSendBlockers,
  trackRecordStats,
  visibleBlocks,
} from "./pack"

const now = new Date("2026-12-11T09:00:00Z")
const inDays = (days: number) => addMs(now, days * DAY_MS)

const sendInput = {
  appointmentStatus: "booked" as const,
  startAt: inDays(3),
  now,
  automatic: false,
  hasOwnerContact: true,
  copyLinkOnly: false,
  hasTemplate: true,
}

describe("packSendBlockers", () => {
  it("allows a booked visit with contact details and a template", () => {
    expect(packSendBlockers(sendInput)).toEqual([])
  })

  it("never sends while provisional", () => {
    expect(packSendBlockers({ ...sendInput, appointmentStatus: "provisional" })).toEqual([
      "provisional",
    ])
  })

  it("blocks a cancelled appointment", () => {
    expect(packSendBlockers({ ...sendInput, appointmentStatus: "cancelled" })).toEqual([
      "cancelled",
    ])
  })

  it("holds automatic sends when the visit is two hours away or less", () => {
    const blockers = packSendBlockers({
      ...sendInput,
      automatic: true,
      startAt: addMs(now, 2 * HOUR_MS),
    })
    expect(blockers).toEqual(["too_soon"])
    expect(
      packSendBlockers({
        ...sendInput,
        automatic: true,
        startAt: addMs(now, 2 * HOUR_MS + MINUTE_MS),
      }),
    ).toEqual([])
  })

  it("lets staff send manually close to the visit", () => {
    expect(packSendBlockers({ ...sendInput, startAt: addMs(now, HOUR_MS) })).toEqual([])
  })

  it("needs an owner contact unless staff copy the link", () => {
    expect(packSendBlockers({ ...sendInput, hasOwnerContact: false })).toEqual(["no_contact"])
    expect(packSendBlockers({ ...sendInput, hasOwnerContact: false, copyLinkOnly: true })).toEqual(
      [],
    )
  })

  it("needs an active template", () => {
    expect(packSendBlockers({ ...sendInput, hasTemplate: false })).toEqual(["no_template"])
  })

  it("blocks once the visit has started", () => {
    expect(
      packSendBlockers({ ...sendInput, automatic: true, startAt: addMs(now, -MINUTE_MS) }),
    ).toEqual(["visit_passed"])
  })

  it("reports every blocker in a fixed order", () => {
    expect(
      packSendBlockers({
        ...sendInput,
        appointmentStatus: "provisional",
        hasOwnerContact: false,
        hasTemplate: false,
      }),
    ).toEqual(["provisional", "no_contact", "no_template"])
  })
})

describe("packExpiresAt", () => {
  it("expires thirty days after the visit ends", () => {
    expect(packExpiresAt(new Date("2026-12-11T11:00:00Z")).toISOString()).toBe(
      "2027-01-10T11:00:00.000Z",
    )
  })
})

describe("packReminderDue", () => {
  const startAt = inDays(3)
  const base = { sentAt: now, firstViewedAt: null, reminderSentAt: null, startAt }

  it("is due 24 hours before an unopened visit", () => {
    expect(packReminderDue({ ...base, now: addMs(startAt, -24 * HOUR_MS) })).toBe(true)
    expect(packReminderDue({ ...base, now: addMs(startAt, -25 * HOUR_MS) })).toBe(false)
  })

  it("is not due once the owner opened the pack", () => {
    expect(
      packReminderDue({ ...base, firstViewedAt: inDays(1), now: addMs(startAt, -HOUR_MS) }),
    ).toBe(false)
  })

  it("is sent only once", () => {
    expect(
      packReminderDue({
        ...base,
        reminderSentAt: addMs(startAt, -24 * HOUR_MS),
        now: addMs(startAt, -HOUR_MS),
      }),
    ).toBe(false)
  })

  it("is not due for an unsent pack, a pack sent inside the window, or after the visit", () => {
    expect(packReminderDue({ ...base, sentAt: null, now: addMs(startAt, -HOUR_MS) })).toBe(false)
    expect(
      packReminderDue({
        ...base,
        sentAt: addMs(startAt, -10 * HOUR_MS),
        now: addMs(startAt, -9 * HOUR_MS),
      }),
    ).toBe(false)
    expect(packReminderDue({ ...base, now: addMs(startAt, MINUTE_MS) })).toBe(false)
  })
})

const brandId: BrandId = BrandIdSchema.make("brand_1")

const template: PackTemplate = {
  id: "tpl_1",
  brandId,
  valuationType: "sales",
  blockOrder: [
    "next_steps",
    "appointment",
    "valuer",
    "track_record",
    "local_market",
    "what_we_know",
    "how_we_market",
    "help_us_prepare",
  ],
  disabledBlocks: ["local_market"],
  introCopy: "",
  marketingCopy: "",
  managementCopy: "",
  nextStepsCopy: "",
  showIndicativeRange: false,
}

describe("visibleBlocks", () => {
  it("keeps template order and drops disabled or empty blocks", () => {
    const available = new Set<PackBlockKey>([
      "appointment",
      "valuer",
      "local_market",
      "what_we_know",
      "how_we_market",
      "help_us_prepare",
      "next_steps",
    ])
    expect(visibleBlocks(template, available)).toEqual([
      "next_steps",
      "appointment",
      "valuer",
      "what_we_know",
      "how_we_market",
      "help_us_prepare",
    ])
  })
})

const completion = (
  kind: TransactionKind,
  overrides: Partial<{
    askingPence: number | null
    achievedPence: number
    daysToAgreed: number | null
    completedOn: string
    distanceMetres: number
  }> = {},
) => ({
  kind,
  askingPence: 100_000_00,
  achievedPence: 100_000_00,
  daysToAgreed: 30,
  completedOn: "2026-06-01",
  distanceMetres: 500,
  ...overrides,
})

describe("trackRecordStats", () => {
  const statsNow = new Date("2026-12-11T12:00:00Z")

  const fiveSales = [
    completion("sold", { achievedPence: 98_000_00, daysToAgreed: 20 }),
    completion("sold", { achievedPence: 99_000_00, daysToAgreed: 30 }),
    completion("sold", { achievedPence: 100_000_00, daysToAgreed: 40 }),
    completion("sold", { achievedPence: 101_000_00, daysToAgreed: 50 }),
    completion("sold", { achievedPence: 97_000_00, daysToAgreed: 60 }),
  ]

  it("shows sold stats with their period and source once there are five records", () => {
    const stats = trackRecordStats({ completions: fiveSales, now: statsNow })
    expect(stats.map((stat) => [stat.label, stat.value, stat.sampleSize])).toEqual([
      ["Homes sold near you", "5", 5],
      ["Median days to sale agreed", "40 days", 5],
      ["Achieved price against asking price", "99%", 5],
    ])
    for (const stat of stats) {
      expect(stat.periodFrom).toBe("2024-12-11")
      expect(stat.periodTo).toBe("2026-12-11")
      expect(stat.source).toBe("Our completed sales")
    }
  })

  it("omits a statistic with fewer than five records", () => {
    const stats = trackRecordStats({ completions: fiveSales.slice(0, 4), now: statsNow })
    expect(stats).toEqual([])
  })

  it("ignores records outside the radius, outside the lookback, or in the future", () => {
    const stats = trackRecordStats({
      completions: [
        ...fiveSales.slice(0, 4),
        completion("sold", { distanceMetres: 1_601 }),
        completion("sold", { completedOn: "2024-12-10" }),
        completion("sold", { completedOn: "2026-12-12" }),
      ],
      now: statsNow,
    })
    expect(stats).toEqual([])
  })

  it("counts a record on the radius edge and the first day of the lookback", () => {
    const stats = trackRecordStats({
      completions: [
        ...fiveSales.slice(0, 3),
        completion("sold", { distanceMetres: 1_600 }),
        completion("sold", { completedOn: "2024-12-11" }),
      ],
      now: statsNow,
    })
    expect(stats[0]?.value).toBe("5")
  })

  it("drops only the stats whose own sample is too small", () => {
    const stats = trackRecordStats({
      completions: [
        ...fiveSales.slice(0, 4),
        completion("sold", { daysToAgreed: null, askingPence: null }),
      ],
      now: statsNow,
    })
    expect(stats.map((stat) => stat.label)).toEqual(["Homes sold near you"])
  })

  it("uses the mean of the middle pair for an even sample", () => {
    const stats = trackRecordStats({
      completions: [10, 20, 30, 40, 50, 60].map((days) =>
        completion("sold", { daysToAgreed: days }),
      ),
      now: statsNow,
    })
    expect(stats.find((stat) => stat.label === "Median days to sale agreed")?.value).toBe("35 days")
  })

  it("reports lets separately with their own source", () => {
    const lets = [1, 2, 3, 4, 5, 6].map(() =>
      completion("let", { askingPence: 1_500_00, achievedPence: 1_500_00, daysToAgreed: 12 }),
    )
    const stats = trackRecordStats({ completions: [...fiveSales, ...lets], now: statsNow })
    expect(
      stats
        .filter((stat) => stat.source === "Our completed lets")
        .map((stat) => [stat.label, stat.value]),
    ).toEqual([
      ["Homes let near you", "6"],
      ["Median days to let agreed", "12 days"],
      ["Achieved rent against asking rent", "100%"],
    ])
    expect(stats.slice(0, 3).every((stat) => stat.source === "Our completed sales")).toBe(true)
  })
})

const pence = (value: number): Pence => PenceSchema.make(value)

const emptyAnswers: OwnerQuestionnaire = {
  moveReason: null,
  timeframe: null,
  improvements: [],
  knownIssues: null,
  hopedFigurePence: null,
  otherAgentsVisiting: null,
  bestContactTimes: null,
  onwardPosition: null,
  tenure: null,
  leaseYearsRemaining: null,
  occupancy: null,
  furnishing: null,
  gasSupply: null,
  gasSafetyCertificate: null,
  eicr: null,
  epcHeld: null,
  alarmsFitted: null,
  licenceHeld: null,
  mortgageConsentToLet: null,
  leaseSublet: null,
  residence: null,
}

describe("emptyVisit", () => {
  it("starts every fact unknown", () => {
    const visit = emptyVisit()
    expect(visit.tenure).toEqual({ value: null, provenance: null })
    expect(visit.lettingsReadiness).toBeNull()
    expect(visit.promises).toEqual([])
  })
})

describe("mergeQuestionnaireIntoVisit", () => {
  it("leaves the visit unchanged when the owner answered nothing", () => {
    expect(mergeQuestionnaireIntoVisit(emptyVisit(), emptyAnswers)).toEqual(emptyVisit())
  })

  it("fills empty facts as owner stated", () => {
    const merged = mergeQuestionnaireIntoVisit(emptyVisit(), {
      ...emptyAnswers,
      moveReason: "downsizing",
      timeframe: "Within six months",
      onwardPosition: "looking",
      tenure: "leasehold",
      leaseYearsRemaining: 92,
      knownIssues: "Damp in the cellar",
      improvements: [{ item: "New boiler", year: 2023, costPence: null, guaranteeHeld: true }],
    })
    expect(merged.moveReason).toEqual({ value: "downsizing", provenance: "owner_stated" })
    expect(merged.timeframe).toEqual({ value: "Within six months", provenance: "owner_stated" })
    expect(merged.onwardPosition).toEqual({ value: "looking", provenance: "owner_stated" })
    expect(merged.tenure).toEqual({ value: "leasehold", provenance: "owner_stated" })
    expect(merged.leaseYearsRemaining).toEqual({ value: 92, provenance: "owner_stated" })
    expect(merged.issues).toBe("Damp in the cellar")
    expect(merged.improvements).toHaveLength(1)
    expect(merged.lettingsReadiness).toBeNull()
  })

  it("never overwrites a value staff entered", () => {
    const visit: VisitPatch = {
      ...emptyVisit(),
      tenure: { value: "freehold", provenance: "valuer_confirmed" },
      issues: "Roof needs work",
      improvements: [{ item: "Loft conversion", year: 2019, costPence: null, guaranteeHeld: null }],
    }
    const merged = mergeQuestionnaireIntoVisit(visit, {
      ...emptyAnswers,
      tenure: "leasehold",
      knownIssues: "None",
      improvements: [{ item: "New boiler", year: 2023, costPence: null, guaranteeHeld: true }],
    })
    expect(merged.tenure).toEqual({ value: "freehold", provenance: "valuer_confirmed" })
    expect(merged.issues).toBe("Roof needs work")
    expect(merged.improvements.map((improvement) => improvement.item)).toEqual(["Loft conversion"])
  })

  it("puts the hoped-for figure on the matching expectation for single-leg valuations", () => {
    const answers = { ...emptyAnswers, hopedFigurePence: pence(450_000_00) }
    expect(
      mergeQuestionnaireIntoVisit(emptyVisit(), answers, "sales").ownerExpectationSalePence,
    ).toEqual({
      value: 450_000_00,
      provenance: "owner_stated",
    })
    const lettings = mergeQuestionnaireIntoVisit(
      emptyVisit(),
      { ...emptyAnswers, hopedFigurePence: pence(1_800_00) },
      "lettings",
    )
    expect(lettings.ownerExpectationRentPence.value).toBe(1_800_00)
    expect(lettings.ownerExpectationSalePence.value).toBeNull()
  })

  it("leaves the hoped-for figure out when it could be a price or a rent", () => {
    const answers = { ...emptyAnswers, hopedFigurePence: pence(450_000_00) }
    for (const merged of [
      mergeQuestionnaireIntoVisit(emptyVisit(), answers, "sales_and_lettings"),
      mergeQuestionnaireIntoVisit(emptyVisit(), answers),
    ]) {
      expect(merged.ownerExpectationSalePence.value).toBeNull()
      expect(merged.ownerExpectationRentPence.value).toBeNull()
    }
  })

  it("creates lettings readiness from lettings answers", () => {
    const merged = mergeQuestionnaireIntoVisit(emptyVisit(), {
      ...emptyAnswers,
      occupancy: "tenanted",
      furnishing: "unfurnished",
      gasSupply: true,
      gasSafetyCertificate: "valid",
      eicr: "expired",
      alarmsFitted: false,
      licenceHeld: "not_needed",
      mortgageConsentToLet: "needed",
      leaseSublet: "obtained",
      residence: "overseas",
    })
    const readiness = merged.lettingsReadiness
    expect(readiness?.occupancy).toEqual({ value: "tenanted", provenance: "owner_stated" })
    expect(readiness?.furnishing.value).toBe("unfurnished")
    expect(readiness?.gasSupply.value).toBe(true)
    expect(readiness?.gasSafety.value).toEqual({ status: "valid", expiresOn: null })
    expect(readiness?.eicr.value).toEqual({ status: "expired", expiresOn: null })
    expect(readiness?.smokeCoAlarms.value).toBe("missing")
    expect(readiness?.licensing.value).toEqual({
      requirement: "not_required",
      status: "not_needed",
    })
    expect(readiness?.mortgageConsentToLet.value).toBe("needed")
    expect(readiness?.leaseSublet.value).toBe("obtained")
    expect(readiness?.residence).toEqual({ value: "overseas", provenance: "owner_stated" })
  })

  it("keeps lettings readiness facts staff already recorded", () => {
    const visit: VisitPatch = {
      ...emptyVisit(),
      lettingsReadiness: {
        ...emptyLettingsReadiness(),
        gasSafety: { value: { status: "valid", expiresOn: null }, provenance: "valuer_confirmed" },
        smokeCoAlarms: { value: "valid", provenance: "valuer_confirmed" },
      },
    }
    const merged = mergeQuestionnaireIntoVisit(visit, {
      ...emptyAnswers,
      gasSafetyCertificate: "missing",
      alarmsFitted: false,
      licenceHeld: "needed",
    })
    expect(merged.lettingsReadiness?.gasSafety.provenance).toBe("valuer_confirmed")
    expect(merged.lettingsReadiness?.smokeCoAlarms.value).toBe("valid")
    expect(merged.lettingsReadiness?.licensing.value).toEqual({
      requirement: "unknown",
      status: "needed",
    })
  })
})
