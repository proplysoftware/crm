import type {
  AppointmentStatus,
  FactProvenance,
  LettingsReadiness,
  OwnerQuestionnaire,
  PackBlockKey,
  PackTemplate,
  TrackRecordStat,
  TransactionKind,
  ValuationType,
  VisitPatch,
} from "@proply/contracts/appraisal"

import { MONEY, PACK } from "../config"
import { addLondonMonths, addMs, londonDate, msBetween } from "./dates"

export type PackSendBlocker =
  | "provisional"
  | "cancelled"
  | "too_soon"
  | "no_contact"
  | "no_template"
  | "visit_passed"

export const packSendBlockers = (input: {
  readonly appointmentStatus: AppointmentStatus
  readonly startAt: Date
  readonly now: Date
  readonly automatic: boolean
  readonly hasOwnerContact: boolean
  readonly copyLinkOnly: boolean
  readonly hasTemplate: boolean
}): ReadonlyArray<PackSendBlocker> => {
  const blockers: Array<PackSendBlocker> = []
  const leadMs = msBetween(input.now, input.startAt)
  if (input.appointmentStatus === "provisional") blockers.push("provisional")
  if (input.appointmentStatus === "cancelled") blockers.push("cancelled")
  if (input.automatic && leadMs > 0 && leadMs <= PACK.minLeadMs) blockers.push("too_soon")
  if (!input.hasOwnerContact && !input.copyLinkOnly) blockers.push("no_contact")
  if (!input.hasTemplate) blockers.push("no_template")
  if (leadMs <= 0) blockers.push("visit_passed")
  return blockers
}

export const packExpiresAt = (appointmentEndAt: Date): Date =>
  addMs(appointmentEndAt, PACK.tokenTtlAfterVisitMs)

export const packReminderDue = (input: {
  readonly sentAt: Date | null
  readonly firstViewedAt: Date | null
  readonly reminderSentAt: Date | null
  readonly startAt: Date
  readonly now: Date
}): boolean => {
  if (input.sentAt === null || input.firstViewedAt !== null || input.reminderSentAt !== null)
    return false
  const remindAt = addMs(input.startAt, -PACK.reminderBeforeMs)
  return (
    input.sentAt.getTime() < remindAt.getTime() &&
    input.now.getTime() >= remindAt.getTime() &&
    input.now.getTime() < input.startAt.getTime()
  )
}

export const visibleBlocks = (
  template: PackTemplate,
  available: ReadonlySet<PackBlockKey>,
): ReadonlyArray<PackBlockKey> => {
  const disabled = new Set(template.disabledBlocks)
  const seen = new Set<PackBlockKey>()
  const blocks: Array<PackBlockKey> = []
  for (const block of template.blockOrder) {
    if (seen.has(block) || disabled.has(block) || !available.has(block)) continue
    seen.add(block)
    blocks.push(block)
  }
  return blocks
}

export interface TrackRecordCompletion {
  readonly kind: TransactionKind
  readonly askingPence: number | null
  readonly achievedPence: number
  readonly daysToAgreed: number | null
  readonly completedOn: string
  readonly distanceMetres: number
}

const median = (values: ReadonlyArray<number>): number => {
  const sorted = values.toSorted((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  const upper = sorted[middle] ?? 0
  if (sorted.length % 2 === 1) return upper
  return ((sorted[middle - 1] ?? upper) + upper) / 2
}

const TRACK_RECORD_COPY: {
  readonly [K in TransactionKind]: {
    readonly count: string
    readonly days: string
    readonly achieved: string
    readonly source: string
  }
} = {
  sold: {
    count: "Homes sold near you",
    days: "Median days to sale agreed",
    achieved: "Achieved price against asking price",
    source: "Our completed sales",
  },
  let: {
    count: "Homes let near you",
    days: "Median days to let agreed",
    achieved: "Achieved rent against asking rent",
    source: "Our completed lets",
  },
}

export const trackRecordStats = (input: {
  readonly completions: ReadonlyArray<TrackRecordCompletion>
  readonly now: Date
}): ReadonlyArray<TrackRecordStat> => {
  const periodTo = londonDate(input.now)
  const periodFrom = addLondonMonths(periodTo, -PACK.statLookbackMonths)
  const inScope = input.completions.filter(
    (completion) =>
      completion.distanceMetres <= PACK.trackRecordRadiusMetres &&
      completion.completedOn >= periodFrom &&
      completion.completedOn <= periodTo,
  )

  const stats: Array<TrackRecordStat> = []
  const kinds: ReadonlyArray<TransactionKind> = ["sold", "let"]
  for (const kind of kinds) {
    const copy = TRACK_RECORD_COPY[kind]
    const records = inScope.filter((completion) => completion.kind === kind)
    const push = (label: string, value: string, sampleSize: number) => {
      if (sampleSize < PACK.statMinSample) return
      stats.push({ label, value, periodFrom, periodTo, sampleSize, source: copy.source })
    }

    push(copy.count, String(records.length), records.length)

    const days = records.flatMap((record) =>
      record.daysToAgreed === null ? [] : [record.daysToAgreed],
    )
    push(copy.days, `${Math.round(median(days))} days`, days.length)

    const ratios = records.flatMap((record) =>
      record.askingPence === null || record.askingPence <= 0
        ? []
        : [record.achievedPence / record.askingPence],
    )
    push(copy.achieved, `${Math.round(median(ratios) * MONEY.percentPerWhole)}%`, ratios.length)
  }
  return stats
}

interface FactOf<A> {
  readonly value: A | null
  readonly provenance: FactProvenance | null
}

const unknownFact = <A>(): FactOf<A> => ({ value: null, provenance: null })

const fill = <A>(fact: FactOf<A>, answer: A | null): FactOf<A> =>
  fact.value === null && answer !== null ? { value: answer, provenance: "owner_stated" } : fact

export const emptyLettingsReadiness = (): LettingsReadiness => ({
  occupancy: unknownFact(),
  tenancyEndsOn: null,
  furnishing: unknownFact(),
  gasSupply: unknownFact(),
  gasSafety: unknownFact(),
  eicr: unknownFact(),
  epc: unknownFact(),
  smokeCoAlarms: unknownFact(),
  licensing: unknownFact(),
  mortgageConsentToLet: unknownFact(),
  leaseSublet: unknownFact(),
  residence: unknownFact(),
  notes: null,
})

export const emptyVisit = (): VisitPatch => ({
  ownersPresent: [],
  othersPresent: null,
  propertyType: unknownFact(),
  bedrooms: unknownFact(),
  bathrooms: unknownFact(),
  receptions: unknownFact(),
  floorAreaSqFt: unknownFact(),
  tenure: unknownFact(),
  leaseYearsRemaining: unknownFact(),
  construction: null,
  heating: null,
  parking: null,
  outsideSpace: null,
  conditionByArea: [],
  improvements: [],
  issues: null,
  moveReason: unknownFact(),
  timeframe: unknownFact(),
  onwardPosition: unknownFact(),
  chainNotes: null,
  ownerExpectationSalePence: unknownFact(),
  ownerExpectationRentPence: unknownFact(),
  ownerPriorities: [],
  competingAgents: [],
  objections: [],
  questionsAsked: [],
  promises: [],
  lettingsReadiness: null,
  photoMediaIds: [],
})

const hasLettingsAnswers = (answers: OwnerQuestionnaire): boolean =>
  [
    answers.occupancy,
    answers.furnishing,
    answers.gasSupply,
    answers.gasSafetyCertificate,
    answers.eicr,
    answers.alarmsFitted,
    answers.licenceHeld,
    answers.mortgageConsentToLet,
    answers.leaseSublet,
    answers.residence,
  ].some((answer) => answer !== null)

const mergeLettingsReadiness = (
  readiness: LettingsReadiness | null,
  answers: OwnerQuestionnaire,
): LettingsReadiness | null => {
  if (!hasLettingsAnswers(answers)) return readiness
  const base = readiness ?? emptyLettingsReadiness()
  return {
    ...base,
    occupancy: fill(base.occupancy, answers.occupancy),
    furnishing: fill(base.furnishing, answers.furnishing),
    gasSupply: fill(base.gasSupply, answers.gasSupply),
    gasSafety: fill(
      base.gasSafety,
      answers.gasSafetyCertificate === null
        ? null
        : { status: answers.gasSafetyCertificate, expiresOn: null },
    ),
    eicr: fill(base.eicr, answers.eicr === null ? null : { status: answers.eicr, expiresOn: null }),
    smokeCoAlarms: fill(
      base.smokeCoAlarms,
      answers.alarmsFitted === null ? null : answers.alarmsFitted ? "valid" : "missing",
    ),
    licensing: fill(
      base.licensing,
      answers.licenceHeld === null
        ? null
        : {
            requirement: answers.licenceHeld === "not_needed" ? "not_required" : "unknown",
            status: answers.licenceHeld,
          },
    ),
    mortgageConsentToLet: fill(base.mortgageConsentToLet, answers.mortgageConsentToLet),
    leaseSublet: fill(base.leaseSublet, answers.leaseSublet),
    residence: fill(base.residence, answers.residence),
  }
}

export const mergeQuestionnaireIntoVisit = (
  visit: VisitPatch,
  answers: OwnerQuestionnaire,
  valuationType?: ValuationType,
): VisitPatch => ({
  ...visit,
  tenure: fill(visit.tenure, answers.tenure),
  leaseYearsRemaining: fill(visit.leaseYearsRemaining, answers.leaseYearsRemaining),
  improvements: visit.improvements.length === 0 ? answers.improvements : visit.improvements,
  issues: visit.issues ?? answers.knownIssues,
  moveReason: fill(visit.moveReason, answers.moveReason),
  timeframe: fill(visit.timeframe, answers.timeframe),
  onwardPosition: fill(visit.onwardPosition, answers.onwardPosition),
  ownerExpectationSalePence:
    valuationType === "sales"
      ? fill(visit.ownerExpectationSalePence, answers.hopedFigurePence)
      : visit.ownerExpectationSalePence,
  ownerExpectationRentPence:
    valuationType === "lettings"
      ? fill(visit.ownerExpectationRentPence, answers.hopedFigurePence)
      : visit.ownerExpectationRentPence,
  lettingsReadiness: mergeLettingsReadiness(visit.lettingsReadiness, answers),
})
