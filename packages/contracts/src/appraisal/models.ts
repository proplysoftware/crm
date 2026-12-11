import { Schema } from "effect"

import * as E from "./enums"
import * as P from "./primitives"

const Nullable = Schema.NullOr

export const Address = Schema.Struct({
  line1: P.ShortText,
  line2: Nullable(P.ShortText),
  town: P.ShortText,
  county: Nullable(P.ShortText),
  postcode: P.Postcode,
  uprn: Nullable(Schema.String),
})
export type Address = typeof Address.Type

export const Coordinates = Schema.Struct({ latitude: Schema.Finite, longitude: Schema.Finite })
export type Coordinates = typeof Coordinates.Type

export const PartySummary = Schema.Struct({
  id: P.PartyId,
  kind: Schema.Literals(["person", "company"]),
  displayName: P.ShortText,
  email: Nullable(Schema.String),
  phone: Nullable(Schema.String),
  marketingConsent: Schema.Boolean,
})
export type PartySummary = typeof PartySummary.Type

export const PropertySummary = Schema.Struct({
  id: P.PropertyId,
  branchId: P.BranchId,
  address: Address,
  coordinates: Nullable(Coordinates),
  propertyType: Nullable(E.PropertyType),
  bedrooms: Nullable(Schema.Int),
  tenure: E.Tenure,
  archivedAt: Nullable(P.IsoDateTime),
})
export type PropertySummary = typeof PropertySummary.Type

export const PropertyOwner = Schema.Struct({
  party: PartySummary,
  sharePercent: Nullable(P.Percent),
  role: E.VerificationSubjectRole,
})
export type PropertyOwner = typeof PropertyOwner.Type

export const LostDetail = Schema.Struct({
  lostReason: E.LostReason,
  competitorAgency: Nullable(P.ShortText),
  competitorFigurePence: Nullable(P.Pence),
  competitorFeeType: Nullable(E.FeeType),
  competitorFeeValue: Nullable(Schema.Finite),
  competitorContractLengthWeeks: Nullable(Schema.Int),
  competitorLockInEndsOn: Nullable(P.IsoDate),
  lostAt: P.IsoDateTime,
  note: Nullable(P.LongText),
})
export type LostDetail = typeof LostDetail.Type

export const CompetitorListing = Schema.Struct({
  portalUrl: Nullable(Schema.String),
  askingPence: Nullable(P.Pence),
  listedOn: Nullable(P.IsoDate),
  withdrawnOn: Nullable(P.IsoDate),
})
export type CompetitorListing = typeof CompetitorListing.Type

export const SalesTerms = Schema.Struct({
  lowAmountPence: Nullable(P.Pence),
  highAmountPence: Nullable(P.Pence),
  recommendedAmountPence: Nullable(P.Pence),
  ownerExpectationPence: Nullable(P.Pence),
  priceQualifier: E.PriceQualifier,
  agencyType: Nullable(E.SalesAgencyType),
  feeType: Nullable(E.FeeType),
  feeValue: Nullable(Schema.Finite),
  vatType: E.VatType,
  upfrontFeePence: Nullable(P.Pence),
  contractLengthWeeks: Nullable(Schema.Int),
  noticePeriodDays: Nullable(Schema.Int),
  soleSellingRights: Schema.Boolean,
})
export type SalesTerms = typeof SalesTerms.Type

export const FinanceSetup = Schema.Struct({
  bankAccountVerified: Schema.Boolean,
  nrlStatus: Schema.Literals(["uk_resident", "overseas_exempt", "overseas_withholding"]),
  landlordWalPence: Schema.NullOr(P.Pence),
  minimumBalancePence: Schema.NullOr(P.Pence),
})
export type FinanceSetup = typeof FinanceSetup.Type

export const LettingsTerms = Schema.Struct({
  lowRentPence: Nullable(P.Pence),
  highRentPence: Nullable(P.Pence),
  recommendedRentPence: Nullable(P.Pence),
  ownerExpectationPence: Nullable(P.Pence),
  rentFrequency: E.RentFrequency,
  recommendedFurnishing: Nullable(E.Furnishing),
  proposedServiceLevel: Nullable(E.LettingsServiceLevel),
  managementFeeType: Nullable(E.FeeType),
  managementFeeValue: Nullable(Schema.Finite),
  setupFeePence: Nullable(P.Pence),
  renewalFeePence: Nullable(P.Pence),
  inventoryFeePence: Nullable(P.Pence),
  vatType: E.VatType,
})
export type LettingsTerms = typeof LettingsTerms.Type

const LegBase = {
  id: P.ValuationLegId,
  valuerUserId: Nullable(P.UserId),
  legStatus: E.LegStatus,
  introMessage: Nullable(P.LongText),
  noComparablesReason: Nullable(P.LongText),
  deferredUntil: Nullable(P.IsoDate),
  deferralReason: Nullable(P.LongText),
  cancellationReason: Nullable(P.LongText),
  lostDetail: Nullable(LostDetail),
  competitorListing: Nullable(CompetitorListing),
  convertedInstructionId: Nullable(P.InstructionId),
  updatedAt: P.IsoDateTime,
}

export const SalesLeg = Schema.Struct({
  kind: Schema.Literal("sales"),
  ...LegBase,
  terms: SalesTerms,
})
export type SalesLeg = typeof SalesLeg.Type

export const LettingsLeg = Schema.Struct({
  kind: Schema.Literal("lettings"),
  ...LegBase,
  terms: LettingsTerms,
  estimatedAnnualRentPence: Nullable(P.Pence),
  estimatedGrossYieldBps: Nullable(P.BasisPoints),
})
export type LettingsLeg = typeof LettingsLeg.Type

export const ValuationAppointment = Schema.Struct({
  id: P.AppointmentId,
  startAt: P.IsoDateTime,
  endAt: P.IsoDateTime,
  valuerUserIds: Schema.Array(P.UserId),
  status: E.AppointmentStatus,
  noShowReason: Nullable(E.NoShowReason),
  cancellationReason: Nullable(P.LongText),
  arrivedAt: Nullable(P.IsoDateTime),
  departedAt: Nullable(P.IsoDateTime),
  recordedByUserId: Nullable(P.UserId),
})
export type ValuationAppointment = typeof ValuationAppointment.Type

export const ValuationSummary = Schema.Struct({
  id: P.ValuationId,
  reference: Schema.String,
  branchId: P.BranchId,
  brandId: P.BrandId,
  property: PropertySummary,
  owners: Schema.Array(PartySummary),
  valuationType: E.ValuationType,
  appointmentStatus: E.AppointmentStatus,
  nextAppointment: Nullable(ValuationAppointment),
  overallOutcome: E.OverallOutcome,
  valuerUserIds: Schema.Array(P.UserId),
  packStatus: Nullable(E.PackStatus),
  proposalViewCount: Schema.Int,
  proposalLastViewedAt: Nullable(P.IsoDateTime),
  createdAt: P.IsoDateTime,
  updatedAt: P.IsoDateTime,
})
export type ValuationSummary = typeof ValuationSummary.Type

export const Valuation = Schema.Struct({
  ...ValuationSummary.fields,
  leadSource: E.LeadSource,
  moveReason: Nullable(E.MoveReason),
  desiredMoveTimeframe: Nullable(P.ShortText),
  yearsOwned: Nullable(Schema.Int),
  appointments: Schema.Array(ValuationAppointment),
  noShowCount: Schema.Int,
  salesLeg: Nullable(SalesLeg),
  lettingsLeg: Nullable(LettingsLeg),
  version: Schema.Int,
})
export type Valuation = typeof Valuation.Type

export const ComparableEvidence = Schema.Struct({
  id: P.ComparableId,
  legKind: E.LegKind,
  marketTransactionId: Nullable(P.MarketTransactionId),
  kind: E.TransactionKind,
  source: E.MarketSource,
  providerName: Nullable(Schema.String),
  address: P.ShortText,
  postcode: P.Postcode,
  propertyType: Nullable(E.PropertyType),
  bedrooms: Nullable(Schema.Int),
  floorAreaSqFt: Nullable(Schema.Int),
  amountPence: P.Pence,
  rentFrequency: Nullable(E.RentFrequency),
  transactedOn: P.IsoDate,
  distanceMetres: Nullable(Schema.Int),
  adjustmentPence: Schema.Int,
  adjustmentReason: Nullable(P.ShortText),
  attribution: Nullable(Schema.String),
})
export type ComparableEvidence = typeof ComparableEvidence.Type

export const ComparableCandidate = Schema.Struct({
  marketTransactionId: P.MarketTransactionId,
  kind: E.TransactionKind,
  source: E.MarketSource,
  address: P.ShortText,
  postcode: P.Postcode,
  propertyType: Nullable(E.PropertyType),
  bedrooms: Nullable(Schema.Int),
  floorAreaSqFt: Nullable(Schema.Int),
  amountPence: P.Pence,
  transactedOn: P.IsoDate,
  distanceMetres: Nullable(Schema.Int),
  score: Schema.Finite,
  alreadySelected: Schema.Boolean,
})
export type ComparableCandidate = typeof ComparableCandidate.Type

export const ProvenancedValue = <S extends Schema.Top>(value: S) =>
  Schema.Struct({
    value: Nullable(value),
    provider: Schema.String,
    fetchedAt: P.IsoDateTime,
    attribution: Nullable(Schema.String),
    manual: Schema.Boolean,
  })

export const EpcFacts = Schema.Struct({
  band: E.EpcBand,
  currentRating: Schema.Int,
  potentialRating: Nullable(Schema.Int),
  certificateNumber: Nullable(Schema.String),
  lodgedOn: Nullable(P.IsoDate),
  expiresOn: Nullable(P.IsoDate),
  floorAreaSqM: Nullable(Schema.Finite),
})
export type EpcFacts = typeof EpcFacts.Type

export const MeesExemption = Schema.Struct({
  registerRef: P.ShortText.check(Schema.isNonEmpty(), Schema.isTrimmed()),
  exemptionType: E.MeesExemptionType,
  registeredOn: P.IsoDate,
  expiresOn: P.IsoDate,
})
export type MeesExemption = typeof MeesExemption.Type

export const PlanningFacts = Schema.Struct({
  conservationArea: Nullable(Schema.Boolean),
  listedBuildingNearby: Nullable(Schema.Boolean),
  article4: Nullable(Schema.Boolean),
  treePreservationZone: Nullable(Schema.Boolean),
  floodRiskZone: Nullable(Schema.Boolean),
  greenBelt: Nullable(Schema.Boolean),
})
export type PlanningFacts = typeof PlanningFacts.Type

export const BroadbandFacts = Schema.Struct({
  maxDownloadMbps: Nullable(Schema.Finite),
  gigabitAvailable: Nullable(Schema.Boolean),
  mobileIndoorCoverage: Nullable(Schema.Literals(["good", "variable", "none", "unknown"])),
})
export type BroadbandFacts = typeof BroadbandFacts.Type

export const LastSale = Schema.Struct({ amountPence: P.Pence, transactedOn: P.IsoDate })
export type LastSale = typeof LastSale.Type

export const PropertyIntelligence = Schema.Struct({
  propertyId: P.PropertyId,
  coordinates: Nullable(ProvenancedValue(Coordinates)),
  epc: Nullable(ProvenancedValue(EpcFacts)),
  planning: Nullable(ProvenancedValue(PlanningFacts)),
  broadband: Nullable(ProvenancedValue(BroadbandFacts)),
  lastSale: Nullable(ProvenancedValue(LastSale)),
  councilTaxBand: Nullable(ProvenancedValue(Schema.String)),
})
export type PropertyIntelligence = typeof PropertyIntelligence.Type

export const CapabilityState = Schema.Struct({
  capability: E.MarketCapability,
  enabled: Schema.Boolean,
  provider: Nullable(Schema.String),
  lastError: Nullable(Schema.String),
  lastSuccessAt: Nullable(P.IsoDateTime),
})
export type CapabilityState = typeof CapabilityState.Type

export const VerificationProviderState = Schema.Struct({
  provider: E.VerificationProviderName,
  enabled: Schema.Boolean,
  certifiedFor: Schema.Array(E.VerificationUse),
})
export type VerificationProviderState = typeof VerificationProviderState.Type

export const TrackRecordStat = Schema.Struct({
  label: P.ShortText,
  value: Schema.String,
  periodFrom: P.IsoDate,
  periodTo: P.IsoDate,
  sampleSize: Schema.Int,
  source: P.ShortText,
})
export type TrackRecordStat = typeof TrackRecordStat.Type

export const ValuerProfile = Schema.Struct({
  userId: P.UserId,
  displayName: P.ShortText,
  photoUrl: Nullable(Schema.String),
  bio: Nullable(P.LongText),
  qualifications: Schema.Array(P.ShortText),
  languages: Schema.Array(P.ShortText),
  yearsInArea: Nullable(Schema.Int),
  areasCovered: Schema.Array(P.ShortText),
})
export type ValuerProfile = typeof ValuerProfile.Type

export const Testimonial = Schema.Struct({
  id: Schema.String,
  text: P.LongText,
  attribution: P.ShortText,
  givenOn: P.IsoDate,
  consentRecorded: Schema.Boolean,
  staffUserId: Nullable(P.UserId),
})
export type Testimonial = typeof Testimonial.Type

export const PackBlockKey = Schema.Literals([
  "appointment",
  "valuer",
  "track_record",
  "local_market",
  "what_we_know",
  "how_we_market",
  "help_us_prepare",
  "next_steps",
])
export type PackBlockKey = typeof PackBlockKey.Type

export const PackTemplate = Schema.Struct({
  id: Schema.String,
  brandId: P.BrandId,
  valuationType: E.ValuationType,
  blockOrder: Schema.Array(PackBlockKey),
  disabledBlocks: Schema.Array(PackBlockKey),
  introCopy: P.LongText,
  marketingCopy: P.LongText,
  managementCopy: P.LongText,
  nextStepsCopy: P.LongText,
  showIndicativeRange: Schema.Boolean,
})
export type PackTemplate = typeof PackTemplate.Type

export const PackSnapshot = Schema.Struct({
  brandName: P.ShortText,
  brandLogoUrl: Nullable(Schema.String),
  branchPhone: Nullable(Schema.String),
  branchEmail: Nullable(Schema.String),
  ownerName: P.ShortText,
  address: Address,
  valuationType: E.ValuationType,
  appointment: Nullable(ValuationAppointment),
  valuers: Schema.Array(ValuerProfile),
  testimonials: Schema.Array(Testimonial),
  trackRecord: Schema.Array(TrackRecordStat),
  nearbySales: Schema.Array(ComparableCandidate),
  intelligence: Nullable(PropertyIntelligence),
  attributions: Schema.Array(Schema.String),
  blocks: Schema.Array(PackBlockKey),
  introCopy: P.LongText,
  marketingCopy: P.LongText,
  managementCopy: P.LongText,
  nextStepsCopy: P.LongText,
  generatedAt: P.IsoDateTime,
})
export type PackSnapshot = typeof PackSnapshot.Type

export const Improvement = Schema.Struct({
  item: P.ShortText,
  year: Nullable(Schema.Int),
  costPence: Nullable(P.Pence),
  guaranteeHeld: Nullable(Schema.Boolean),
})
export type Improvement = typeof Improvement.Type

export const OwnerQuestionnaire = Schema.Struct({
  moveReason: Nullable(E.MoveReason),
  timeframe: Nullable(P.ShortText),
  improvements: Schema.Array(Improvement),
  knownIssues: Nullable(P.LongText),
  hopedFigurePence: Nullable(P.Pence),
  otherAgentsVisiting: Nullable(P.ShortText),
  bestContactTimes: Nullable(P.ShortText),
  onwardPosition: Nullable(E.OnwardPosition),
  tenure: Nullable(E.Tenure),
  leaseYearsRemaining: Nullable(Schema.Int),
  occupancy: Nullable(E.Occupancy),
  furnishing: Nullable(E.Furnishing),
  gasSupply: Nullable(Schema.Boolean),
  gasSafetyCertificate: Nullable(E.CertificateStatus),
  eicr: Nullable(E.CertificateStatus),
  epcHeld: Nullable(E.CertificateStatus),
  alarmsFitted: Nullable(Schema.Boolean),
  licenceHeld: Nullable(E.ConsentStatus),
  mortgageConsentToLet: Nullable(E.ConsentStatus),
  leaseSublet: Nullable(E.ConsentStatus),
  residence: Nullable(E.Residence),
})
export type OwnerQuestionnaire = typeof OwnerQuestionnaire.Type

export const PreValuationPack = Schema.Struct({
  id: P.PackId,
  valuationId: P.ValuationId,
  version: Schema.Int,
  status: E.PackStatus,
  token: P.PublicToken,
  channels: Schema.Array(E.DeliveryChannel),
  sentAt: Nullable(P.IsoDateTime),
  firstViewedAt: Nullable(P.IsoDateTime),
  lastViewedAt: Nullable(P.IsoDateTime),
  viewCount: Schema.Int,
  sectionsViewed: Schema.Array(PackBlockKey),
  questionnaireCompletedAt: Nullable(P.IsoDateTime),
  questionnaire: Nullable(OwnerQuestionnaire),
  uploadedDocumentNames: Schema.Array(Schema.String),
  expiresAt: Nullable(P.IsoDateTime),
  revokedReason: Nullable(P.ShortText),
  snapshot: PackSnapshot,
})
export type PreValuationPack = typeof PreValuationPack.Type

export const Fact = <S extends Schema.Top>(value: S) =>
  Schema.Struct({ value: Nullable(value), provenance: Nullable(E.FactProvenance) })

export const CertificateFact = Schema.Struct({
  status: E.CertificateStatus,
  expiresOn: Nullable(P.IsoDate),
})
export type CertificateFact = typeof CertificateFact.Type

export const LettingsReadiness = Schema.Struct({
  occupancy: Fact(E.Occupancy),
  tenancyEndsOn: Nullable(P.IsoDate),
  furnishing: Fact(E.Furnishing),
  gasSupply: Fact(Schema.Boolean),
  gasSafety: Fact(CertificateFact),
  eicr: Fact(CertificateFact),
  epc: Fact(Schema.Struct({ band: Nullable(E.EpcBand), expiresOn: Nullable(P.IsoDate) })),
  smokeCoAlarms: Fact(E.CertificateStatus),
  licensing: Fact(Schema.Struct({ requirement: E.LicensingRequirement, status: E.ConsentStatus })),
  mortgageConsentToLet: Fact(E.ConsentStatus),
  leaseSublet: Fact(E.ConsentStatus),
  residence: Fact(E.Residence),
  notes: Nullable(P.LongText),
})
export type LettingsReadiness = typeof LettingsReadiness.Type

export const CompetingAgent = Schema.Struct({
  agency: P.ShortText,
  visitOn: Nullable(P.IsoDate),
  theirFigurePence: Nullable(P.Pence),
  theirFee: Nullable(P.ShortText),
})
export type CompetingAgent = typeof CompetingAgent.Type

export const VisitPromise = Schema.Struct({
  text: P.ShortText,
  dueOn: Nullable(P.IsoDate),
  taskId: Nullable(P.TaskId),
})
export type VisitPromise = typeof VisitPromise.Type

export const ValuationVisit = Schema.Struct({
  valuationId: P.ValuationId,
  version: Schema.Int,
  ownersPresent: Schema.Array(P.PartyId),
  othersPresent: Nullable(P.ShortText),
  propertyType: Fact(E.PropertyType),
  bedrooms: Fact(Schema.Int),
  bathrooms: Fact(Schema.Int),
  receptions: Fact(Schema.Int),
  floorAreaSqFt: Fact(Schema.Int),
  tenure: Fact(E.Tenure),
  leaseYearsRemaining: Fact(Schema.Int),
  construction: Nullable(P.ShortText),
  heating: Nullable(P.ShortText),
  parking: Nullable(P.ShortText),
  outsideSpace: Nullable(P.ShortText),
  conditionByArea: Schema.Array(Schema.Struct({ area: P.ShortText, condition: E.Condition })),
  improvements: Schema.Array(Improvement),
  issues: Nullable(P.LongText),
  moveReason: Fact(E.MoveReason),
  timeframe: Fact(P.ShortText),
  onwardPosition: Fact(E.OnwardPosition),
  chainNotes: Nullable(P.LongText),
  ownerExpectationSalePence: Fact(P.Pence),
  ownerExpectationRentPence: Fact(P.Pence),
  ownerPriorities: Schema.Array(
    Schema.Literals(["price", "speed", "certainty", "low_involvement"]),
  ),
  competingAgents: Schema.Array(CompetingAgent),
  objections: Schema.Array(P.ShortText),
  questionsAsked: Schema.Array(P.ShortText),
  promises: Schema.Array(VisitPromise),
  lettingsReadiness: Nullable(LettingsReadiness),
  photoMediaIds: Schema.Array(P.MediaId),
  updatedAt: P.IsoDateTime,
})
export type ValuationVisit = typeof ValuationVisit.Type

export const ReportLegContent = Schema.Struct({
  kind: E.LegKind,
  introMessage: Nullable(P.LongText),
  recommendedAmountPence: Nullable(P.Pence),
  lowAmountPence: Nullable(P.Pence),
  highAmountPence: Nullable(P.Pence),
  priceQualifier: Nullable(E.PriceQualifier),
  rentFrequency: Nullable(E.RentFrequency),
  salesTerms: Nullable(SalesTerms),
  lettingsTerms: Nullable(LettingsTerms),
  comparables: Schema.Array(ComparableEvidence),
  beforeYouCanLet: Schema.Array(Schema.Struct({ item: P.ShortText, action: P.ShortText })),
  ownerResponse: Nullable(E.OwnerResponse),
  ownerResponseMessage: Nullable(P.LongText),
  ownerRespondedAt: Nullable(P.IsoDateTime),
})
export type ReportLegContent = typeof ReportLegContent.Type

export const SellVsLet = Schema.Struct({
  netSaleProceedsPence: P.Pence,
  annualRentPence: P.Pence,
  annualNetRentPence: P.Pence,
  grossYieldBps: P.BasisPoints,
  netYieldBps: P.BasisPoints,
})
export type SellVsLet = typeof SellVsLet.Type

export const ValuationReportVersion = Schema.Struct({
  id: P.ReportVersionId,
  valuationId: P.ValuationId,
  versionNumber: Schema.Int,
  mode: E.ReportMode,
  status: E.ReportStatus,
  token: Nullable(P.PublicToken),
  legs: Schema.Array(ReportLegContent),
  sellVsLet: Nullable(SellVsLet),
  marketingPlanCopy: P.LongText,
  riskCodes: Schema.Array(E.ProposalRiskCode),
  authorUserId: P.UserId,
  approverUserId: Nullable(P.UserId),
  approvedAt: Nullable(P.IsoDateTime),
  returnComment: Nullable(P.LongText),
  publishedAt: Nullable(P.IsoDateTime),
  proposalOpenedAt: Nullable(P.IsoDateTime),
  lastViewedAt: Nullable(P.IsoDateTime),
  viewCount: Schema.Int,
  supersededById: Nullable(P.ReportVersionId),
  revokedReason: Nullable(P.ShortText),
  attributions: Schema.Array(Schema.String),
  createdAt: P.IsoDateTime,
})
export type ValuationReportVersion = typeof ValuationReportVersion.Type

export const Task = Schema.Struct({
  id: P.TaskId,
  kind: E.TaskKind,
  status: E.TaskStatus,
  title: P.ShortText,
  detail: Nullable(P.LongText),
  dueAt: P.IsoDateTime,
  urgent: Schema.Boolean,
  assigneeUserId: Nullable(P.UserId),
  valuationId: Nullable(P.ValuationId),
  instructionId: Nullable(P.InstructionId),
  legKind: Nullable(E.LegKind),
  createdAt: P.IsoDateTime,
})
export type Task = typeof Task.Type

export const Instruction = Schema.Struct({
  id: P.InstructionId,
  reference: Schema.String,
  kind: E.InstructionKind,
  status: E.InstructionStatus,
  propertyId: P.PropertyId,
  propertyAddress: Address,
  branchId: P.BranchId,
  brandId: P.BrandId,
  valuationId: Nullable(P.ValuationId),
  ownerPartyIds: Schema.Array(P.PartyId),
  owners: Schema.Array(PartySummary),
  salesTerms: Nullable(SalesTerms),
  lettingsTerms: Nullable(LettingsTerms),
  hmoLicensed: Schema.Boolean,
  companyLet: Schema.Boolean,
  hasSection21PersonalInterest: Schema.Boolean,
  signingChannel: Nullable(E.SigningChannel),
  ownerIsConsumer: Schema.Boolean,
  signedAt: Nullable(P.IsoDateTime),
  coolingOffEndsAt: Nullable(P.IsoDateTime),
  earlyStartWaiverSignedAt: Nullable(P.IsoDateTime),
  ownerComplianceClearedAt: Nullable(P.IsoDateTime),
  ownershipVerifiedAt: Nullable(P.IsoDateTime),
  financeSetupCompletedAt: Nullable(P.IsoDateTime),
  revokedAt: Nullable(P.IsoDateTime),
  revocationReason: Nullable(E.RevocationReason),
  complianceHoldActive: Schema.Boolean,
  epcCommissionedAt: Nullable(P.IsoDateTime),
  meesExemption: Nullable(MeesExemption),
  createdAt: P.IsoDateTime,
})
export type Instruction = typeof Instruction.Type

export const MaterialInfoPartA = Schema.Struct({
  priceOrRentPence: Nullable(P.Pence),
  priceQualifier: Nullable(E.PriceQualifier),
  councilTaxBand: Nullable(Schema.String),
  tenure: Nullable(E.Tenure),
  leaseYearsRemaining: Nullable(Schema.Int),
  groundRentPence: Nullable(P.Pence),
  serviceChargePence: Nullable(P.Pence),
  depositPence: Nullable(P.Pence),
  rentFrequency: Nullable(E.RentFrequency),
})
export type MaterialInfoPartA = typeof MaterialInfoPartA.Type

export const Listing = Schema.Struct({
  id: P.ListingId,
  instructionId: P.InstructionId,
  propertyId: P.PropertyId,
  kind: E.ListingKind,
  status: E.ListingStatus,
  onMarket: Schema.Boolean,
  marketFrom: Nullable(P.IsoDate),
  marketTo: Nullable(P.IsoDate),
  effectivelyOnMarket: Schema.Boolean,
  pricePence: Nullable(P.Pence),
  materialInfo: MaterialInfoPartA,
  primaryPhotoMediaId: Nullable(P.MediaId),
  updatedAt: P.IsoDateTime,
})
export type Listing = typeof Listing.Type

export const Verification = Schema.Struct({
  id: P.VerificationId,
  partyId: P.PartyId,
  partyName: P.ShortText,
  subjectRole: E.VerificationSubjectRole,
  instructionId: Nullable(P.InstructionId),
  use: E.VerificationUse,
  provider: E.VerificationProviderName,
  status: E.VerificationStatus,
  identity: E.IdentityOutcome,
  pepFlag: Schema.Boolean,
  attempts: Schema.Int,
  linkUrl: Nullable(Schema.String),
  linkExpiresAt: Nullable(P.IsoDateTime),
  completedAt: Nullable(P.IsoDateTime),
  expiresOn: Nullable(P.IsoDate),
  overrideReason: Nullable(P.LongText),
  createdAt: P.IsoDateTime,
})
export type Verification = typeof Verification.Type

export const RestrictedVerificationDetail = Schema.Struct({
  verificationId: P.VerificationId,
  sanctions: E.SanctionsOutcome,
  providerSummary: Nullable(P.LongText),
  reportDocumentName: Nullable(Schema.String),
})
export type RestrictedVerificationDetail = typeof RestrictedVerificationDetail.Type

export const ComplianceHold = Schema.Struct({
  id: P.ComplianceHoldId,
  instructionId: P.InstructionId,
  status: E.ComplianceHoldStatus,
  reportedByUserId: P.UserId,
  reportText: P.LongText,
  decision: Nullable(E.NominatedOfficerDecision),
  decisionNote: Nullable(P.LongText),
  consentRequestedAt: Nullable(P.IsoDateTime),
  createdAt: P.IsoDateTime,
  closedAt: Nullable(P.IsoDateTime),
})
export type ComplianceHold = typeof ComplianceHold.Type

export const GateResult = Schema.Struct({
  passed: Schema.Boolean,
  failed: Schema.Array(Schema.Struct({ code: E.LaunchGateCode, detail: Schema.String })),
})
export type GateResult = typeof GateResult.Type

export const BranchSettings = Schema.Struct({
  branchId: P.BranchId,
  autoSendPreValuationPack: Schema.Boolean,
  proposalApproval: E.ApprovalRule,
  allowSelfApproval: Schema.Boolean,
  loneWorkerChecksEnabled: Schema.Boolean,
  manualAmlFourEyes: Schema.Boolean,
  minimumSalesFeePercent: Nullable(Schema.Finite),
  minimumLettingsFeePercent: Nullable(Schema.Finite),
  senderName: Nullable(P.ShortText),
  replyToEmail: Nullable(Schema.String),
})
export type BranchSettings = typeof BranchSettings.Type

export const StaffMember = Schema.Struct({
  userId: P.UserId,
  name: P.ShortText,
  email: Schema.String,
  role: E.StaffRole,
  branchIds: Schema.Array(P.BranchId),
  permissions: Schema.Array(E.StaffPermission),
})
export type StaffMember = typeof StaffMember.Type

export const Workspace = Schema.Struct({
  organisationId: P.OrganisationId,
  organisationName: P.ShortText,
  me: StaffMember,
  branches: Schema.Array(Schema.Struct({ id: P.BranchId, name: P.ShortText })),
  brands: Schema.Array(Schema.Struct({ id: P.BrandId, name: P.ShortText })),
  staff: Schema.Array(StaffMember),
})
export type Workspace = typeof Workspace.Type

export const DashboardStats = Schema.Struct({
  periodFrom: P.IsoDate,
  periodTo: P.IsoDate,
  valuationsBooked: Schema.Int,
  packsSent: Schema.Int,
  packOpenRatePercent: Nullable(Schema.Finite),
  questionnaireCompletionPercent: Nullable(Schema.Finite),
  proposalsPublished: Schema.Int,
  proposalOpenRatePercent: Nullable(Schema.Finite),
  instructionRatePercent: Nullable(Schema.Finite),
  instructionRateWithPackOpenedPercent: Nullable(Schema.Finite),
  instructionRateWithoutPackOpenedPercent: Nullable(Schema.Finite),
  lostToCompetitors: Schema.Array(Schema.Struct({ agency: P.ShortText, count: Schema.Int })),
})
export type DashboardStats = typeof DashboardStats.Type

export const ValuationPrep = Schema.Struct({
  valuation: Valuation,
  pack: Nullable(PreValuationPack),
  intelligence: Nullable(PropertyIntelligence),
  suggestedComparables: Schema.Array(ComparableCandidate),
  history: Schema.Struct({
    pastValuations: Schema.Array(ValuationSummary),
    pastInstructions: Schema.Array(Instruction),
  }),
  owners: Schema.Array(PropertyOwner),
})
export type ValuationPrep = typeof ValuationPrep.Type
