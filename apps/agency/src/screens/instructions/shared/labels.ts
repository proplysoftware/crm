import type {
  ApprovalRule,
  ComplianceHoldStatus,
  DeliveryChannel,
  IdentityOutcome,
  InstructionKind,
  InstructionStatus,
  LaunchGateCode,
  ListingStatus,
  MarketCapability,
  MeesExemptionType,
  NominatedOfficerDecision,
  PackBlockKey,
  ProposalRiskCode,
  ReportStatus,
  RevocationReason,
  SanctionsOutcome,
  SigningChannel,
  TaskKind,
  ValuationType,
  VerificationProviderName,
  VerificationStatus,
  VerificationSubjectRole,
  VerificationUse,
} from "@proply/contracts/appraisal"
import type { StatusTone } from "@proply/ui/components/status-dot"

export type NrlStatus = "uk_resident" | "overseas_exempt" | "overseas_withholding"
export type MarketTarget = "discreet" | "public" | "suspended" | "withdrawn"
export type ResolveAction = "retry" | "approve_edd" | "reject_edd" | "manual_override" | "decline"

export const INSTRUCTION_KIND_LABELS: Record<InstructionKind, string> = {
  sales: "Sales",
  lettings: "Lettings",
}

export const INSTRUCTION_STATUS_META: Record<
  InstructionStatus,
  { label: string; tone: StatusTone }
> = {
  draft: { label: "Draft", tone: "neutral" },
  contract_sent: { label: "Contract sent", tone: "info" },
  owner_checks: { label: "Owner checks", tone: "warning" },
  pre_marketing: { label: "Pre-marketing", tone: "violet" },
  active: { label: "Active", tone: "success" },
  withdrawn: { label: "Withdrawn", tone: "neutral" },
  revoked: { label: "Revoked", tone: "destructive" },
  completed: { label: "Completed", tone: "teal" },
}

export const INSTRUCTION_FLOW: ReadonlyArray<InstructionStatus> = [
  "draft",
  "contract_sent",
  "owner_checks",
  "pre_marketing",
  "active",
]

export const LISTING_STATUS_LABELS: Record<ListingStatus, string> = {
  appraisal: "Appraisal",
  valuation_completed: "Valuation completed",
  not_instructed: "Not instructed",
  let_marketing: "Let, marketing",
  instructed: "Instructed",
  available: "Available",
  under_offer: "Under offer",
  reserved: "Reserved",
  exchanged: "Exchanged",
  under_offer_marketing: "Under offer and marketing",
  sold_stc: "Sold STC",
  let_agreed: "Let agreed",
  completed: "Completed",
  let: "Let",
  suspended: "Suspended",
  withdrawn: "Withdrawn",
  externally_sold: "Sold by another agent",
  externally_let: "Let by another agent",
}

export const SIGNING_CHANNEL_LABELS: Record<SigningChannel, string> = {
  on_premises: "In the branch",
  off_premises: "At the owner's home",
  distance: "Remotely (e-sign link)",
}

export const REVOCATION_REASON_LABELS: Record<RevocationReason, string> = {
  cooling_off_cancellation: "Owner cancelled in cooling-off",
  aml_failed: "Owner checks failed",
  ownership_unverified: "Ownership not verified",
  agency_declined: "Agency declined",
  owner_cancelled_pre_sign: "Owner cancelled before signing",
}

export const NRL_STATUS_LABELS: Record<NrlStatus, string> = {
  uk_resident: "UK resident",
  overseas_exempt: "Overseas, HMRC approval to receive rent gross",
  overseas_withholding: "Overseas, tax withheld from rent",
}

export const MARKET_TARGET_LABELS: Record<MarketTarget, string> = {
  discreet: "Launch discreetly",
  public: "Publish to market",
  suspended: "Suspend",
  withdrawn: "Withdraw",
}

export const LAUNCH_GATE_LABELS: Record<
  LaunchGateCode,
  { title: string; pass: string; fix: string }
> = {
  INSTRUCTION_NOT_SIGNED: {
    title: "Terms of business not signed by every owner",
    pass: "Terms of business signed",
    fix: "Record the signed contract.",
  },
  COOLING_OFF_HOLD_ACTIVE: {
    title: "Owner is still in the 14-day cooling-off period",
    pass: "Cooling-off cleared",
    fix: "Wait until it ends or record a signed early-start request.",
  },
  AML_INCOMPLETE_OWNERS: {
    title: "Not every owner has passed identity and sanctions checks",
    pass: "Every owner checked",
    fix: "Finish the owner checks below.",
  },
  UBO_VERIFICATION_REQUIRED: {
    title: "Company directors or beneficial owners are not verified",
    pass: "Directors and beneficial owners checked",
    fix: "Add and check every director and anyone owning 25% or more.",
  },
  OWNERSHIP_UNVERIFIED: {
    title: "Ownership has not been verified",
    pass: "Ownership verified",
    fix: "Record the Land Registry check or legal authority.",
  },
  LETTINGS_FINANCE_SETUP_INCOMPLETE: {
    title: "Rent collection finance is not set up",
    pass: "Rent collection finance set up",
    fix: "Record bank account, non-resident landlord status and float.",
  },
  MATERIAL_INFO_PART_A_INCOMPLETE: {
    title: "Material information Part A is incomplete",
    pass: "Material information Part A complete",
    fix: "Fill in price, council tax band and tenure details.",
  },
  EPC_MISSING_OR_EXPIRED: {
    title: "No valid EPC",
    pass: "Valid EPC",
    fix: "Upload a current EPC or proof one has been ordered.",
  },
  MEES_BELOW_MINIMUM_BAND_E: {
    title: "EPC is below band E with no registered exemption",
    pass: "EPC band E or above, or exemption registered",
    fix: "Improve the rating or register an exemption before letting.",
  },
  LICENCE_REQUIRED_MISSING: {
    title: "Property licence is required but missing",
    pass: "Licence in place or not needed",
    fix: "Record the licence or the council application receipt.",
  },
  DECANT_HOLD: {
    title: "Decant hold",
    pass: "No decant hold",
    fix: "Resolve the decant before marketing.",
  },
  PROPERTY_ARCHIVED: {
    title: "Property is archived",
    pass: "Property not archived",
    fix: "Restore the property first.",
  },
  COMPLIANCE_HOLD_ACTIVE: {
    title: "Compliance hold",
    pass: "No compliance hold",
    fix: "Marketing is paused until the hold is released.",
  },
  PRIMARY_PHOTO_MISSING: {
    title: "No primary photo",
    pass: "Primary photo chosen",
    fix: "Choose a primary marketing photo.",
  },
}

export const LETTINGS_ONLY_GATES: ReadonlyArray<LaunchGateCode> = [
  "LETTINGS_FINANCE_SETUP_INCOMPLETE",
  "MEES_BELOW_MINIMUM_BAND_E",
]

export const RISK_CODE_LABELS: Record<ProposalRiskCode, string> = {
  OVERVALUE_VS_EVIDENCE: "Recommended figure is well above the comparable evidence",
  THIN_EVIDENCE: "Fewer comparables than the minimum",
  FEE_BELOW_BRANCH_MINIMUM: "Fee is below the branch minimum",
}

export const REPORT_STATUS_LABELS: Record<ReportStatus, string> = {
  draft: "Draft",
  pending_approval: "Waiting for approval",
  approved: "Approved",
  published: "Published",
  superseded: "Superseded",
  revoked: "Revoked",
}

export const TASK_KIND_LABELS: Record<TaskKind, string> = {
  compliance: "Compliance",
  viewing_follow_up: "Viewing follow-up",
  viewing_no_show: "Missed viewing",
  viewing_access: "Viewing access",
  key_security_incident: "Lost keys",
  marketing_review: "Marketing review",
  proposal_follow_up: "Proposal follow-up",
  proposal_unopened: "Proposal not opened",
  proposal_hot: "Hot proposal",
  owner_response: "Owner replied",
  stale_valuation: "Decide: defer or lost",
  deferred_follow_up: "Deferred leg due",
  reapproach: "Re-approach",
  rebook: "Rebook visit",
  review_owner_answers: "Review owner answers",
  approval_request: "Approval request",
  promise: "Promise to owner",
  lettings: "Lettings",
  accounts_review: "Review accounts",
  complaint_review: "Review complaint",
  sales_follow_up: "Sales follow-up",
  verification_chase: "Chase owner check",
  decant: "Decant",
  maintenance_review: "Maintenance review",
  arrears_review: "Rent account review",
  rent_review: "Rent review",
}

export const VALUATION_TYPE_LABELS: Record<ValuationType, string> = {
  sales: "Sales",
  lettings: "Lettings",
  sales_and_lettings: "Sales and lettings",
}

export const SUBJECT_ROLE_LABELS: Record<VerificationSubjectRole, string> = {
  owner: "Owner",
  buyer: "Buyer",
  attorney: "Attorney",
  executor: "Executor",
  director: "Director",
  beneficial_owner: "Beneficial owner",
}

export const PROVIDER_LABELS: Record<VerificationProviderName, string> = {
  manual: "Manual evidence",
  didit: "Didit",
  trustid: "TrustID",
}

export const VERIFICATION_USE_LABELS: Record<VerificationUse, string> = {
  buyer_aml: "Buyer AML",
  owner_aml: "Owner AML",
  right_to_rent: "Right to Rent",
}

export const DELIVERY_CHANNEL_LABELS: Record<DeliveryChannel, string> = {
  email: "Email",
  sms: "Text message",
  copy_link: "Copy link",
}

export const VERIFICATION_STATUS_META: Record<
  VerificationStatus,
  { label: string; tone: StatusTone; restricted: boolean }
> = {
  pending: { label: "Waiting for owner", tone: "neutral", restricted: false },
  in_progress: { label: "In progress", tone: "info", restricted: false },
  passed: { label: "Passed", tone: "success", restricted: false },
  refer: { label: "Needs more evidence", tone: "warning", restricted: false },
  edd_required: { label: "Enhanced checks needed", tone: "orange", restricted: false },
  sanctions_review: { label: "Sanctions review", tone: "warning", restricted: true },
  failed: { label: "Failed", tone: "destructive", restricted: false },
  manual_override: { label: "Passed by override", tone: "success", restricted: false },
  expired: { label: "Expired", tone: "neutral", restricted: false },
}

export const NEUTRAL_REVIEW_LABEL = "Under review"

export const IDENTITY_OUTCOME_LABELS: Record<IdentityOutcome, string> = {
  pending: "Not checked yet",
  passed: "Passed",
  refer: "Needs more evidence",
  failed: "Failed",
}

export const SANCTIONS_OUTCOME_LABELS: Record<SanctionsOutcome, string> = {
  pending: "Not screened yet",
  clear: "Clear",
  possible_match: "Possible match",
  confirmed_match: "Confirmed match",
}

export const RESOLVE_ACTION_LABELS: Record<ResolveAction, string> = {
  retry: "Ask for a retry",
  approve_edd: "Approve enhanced checks",
  reject_edd: "Reject enhanced checks",
  manual_override: "Accept other evidence",
  decline: "Decline",
}

export const HOLD_STATUS_META: Record<ComplianceHoldStatus, { label: string; tone: StatusTone }> = {
  active: { label: "Active", tone: "warning" },
  released: { label: "Released", tone: "success" },
  declined: { label: "Declined", tone: "destructive" },
}

export const OFFICER_DECISION_LABELS: Record<NominatedOfficerDecision, string> = {
  no_grounds: "No grounds, release the hold",
  sar_filed_seek_consent: "SAR filed, seek consent to proceed",
  sar_filed_stop: "SAR filed, do not proceed",
  consent_granted: "Consent granted or periods expired",
  consent_refused: "Consent refused",
}

export const APPROVAL_RULE_LABELS: Record<ApprovalRule, string> = {
  off: "Never",
  always: "Always",
  on_risk: "Only when a risk is flagged",
}

export const PACK_BLOCK_LABELS: Record<PackBlockKey, { label: string; description: string }> = {
  appointment: { label: "Appointment", description: "Date, time and who is coming" },
  valuer: { label: "Your valuer", description: "Photo, bio and qualifications" },
  track_record: { label: "Track record", description: "Agency results near the property" },
  local_market: { label: "Local market", description: "Recent nearby sales and lets" },
  what_we_know: { label: "What we know", description: "EPC, planning and broadband facts" },
  how_we_market: { label: "How we market", description: "Marketing or management copy" },
  help_us_prepare: { label: "Help us prepare", description: "Owner questionnaire and uploads" },
  next_steps: { label: "Next steps", description: "What happens after the visit" },
}

export const MARKET_CAPABILITY_LABELS: Record<MarketCapability, string> = {
  own_market_history: "Own market history",
  geocode: "Geocoding",
  address_lookup: "Address lookup",
  sold_prices: "Sold prices",
  house_price_index: "House price index",
  epc: "EPC data",
  planning_constraints: "Planning constraints",
  broadband_mobile: "Broadband and mobile",
  asking_market: "Asking prices and rents",
  competitor_listings: "Competitor listings",
  council_tax_band: "Council tax band",
}

export const MEES_EXEMPTION_TYPE_LABELS: Record<MeesExemptionType, string> = {
  all_improvements_made: "All relevant improvements made",
  high_cost: "High cost",
  wall_insulation: "Wall insulation",
  third_party_consent: "Third-party consent",
  devaluation: "Devaluation",
  new_landlord_6_month: "New landlord, 6 months",
  listed_building_exempt: "Listed building",
}

export function labelOptions<V extends string>(
  labels: Record<V, string>,
  order: ReadonlyArray<V>,
): Array<{ value: V; label: string }> {
  return order.map((value) => ({ value, label: labels[value] }))
}
