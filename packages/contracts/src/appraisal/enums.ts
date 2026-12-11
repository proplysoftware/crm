import { Schema } from "effect"

export const StaffRole = Schema.Literals([
  "admin",
  "manager",
  "negotiator",
  "valuer",
  "accounts",
  "property_manager",
])
export type StaffRole = typeof StaffRole.Type

export const StaffPermission = Schema.Literals([
  "nominated_officer",
  "approve_proposals",
  "read:viewings",
  "write:viewings",
  "read:diary",
  "write:keys",
  "write:sales_offers",
  "write:lettings_offers",
])
export type StaffPermission = typeof StaffPermission.Type

export const ValuationType = Schema.Literals(["sales", "lettings", "sales_and_lettings"])
export type ValuationType = typeof ValuationType.Type

export const LegKind = Schema.Literals(["sales", "lettings"])
export type LegKind = typeof LegKind.Type

export const AppointmentStatus = Schema.Literals([
  "provisional",
  "booked",
  "completed",
  "not_attended",
  "cancelled",
])
export type AppointmentStatus = typeof AppointmentStatus.Type

export const NoShowReason = Schema.Literals([
  "owner_no_show",
  "no_access",
  "tenant_refused_access",
  "owner_cancelled_late",
  "wrong_address_or_time",
])
export type NoShowReason = typeof NoShowReason.Type

export const LegStatus = Schema.Literals([
  "pending",
  "completed",
  "awaiting_response",
  "instructed",
  "lost",
  "deferred",
  "cancelled",
])
export type LegStatus = typeof LegStatus.Type

export const OverallOutcome = Schema.Literals([
  "open",
  "awaiting_response",
  "instructed_sales",
  "instructed_lettings",
  "instructed_both",
  "partially_instructed",
  "lost",
  "deferred",
  "cancelled",
])
export type OverallOutcome = typeof OverallOutcome.Type

export const MoveReason = Schema.Literals([
  "inherited",
  "probate",
  "repossession",
  "relocating",
  "upsizing",
  "downsizing",
  "lifestyle",
  "investor",
  "separation",
  "moving_with_partner",
  "self_managed",
  "other_agent",
  "new_rental",
  "other",
])
export type MoveReason = typeof MoveReason.Type

export const LeadSource = Schema.Literals([
  "website",
  "portal",
  "phone",
  "walk_in",
  "referral",
  "canvassing",
  "competitor_signal",
  "past_valuation",
  "other",
])
export type LeadSource = typeof LeadSource.Type

export const SalesAgencyType = Schema.Literals(["sole", "joint_sole", "multi_agency", "auction"])
export type SalesAgencyType = typeof SalesAgencyType.Type

export const LettingsServiceLevel = Schema.Literals([
  "let_only",
  "rent_collection",
  "fully_managed",
])
export type LettingsServiceLevel = typeof LettingsServiceLevel.Type

export const FeeType = Schema.Literals(["percentage", "fixed"])
export type FeeType = typeof FeeType.Type

export const VatType = Schema.Literals(["exc_vat", "inc_vat"])
export type VatType = typeof VatType.Type

export const RentFrequency = Schema.Literals(["monthly", "weekly", "four_weekly"])
export type RentFrequency = typeof RentFrequency.Type

export const Furnishing = Schema.Literals([
  "furnished",
  "part_furnished",
  "unfurnished",
  "flexible",
])
export type Furnishing = typeof Furnishing.Type

export const PriceQualifier = Schema.Literals([
  "none",
  "asking_price",
  "poa",
  "guide_price",
  "fixed_price",
  "oieo",
  "oiro",
  "from",
  "sale_by_tender",
  "shared_ownership",
])
export type PriceQualifier = typeof PriceQualifier.Type

export const Tenure = Schema.Literals([
  "freehold",
  "leasehold",
  "share_of_freehold",
  "leasehold_with_share_of_freehold",
  "flying_freehold",
  "commonhold",
  "unknown",
])
export type Tenure = typeof Tenure.Type

export const PropertyType = Schema.Literals([
  "detached",
  "semi_detached",
  "terraced",
  "end_terrace",
  "flat",
  "maisonette",
  "bungalow",
  "cottage",
  "land",
  "other",
])
export type PropertyType = typeof PropertyType.Type

export const Condition = Schema.Literals(["needs_modernisation", "fair", "good", "excellent"])
export type Condition = typeof Condition.Type

export const OnwardPosition = Schema.Literals([
  "not_looking",
  "looking",
  "offer_accepted",
  "not_applicable",
])
export type OnwardPosition = typeof OnwardPosition.Type

export const FactProvenance = Schema.Literals(["owner_stated", "valuer_confirmed", "corrected"])
export type FactProvenance = typeof FactProvenance.Type

export const CertificateStatus = Schema.Literals([
  "valid",
  "expired",
  "missing",
  "unknown",
  "not_applicable",
])
export type CertificateStatus = typeof CertificateStatus.Type

export const LicensingRequirement = Schema.Literals([
  "not_required",
  "unknown",
  "mandatory_hmo",
  "additional",
  "selective",
])
export type LicensingRequirement = typeof LicensingRequirement.Type

export const ConsentStatus = Schema.Literals(["not_needed", "needed", "obtained", "unknown"])
export type ConsentStatus = typeof ConsentStatus.Type

export const Occupancy = Schema.Literals(["vacant", "owner_occupied", "tenanted"])
export type Occupancy = typeof Occupancy.Type

export const Residence = Schema.Literals(["uk", "overseas", "unknown"])
export type Residence = typeof Residence.Type

export const EpcBand = Schema.Literals(["A", "B", "C", "D", "E", "F", "G"])
export type EpcBand = typeof EpcBand.Type

export const MeesExemptionType = Schema.Literals([
  "all_improvements_made",
  "high_cost",
  "wall_insulation",
  "third_party_consent",
  "devaluation",
  "new_landlord_6_month",
  "listed_building_exempt",
])
export type MeesExemptionType = typeof MeesExemptionType.Type

export const PackStatus = Schema.Literals([
  "draft",
  "sent",
  "viewed",
  "engaged",
  "superseded",
  "revoked",
])
export type PackStatus = typeof PackStatus.Type

export const DeliveryChannel = Schema.Literals(["email", "sms", "copy_link"])
export type DeliveryChannel = typeof DeliveryChannel.Type

export const ReportMode = Schema.Literals(["sales", "lettings", "separate", "combined"])
export type ReportMode = typeof ReportMode.Type

export const ReportStatus = Schema.Literals([
  "draft",
  "pending_approval",
  "approved",
  "published",
  "superseded",
  "revoked",
])
export type ReportStatus = typeof ReportStatus.Type

export const ApprovalRule = Schema.Literals(["off", "always", "on_risk"])
export type ApprovalRule = typeof ApprovalRule.Type

export const ProposalRiskCode = Schema.Literals([
  "OVERVALUE_VS_EVIDENCE",
  "THIN_EVIDENCE",
  "FEE_BELOW_BRANCH_MINIMUM",
])
export type ProposalRiskCode = typeof ProposalRiskCode.Type

export const OwnerResponse = Schema.Literals(["interested", "has_questions", "not_now", "declined"])
export type OwnerResponse = typeof OwnerResponse.Type

export const LostReason = Schema.Literals([
  "chose_competitor",
  "fee_too_high",
  "valuation_too_low",
  "not_moving",
  "sold_privately",
  "unresponsive",
  "other",
])
export type LostReason = typeof LostReason.Type

export const MarketSource = Schema.Literals(["agency_completed", "hmlr_ppd", "provider", "manual"])
export type MarketSource = typeof MarketSource.Type

export const TransactionKind = Schema.Literals(["sold", "let"])
export type TransactionKind = typeof TransactionKind.Type

export const MarketCapability = Schema.Literals([
  "own_market_history",
  "geocode",
  "address_lookup",
  "sold_prices",
  "house_price_index",
  "epc",
  "planning_constraints",
  "broadband_mobile",
  "asking_market",
  "competitor_listings",
  "council_tax_band",
])
export type MarketCapability = typeof MarketCapability.Type

export const VerificationProviderName = Schema.Literals(["manual", "didit", "trustid"])
export type VerificationProviderName = typeof VerificationProviderName.Type

export const VerificationUse = Schema.Literals(["buyer_aml", "owner_aml", "right_to_rent"])
export type VerificationUse = typeof VerificationUse.Type

export const VerificationSubjectRole = Schema.Literals([
  "owner",
  "buyer",
  "attorney",
  "executor",
  "director",
  "beneficial_owner",
])
export type VerificationSubjectRole = typeof VerificationSubjectRole.Type

export const IdentityOutcome = Schema.Literals(["pending", "passed", "refer", "failed"])
export type IdentityOutcome = typeof IdentityOutcome.Type

export const SanctionsOutcome = Schema.Literals([
  "pending",
  "clear",
  "possible_match",
  "confirmed_match",
])
export type SanctionsOutcome = typeof SanctionsOutcome.Type

export const VerificationStatus = Schema.Literals([
  "pending",
  "in_progress",
  "passed",
  "refer",
  "edd_required",
  "sanctions_review",
  "failed",
  "manual_override",
  "expired",
])
export type VerificationStatus = typeof VerificationStatus.Type

export const ComplianceHoldStatus = Schema.Literals(["active", "released", "declined"])
export type ComplianceHoldStatus = typeof ComplianceHoldStatus.Type

export const NominatedOfficerDecision = Schema.Literals([
  "no_grounds",
  "sar_filed_seek_consent",
  "sar_filed_stop",
  "consent_granted",
  "consent_refused",
])
export type NominatedOfficerDecision = typeof NominatedOfficerDecision.Type

export const InstructionKind = Schema.Literals(["sales", "lettings"])
export type InstructionKind = typeof InstructionKind.Type

export const InstructionStatus = Schema.Literals([
  "draft",
  "contract_sent",
  "owner_checks",
  "pre_marketing",
  "active",
  "withdrawn",
  "revoked",
  "completed",
])
export type InstructionStatus = typeof InstructionStatus.Type

export const SigningChannel = Schema.Literals(["on_premises", "off_premises", "distance"])
export type SigningChannel = typeof SigningChannel.Type

export const RevocationReason = Schema.Literals([
  "cooling_off_cancellation",
  "aml_failed",
  "ownership_unverified",
  "agency_declined",
  "owner_cancelled_pre_sign",
])
export type RevocationReason = typeof RevocationReason.Type

export const ListingKind = Schema.Literals(["sale", "letting"])
export type ListingKind = typeof ListingKind.Type

export const ListingStatus = Schema.Literals([
  "appraisal",
  "valuation_completed",
  "not_instructed",
  "let_marketing",
  "instructed",
  "available",
  "under_offer",
  "reserved",
  "exchanged",
  "under_offer_marketing",
  "sold_stc",
  "let_agreed",
  "completed",
  "let",
  "suspended",
  "withdrawn",
  "externally_sold",
  "externally_let",
])
export type ListingStatus = typeof ListingStatus.Type

export const LaunchGateCode = Schema.Literals([
  "INSTRUCTION_NOT_SIGNED",
  "COOLING_OFF_HOLD_ACTIVE",
  "AML_INCOMPLETE_OWNERS",
  "UBO_VERIFICATION_REQUIRED",
  "OWNERSHIP_UNVERIFIED",
  "LETTINGS_FINANCE_SETUP_INCOMPLETE",
  "MATERIAL_INFO_PART_A_INCOMPLETE",
  "EPC_MISSING_OR_EXPIRED",
  "MEES_BELOW_MINIMUM_BAND_E",
  "LICENCE_REQUIRED_MISSING",
  "DECANT_HOLD",
  "PROPERTY_ARCHIVED",
  "COMPLIANCE_HOLD_ACTIVE",
  "PRIMARY_PHOTO_MISSING",
])
export type LaunchGateCode = typeof LaunchGateCode.Type

export const TaskKind = Schema.Literals([
  "viewing_follow_up",
  "viewing_no_show",
  "viewing_access",
  "key_security_incident",
  "marketing_review",
  "proposal_follow_up",
  "proposal_unopened",
  "proposal_hot",
  "owner_response",
  "stale_valuation",
  "deferred_follow_up",
  "reapproach",
  "rebook",
  "review_owner_answers",
  "approval_request",
  "promise",
  "sales_follow_up",
  "verification_chase",
  "compliance",
  "lettings",
  "accounts_review",
  "complaint_review",
  "decant",
  "maintenance_review",
  "arrears_review",
  "rent_review",
])
export type TaskKind = typeof TaskKind.Type

export const TaskStatus = Schema.Literals(["open", "done", "cancelled"])
export type TaskStatus = typeof TaskStatus.Type
