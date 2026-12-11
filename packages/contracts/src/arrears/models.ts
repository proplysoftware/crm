import { limits } from "../accounting"
import { LettingsServiceLevel } from "../appraisal"
import { Day, Amount, RentInterval } from "../lettings"
import { Schema as S } from "effect"

export const Text = S.NonEmptyString.check(
  S.isTrimmed(),
  S.isMaxLength(500),
  S.isPattern(/^[^\p{Cc}]+$/u),
)
export const Key = S.NonEmptyString.check(
  S.isTrimmed(),
  S.isMaxLength(160),
  S.isPattern(/^[\w.:-]+$/),
)
export { Day }
export const Money = Amount
export const Positive = Money.check(S.isGreaterThanBigInt(0n))

export const Region = S.Literals(["england_wales", "scotland", "northern_ireland"])
export type Region = typeof Region.Type
export const Rate = S.Struct({
  effectiveDate: Day,
  baseRateBps: S.Int.check(S.isBetween({ minimum: 0, maximum: 10000 })),
  verifiedThrough: Day,
})
export type Rate = typeof Rate.Type
export const Party = S.Struct({
  id: Key,
  role: S.Literals([
    "lead_tenant",
    "tenant",
    "guarantor",
    "permitted_occupier",
    "landlord",
    "company",
    "next_of_kin",
  ]),
  name: Text,
  email: S.NullOr(Text),
  phone: S.NullOr(Text),
  birthDate: S.NullOr(Day),
  movedOutDate: S.NullOr(Day),
})
export type Party = typeof Party.Type
export const Allocation = S.Struct({
  id: Key,
  paymentDate: Day,
  amountPence: Positive,
  reversed: S.Boolean,
})
export const Demand = S.Struct({
  id: Key,
  invoiceNumber: Text,
  dueDate: Day,
  totalPence: Positive,
  balancePence: Money,
  excludeFromArrears: S.Boolean,
  showInArrearsAfterDays: S.NullOr(
    S.Int.check(S.isBetween({ minimum: 0, maximum: limits.maxDelay })),
  ),
  allocations: S.Array(Allocation),
})
export type Demand = typeof Demand.Type
export const Suspense = S.Struct({
  id: Key,
  paymentDate: Day,
  amountPence: Positive,
  narrative: S.String,
})
export const RentPosition = S.Struct({
  organisationId: Key,
  branchId: Key,
  tenancyId: Key,
  propertyId: Key,
  bankAccountId: Key,
  reference: Text,
  paymentReference: Text,
  address: Text,
  postcode: Text,
  status: S.Literals([
    "open",
    "active",
    "expiring",
    "renewing",
    "sharer_swap_in_progress",
    "notice_served",
    "ending",
    "holdover_possession",
    "check_out_completed",
    "deposit_settlement",
    "terminated",
    "cancelled",
  ]),
  serviceLevel: LettingsServiceLevel,
  tenancyType: S.Literals([
    "assured_periodic",
    "assured_shorthold",
    "company_let",
    "licence",
    "non_assured",
    "hmo",
    "hmo_room",
  ]),
  jurisdiction: S.String,
  ...RentInterval.fields,
  rentPence: Positive,
  parties: S.Array(Party),
  demands: S.Array(Demand),
  suspense: S.Array(Suspense),
  deceased: S.Boolean,
  accountingHold: S.Boolean,
  decantReview: S.Boolean,
  depositSettled: S.Boolean,
  feedImportedAt: S.NullOr(S.String),
  feedSucceeded: S.Boolean,
})
export type RentPosition = typeof RentPosition.Type
export const Abatement = S.Struct({
  organisationId: Key,
  branchId: Key,
  tenancyId: Key,
  decantId: Key,
  startDate: Day,
  endDate: S.NullOr(Day),
  percentBps: S.Int.check(S.isBetween({ minimum: 1, maximum: 10000 })),
  resumeAfter: S.NullOr(
    S.String.check(
      S.makeFilter(
        (value) => Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value,
      ),
    ),
  ),
  permanent: S.Boolean,
})
export type Abatement = typeof Abatement.Type
export const Policy = S.Struct({
  region: Region,
  interestBasis: S.Literals(["disabled", "from_day_15", "from_due_date"]),
  clauseEvidence: S.NullOr(Text),
  rgi: S.NullOr(
    S.Struct({
      policyNumber: Text,
      notifyWithinDays: S.Int.check(S.isBetween({ minimum: 14, maximum: 30 })),
      expires: Day,
    }),
  ),
  guarantees: S.Array(S.Struct({ partyId: Key, evidence: Text, limitPence: S.NullOr(Positive) })),
  blockedEmails: S.Array(Key),
  bankInstructions: S.NullOr(Text),
  evidence: S.Array(Text),
})
export type Policy = typeof Policy.Type
export const HoldReason = S.Literals([
  "uc_waiting_period",
  "uc_apa_active",
  "bank_error_investigation",
  "habitability_dispute",
  "decant_rent_abatement",
  "sole_tenant_deceased",
  "breathing_space",
  "court_stay",
])
export const Hold = S.Struct({ reason: HoldReason, note: Text, reviewDate: Day })
export type Hold = typeof Hold.Type
export const Benefit = S.Struct({
  claimReference: Text,
  pendingPence: Money,
  expectedFourWeeklyPence: Money,
  nextExpectedDate: S.NullOr(Day),
  monthlyTopUpPence: Money,
})
export const PlanTerms = S.Struct({
  approval: Text,
  approvedOn: Day,
  waiveInterest: S.Boolean,
  instalments: S.Array(
    S.Struct({ dueDate: Day, ongoingRentPence: Positive, arrearsPence: Positive }),
  ).check(S.isMinLength(1), S.isMaxLength(156)),
})
export type PlanTerms = typeof PlanTerms.Type
export const Stage = S.Literals([0, 1, 2, 3, 4, 5])
export type Stage = typeof Stage.Type
export const Plan = S.Struct({
  ...PlanTerms.fields,
  id: Key,
  createdOn: Day,
  stageBeforePlan: Stage,
  status: S.Literals(["active", "breached", "completed", "replaced"]),
  baseline: S.Array(Key),
  paidCount: S.Int.check(S.isGreaterThanOrEqualTo(0)),
})
export type Plan = typeof Plan.Type
export const Ground = S.Literals([8, 10, 11])
export const Notice = S.Struct({
  ground: Ground,
  landlordInstruction: Text,
  certificate: Text,
  serviceDate: Day,
  expiryDate: Day,
  servedPartyIds: S.Array(Key).check(S.isMinLength(1)),
})
export const Proceedings = S.Struct({
  claim: Text,
  solicitor: Text,
  hearingDate: Day,
  occupationConfirmed: S.Literal(true),
})
export const Recovery = S.Struct({ authorisation: Text, reason: Text })
export const CaseState = S.Struct({
  cycleId: Key,
  stage: Stage,
  stageOn: S.NullOr(Day),
  openedOn: S.NullOr(Day),
  oldestDue: S.NullOr(Day),
  initialPrincipalPence: Money,
  outcome: S.Literals(["current", "open", "cleared", "written_off", "debt_recovery"]),
  holds: S.Array(Hold),
  benefit: S.NullOr(Benefit),
  suspenseUntil: S.NullOr(S.String),
  plans: S.Array(Plan),
  pauses: S.Array(S.Struct({ from: Day, until: S.NullOr(Day) })),
  abatements: S.Array(Abatement),
  decantReleases: S.Array(Key),
  notice: S.NullOr(Notice),
  proceedings: S.NullOr(Proceedings),
  rgiDeadline: S.NullOr(Day),
  insurerReference: S.NullOr(Text),
  notifiedOn: S.NullOr(Day),
  claimReference: S.NullOr(Text),
  waivedThrough: S.NullOr(Day),
  lastPrincipalPence: Money,
  lateCount: S.Int,
  indemnities: S.Array(S.Struct({ invoiceId: Key, pence: Positive, baselinePence: Money })),
  lastReminded: S.NullOr(Day),
})
export type CaseState = typeof CaseState.Type
export const Posting = S.Struct({
  kind: S.Literals([
    "late_interest",
    "interest_waiver",
    "rgi_claim_payout",
    "rgi_subrogation",
    "rgi_recovery_reversed",
    "rgi_reimbursement",
    "bad_debt_write_off",
    "former_tenant_transfer",
  ]),
  invoiceId: S.NullOr(Key),
  amountPence: Positive,
  reference: Text,
})
export type Posting = typeof Posting.Type
export const Readiness = S.Struct({
  ground8: S.Boolean,
  ground10: S.Boolean,
  ground11: S.Boolean,
  effectivePence: Money,
  thresholdPence: S.NullOr(Money),
  blockedBy: S.Array(S.String),
})
export type Readiness = typeof Readiness.Type
export const BankGate = S.Literals([
  "waiting",
  "verified",
  "aborted",
  "non_working_day",
  "calendar_unavailable",
])
export type BankGate = typeof BankGate.Type
export const Delivery = S.Struct({
  id: Key,
  partyId: Key,
  subject: S.String,
  body: S.String,
  channel: S.Literals(["email", "sms", "post"]),
  status: S.Literals(["pending", "sending", "sent", "cancelled", "failed", "posted"]),
  createdAt: S.String,
  receipt: S.NullOr(S.String),
})
export type Delivery = typeof Delivery.Type
export const CaseSummary = S.Struct({
  id: Key,
  branchId: Key,
  tenancyId: Key,
  reference: Text,
  address: Text,
  bankAccountId: Key,
  version: S.Int,
  principalPence: Money,
  ageDays: S.Int,
  stage: Stage,
  status: CaseState.fields.outcome,
  gate: BankGate,
  blockedBy: S.Array(S.String),
  deadline: S.NullOr(Day),
  hasPlan: S.Boolean,
})
export type CaseSummary = typeof CaseSummary.Type
export const LifecycleEvidence = S.Struct({
  stage: RentPosition.fields.status,
  deceased: S.NullOr(S.String),
  settlement: S.NullOr(S.Struct({ stage: S.String })),
  notice: S.NullOr(
    S.Struct({
      kind: S.String,
      deemedOn: Day,
      expiresOn: Day,
      grounds: S.Array(S.String),
      evidence: S.String,
      arrearsSchedule: S.NullOr(S.String),
      excludedBenefitsPence: Money,
    }),
  ),
  possession: S.NullOr(S.Struct({ claim: S.String, hearing: S.NullOr(Day) })),
})
export const CaseDetail = S.Struct({
  summary: CaseSummary,
  lifecycleAvailable: S.Boolean,
  lifecycle: S.NullOr(
    S.Struct({
      notice: LifecycleEvidence.fields.notice,
      possession: LifecycleEvidence.fields.possession,
    }),
  ),
  state: CaseState,
  policy: Policy,
  readiness: Readiness,
  demands: S.Array(Demand),
  parties: S.Array(Party),
  rentPence: Money,
  interestPence: Money,
  indemnifiedPence: Money,
  recoveries: S.Array(S.Struct({ cycleId: Key, claimReference: Text, availablePence: Positive })),
  deliveries: S.Array(Delivery),
  history: S.Array(S.Struct({ action: S.String, at: S.String, detail: S.NullOr(S.String) })),
  postings: S.Array(S.Struct({ ...Posting.fields, id: Key, journalId: Key })),
  abatement: S.Array(Abatement),
})
export type CaseDetail = typeof CaseDetail.Type
export const ResidentAccount = S.Struct({
  reference: Text,
  role: S.Literals(["tenant", "landlord"]),
  principalPence: Money,
  interestPence: Money,
  demands: S.Array(S.Struct({ dueDate: Day, totalPence: Money, balancePence: Money })),
  instalments: PlanTerms.fields.instalments.pipe(S.optionalKey),
  paidCount: S.Int,
  landlordAlert: S.Boolean,
})
export type ResidentAccount = typeof ResidentAccount.Type
export const GatewayReceipt = S.Struct({ messageId: Text })

export const SourceTables = S.Array(
  S.Struct({ lifecycle: S.Boolean, decants: S.Boolean, decantCases: S.Boolean }),
)
export const DecantReviewRows = S.Array(S.Struct({ held: S.Boolean }))
export const DecantMessages = S.Array(S.Struct({ payload: Abatement }))
export const LifecycleRows = S.Array(S.Struct({ state: LifecycleEvidence }))
