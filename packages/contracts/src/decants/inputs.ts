import { Schema as S } from "effect"

export const Text = S.NonEmptyString.check(S.isTrimmed(), S.isMaxLength(500))
export const Ref = S.NonEmptyString.check(
  S.isTrimmed(),
  S.isMaxLength(140),
  S.isPattern(/^[^\u0000-\u001f]+$/),
)
export const Email = Ref.check(S.isPattern(/^[^@\s]+@[^@\s]+\.[^@\s]+$/))
export const Day = S.String.check(
  S.isPattern(/^[1-9]\d{3}-\d{2}-\d{2}$/),
  S.makeFilter((date) => {
    const time = Date.parse(date)
    return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === date
  }),
)
export const Instant = S.String.check(
  S.makeFilter((value) => {
    const time = Date.parse(value)
    return Number.isFinite(time) && new Date(time).toISOString() === value
  }),
)
export const Amount = S.BigIntFromString.check(
  S.isBetweenBigInt({ minimum: 0n, maximum: 9_223_372_036_854_775_807n }),
)
export const Positive = Amount.check(S.isGreaterThanBigInt(0n))
export const Bps = S.Int.check(S.isBetween({ minimum: 0, maximum: 10000 }))
const countReading = () => S.Int.check(S.isGreaterThanOrEqualTo(0))
const count = S.Int.check(S.isBetween({ minimum: 0, maximum: 500 }))
const ids = S.Array(Ref).check(S.isUnique(), S.isMaxLength(100))
const optional = S.NullOr
export const DecantType = S.Literals([
  "EmergencyTemporaryDecant",
  "PlannedTemporaryDecant",
  "PermanentDecant",
])
export const RentModel = S.Literals([
  "model_a_full_abatement",
  "model_b_rent_continues_funded",
  "model_c_partial_abatement",
])
export const Requirements = S.Literals([
  "step_free",
  "lift_or_ground_floor",
  "wheelchair_access",
  "wet_room",
  "visual_hearing_aids",
  "medical_power",
  "medication_fridge",
  "oxygen_storage",
  "assistance_animal",
  "pets",
  "cooking",
  "parking",
  "broadband",
  "elderly",
])
export const Systems = S.Literals(["gas", "electrical", "smoke_co", "asbestos", "dry_out"])
export const Funding = S.Literals(["landlord", "buildings_insurer", "agency", "split"])
export const ExpenseCategory = S.Literals([
  "accommodation",
  "removals",
  "storage",
  "pet_boarding",
  "subsistence_allowance",
  "utility_reimbursement",
  "disturbance_payment",
])
export const Assessment = S.Struct({
  findings: Text,
  hazard: S.Literals(["none", "statutory", "immediate_danger"]),
  childCount: count,
  minBedroomsRequired: count.check(S.isGreaterThan(0)),
  schoolPostcode: optional(Ref),
  maxCommuteMinutes: optional(count),
  needs: S.Array(Requirements).check(S.isUnique()),
  householdNotes: optional(Text),
  systems: S.Array(Systems).check(S.isUnique()),
})
export type Assessment = typeof Assessment.Type

export const DecantTenancy = S.Struct({
  tenancyId: Ref,
  propertyId: Ref,
  branchId: Ref,
  organisationId: Ref,
  reference: Ref,
  address: Text,
  startDate: Day,
  landlordPartyId: Ref,
  landlordEmail: optional(Email),
  serviceLevel: S.Literals(["fully_managed", "rent_collection", "let_only"]),
  rentPence: Amount,
  rentFrequencyCount: S.Int.check(S.isGreaterThan(0)),
  rentFrequency: S.Literals(["monthly", "weekly"]),
  adultPartyIds: ids.check(S.isMinLength(1)),
  adultEmails: S.Array(Email).check(S.isMaxLength(50), S.isUnique()),
  affectedOccupierPartyIds: ids.check(S.isMinLength(1)),
})
export type DecantTenancy = typeof DecantTenancy.Type
export const Intake = S.Struct({
  tenancyId: Ref,
  ...Assessment.fields,
  decantType: DecantType,
  trigger: S.Literals([
    "maintenance",
    "compliance",
    "fire",
    "flood",
    "utility_loss",
    "major_works",
    "other",
  ]),
  maintenanceIssueIds: ids,
  complianceEventId: optional(Ref),
  parentIncidentId: optional(Ref),
})
export type Intake = typeof Intake.Type
export const FundingRequest = S.Struct({
  rentTreatmentModel: RentModel,
  rentAbatementBps: Bps,
  funding: Funding,
  estimatedCostPence: Amount,
  displacementStartDate: Day,
})
export const Offer = S.Struct({
  unit: Text,
  nightlyRatePence: Amount,
  checkInDate: Day,
  checkoutDate: Day,
  bedrooms: count,
  capacity: count,
  provisions: S.Array(Requirements).check(S.isUnique()),
  schoolMinutes: optional(count),
  schoolTransportFunded: S.Boolean,
  boardingFunded: S.Boolean,
  subsistenceFunded: S.Boolean,
  evidence: Ref,
  response: S.Literals(["pending", "accepted", "declined"]),
  refusalReason: optional(Text),
})
export type Offer = typeof Offer.Type
export const Vacate = S.Struct({
  gas: optional(countReading()),
  electric: countReading(),
  water: optional(countReading()),
  meterEvidence: Ref,
  isolation: S.Literals(["isolated_frost_protected", "drained", "certified_safe"]),
  keySetId: Ref,
  keyCustody: Ref,
  bookingRef: Ref,
  selfCheckoutDate: optional(Day),
  agreementRef: optional(Ref),
  interimConsent: optional(Ref),
})
export const Ready = S.Struct({ worksEvidence: Ref, completedIssueIds: ids, completionPhotos: Ref })
export const SignOff = S.Struct({
  inspectionRef: Ref,
  deepCleanEvidence: Ref,
  gasCertificate: optional(Ref),
  electricalCertificate: optional(Ref),
  alarmTest: optional(Ref),
  asbestosClearance: optional(Ref),
  dryOutCertificate: optional(Ref),
  gas: optional(countReading()),
  electric: optional(countReading()),
  water: optional(countReading()),
  meterEvidence: optional(Ref),
  keysReturned: optional(Ref),
})
export type SignOff = typeof SignOff.Type
export const Expense = S.Struct({
  category: ExpenseCategory,
  amountPence: Positive,
  receipt: Ref,
  payee: Ref,
  tenantReimbursement: S.Boolean,
  incurredOn: Day,
  days: count.check(S.isGreaterThan(0)),
})
export const Policy = S.Struct({
  insurerName: Ref,
  policyNumber: Ref,
  insurerClaimRef: Ref,
  lossAdjusterEmail: Email,
  policyAlternativeAccommLimitPence: Positive,
  policyLossOfRentLimitPence: Amount,
  policyExcessPence: Amount,
})
export const Extension = S.Struct({
  requestedNewCheckoutDate: Day,
  incrementalCostPence: Amount,
  reason: Text,
})
const decision = { extensionId: Ref, approvedBudgetCapPence: Amount, approvalRef: Ref }
const permanent = { instruction: Ref, determination: Ref }
export const Action = S.TaggedUnion({
  update: Assessment.fields,
  recordMandate: { mandate: Ref },
  requestAuthorisation: FundingRequest.fields,
  authoriseEmergencyOverride: { ...FundingRequest.fields, emergencyOverrideReason: Text },
  recordAuthorisation: {
    approvedBudgetCapPence: Amount,
    approvalRef: Ref,
    insurerApproval: optional(Ref),
  },
  ratify: {
    approvalRef: Ref,
    approvedBudgetCapPence: Amount,
    funding: Funding,
    insurerApproval: optional(Ref),
  },
  cancelCase: { reason: Text, madeSafe: optional(Ref), disengagement: optional(Ref) },
  startSourcing: {},
  recordSuitabilityOffer: Offer.fields,
  respondToOffer: { offerId: Ref, accepted: S.Boolean, reason: optional(Text) },
  electSelfSource: { election: Ref },
  sendDecantAgreement: { envelopeId: Ref },
  recordAgreement: { agreementRef: Ref },
  confirmPlacement: Vacate.fields,
  requestExtension: Extension.fields,
  decideExtension: {
    ...decision,
    decision: S.Literals(["approved", "declined"]),
    bookingRef: optional(Ref),
  },
  transferAccommodation: decision,
  confirmTransfer: { bookingRef: Ref, agreementRef: Ref },
  completeInsituWorks: Ready.fields,
  markReadyForReturn: { ...Ready.fields, returnDate: Day },
  startHabitabilitySignOff: { inspectionSlot: Ref },
  failHabitabilitySignOff: { reason: Text, failureEvidence: Ref },
  completeReturn: SignOff.fields,
  initiatePermanentRehousing: permanent,
  escalateToPermanent: permanent,
  completePermanentRehousing: {
    completedDeed: Ref,
    depositSettlement: Ref,
    zeroBalanceEvidence: Ref,
    replacementTenancyId: optional(Ref),
    rightToRent: optional(Ref),
    depositProtection: optional(Ref),
    externalMove: optional(Ref),
    keysReturned: Ref,
  },
  logExpense: Expense.fields,
  approveExpense: { expenseId: Ref, payer: Funding, insurerPence: Amount, approvalRef: Ref },
  rejectExpense: { expenseId: Ref, reason: Text },
  reimburse: { expenseId: Ref, paymentRef: Ref },
  upsertInsurerClaim: Policy.fields,
  settleInsurerClaim: {
    amountPence: Amount,
    settlementRef: Ref,
    shortfall: S.Literals(["landlord", "agency", "receivable"]),
  },
  recordLiability: {
    finding: S.Literals(["tenant_fault_suspected", "tenant_fault_confirmed", "cleared"]),
    evidence: Ref,
  },
  recordInspection: { photoEvidence: Ref, perimeterChecked: S.Literal(true) },
  setComplaint: { open: S.Boolean, reference: Ref },
  startCostReconciliation: { checkoutEvidence: optional(Ref), utilityResolution: optional(Ref) },
  closeCase: { ledgerConfirmation: Ref, archiveRef: Ref, safeToMarket: S.Boolean },
})
export type Action = typeof Action.Type
export type ActionName = Action["_tag"]
export const Change = S.Struct({
  id: Ref,
  expectedVersion: S.Int.check(S.isGreaterThan(0)),
  idempotencyKey: Ref,
  action: Action,
})
export type Change = typeof Change.Type
export const Create = S.Struct({ idempotencyKey: Ref, intake: Intake })
export type Create = typeof Create.Type
export const CaseFilter = S.Struct({
  branchId: S.optionalKey(Ref),
  active: S.optionalKey(S.Boolean),
  cursor: S.optionalKey(Ref),
  query: S.optionalKey(Ref),
})
export type CaseFilter = typeof CaseFilter.Type
