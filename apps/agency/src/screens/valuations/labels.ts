import type {
  AppointmentStatus,
  CertificateStatus,
  Condition,
  ConsentStatus,
  DeliveryChannel,
  EpcBand,
  FeeType,
  Furnishing,
  InstructionStatus,
  LaunchGateCode,
  LeadSource,
  LegKind,
  LegStatus,
  LettingsServiceLevel,
  LicensingRequirement,
  LostReason,
  MarketSource,
  MoveReason,
  NoShowReason,
  Occupancy,
  OnwardPosition,
  OverallOutcome,
  OwnerResponse,
  PackBlockKey,
  PackStatus,
  PriceQualifier,
  PropertyType,
  ProposalRiskCode,
  RentFrequency,
  ReportMode,
  ReportStatus,
  Residence,
  SalesAgencyType,
  Tenure,
  ValuationType,
  VatType,
  VerificationSubjectRole,
} from "@proply/contracts/appraisal"
import type { AppraisalOption } from "@proply/ui/components/appraisal-option-select"
import type { StatusTone } from "@proply/ui/components/status-dot"

export interface ToneLabel {
  label: string
  tone: StatusTone
}

export function optionsOf<T extends string>(
  labels: Record<T, string>,
  order: ReadonlyArray<T>,
): AppraisalOption<T>[] {
  return order.map((value) => ({ value, label: labels[value] }))
}

export const VALUATION_TYPE_LABELS: Record<ValuationType, string> = {
  sales: "Sales",
  lettings: "Lettings",
  sales_and_lettings: "Sales and lettings",
}

export const LEG_KIND_LABELS: Record<LegKind, string> = {
  sales: "Sales",
  lettings: "Lettings",
}

export const APPOINTMENT_STATUS_META: Record<AppointmentStatus, ToneLabel> = {
  provisional: { label: "Provisional", tone: "warning" },
  booked: { label: "Booked", tone: "info" },
  completed: { label: "Completed", tone: "success" },
  not_attended: { label: "Not attended", tone: "orange" },
  cancelled: { label: "Cancelled", tone: "neutral" },
}

export const OUTCOME_META: Record<OverallOutcome, ToneLabel> = {
  open: { label: "Open", tone: "neutral" },
  awaiting_response: { label: "Awaiting response", tone: "info" },
  instructed_sales: { label: "Instructed sales", tone: "success" },
  instructed_lettings: { label: "Instructed lettings", tone: "success" },
  instructed_both: { label: "Instructed both", tone: "success" },
  partially_instructed: { label: "Partly instructed", tone: "teal" },
  lost: { label: "Lost", tone: "destructive" },
  deferred: { label: "Deferred", tone: "warning" },
  cancelled: { label: "Cancelled", tone: "neutral" },
}

export const LEG_STATUS_META: Record<LegStatus, ToneLabel> = {
  pending: { label: "Pending", tone: "neutral" },
  completed: { label: "Figures ready", tone: "info" },
  awaiting_response: { label: "Awaiting response", tone: "violet" },
  instructed: { label: "Instructed", tone: "success" },
  lost: { label: "Lost", tone: "destructive" },
  deferred: { label: "Deferred", tone: "warning" },
  cancelled: { label: "Cancelled", tone: "neutral" },
}

export const PACK_STATUS_META: Record<PackStatus, ToneLabel> = {
  draft: { label: "Draft", tone: "neutral" },
  sent: { label: "Sent", tone: "info" },
  viewed: { label: "Viewed", tone: "violet" },
  engaged: { label: "Answers in", tone: "success" },
  superseded: { label: "Superseded", tone: "neutral" },
  revoked: { label: "Revoked", tone: "destructive" },
}

export const REPORT_STATUS_META: Record<ReportStatus, ToneLabel> = {
  draft: { label: "Draft", tone: "neutral" },
  pending_approval: { label: "Awaiting approval", tone: "warning" },
  approved: { label: "Approved", tone: "info" },
  published: { label: "Published", tone: "success" },
  superseded: { label: "Superseded", tone: "neutral" },
  revoked: { label: "Revoked", tone: "destructive" },
}

export const NO_SHOW_REASON_LABELS: Record<NoShowReason, string> = {
  owner_no_show: "Owner did not show",
  no_access: "No access (keys or key holder missing)",
  tenant_refused_access: "Tenant refused access",
  owner_cancelled_late: "Owner cancelled late",
  wrong_address_or_time: "Wrong address or time",
}

export const LOST_REASON_LABELS: Record<LostReason, string> = {
  chose_competitor: "Chose another agent",
  fee_too_high: "Fee too high",
  valuation_too_low: "Valuation too low",
  not_moving: "Not moving",
  sold_privately: "Sold or let privately",
  unresponsive: "Unresponsive",
  other: "Other",
}

export const LEAD_SOURCE_LABELS: Record<LeadSource, string> = {
  website: "Website",
  portal: "Portal",
  phone: "Phone",
  walk_in: "Walk-in",
  referral: "Referral",
  canvassing: "Canvassing",
  competitor_signal: "Competitor signal",
  past_valuation: "Past valuation",
  other: "Other",
}

export const MOVE_REASON_LABELS: Record<MoveReason, string> = {
  inherited: "Inherited",
  probate: "Probate",
  repossession: "Repossession",
  relocating: "Relocating",
  upsizing: "Upsizing",
  downsizing: "Downsizing",
  lifestyle: "Lifestyle",
  investor: "Investor",
  separation: "Separation",
  moving_with_partner: "Moving in with partner",
  self_managed: "Was self-managing",
  other_agent: "Leaving another agent",
  new_rental: "New rental",
  other: "Other",
}

export const PROPERTY_TYPE_LABELS: Record<PropertyType, string> = {
  detached: "Detached",
  semi_detached: "Semi-detached",
  terraced: "Terraced",
  end_terrace: "End terrace",
  flat: "Flat",
  maisonette: "Maisonette",
  bungalow: "Bungalow",
  cottage: "Cottage",
  land: "Land",
  other: "Other",
}

export const TENURE_LABELS: Record<Tenure, string> = {
  freehold: "Freehold",
  leasehold: "Leasehold",
  share_of_freehold: "Share of freehold",
  leasehold_with_share_of_freehold: "Leasehold with share of freehold",
  flying_freehold: "Flying freehold",
  commonhold: "Commonhold",
  unknown: "Unknown",
}

export const SALES_AGENCY_TYPE_LABELS: Record<SalesAgencyType, string> = {
  sole: "Sole agency",
  joint_sole: "Joint sole agency",
  multi_agency: "Multi-agency",
  auction: "Auction",
}

export const SERVICE_LEVEL_LABELS: Record<LettingsServiceLevel, string> = {
  let_only: "Let only",
  rent_collection: "Rent collection",
  fully_managed: "Fully managed",
}

export const FEE_TYPE_LABELS: Record<FeeType, string> = {
  percentage: "Percentage",
  fixed: "Fixed fee",
}

export const VAT_LABELS: Record<VatType, string> = {
  exc_vat: "Excluding VAT",
  inc_vat: "Including VAT",
}

export const VAT_SHORT_LABELS: Record<VatType, string> = {
  exc_vat: "exc VAT",
  inc_vat: "inc VAT",
}

export const RENT_FREQUENCY_LABELS: Record<RentFrequency, string> = {
  monthly: "Per month",
  weekly: "Per week",
  four_weekly: "Per 4 weeks",
}

export const FURNISHING_LABELS: Record<Furnishing, string> = {
  furnished: "Furnished",
  part_furnished: "Part furnished",
  unfurnished: "Unfurnished",
  flexible: "Flexible",
}

export const PRICE_QUALIFIER_LABELS: Record<PriceQualifier, string> = {
  none: "None",
  asking_price: "Asking price",
  poa: "Price on application",
  guide_price: "Guide price",
  fixed_price: "Fixed price",
  oieo: "Offers in excess of",
  oiro: "Offers in the region of",
  from: "From",
  sale_by_tender: "Sale by tender",
  shared_ownership: "Shared ownership",
}

export const CONDITION_LABELS: Record<Condition, string> = {
  needs_modernisation: "Needs modernisation",
  fair: "Fair",
  good: "Good",
  excellent: "Excellent",
}

export const ONWARD_POSITION_LABELS: Record<OnwardPosition, string> = {
  not_looking: "Not looking yet",
  looking: "Looking",
  offer_accepted: "Offer accepted",
  not_applicable: "Not applicable",
}

export const CERTIFICATE_STATUS_LABELS: Record<CertificateStatus, string> = {
  valid: "Valid",
  expired: "Expired",
  missing: "Missing",
  unknown: "Unknown",
  not_applicable: "Not applicable",
}

export const CONSENT_STATUS_LABELS: Record<ConsentStatus, string> = {
  not_needed: "Not needed",
  needed: "Needed",
  obtained: "Obtained",
  unknown: "Unknown",
}

export const OCCUPANCY_LABELS: Record<Occupancy, string> = {
  vacant: "Vacant",
  owner_occupied: "Owner occupied",
  tenanted: "Tenanted",
}

export const RESIDENCE_LABELS: Record<Residence, string> = {
  uk: "UK",
  overseas: "Overseas",
  unknown: "Unknown",
}

export const LICENSING_LABELS: Record<LicensingRequirement, string> = {
  not_required: "Not required",
  unknown: "Unknown",
  mandatory_hmo: "Mandatory HMO",
  additional: "Additional",
  selective: "Selective",
}

export const EPC_BAND_LABELS: Record<EpcBand, string> = {
  A: "A",
  B: "B",
  C: "C",
  D: "D",
  E: "E",
  F: "F",
  G: "G",
}

export const DELIVERY_CHANNEL_LABELS: Record<DeliveryChannel, string> = {
  email: "Email",
  sms: "Text message",
  copy_link: "Copy link only",
}

export const REPORT_MODE_LABELS: Record<ReportMode, string> = {
  sales: "Sales only",
  lettings: "Lettings only",
  separate: "Separate sales and lettings",
  combined: "Combined sell or let",
}

export const RISK_CODE_LABELS: Record<ProposalRiskCode, string> = {
  OVERVALUE_VS_EVIDENCE: "Figure is above the adjusted comparable range",
  THIN_EVIDENCE: "Fewer comparables than the minimum",
  FEE_BELOW_BRANCH_MINIMUM: "Fee is below the branch minimum",
}

export const OWNER_RESPONSE_META: Record<OwnerResponse, ToneLabel> = {
  interested: { label: "Wants to proceed", tone: "success" },
  has_questions: { label: "Has questions", tone: "info" },
  not_now: { label: "Not right now", tone: "warning" },
  declined: { label: "No thanks", tone: "destructive" },
}

export const MARKET_SOURCE_LABELS: Record<MarketSource, string> = {
  agency_completed: "Our completions",
  hmlr_ppd: "Land Registry",
  provider: "Data provider",
  manual: "Manual",
}

export const SUBJECT_ROLE_LABELS: Record<VerificationSubjectRole, string> = {
  owner: "Owner",
  buyer: "Buyer",
  attorney: "Attorney",
  executor: "Executor",
  director: "Director",
  beneficial_owner: "Beneficial owner",
}

export const PACK_BLOCK_LABELS: Record<PackBlockKey, string> = {
  appointment: "Appointment",
  valuer: "Your valuer",
  track_record: "Track record",
  local_market: "Local market",
  what_we_know: "What we know",
  how_we_market: "How we market",
  help_us_prepare: "Help us prepare",
  next_steps: "What happens next",
}

export const INSTRUCTION_STATUS_LABELS: Record<InstructionStatus, string> = {
  draft: "Draft",
  contract_sent: "Contract sent",
  owner_checks: "Owner checks",
  pre_marketing: "Pre-marketing",
  active: "Active",
  withdrawn: "Withdrawn",
  revoked: "Revoked",
  completed: "Completed",
}

export const LAUNCH_GATE_LABELS: Record<LaunchGateCode, string> = {
  INSTRUCTION_NOT_SIGNED: "Terms of business not signed",
  COOLING_OFF_HOLD_ACTIVE: "Cooling-off period active",
  AML_INCOMPLETE_OWNERS: "Owner AML checks incomplete",
  UBO_VERIFICATION_REQUIRED: "Beneficial owner checks needed",
  OWNERSHIP_UNVERIFIED: "Ownership not verified",
  LETTINGS_FINANCE_SETUP_INCOMPLETE: "Lettings finance setup incomplete",
  MATERIAL_INFO_PART_A_INCOMPLETE: "Material information incomplete",
  EPC_MISSING_OR_EXPIRED: "EPC missing or expired",
  MEES_BELOW_MINIMUM_BAND_E: "EPC below band E",
  LICENCE_REQUIRED_MISSING: "Licence required",
  DECANT_HOLD: "Decant hold",
  PROPERTY_ARCHIVED: "Property archived",
  COMPLIANCE_HOLD_ACTIVE: "Compliance hold active",
  PRIMARY_PHOTO_MISSING: "Primary photo missing",
}

export const OWNER_PRIORITY_LABELS: Record<
  "price" | "speed" | "certainty" | "low_involvement",
  string
> = {
  price: "Price",
  speed: "Speed",
  certainty: "Certainty",
  low_involvement: "Low involvement",
}
