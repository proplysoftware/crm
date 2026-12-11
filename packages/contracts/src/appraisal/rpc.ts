import { Context, Schema } from "effect"
import { Rpc, RpcGroup, RpcMiddleware } from "effect/rpc"

import * as E from "./enums"
import { AgencyError, Unauthenticated } from "./errors"
import * as M from "./models"
import * as P from "./primitives"

const Nullable = Schema.NullOr
const opt = Schema.optionalKey

export interface StaffActor {
  readonly userId: P.UserId
  readonly organisationId: P.OrganisationId
  readonly role: E.StaffRole
  readonly branchIds: ReadonlyArray<P.BranchId>
  readonly permissions: ReadonlyArray<E.StaffPermission>
}

export class CurrentActor extends Context.Service<CurrentActor, StaffActor>()(
  "@proply/contracts/appraisal/CurrentActor",
) {}

export class StaffSession extends RpcMiddleware.Service<StaffSession, { provides: CurrentActor }>()(
  "@proply/contracts/appraisal/StaffSession",
  { error: Unauthenticated },
) {}

export class AuthenticatedUser extends Context.Service<
  AuthenticatedUser,
  { readonly userId: P.UserId; readonly email: string; readonly name: string }
>()("@proply/contracts/appraisal/AuthenticatedUser") {}

export class SignedInSession extends RpcMiddleware.Service<
  SignedInSession,
  { provides: AuthenticatedUser }
>()("@proply/contracts/appraisal/SignedInSession", { error: Unauthenticated }) {}

const call = <
  const Tag extends string,
  Payload extends Schema.Struct.Fields,
  Success extends Schema.Top,
>(
  tag: Tag,
  payload: Payload,
  success: Success,
) => Rpc.make(tag, { payload, success, error: AgencyError })

const AddressInput = M.Address

export const OwnerInput = Schema.Struct({
  existingPartyId: Nullable(P.PartyId),
  kind: Schema.Literals(["person", "company"]),
  displayName: P.ShortText,
  email: Nullable(Schema.String),
  phone: Nullable(Schema.String),
  marketingConsent: Schema.Boolean,
  sharePercent: Nullable(P.Percent),
  role: E.VerificationSubjectRole,
})
export type OwnerInput = typeof OwnerInput.Type

export const SlotInput = Schema.Struct({
  startAt: P.IsoDateTime,
  endAt: P.IsoDateTime,
  valuerUserIds: Schema.Array(P.UserId),
})
export type SlotInput = typeof SlotInput.Type

export const SalesTermsPatch = Schema.Struct({
  lowAmountPence: opt(Nullable(P.Pence)),
  highAmountPence: opt(Nullable(P.Pence)),
  recommendedAmountPence: opt(Nullable(P.Pence)),
  ownerExpectationPence: opt(Nullable(P.Pence)),
  priceQualifier: opt(E.PriceQualifier),
  agencyType: opt(Nullable(E.SalesAgencyType)),
  feeType: opt(Nullable(E.FeeType)),
  feeValue: opt(Nullable(Schema.Finite)),
  vatType: opt(E.VatType),
  upfrontFeePence: opt(Nullable(P.Pence)),
  contractLengthWeeks: opt(Nullable(Schema.Int)),
  noticePeriodDays: opt(Nullable(Schema.Int)),
  soleSellingRights: opt(Schema.Boolean),
})
export type SalesTermsPatch = typeof SalesTermsPatch.Type

export const LettingsTermsPatch = Schema.Struct({
  lowRentPence: opt(Nullable(P.Pence)),
  highRentPence: opt(Nullable(P.Pence)),
  recommendedRentPence: opt(Nullable(P.Pence)),
  ownerExpectationPence: opt(Nullable(P.Pence)),
  rentFrequency: opt(E.RentFrequency),
  recommendedFurnishing: opt(Nullable(E.Furnishing)),
  proposedServiceLevel: opt(Nullable(E.LettingsServiceLevel)),
  managementFeeType: opt(Nullable(E.FeeType)),
  managementFeeValue: opt(Nullable(Schema.Finite)),
  setupFeePence: opt(Nullable(P.Pence)),
  renewalFeePence: opt(Nullable(P.Pence)),
  inventoryFeePence: opt(Nullable(P.Pence)),
  vatType: opt(E.VatType),
})
export type LettingsTermsPatch = typeof LettingsTermsPatch.Type

export const VisitPatch = Schema.Struct({
  ...M.ValuationVisit.mapFields((fields) => {
    const { valuationId: _v, version: _ver, updatedAt: _u, ...rest } = fields
    return rest
  }).fields,
})
export type VisitPatch = typeof VisitPatch.Type

export const SelectedComparableInput = Schema.Struct({
  marketTransactionId: Nullable(P.MarketTransactionId),
  manual: Nullable(
    Schema.Struct({
      kind: E.TransactionKind,
      address: P.ShortText,
      postcode: P.Postcode,
      propertyType: Nullable(E.PropertyType),
      bedrooms: Nullable(Schema.Int),
      floorAreaSqFt: Nullable(Schema.Int),
      amountPence: P.Pence,
      rentFrequency: Nullable(E.RentFrequency),
      transactedOn: P.IsoDate,
    }),
  ),
  adjustmentPence: Schema.Int,
  adjustmentReason: Nullable(P.ShortText),
})
export type SelectedComparableInput = typeof SelectedComparableInput.Type

export const ValuationListFilter = Schema.Struct({
  ...P.PageRequest,
  branchId: opt(P.BranchId),
  valuerUserId: opt(P.UserId),
  valuationType: opt(E.ValuationType),
  appointmentStatus: opt(E.AppointmentStatus),
  overallOutcome: opt(E.OverallOutcome),
  search: opt(Schema.String),
  from: opt(P.IsoDate),
  to: opt(P.IsoDate),
})
export type ValuationListFilter = typeof ValuationListFilter.Type

export const QueueItem = Schema.Struct({
  task: M.Task,
  valuation: Nullable(M.ValuationSummary),
})
export type QueueItem = typeof QueueItem.Type

export class AgencyAppraisalRpcs extends RpcGroup.make(
  call("WorkspaceGet", {}, M.Workspace),

  call(
    "PropertySearch",
    { query: Schema.String, limit: opt(Schema.Int) },
    Schema.Array(M.PropertySummary),
  ),
  call(
    "PartySearch",
    { query: Schema.String, limit: opt(Schema.Int) },
    Schema.Array(M.PartySummary),
  ),
  call("PropertyRefreshIntelligence", { propertyId: P.PropertyId }, M.PropertyIntelligence),
  call(
    "PropertyCorrectIntelligence",
    {
      propertyId: P.PropertyId,
      councilTaxBand: opt(Nullable(Schema.String)),
      epc: opt(Nullable(M.EpcFacts)),
      planning: opt(Nullable(M.PlanningFacts)),
      coordinates: opt(Nullable(M.Coordinates)),
    },
    M.PropertyIntelligence,
  ),
  call(
    "PropertyRecordEpcStatus",
    {
      propertyId: P.PropertyId,
      epcCommissionedAt: Nullable(P.IsoDateTime),
      meesExemption: Nullable(M.MeesExemption),
    },
    M.PropertyIntelligence,
  ),

  call("ValuationList", ValuationListFilter.fields, P.Page(M.ValuationSummary)),
  call("ValuationGet", { valuationId: P.ValuationId }, M.Valuation),
  call(
    "ValuationBook",
    {
      branchId: P.BranchId,
      brandId: P.BrandId,
      propertyId: Nullable(P.PropertyId),
      newProperty: Nullable(
        Schema.Struct({
          address: AddressInput,
          propertyType: Nullable(E.PropertyType),
          bedrooms: Nullable(Schema.Int),
          tenure: E.Tenure,
        }),
      ),
      owners: Schema.Array(OwnerInput),
      valuationType: E.ValuationType,
      provisional: Schema.Boolean,
      slot: SlotInput,
      lettingsValuerUserId: Nullable(P.UserId),
      leadSource: E.LeadSource,
      moveReason: Nullable(E.MoveReason),
      desiredMoveTimeframe: Nullable(P.ShortText),
      acknowledgeDuplicates: Schema.Boolean,
    },
    M.Valuation,
  ),
  call(
    "ValuationConfirm",
    { valuationId: P.ValuationId, expectedVersion: Schema.Int },
    M.Valuation,
  ),
  call(
    "ValuationReschedule",
    { valuationId: P.ValuationId, expectedVersion: Schema.Int, slot: SlotInput },
    M.Valuation,
  ),
  call(
    "ValuationCancel",
    {
      valuationId: P.ValuationId,
      expectedVersion: Schema.Int,
      reason: P.LongText,
      ownerCancelledLate: Schema.Boolean,
    },
    M.Valuation,
  ),
  call("ValuationCheckIn", { valuationId: P.ValuationId }, M.Valuation),
  call("ValuationCheckOut", { valuationId: P.ValuationId }, M.Valuation),
  call(
    "ValuationRecordNoShow",
    { valuationId: P.ValuationId, expectedVersion: Schema.Int, reason: E.NoShowReason },
    M.Valuation,
  ),
  call(
    "ValuationRebook",
    { valuationId: P.ValuationId, expectedVersion: Schema.Int, slot: SlotInput },
    M.Valuation,
  ),
  call(
    "ValuationComplete",
    { valuationId: P.ValuationId, expectedVersion: Schema.Int },
    M.Valuation,
  ),
  call(
    "ValuationAddLeg",
    {
      valuationId: P.ValuationId,
      expectedVersion: Schema.Int,
      leg: E.LegKind,
      valuerUserId: Nullable(P.UserId),
    },
    M.Valuation,
  ),
  call(
    "ValuationCancelLeg",
    { valuationId: P.ValuationId, expectedVersion: Schema.Int, leg: E.LegKind, reason: P.LongText },
    M.Valuation,
  ),
  call(
    "ValuationUpdateSalesLeg",
    {
      valuationId: P.ValuationId,
      expectedVersion: Schema.Int,
      terms: SalesTermsPatch,
      introMessage: opt(Nullable(P.LongText)),
      noComparablesReason: opt(Nullable(P.LongText)),
      valuerUserId: opt(Nullable(P.UserId)),
    },
    M.Valuation,
  ),
  call(
    "ValuationUpdateLettingsLeg",
    {
      valuationId: P.ValuationId,
      expectedVersion: Schema.Int,
      terms: LettingsTermsPatch,
      introMessage: opt(Nullable(P.LongText)),
      noComparablesReason: opt(Nullable(P.LongText)),
      valuerUserId: opt(Nullable(P.UserId)),
    },
    M.Valuation,
  ),
  call(
    "ValuationDeferLeg",
    {
      valuationId: P.ValuationId,
      expectedVersion: Schema.Int,
      leg: E.LegKind,
      followUpOn: P.IsoDate,
      reason: P.LongText,
    },
    M.Valuation,
  ),
  call(
    "ValuationMarkLegLost",
    {
      valuationId: P.ValuationId,
      expectedVersion: Schema.Int,
      leg: E.LegKind,
      lostReason: E.LostReason,
      competitorAgency: Nullable(P.ShortText),
      competitorFigurePence: Nullable(P.Pence),
      competitorFeeType: Nullable(E.FeeType),
      competitorFeeValue: Nullable(Schema.Finite),
      competitorContractLengthWeeks: Nullable(Schema.Int),
      note: Nullable(P.LongText),
    },
    M.Valuation,
  ),
  call(
    "ValuationUpsertCompetitorListing",
    {
      valuationId: P.ValuationId,
      leg: E.LegKind,
      portalUrl: Nullable(Schema.String),
      askingPence: Nullable(P.Pence),
      withdrawnOn: Nullable(P.IsoDate),
      listedOn: Nullable(P.IsoDate),
    },
    M.Valuation,
  ),
  call(
    "ValuationConvertToInstructions",
    { valuationId: P.ValuationId, expectedVersion: Schema.Int, legs: Schema.Array(E.LegKind) },
    Schema.Array(M.Instruction),
  ),

  call("ValuationGetPrep", { valuationId: P.ValuationId }, M.ValuationPrep),
  call("ValuationGetVisit", { valuationId: P.ValuationId }, M.ValuationVisit),
  call(
    "ValuationSaveVisit",
    { valuationId: P.ValuationId, expectedVersion: Schema.Int, visit: VisitPatch },
    M.ValuationVisit,
  ),
  call(
    "ValuationSuggestComparables",
    { valuationId: P.ValuationId, leg: E.LegKind },
    Schema.Array(M.ComparableCandidate),
  ),
  call(
    "ValuationSetComparables",
    {
      valuationId: P.ValuationId,
      leg: E.LegKind,
      selections: Schema.Array(SelectedComparableInput),
    },
    Schema.Array(M.ComparableEvidence),
  ),
  call(
    "ValuationListComparables",
    { valuationId: P.ValuationId },
    Schema.Array(M.ComparableEvidence),
  ),

  call("PackGet", { valuationId: P.ValuationId }, Nullable(M.PreValuationPack)),
  call(
    "PackSend",
    {
      valuationId: P.ValuationId,
      channels: Schema.Array(E.DeliveryChannel),
      refreshData: Schema.Boolean,
    },
    M.PreValuationPack,
  ),
  call("PackRevoke", { valuationId: P.ValuationId, reason: P.ShortText }, M.PreValuationPack),

  call(
    "ReportSaveDraft",
    {
      valuationId: P.ValuationId,
      mode: E.ReportMode,
      marketingPlanCopy: opt(P.LongText),
    },
    M.ValuationReportVersion,
  ),
  call(
    "ReportListVersions",
    { valuationId: P.ValuationId },
    Schema.Array(M.ValuationReportVersion),
  ),
  call("ReportRequestApproval", { reportVersionId: P.ReportVersionId }, M.ValuationReportVersion),
  call("ReportApprove", { reportVersionId: P.ReportVersionId }, M.ValuationReportVersion),
  call(
    "ReportReturn",
    { reportVersionId: P.ReportVersionId, comment: P.LongText },
    M.ValuationReportVersion,
  ),
  call(
    "ReportPublish",
    { reportVersionId: P.ReportVersionId, channels: Schema.Array(E.DeliveryChannel) },
    M.ValuationReportVersion,
  ),
  call(
    "ReportRevoke",
    { reportVersionId: P.ReportVersionId, reason: P.ShortText },
    M.ValuationReportVersion,
  ),

  call(
    "QueueList",
    {
      queue: Schema.Literals(["follow_ups", "approvals", "reapproach", "rebook", "all_open"]),
      branchId: opt(P.BranchId),
      assigneeUserId: opt(P.UserId),
    },
    Schema.Array(QueueItem),
  ),
  call("TaskComplete", { taskId: P.TaskId, note: opt(P.LongText) }, M.Task),
  call("TaskSnooze", { taskId: P.TaskId, until: P.IsoDateTime }, M.Task),

  call(
    "InstructionList",
    { valuationId: opt(P.ValuationId), propertyId: opt(P.PropertyId) },
    Schema.Array(M.Instruction),
  ),
  call("InstructionGet", { instructionId: P.InstructionId }, M.Instruction),
  call(
    "InstructionRecordSigned",
    {
      instructionId: P.InstructionId,
      signingChannel: E.SigningChannel,
      ownerIsConsumer: Schema.Boolean,
      signedAt: P.IsoDateTime,
      earlyStartWaiver: Schema.Boolean,
      evidenceNote: P.LongText,
    },
    M.Instruction,
  ),
  call(
    "InstructionRecordOwnershipVerified",
    { instructionId: P.InstructionId, evidenceNote: P.LongText },
    M.Instruction,
  ),
  call(
    "InstructionRecordFinanceSetup",
    {
      instructionId: P.InstructionId,
      bankAccountVerified: Schema.Boolean,
      nrlStatus: Schema.Literals(["uk_resident", "overseas_exempt", "overseas_withholding"]),
      landlordWalPence: Nullable(P.Pence),
      minimumBalancePence: Nullable(P.Pence),
    },
    M.Instruction,
  ),
  call(
    "InstructionRevoke",
    { instructionId: P.InstructionId, reason: E.RevocationReason, note: P.LongText },
    M.Instruction,
  ),
  call("InstructionEvaluateGates", { instructionId: P.InstructionId }, M.GateResult),

  call("ListingGet", { instructionId: P.InstructionId }, M.Listing),
  call(
    "ListingUpdateMaterialInfo",
    {
      listingId: P.ListingId,
      materialInfo: M.MaterialInfoPartA,
      primaryPhotoMediaId: opt(Nullable(P.MediaId)),
    },
    M.Listing,
  ),
  call(
    "ListingSetMarketState",
    {
      listingId: P.ListingId,
      target: Schema.Literals(["discreet", "public", "suspended", "withdrawn"]),
      marketFrom: Nullable(P.IsoDate),
      marketTo: Nullable(P.IsoDate),
      reason: Nullable(P.LongText),
    },
    M.Listing,
  ),

  call(
    "VerificationRequest",
    {
      instructionId: P.InstructionId,
      partyId: P.PartyId,
      subjectRole: E.VerificationSubjectRole,
      provider: opt(E.VerificationProviderName),
      channels: Schema.Array(E.DeliveryChannel),
    },
    M.Verification,
  ),
  call("VerificationList", { instructionId: P.InstructionId }, Schema.Array(M.Verification)),
  call(
    "VerificationRecordManual",
    {
      verificationId: P.VerificationId,
      identity: E.IdentityOutcome,
      sanctions: E.SanctionsOutcome,
      pepFlag: Schema.Boolean,
      evidenceNote: P.LongText,
    },
    M.Verification,
  ),
  call(
    "VerificationResolve",
    {
      verificationId: P.VerificationId,
      action: Schema.Literals(["retry", "approve_edd", "reject_edd", "manual_override", "decline"]),
      note: P.LongText,
    },
    M.Verification,
  ),

  call(
    "ComplianceReportSuspicion",
    { instructionId: P.InstructionId, reportText: P.LongText },
    Schema.Struct({ reported: Schema.Boolean }),
  ),
  call(
    "ComplianceListHolds",
    { status: opt(E.ComplianceHoldStatus) },
    Schema.Array(M.ComplianceHold),
  ),
  call(
    "ComplianceDecide",
    { holdId: P.ComplianceHoldId, decision: E.NominatedOfficerDecision, note: P.LongText },
    M.ComplianceHold,
  ),
  call(
    "ComplianceReviewSanctions",
    { verificationId: P.VerificationId, confirmed: Schema.Boolean, note: P.LongText },
    M.Verification,
  ),
  call(
    "ComplianceListSanctionsReviews",
    {},
    Schema.Array(Schema.Struct({ verification: M.Verification, instruction: M.Instruction })),
  ),
  call(
    "ComplianceGetVerificationDetail",
    { verificationId: P.VerificationId },
    M.RestrictedVerificationDetail,
  ),

  call("SettingsGetBranch", { branchId: P.BranchId }, M.BranchSettings),
  call("SettingsUpdateBranch", { settings: M.BranchSettings }, M.BranchSettings),
  call("SettingsListPackTemplates", {}, Schema.Array(M.PackTemplate)),
  call("SettingsSavePackTemplate", { template: M.PackTemplate }, M.PackTemplate),
  call("SettingsListValuerProfiles", {}, Schema.Array(M.ValuerProfile)),
  call("SettingsSaveValuerProfile", { profile: M.ValuerProfile }, M.ValuerProfile),
  call("SettingsListTestimonials", {}, Schema.Array(M.Testimonial)),
  call("SettingsSaveTestimonial", { testimonial: M.Testimonial }, M.Testimonial),
  call(
    "SettingsCapabilities",
    {},
    Schema.Struct({
      market: Schema.Array(M.CapabilityState),
      verification: Schema.Array(M.VerificationProviderState),
      emailEnabled: Schema.Boolean,
      smsEnabled: Schema.Boolean,
    }),
  ),

  call(
    "DashboardStats",
    { branchId: opt(P.BranchId), from: P.IsoDate, to: P.IsoDate },
    M.DashboardStats,
  ),
).middleware(StaffSession) {}

export class WorkspaceSetupRpcs extends RpcGroup.make(
  Rpc.make("WorkspaceStatus", {
    success: Schema.Struct({ hasWorkspace: Schema.Boolean }),
    error: AgencyError,
  }),
  Rpc.make("WorkspaceBootstrap", {
    payload: {
      organisationName: P.ShortText,
      branchName: P.ShortText,
      brandName: P.ShortText,
      branchPhone: Nullable(Schema.String),
      branchEmail: Nullable(Schema.String),
    },
    success: M.Workspace,
    error: AgencyError,
  }),
).middleware(SignedInSession) {}
