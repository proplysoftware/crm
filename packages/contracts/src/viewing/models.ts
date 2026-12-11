import { Schema as S } from "effect"
import { Day, Months } from "../lettings/tenancy"
import { OfferAmount, Currency, Funding, SaleDate } from "../sales/models"
import { ListingKind, ListingStatus, RentFrequency, ShortText } from "../appraisal"

export const VIEWING_LIMITS = {
  feedbackChars: 2000,
  lockboxChars: 64,
  tagChars: 64,
  tags: 30,
  noticeHours: 24,
  followUpDays: 2,
  diaryDays: 7,
  maxDiaryDays: 31,
  durationMinutes: 30,
  maxDays: 3650,
} as const
const opt = S.optionalKey
const nullable = S.NullOr
const id = S.NonEmptyString.check(S.isMaxLength(200))
const text = S.String.check(S.isMaxLength(VIEWING_LIMITS.feedbackChars))
const reason = text.check(S.isPattern(/\S/u))
const count = S.Int.check(S.isGreaterThan(0))
const amount = S.Int.check(S.isGreaterThanOrEqualTo(0))
export const feedbackTags = [
  "price_too_high",
  "value_for_money",
  "needs_modernisation",
  "condition",
  "room_sizes",
  "layout",
  "natural_light",
  "outdoor_space",
  "garden_size",
  "parking",
  "lease_length",
  "service_charge",
  "location",
  "location_noise",
  "transport",
  "schools",
  "availability",
  "storage",
  "energy_efficiency",
  "size",
] as const
const tags = S.Array(S.Literals(feedbackTags)).check(S.isMaxLength(VIEWING_LIMITS.tags))
const instant = S.String
export const ViewingStatus = S.Literals([
  "provisional",
  "awaiting_tenant_notice",
  "awaiting_confirmation",
  "confirmed",
  "attended",
  "no_show",
  "cancelled",
])
export type ViewingStatus = typeof ViewingStatus.Type
export const ViewingOutcome = S.Literals([
  "awaiting_follow_up",
  "not_known",
  "further_viewing",
  "made_offer",
  "not_interested",
  "no_show",
  "requested_more_info",
  "under_consideration",
  "consulting_with_partner",
  "shortlisted",
  "left_message",
])
export type ViewingOutcome = typeof ViewingOutcome.Type
export const ViewingMode = S.Literals(["individual", "block_slot", "open_house"])
export const Occupancy = S.Literals(["unknown", "vacant", "owner", "tenants"])
export const Arrangements = S.Literals(["accompanied", "owner_conducts", "unaccompanied"])
export const AccessMethod = S.Literals([
  "office_keys",
  "meet_owner",
  "meet_tenant",
  "key_holder",
  "lockbox",
  "unknown",
])
export const AccessMode = S.Literals(["permission_to_use_keys", "tenant_present", "owner_present"])
export const Access = S.Struct({
  occupantType: Occupancy,
  viewingArrangements: Arrangements,
  accessMethod: AccessMethod,
  keySetId: nullable(id),
  occupantNoticeRequiredHours: S.Int.check(
    S.isBetween({ minimum: VIEWING_LIMITS.noticeHours, maximum: VIEWING_LIMITS.maxDays }),
  ),
  viewingInstructions: opt(text),
})
export type Access = typeof Access.Type

export const Qualification = S.Union([
  S.Struct({
    kind: S.Literal("buying"),
    buyingPosition: opt(
      S.Literals(["FTB", "cash", "chain_dependent", "investor", "selling_sstc", "selling_otm"]),
    ),
    financialPosition: opt(
      S.Literals(["cash", "mortgage_dip", "seeking_advice", "proceeds_from_sale"]),
    ),
    chainStatus: opt(ShortText),
    proofOfFundsReady: opt(S.Boolean),
    maxPricePence: opt(amount),
  }),
  S.Struct({
    kind: S.Literal("renting"),
    desiredMoveInDate: opt(Day),
    termMonths: opt(count),
    adults: opt(count),
    children: opt(amount),
    sharers: opt(S.Boolean),
    pets: opt(S.Boolean),
    smokers: opt(S.Boolean),
    incomePence: opt(amount),
    rightToRentReady: opt(S.Boolean),
    maxRentPence: opt(amount),
    rentFrequency: opt(RentFrequency),
  }),
])
export type Qualification = typeof Qualification.Type
export const Applicant = S.Struct({ displayName: id, email: opt(ShortText), phone: opt(ShortText) })
export type Applicant = typeof Applicant.Type
export const OverrideReason = S.Literals([
  "backup_buyer_interest",
  "buyer_revisit_surveyor_or_family",
  "discreet_off_market",
  "fall_through_imminent",
  "other",
])
const guards = {
  overrideListingGuard: opt(S.Boolean),
  overrideReason: opt(OverrideReason),
  overrideNote: opt(text),
  acknowledgeOverlaps: opt(S.Boolean),
}
const follow = { followUpEnabled: opt(S.Boolean), followUpDays: opt(S.Int) }
const slot = { startAt: instant, endAt: instant }
const schedule = {
  ...slot,
  ...guards,
  ...follow,
  access: opt(Access),
  assignedUserId: opt(id),
  provisional: opt(S.Boolean),
  notifyApplicant: opt(S.Boolean),
  notifyPropertyOwner: opt(S.Boolean),
  backdated: opt(S.Boolean),
}
export const Enquiry = S.Struct({
  listingId: id,
  source: S.Literals(["enquiry", "portal"]),
  reference: opt(id),
  applicant: Applicant,
  qualification: opt(Qualification),
})
export const Lead = S.Struct({
  id,
  source: S.Literals(["enquiry", "portal", "match"]),
  displayName: S.String,
  applicantPartyId: id,
  reference: nullable(id),
  requirementId: nullable(id),
  noShowCount: S.Int,
})
export type Lead = typeof Lead.Type
export const EnquiryConversion = S.Struct({ enquiryId: id, ...schedule })
export const Booking = S.Struct({
  listingId: id,
  ...schedule,
  applicantPartyId: opt(id),
  applicant: opt(Applicant),
  qualification: opt(Qualification),
  requirementId: opt(id),
  matchId: opt(id),
  source: opt(S.Literals(["enquiry", "portal", "walk_in", "match", "direct"])),
  enquiryId: opt(id),
  viewingMode: opt(ViewingMode),
  siteVisitId: opt(id),
  siteStartAt: opt(instant),
  siteEndAt: opt(instant),
  maxCapacity: opt(count),
})
export type Booking = typeof Booking.Type
export const ByListing = S.Struct({ listingId: id })
export const ByViewing = S.Struct({ viewingId: id })
const target = { viewingId: id, version: opt(count) }
export const FollowOn = S.Struct({ ...target, ...schedule })
export const Reschedule = S.Struct({
  ...target,
  ...guards,
  ...follow,
  access: opt(Access),
  newStartAt: instant,
  newEndAt: instant,
  rescheduleReason: reason,
  provisional: opt(S.Boolean),
})
export const Update = S.Struct({
  ...target,
  ...guards,
  ...follow,
  access: opt(Access),
  provisional: opt(S.Boolean),
  correctionReason: opt(reason),
  backdated: opt(S.Boolean),
})
export const CancelledBy = S.Literals(["office", "owner", "tenant", "applicant"])
export const Cancel = S.Struct({
  ...target,
  cancelledBy: CancelledBy,
  cancellationReason: reason,
  scope: opt(S.Literals(["single_slot", "all_slots"])),
  keepSiteVisitOpen: opt(S.Boolean),
})
export const Confirm = S.Struct({
  ...target,
  action: S.Literals([
    "agent",
    "applicant",
    "owner",
    "tenant",
    "serve_occupant_notice",
    "refuse_access",
    "request_reschedule",
  ]),
  partyId: opt(id),
  evidence: opt(reason),
  noticeChannel: opt(S.Literals(["hand_delivered", "post", "email", "portal", "sms"])),
  occupantAccessMode: opt(AccessMode),
})
export const Attendance = S.Struct({
  ...target,
  walkIn: opt(S.Boolean),
  advanceNoShowReason: opt(reason),
})
export const OverallRating = S.Literals(["poor", "okay", "good", "great"])
export const PricePerception = S.Literals(["underpriced", "fair", "overpriced"])
export const ConditionRating = S.Literals(["poor", "fair", "good", "excellent"])
const ratings = {
  overallRating: opt(OverallRating),
  pricePerception: opt(PricePerception),
  conditionRating: opt(ConditionRating),
  positives: opt(tags),
  objections: opt(tags),
}
const comments = { ...ratings, applicantComments: opt(text) }
export const ApplicantFeedback = S.Struct(comments)
export type ApplicantFeedback = typeof ApplicantFeedback.Type
export const feedbackOptions = {
  overallRating: OverallRating.literals,
  pricePerception: PricePerception.literals,
  conditionRating: ConditionRating.literals,
  tags: feedbackTags,
  limit: VIEWING_LIMITS.feedbackChars,
}
export const StaffViewingFeedback = S.Struct({
  ...comments,
  internalNotes: opt(text),
  vendorSafeSummary: opt(text),
})
export type StaffViewingFeedback = typeof StaffViewingFeedback.Type
export const MarketingReport = S.Struct({
  portalEnquiries: S.Int,
  matchesSent: S.Int,
  uniqueAttendedApplicants: S.Int,
  offersCount: S.Int,
  pricePerceptionBreakdown: S.Struct({
    underpriced: S.Int,
    fair: S.Int,
    overpriced: S.Int,
    unrated: S.Int,
  }),
  topObjections: S.Array(S.Struct({ tag: S.Literals(feedbackTags), count: S.Int })),
  sharedSummaries: S.Array(text),
})
export const OwnerViewingFeedbackReport = S.Struct({
  marketing: opt(MarketingReport),
  ...ratings,
  vendorSafeSummary: reason,
  sharedWithOwnerAt: instant,
})
export type OwnerViewingFeedbackReport = typeof OwnerViewingFeedbackReport.Type
export const RecordFeedback = S.Struct({
  ...target,
  outcome: ViewingOutcome,
  feedback: StaffViewingFeedback,
})
export const ShareFeedback = S.Struct({
  ...target,
  vendorSafeSummary: reason,
  includeMarketing: opt(S.Boolean),
})
export const FundingType = Funding
export const OfferTerms = S.Union([
  S.Struct({
    listingKind: S.Literal("sale"),
    amountPence: OfferAmount,
    currencyCode: Currency,
    fundingType: FundingType,
    conditions: opt(nullable(text)),
    proposedCompletionDate: opt(nullable(SaleDate)),
  }),
  S.Struct({
    listingKind: S.Literal("letting"),
    rentAmountPence: S.String.check(S.isPattern(/^[1-9]\d{0,17}$/)),
    desiredMoveInDate: Day,
    termMonths: Months,
    pets: S.Boolean,
    smokers: S.Boolean,
    conditions: nullable(text),
    roomId: nullable(id),
  }),
])
export type OfferTerms = typeof OfferTerms.Type
export const Convert = S.Struct({ ...target, terms: OfferTerms })
export const Conversion = S.Struct({ viewingId: id, offerId: id, listingKind: ListingKind })
export const Defaults = S.Struct({ listingId: id, access: Access })
export const LockboxCode = S.RedactedFromValue(
  S.NonEmptyString.check(S.isMaxLength(VIEWING_LIMITS.lockboxChars), S.isPattern(/^\S+$/u)),
)
export const SetLockbox = S.Struct({ listingId: id, code: nullable(LockboxCode) })
export const RevealLockbox = S.Struct(target)
export const RegisterKey = S.Struct({ listingId: id, tag: id })
export const Custody = S.Struct({
  ...target,
  keySetId: id,
  expectedReturnAt: opt(instant),
  incidentNotes: opt(reason),
})
export const Locksmith = S.Struct({ viewingId: id, keySetId: id })
export const RepairReceipt = S.Struct({ issueId: id, workOrderId: S.Null })
export const KeySummary = S.Struct({
  id,
  branchId: id,
  propertyId: id,
  tag: id,
  status: S.Literals(["checked_in", "checked_out", "lost"]),
  holderUserId: nullable(id),
  expectedReturnAt: nullable(instant),
  diaryEventId: nullable(id),
  incidentViewingId: nullable(id),
  viewingId: nullable(id),
  listingId: nullable(id),
})
export type KeySummary = typeof KeySummary.Type
export const TokenRole = S.Literals(["applicant", "tenant", "owner", "report", "feedback"])
export type TokenRole = typeof TokenRole.Type
export const IssueLink = S.Struct({
  ...target,
  role: TokenRole,
  partyId: opt(id),
  revoke: opt(S.Boolean),
})
export const LinkResult = S.Struct({ url: nullable(S.String) })
export const PublicAction = S.Union([
  S.Struct({
    action: S.Literal("confirm"),
    occupantAccessMode: opt(AccessMode),
    waiveNotice: opt(S.Boolean),
  }),
  S.Struct({ action: S.Literal("refuse_access") }),
  S.Struct({ action: S.Literal("request_reschedule"), reason }),
  S.Struct({ action: S.Literal("cancel"), reason }),
  S.Struct({ action: S.Literal("submit_feedback"), feedback: ApplicantFeedback }),
])
export type PublicAction = typeof PublicAction.Type
export const PublicViewing = S.Struct({
  role: TokenRole,
  address: S.String,
  ...slot,
  listingKind: ListingKind,
  status: ViewingStatus,
  requiresKeyPermission: S.Boolean,
  noticeHours: nullable(S.Int),
  shortNotice: S.Boolean,
  report: nullable(OwnerViewingFeedbackReport),
  calendar: nullable(S.Struct({ uid: id, stampAt: instant })),
})
export type PublicViewing = typeof PublicViewing.Type

export const Viewing = S.Struct({
  id,
  listingId: id,
  listingKind: ListingKind,
  propertyId: id,
  branchId: id,
  applicantPartyId: id,
  applicantName: S.String,
  applicantPhone: nullable(S.String),
  applicantEmail: nullable(S.String),
  qualification: nullable(Qualification),
  requirementId: nullable(id),
  matchId: nullable(id),
  source: S.String,
  enquiryId: nullable(id),
  noShowCount: S.Int,
  address: S.String,
  assignedUserId: id,
  listingStatusAtBooking: ListingStatus,
  guardOverrideReason: nullable(S.String),
  diaryEventId: id,
  viewingMode: ViewingMode,
  siteVisitId: nullable(id),
  siteStartAt: instant,
  siteEndAt: instant,
  maxCapacity: nullable(S.Int),
  parentViewingId: nullable(id),
  ...slot,
  status: ViewingStatus,
  provisional: S.Boolean,
  outcome: ViewingOutcome,
  followUpEnabled: S.Boolean,
  followUpDays: nullable(S.Int),
  followUpDueAt: nullable(instant),
  access: Access,
  accessBlockedReason: nullable(S.String),
  tenancyId: nullable(id),
  affectedOccupierPartyIds: S.Array(id),
  ownerPartyIds: S.Array(id),
  recipients: S.Array(S.Struct({ id, displayName: S.String })),
  noticeWaiverPartyIds: S.Array(id),
  occupantNoticeSentAt: nullable(instant),
  occupantNoticeChannel: nullable(S.String),
  occupantAccessRefused: S.Boolean,
  occupantAccessMode: nullable(AccessMode),
  shortNotice: S.Boolean,
  agentConfirmed: S.Boolean,
  applicantConfirmed: S.Boolean,
  occupantConfirmed: S.Boolean,
  rescheduleRequest: nullable(S.String),
  cancelledBy: nullable(CancelledBy),
  cancellationReason: nullable(S.String),
  attendedAt: nullable(instant),
  noShowAt: nullable(instant),
  feedback: nullable(StaffViewingFeedback),
  sharedWithOwnerAt: nullable(instant),
  ownerViewedAt: nullable(instant),
  convertedOfferId: nullable(id),
  version: count,
})
export type Viewing = typeof Viewing.Type
export const ListingChoice = S.Struct({
  id,
  propertyId: id,
  branchId: id,
  kind: ListingKind,
  status: ListingStatus,
  address: S.String,
  access: Access,
  pricePence: nullable(S.Int),
  effectivelyOnMarket: S.Boolean,
})
export type ListingChoice = typeof ListingChoice.Type
export const DeskFilters = S.Struct({
  propertyId: opt(id),
  branchId: opt(id),
  search: opt(ShortText),
})
export const Desk = S.Struct({ listings: S.Array(ListingChoice), keys: S.Array(KeySummary) })
export const DiaryFilters = S.Struct({
  branchId: opt(id),
  fromDate: Day,
  toDate: Day,
  allUsers: opt(S.Boolean),
})
export const FollowUpFilters = S.Struct({
  branchId: opt(id),
  allUsers: opt(S.Boolean),
  dashboard: opt(S.Boolean),
  fromDate: opt(ShortText),
  toDate: opt(ShortText),
})
export const Summary = S.Struct({
  listingId: id,
  totalBookedCount: S.Int,
  cancelledCount: S.Int,
  cancelledBy: S.Struct({ office: S.Int, owner: S.Int, applicant: S.Int, tenant: S.Int }),
  attendedCount: S.Int,
  uniqueAttendedApplicants: S.Int,
  noShowCount: S.Int,
  noShowRateBps: S.Int,
  secondViewingCount: S.Int,
  secondViewingRateBps: S.Int,
  offersCount: S.Int,
  viewingToOfferRateBps: S.Int,
  pricePerceptionBreakdown: S.Struct({
    underpriced: S.Int,
    fair: S.Int,
    overpriced: S.Int,
    unrated: S.Int,
  }),
  topObjections: S.Array(S.Struct({ tag: S.String, count: S.Int })),
  sharedSummaries: S.Array(text),
  portalEnquiries: S.Int,
  matchesSent: S.Int,
})
export type Summary = typeof Summary.Type

export class ViewingError extends S.TaggedError<ViewingError>()("ViewingError", {
  status: S.Int,
  code: S.String,
  message: S.String,
  details: S.Array(S.String),
}) {}
export const FollowUpQuery = S.Struct({
  ...FollowUpFilters.fields,
  allUsers: opt(S.Literals(["true", "false"])),
  dashboard: opt(S.Literals(["true", "false"])),
})
