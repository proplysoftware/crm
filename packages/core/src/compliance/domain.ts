import type {
  AccessLog,
  AlertBand,
  Certificate,
  ComplianceEvent,
  ComplianceState,
  DefectCode,
  Inspection,
  Programme,
  ProgrammeDefinition,
} from "@proply/contracts/compliance"
import type { EpcBand } from "@proply/contracts/appraisal"
import { addLondonDays, addLondonMonths, londonDate } from "../appraisal/domain/dates"
import { COMPLIANCE_CONFIG as C } from "./config"

const earlier = (a: string, b: string | null) => (b !== null && b < a ? b : a)
export const cp12Expiry = (inspection: string, previous: string | null) => {
  const anniversaryPreserved =
    previous !== null &&
    inspection >= addLondonMonths(previous, -C.gasWindowMonths) &&
    inspection <= previous
  return {
    expiry: addLondonMonths(anniversaryPreserved ? previous : inspection, C.gasMonths),
    anniversaryPreserved,
  }
}
export const eicrExpiry = (inspection: string, recommended: string | null) =>
  earlier(addLondonMonths(inspection, C.electricalMonths), recommended)
export const mandatoryDefects = (codes: readonly DefectCode[]) => [
  ...new Set(codes.filter((code) => code !== "C3" && code !== "NCS")),
]
export const deliveryDeadline = (inspection: string, start: string, opening: boolean) =>
  opening || inspection < start ? start : addLondonDays(inspection, C.deliveryDays)
export const remedialDeadline = (
  inspection: string,
  codes: readonly DefectCode[],
  specified: string | null,
) =>
  earlier(
    addLondonDays(inspection, codes.includes("ID") ? C.immediateDays : C.remedialDays),
    specified,
  )
export const exemptionExpiry = (
  expiry: string,
  band: EpcBand,
  exemption: { readonly ownerPartyId: string; readonly expiresOn: string } | null,
  ownerIds: readonly string[],
) => {
  if (band <= C.minimumBand) return expiry
  return exemption !== null && ownerIds.includes(exemption.ownerPartyId)
    ? earlier(expiry, exemption.expiresOn)
    : null
}
export const alertBand = (today: string, expiry: string | null): AlertBand => {
  if (expiry === null) return "none"
  if (expiry < today) return "overdue"
  const [warning, urgent, critical] = C.thresholds
  if (expiry <= addLondonDays(today, critical)) return "days_14"
  if (expiry <= addLondonDays(today, urgent)) return "days_30"
  return expiry <= addLondonDays(today, warning) ? "days_60" : "none"
}
export const effectiveExpiry = (
  certificate: Certificate,
  owners: readonly string[],
  invalidated: boolean,
) => {
  const energy = certificate.energy
  if (!energy) return certificate.expiry
  return exemptionExpiry(
    certificate.expiry,
    energy.band,
    invalidated ? null : energy.exemption,
    owners,
  )
}
export const inspectionExpiry = (
  def: ProgrammeDefinition,
  input: Inspection,
  previous: string | null,
) => {
  const day = input.inspectionDate
  if (def.certificateType === "gas_safety_cp12") return cp12Expiry(day, previous)
  const expiry =
    def.certificateType === "electrical_eicr" || def.certificateType === "electrical_eic"
      ? eicrExpiry(day, input.recommendedDate)
      : def.licensing && input.recommendedDate
        ? input.recommendedDate
        : earlier(addLondonMonths(day, def.frequencyMonths), input.recommendedDate)
  return { expiry, anniversaryPreserved: false }
}
export function invalidInspection(
  def: ProgrammeDefinition,
  input: Inspection,
  today: string,
  owners: readonly string[],
) {
  const {
    inspectionDate,
    defects,
    energy,
    licence,
    recommendedDate,
    remedialBy,
    registration,
    registrationNumber,
  } = input
  if (inspectionDate > today) return "Inspection date cannot be in the future."
  if (recommendedDate && recommendedDate <= inspectionDate)
    return "The next check must follow the inspection."
  if (remedialBy && (remedialBy < inspectionDate || mandatoryDefects(defects).length === 0))
    return "Provide a deadline only for required remedial work, on or after inspection."
  if (defects.some((code) => !def.defects.includes(code)))
    return "These defects do not apply to this inspection."
  if (
    def.certifications.length &&
    (!registration || !def.certifications.includes(registration) || !registrationNumber)
  )
    return "Provide the required registration and reference."
  if (def.trade === "gas" && !input.engineerId) return "Provide the gas engineer licence ID."
  if (def.licensing !== Boolean(licence) || (def.licensing && !recommendedDate))
    return "Check the licence details and council expiry date."
  if ((def.certificateType === "epc") !== Boolean(energy)) return "Check the EPC details."
  if (energy) {
    const derived = Object.entries(C.epcThresholds).find(
      ([, score]) => energy.currentRating >= score,
    )?.[0]
    if (derived !== energy.band) return "The EPC score and band do not match."
    const exemption = energy.exemption
    if (exemption) {
      const max =
        exemption.exemptionType === "new_landlord_6_month" ? C.temporaryMonths : C.exemptionMonths
      if (
        exemption.exemptionType === "listed_building_exempt" ||
        !owners.includes(exemption.ownerPartyId) ||
        exemption.registeredOn > today ||
        exemption.expiresOn <= exemption.registeredOn ||
        exemption.expiresOn > addLondonMonths(exemption.registeredOn, max)
      )
        return "Check the PRS exemption, current owner and registration dates."
    }
  }
  return null
}
export const hasRemedials = (event: ComplianceEvent) =>
  event.status === "remedials_raised" || event.status === "completed_remedials_raised"
export const hasUnresolvedDefects = (event: ComplianceEvent) =>
  hasRemedials(event) ||
  (["awaiting_review", "in_progress"].includes(event.status) &&
    mandatoryDefects(event.data.certificate?.defects ?? []).length > 0)
export const openForUpload = (event: ComplianceEvent) =>
  ["pending", "instruction_requested", "awaiting_approval", "in_progress"].includes(event.status)
export function assess(
  programme: Programme,
  current: ComplianceEvent,
  verified: ComplianceEvent | null,
  owners: readonly string[],
  today: string,
) {
  const cert = verified?.data.certificate
  const expiry = cert
    ? effectiveExpiry(cert, owners, Boolean(verified?.data.exemptionInvalidatedAt))
    : null
  const booked = current.status === "in_progress" && current.data.contractorId !== null
  const failed = hasUnresolvedDefects(current)
  const due = failed ? current.data.deadline : expiry
  const missed = !cert && !programme.notApplicable && current.dueDate < today
  const band = !failed && ((cert && !expiry) || missed) ? "overdue" : alertBand(today, due)
  const isVerified = Boolean(
    cert &&
    verified?.status === "complete" &&
    cert.inspectionDate <= today &&
    expiry &&
    expiry >= today &&
    !failed &&
    !programme.notApplicable,
  )
  let state: ComplianceState = "missing"
  if (programme.notApplicable) state = "not_applicable"
  else if (band === "overdue") state = "expired"
  else if (failed) state = "remedial_required"
  else if (booked) state = "booked"
  else if (isVerified) state = band === "none" ? "valid" : "expiring_soon"
  return {
    complianceState: state,
    currentExpiryDate: expiry,
    alertBand: band,
    verified: isVerified,
    booked,
  }
}
export function evidenced(attempts: readonly AccessLog[], expiry: string) {
  const valid = attempts.filter(
    (attempt) =>
      londonDate(new Date(attempt.attemptedAt)) <= expiry &&
      attempt.outcome !== "rescheduled" &&
      (attempt.channel !== "contractor_site_visit" || attempt.noticeHoursGiven >= C.noticeHours),
  )
  return (
    new Set(valid.map((attempt) => londonDate(new Date(attempt.attemptedAt)))).size >= C.attempts &&
    new Set(valid.map((attempt) => attempt.channel)).size > 1 &&
    valid.some((attempt) => attempt.formalNotice && attempt.channel === "tracked_letter")
  )
}
