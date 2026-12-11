import { Schema as S } from "effect"
import { Day } from "../lettings"
import { EpcBand, LettingsServiceLevel, MeesExemptionType } from "../appraisal"

export const FILE_LIMIT = 30 * 1024 * 1024
export const COMPLIANCE_BODY_LIMIT = Math.ceil(FILE_LIMIT / 3) * 4 + 128 * 1024
export const Identifier = S.String.check(S.isTrimmed(), S.isNonEmpty(), S.isMaxLength(200))
export const Reason = S.String.check(S.isTrimmed(), S.isNonEmpty(), S.isMaxLength(2000))
export const CalendarDay = Day
export const Instant = S.String.check(
  S.makeFilter((s) => {
    const date = new Date(s)
    return Number.isFinite(date.getTime()) && date.toISOString() === s
  }),
)
const positive = S.Int.check(S.isGreaterThan(0))
export const NonNegative = S.Int.check(S.isGreaterThanOrEqualTo(0))
const nullable = S.NullOr
export const certificateTypes = [
  "gas_safety_cp12",
  "electrical_eicr",
  "electrical_eic",
  "epc",
  "hmo_licence",
  "additional_licensing",
  "selective_licensing",
  "landlord_registration",
  "rent_smart_wales",
  "fire_risk_assessment",
  "smoke_ventilation_aov",
  "emergency_lighting_safety",
  "fire_door_assessment",
  "fire_alarm_grade_a",
  "fire_alarm_grade_d",
  "fire_equipment",
  "sprinkler_system",
  "legionella",
  "asbestos_check",
  "boiler_service",
  "oil_safety_check",
  "hetas_solid_fuel",
  "chimney_sweep",
  "air_source_heat_pump",
  "hiu_service",
  "unvented_hot_water_cylinder",
  "heat_recovery_system",
  "piv_servicing",
  "pat_testing",
  "building_insurance",
  "rent_guarantee_insurance",
  "smoke_alarm",
  "carbon_monoxide",
] as const
export const CertificateType = S.Literals(certificateTypes)
export type CertificateType = typeof CertificateType.Type
export const ComplianceState = S.Literals([
  "missing",
  "not_applicable",
  "valid",
  "expiring_soon",
  "booked",
  "expired",
  "remedial_required",
])
export type ComplianceState = typeof ComplianceState.Type
export const AlertBand = S.Literals(["none", "days_60", "days_30", "days_14", "overdue"])
export type AlertBand = typeof AlertBand.Type
export const CycleStatus = S.Literals([
  "pending",
  "instruction_requested",
  "awaiting_approval",
  "in_progress",
  "awaiting_review",
  "remedials_raised",
  "completed_remedials_raised",
  "complete",
  "cancelled",
])
export type CycleStatus = typeof CycleStatus.Type
export const defectCodes = [
  "C1",
  "C2",
  "FI",
  "C3",
  "ID",
  "AR",
  "NCS",
  "FRA_HIGH",
  "FRA_INTOLERABLE",
  "CONDITION_BREACH",
  "FAULTY",
] as const
export const DefectCode = S.Literals(defectCodes)
export type DefectCode = typeof DefectCode.Type
export const Exemption = S.Struct({
  ownerPartyId: Identifier,
  registerRef: Identifier,
  exemptionType: MeesExemptionType,
  registeredOn: CalendarDay,
  expiresOn: CalendarDay,
})
const Rating = S.Int.check(S.isBetween({ minimum: 1, maximum: 100 }))
export const Energy = S.Struct({
  band: EpcBand,
  currentRating: Rating,
  potentialRating: nullable(Rating),
  certificateNumber: S.String.check(S.isPattern(/^\d{20}$/)),
  exemption: nullable(Exemption),
})
export const Licence = S.Struct({
  authority: Identifier,
  licenceNumber: Identifier,
  maxOccupiers: nullable(positive),
  maxHouseholds: nullable(positive),
  conditions: S.String.check(S.isMaxLength(2000)),
})
export const Registration = S.Literals([
  "gas_safe",
  "niceic",
  "napit",
  "hetas",
  "fgas",
  "assessor",
  "other",
])
export const Trade = S.Literals(["general", "plumbing", "gas", "electrical", "solid_fuel", "fgas"])
export const ProgrammeDefinition = S.Struct({
  code: Identifier,
  certificateType: CertificateType,
  label: Identifier,
  isStatutory: S.Boolean,
  scope: S.Literals(["property", "block", "either"]),
  frequencyMonths: positive,
  instructionDays: NonNegative,
  requiresReview: S.Boolean,
  trade: Trade,
  certifications: S.Array(Registration),
  defects: S.Array(DefectCode),
  licensing: S.Boolean,
})
export type ProgrammeDefinition = typeof ProgrammeDefinition.Type

export const FileUpload = S.Struct({
  name: Identifier,
  mediaType: S.Literals(["application/pdf", "image/jpeg", "image/png"]),
  base64: S.NonEmptyString.check(S.isMaxLength(Math.ceil(FILE_LIMIT / 3) * 4)),
})
export type FileUpload = typeof FileUpload.Type
export const Inspection = S.Struct({
  inspectionDate: CalendarDay,
  recommendedDate: nullable(CalendarDay),
  remedialBy: nullable(CalendarDay),
  contractorId: nullable(Identifier),
  registration: nullable(Registration),
  registrationNumber: nullable(Identifier),
  engineerId: nullable(Identifier),
  energy: nullable(Energy),
  licence: nullable(Licence),
  defects: S.Array(DefectCode).check(S.isMaxLength(defectCodes.length)),
  notes: S.String.check(S.isMaxLength(2000)),
})
export type Inspection = typeof Inspection.Type
export const Certificate = S.Struct({
  ...Inspection.fields,
  documentId: Identifier,
  expiry: CalendarDay,
  anniversaryPreserved: S.Boolean,
  uploadedBy: Identifier,
  uploadedAt: Instant,
})
export type Certificate = typeof Certificate.Type
const Attributed = { by: Identifier, at: Instant }
export const NonApplicability = S.Struct({
  ...Attributed,
  reason: S.Literals([
    "no_gas_supply",
    "new_build_eic_exemption",
    "listed_building_epc_exempt",
    "non_hmo_property",
    "not_applicable_other",
  ]),
  note: Reason,
})
export const Review = S.Struct({
  ...Attributed,
  decision: S.Literals(["approved", "rejected", "failed", "resolved"]),
  note: Reason,
})
export const CycleData = S.Struct({
  certificate: nullable(Certificate),
  review: nullable(Review),
  previousVerifiedId: nullable(Identifier),
  deadline: nullable(CalendarDay),
  remedialProofId: nullable(Identifier),
  completionDate: nullable(CalendarDay),
  authorityProof: nullable(S.Struct({ ...Attributed, proof: Reason })),
  cancellationReason: nullable(Reason),
  exemptionInvalidatedAt: nullable(Instant),
  instructionReminderAt: nullable(Instant),
  appointmentDate: nullable(CalendarDay),
  contractorId: nullable(Identifier),
  supplierWarning: S.Boolean,
  approval: S.NullOr(
    S.Struct({
      estimatePence: NonNegative,
      requestedAt: Instant,
      approvedAt: nullable(Instant),
      evidence: nullable(Reason),
    }),
  ),
  licenceApplication: nullable(S.Struct({ reference: Identifier, submittedOn: CalendarDay })),
})
export type CycleData = typeof CycleData.Type
export const ComplianceEvent = S.Struct({
  id: Identifier,
  programmeId: Identifier,
  cycleNumber: positive,
  status: CycleStatus,
  dueDate: CalendarDay,
  instructionDate: CalendarDay,
  data: CycleData,
})
export type ComplianceEvent = typeof ComplianceEvent.Type
export const Programme = S.Struct({
  id: Identifier,
  organisationId: Identifier,
  branchId: Identifier,
  programmeDefId: Identifier,
  propertyId: nullable(Identifier),
  blockId: nullable(Identifier),
  serviceLevel: LettingsServiceLevel,
  walOverridePence: nullable(NonNegative),
  preferredContractorId: nullable(Identifier),
  complianceState: ComplianceState,
  alertBand: AlertBand,
  mostRecentEventId: Identifier,
  mostRecentCompliantEventId: nullable(Identifier),
  currentExpiryDate: nullable(CalendarDay),
  notApplicable: nullable(NonApplicability),
  hseDefenceStatus: S.Literals(["none", "in_progress", "reasonable_steps_evidenced"]),
  paused: S.Boolean,
  version: positive,
})
export type Programme = typeof Programme.Type
export const AccessAttempt = S.Struct({
  attemptedAt: Instant,
  channel: S.Literals([
    "portal_message",
    "email",
    "sms",
    "phone",
    "tracked_letter",
    "contractor_site_visit",
  ]),
  noticeHoursGiven: NonNegative,
  outcome: S.Literals(["no_response", "refused", "no_access_on_site", "rescheduled"]),
  formalNotice: S.Boolean,
})
export const AccessLog = S.Struct({
  ...AccessAttempt.fields,
  eventId: Identifier,
  attemptNumber: positive,
  evidenceId: Identifier,
  actorId: Identifier,
})
export type AccessLog = typeof AccessLog.Type
export const Recipient = S.Struct({ tenancyId: Identifier, partyId: Identifier })
export type Recipient = typeof Recipient.Type
export const TenantService = S.Struct({
  ...Recipient.fields,
  documentId: Identifier,
  servedAt: Instant,
  channel: S.Literals(["email", "resident_portal", "signed_hand_delivery", "tracked_post"]),
  proof: Reason,
})
export const Delivery = S.Struct({
  ...TenantService.fields,
  eventId: Identifier,
  actorId: Identifier,
})
export type Delivery = typeof Delivery.Type
const WorkId = Identifier.check(S.isPattern(/^[a-zA-Z0-9_:.-]+$/), S.isMaxLength(180))
export const oneTarget = <T extends { propertyId: string | null; blockId: string | null }>(
  target: T,
) => (target.propertyId === null) !== (target.blockId === null)
export const WorkIntake = S.Struct({
  branchId: WorkId,
  source: S.Literal("compliance"),
  sourceId: WorkId,
  propertyId: nullable(WorkId),
  blockId: nullable(WorkId),
  title: Identifier,
  description: Reason,
  priority: S.Literals(["emergency", "urgent", "routine_high", "routine_normal", "routine_low"]),
  hazard: S.Literals(["none", "gas_leak", "electrical_hazard", "structural_security"]),
  instruction: S.optionalKey(
    S.Struct({
      contractorId: WorkId,
      trade: Trade,
      authorisedLimitPence: NonNegative.check(S.isLessThanOrEqualTo(1_000_000_000_000)),
    }),
  ),
}).check(S.makeFilter(oneTarget))
export type WorkIntake = typeof WorkIntake.Type
export const WorkRequest = S.Struct({
  sourceId: Identifier,
  eventId: Identifier,
  kind: S.Literals(["planned", "remedial"]),
  status: S.Literals(["queued", "accepted", "completed", "cancelled", "handed_back"]),
  issueId: nullable(Identifier),
  workOrderId: nullable(Identifier),
  completedAt: nullable(Instant),
  completionDocumentId: nullable(Identifier),
  lastError: nullable(S.String),
})
export type WorkRequest = typeof WorkRequest.Type
export const Asset = S.Struct({
  id: Identifier,
  label: S.String,
  branchId: Identifier,
  kind: S.Literals(["property", "block"]),
  archived: S.Boolean,
})
export type Asset = typeof Asset.Type
export const ProgrammeSummary = S.Struct({
  programme: Programme,
  definition: ProgrammeDefinition,
  address: S.String,
  stage: CycleStatus,
  dueDate: CalendarDay,
  instructionDate: CalendarDay,
  deadline: nullable(CalendarDay),
  verified: S.Boolean,
  booked: S.Boolean,
})
export type ProgrammeSummary = typeof ProgrammeSummary.Type
export const CertificateCheck = S.Struct({
  programmeId: Identifier,
  certificateType: CertificateType,
  state: ComplianceState,
  verified: S.Boolean,
  inspectionDate: nullable(CalendarDay),
  expiryDate: nullable(CalendarDay),
  documentId: nullable(Identifier),
  eventId: nullable(Identifier),
})
export type CertificateCheck = typeof CertificateCheck.Type
export const ReadinessInput = S.Struct({
  propertyId: Identifier,
  tenancyId: S.optionalKey(Identifier),
  asOf: S.optionalKey(CalendarDay),
  adultPartyIds: S.optionalKey(S.Array(Identifier)),
})
export type ReadinessInput = typeof ReadinessInput.Type
export const Readiness = S.Struct({
  moveInBlockers: S.Array(S.String),
  lettingBlockers: S.Array(S.String),
  warnings: S.Array(S.String),
  certificates: S.Array(CertificateCheck),
})
export type Readiness = typeof Readiness.Type
export const GrantPurpose = S.Literals(["landlord", "contractor", "tenant", "approval"])
export type GrantPurpose = typeof GrantPurpose.Type
export const ProgrammeDetail = S.Struct({
  summary: ProgrammeSummary,
  events: S.Array(ComplianceEvent),
  deliveries: S.Array(Delivery),
  attempts: S.Array(AccessLog),
  work: S.Array(WorkRequest),
  recipients: S.Array(S.Struct({ ...Recipient.fields, name: S.String })),
  owners: S.Array(S.Struct({ id: Identifier, name: S.String })),
  history: S.Array(
    S.Struct({
      at: Instant,
      actor: nullable(Identifier),
      action: S.String,
      detail: nullable(S.String),
    }),
  ),
  readiness: nullable(Readiness),
})
export type ProgrammeDetail = typeof ProgrammeDetail.Type
