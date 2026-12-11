import type {
  EpcBand,
  GateResult,
  InstructionStatus,
  LaunchGateCode,
  LettingsServiceLevel,
  ListingKind,
  MaterialInfoPartA,
  SigningChannel,
  Tenure,
  VerificationStatus,
  VerificationSubjectRole,
} from "@proply/contracts/appraisal"

import { STATUTORY } from "../config"
import { DAY_MS } from "../../units"
import { addLondonDays, londonDate, londonDayStart, msBetween } from "./dates"
import { ownersCleared } from "./verification"

export const coolingOffEndsAt = (input: {
  readonly signedAt: Date
  readonly channel: SigningChannel
  readonly ownerIsConsumer: boolean
}): Date | null => {
  if (input.channel === "on_premises" || !input.ownerIsConsumer) return null
  const periodDays = Math.round(STATUTORY.coolingOffPeriodMs / DAY_MS)
  return londonDayStart(addLondonDays(londonDate(input.signedAt), periodDays + 1))
}

const LEASEHOLD_TENURES: ReadonlySet<Tenure> = new Set([
  "leasehold",
  "share_of_freehold",
  "leasehold_with_share_of_freehold",
])

const hasText = (value: string | null): boolean => value !== null && value.trim().length > 0

export const materialInfoMissing = (
  kind: ListingKind,
  info: MaterialInfoPartA,
): ReadonlyArray<string> => {
  const missing: Array<string> = []
  const require = (present: boolean, path: keyof MaterialInfoPartA) => {
    if (!present) missing.push(path)
  }
  require(info.priceOrRentPence !== null, "priceOrRentPence")
  require(hasText(info.councilTaxBand), "councilTaxBand")
  if (kind === "sale") {
    require(info.tenure !== null && info.tenure !== "unknown", "tenure")
    if (info.tenure !== null && LEASEHOLD_TENURES.has(info.tenure)) {
      require(info.leaseYearsRemaining !== null, "leaseYearsRemaining")
      require(info.groundRentPence !== null, "groundRentPence")
      require(info.serviceChargePence !== null, "serviceChargePence")
    }
  } else {
    require(info.depositPence !== null, "depositPence")
    require(info.rentFrequency !== null, "rentFrequency")
  }
  return missing
}

export const effectivelyOnMarket = (input: {
  readonly archivedAt: Date | null
  readonly onMarket: boolean
  readonly marketFrom: string | null
  readonly marketTo: string | null
  readonly today: string
}): boolean =>
  input.archivedAt === null &&
  input.onMarket &&
  (input.marketFrom === null || input.today >= input.marketFrom) &&
  (input.marketTo === null || input.today <= input.marketTo)

export interface LaunchGateInput {
  readonly target: "discreet" | "public"
  readonly kind: ListingKind
  readonly now: Date
  readonly signedAt: Date | null
  readonly coolingOffEndsAt: Date | null
  readonly earlyStartWaiverSignedAt: Date | null
  readonly revokedAt: Date | null
  readonly archivedAt: Date | null
  readonly decantHold?: boolean
  readonly complianceHoldActive: boolean
  readonly owners: ReadonlyArray<{ readonly partyId: string; readonly kind: "person" | "company" }>
  readonly requiredSubjects: ReadonlyArray<{
    readonly partyId: string
    readonly subjectRole: VerificationSubjectRole
  }>
  readonly verifications: ReadonlyArray<{
    readonly partyId: string
    readonly status: VerificationStatus
    readonly expiresOn: string | null
  }>
  readonly ownershipVerified: boolean
  readonly serviceLevel: LettingsServiceLevel | null
  readonly financeSetupCompleted: boolean
  readonly materialInfo: MaterialInfoPartA
  readonly epc: {
    readonly band: EpcBand
    readonly currentRating: number
    readonly expiresOn: string | null
  } | null
  readonly epcCommissionedAt: Date | null
  readonly meesExemptionExpiresOn: string | null
  readonly licenceRequired: boolean
  readonly licenceHeld: boolean
  readonly hasPrimaryPhoto: boolean
}

const UBO_ROLES: ReadonlySet<VerificationSubjectRole> = new Set(["director", "beneficial_owner"])
const MEES_FAILING_BANDS: ReadonlySet<EpcBand> = new Set(["F", "G"])
const FINANCE_SERVICE_LEVELS: ReadonlySet<LettingsServiceLevel> = new Set([
  "rent_collection",
  "fully_managed",
])

const notCleared = (partyIds: ReadonlyArray<string>) => `Not cleared: ${partyIds.join(", ")}`

export const evaluateLaunchGates = (input: LaunchGateInput): GateResult => {
  const isPublic = input.target === "public"
  const today = londonDate(input.now)
  const failed: Array<{ readonly code: LaunchGateCode; readonly detail: string }> = []
  const fail = (code: LaunchGateCode, detail: string) => {
    failed.push({ code, detail })
  }

  if (input.revokedAt !== null) {
    fail("INSTRUCTION_NOT_SIGNED", "The instruction has been revoked.")
  } else if (input.signedAt === null) {
    fail("INSTRUCTION_NOT_SIGNED", "The terms of business are not signed by every owner.")
  }

  if (
    isPublic &&
    input.signedAt !== null &&
    input.coolingOffEndsAt !== null &&
    input.earlyStartWaiverSignedAt === null &&
    input.now.getTime() < input.coolingOffEndsAt.getTime()
  ) {
    fail("COOLING_OFF_HOLD_ACTIVE", "The owner's cooling-off period has not ended.")
  }

  const companyPartyIds = new Set(
    input.owners.filter((owner) => owner.kind === "company").map((owner) => owner.partyId),
  )
  const ownerSubjects = [
    ...input.owners
      .filter((owner) => owner.kind === "person")
      .map((owner) => ({ partyId: owner.partyId })),
    ...input.requiredSubjects.filter(
      (subject) => !UBO_ROLES.has(subject.subjectRole) && !companyPartyIds.has(subject.partyId),
    ),
  ]
  const owners = ownersCleared(ownerSubjects, input.verifications, today)
  if (input.owners.length === 0) {
    fail("AML_INCOMPLETE_OWNERS", "No owner is recorded.")
  } else if (!owners.cleared) {
    fail("AML_INCOMPLETE_OWNERS", notCleared(owners.blockingPartyIds))
  }

  const uboSubjects = input.requiredSubjects.filter((subject) => UBO_ROLES.has(subject.subjectRole))
  const ubos = ownersCleared(uboSubjects, input.verifications, today)
  if (companyPartyIds.size > 0 && uboSubjects.length === 0) {
    fail(
      "UBO_VERIFICATION_REQUIRED",
      "No directors or beneficial owners are recorded for the company owner.",
    )
  } else if (!ubos.cleared) {
    fail("UBO_VERIFICATION_REQUIRED", notCleared(ubos.blockingPartyIds))
  }

  if (!input.ownershipVerified) {
    fail("OWNERSHIP_UNVERIFIED", "Ownership or legal authority is not verified.")
  }

  if (
    input.kind === "letting" &&
    input.serviceLevel !== null &&
    FINANCE_SERVICE_LEVELS.has(input.serviceLevel) &&
    !input.financeSetupCompleted
  ) {
    fail(
      "LETTINGS_FINANCE_SETUP_INCOMPLETE",
      "Landlord bank account and tax status are not set up.",
    )
  }

  if (isPublic) {
    const missing = materialInfoMissing(input.kind, input.materialInfo)
    if (missing.length > 0) fail("MATERIAL_INFO_PART_A_INCOMPLETE", missing.join(", "))

    const epc = input.epc
    const epcCurrent = epc !== null && epc.expiresOn !== null && epc.expiresOn > today
    const commissionedRecently =
      input.epcCommissionedAt !== null &&
      msBetween(input.epcCommissionedAt, input.now) >= 0 &&
      msBetween(input.epcCommissionedAt, input.now) <= STATUTORY.epcCommissionGraceMs
    if (!epcCurrent && !(input.kind === "sale" && commissionedRecently)) {
      fail(
        "EPC_MISSING_OR_EXPIRED",
        epc === null
          ? "No EPC is recorded."
          : epc.expiresOn === null
            ? "The EPC expiry date is not recorded."
            : "The EPC has expired.",
      )
    }

    const exemptionActive =
      input.meesExemptionExpiresOn !== null && input.meesExemptionExpiresOn > today
    if (
      input.kind === "letting" &&
      epc !== null &&
      (MEES_FAILING_BANDS.has(epc.band) || epc.currentRating < STATUTORY.meesMinRatingScore) &&
      !exemptionActive
    ) {
      fail("MEES_BELOW_MINIMUM_BAND_E", `EPC band ${epc.band} without an active exemption.`)
    }

    if (input.kind === "letting" && input.licenceRequired && !input.licenceHeld) {
      fail("LICENCE_REQUIRED_MISSING", "No licence or application receipt is recorded.")
    }
  }

  if (input.archivedAt !== null) fail("PROPERTY_ARCHIVED", "Restore the property before marketing.")
  if (input.decantHold) fail("DECANT_HOLD", "Resolve the decant hold before marketing.")
  if (input.complianceHoldActive) fail("COMPLIANCE_HOLD_ACTIVE", "A compliance hold is active.")
  if (isPublic && !input.hasPrimaryPhoto) fail("PRIMARY_PHOTO_MISSING", "Add a primary photo.")

  return { passed: failed.length === 0, failed }
}

export const instructionStatusFor = (input: {
  readonly revokedAt: Date | null
  readonly completed: boolean
  readonly withdrawn: boolean
  readonly signedAt: Date | null
  readonly contractSent: boolean
  readonly ownerComplianceClearedAt: Date | null
  readonly listingLaunched: boolean
}): InstructionStatus => {
  if (input.revokedAt !== null) return "revoked"
  if (input.completed) return "completed"
  if (input.withdrawn) return "withdrawn"
  if (input.listingLaunched) return "active"
  if (input.ownerComplianceClearedAt !== null) return "pre_marketing"
  if (input.signedAt !== null) return "owner_checks"
  if (input.contractSent) return "contract_sent"
  return "draft"
}
