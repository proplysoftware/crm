import { Schema as S } from "effect"
import {
  FeeType,
  VatType,
  Tenure,
  ListingStatus,
  VerificationStatus,
  StaffRole,
  TaskId,
  ShortText,
  LongText,
} from "../appraisal"

export const SALES = {
  minOfferPence: 100,
  maxPence: 1_000_000_000_000_000,
  rateScale: 1_000_000,
  basisPoints: 10_000,
  vatRateBps: 2000,
  reasonLength: 10,
  pageSize: 50,
  maxPageSize: 100,
  maxParties: 50,
  maxLinks: 200,
  maxKey: 128,
  steps: 6,
  auctionDays: 28,
  modernCompletionDays: 56,
} as const
export const Id = S.NonEmptyString.check(
  S.isMaxLength(SALES.maxKey),
  S.isPattern(/^[a-zA-Z0-9_:-]+$/),
)
export const Text = LongText.check(S.isTrimmed(), S.isNonEmpty())
export const Name = ShortText.check(S.isTrimmed(), S.isNonEmpty())
export const Email = Name.check(
  S.isPattern(
    /^[a-zA-Z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-zA-Z0-9!#$%&'*+/=?^_`{|}~-]+)*@[a-zA-Z0-9](?:[a-zA-Z0-9-]*[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]*[a-zA-Z0-9])?)+$/,
  ),
)
export const SaleDate = S.String.check(
  S.isPattern(/^[1-9]\d{3}-\d{2}-\d{2}$/),
  S.makeFilter(
    (d) => Number.isFinite(Date.parse(d)) && new Date(d).toISOString().slice(0, 10) === d,
  ),
)
const currencies = new Set(Intl.supportedValuesOf("currency"))
export const Currency = S.String.check(S.makeFilter((c) => currencies.has(c)))
export const Pence = S.Int.check(S.isBetween({ minimum: 0, maximum: SALES.maxPence }))
export const Amount = Pence.check(S.isGreaterThan(0))
export const OfferAmount = Amount.check(S.isGreaterThanOrEqualTo(SALES.minOfferPence))
export const OfferStatus = S.Literals([
  "pending",
  "relayed_to_vendor",
  "countered",
  "revised",
  "financially_verified",
  "accepted",
  "declined",
  "withdrawn",
  "contracts_exchanged",
])
export const SaleStatus = S.Literals(["in_progress", "exchanged", "completed", "fallen_through"])
export const Funding = S.Literals(["cash", "mortgage", "mortgage_dip", "chain_dependent"])
export const Method = S.Literals([
  "private_treaty",
  "unconditional_auction",
  "modern_method_auction",
])
const n = S.NullOr
const opt = S.optionalKey
export const PartyIds = S.Array(Id).check(
  S.isMaxLength(SALES.maxParties),
  S.makeFilter((ids) => new Set(ids).size === ids.length),
)
export const ContactInput = S.Struct({
  firmName: Name,
  contactName: Name,
  address: Text,
  email: n(Email),
  phone: n(Name),
})
export const Solicitor = S.Struct({ id: Id, firmKey: Name, ...ContactInput.fields })
export type Solicitor = typeof Solicitor.Type
export const Solicitors = S.Struct({
  vendorSolicitorContactId: n(Id),
  buyerSolicitorContactId: n(Id),
  conflictWaiverReason: n(Text),
})
export type Solicitors = typeof Solicitors.Type
export const Intake = {
  listingId: Id,
  amountPence: OfferAmount,
  currencyCode: Currency,
  fundingType: Funding,
  conditions: opt(n(Text)),
  proposedCompletionDate: opt(n(SaleDate)),
}
export const SalesViewingInput = S.Struct({
  ...Intake,
  organisationId: Id,
  branchId: Id,
  propertyId: Id,
  applicantPartyId: Id,
  viewingId: Id,
  listingKind: S.Literal("sale"),
})
export type SalesViewingInput = typeof SalesViewingInput.Type
export const Qualification = S.Struct({
  evidenceRef: Text,
  proofOfFundsVerifiedPence: opt(n(Pence)),
  aipExpiryDate: opt(n(SaleDate)),
  relatedSaleRef: opt(n(Text)),
  cashFromProceeds: opt(S.Boolean),
})
const offerTerms = {
  fundingType: Funding,
  saleMethod: Method,
  conditions: n(Text),
  proposedCompletionDate: n(SaleDate),
  jointBuyerIds: PartyIds,
  beneficialOwnerIds: PartyIds,
  assignedUserId: Id,
  proposedBy: S.Literals(["vendor", "buyer"]),
  receivedWhileUnderOffer: S.Boolean,
  competingPropertySaleId: n(Id),
  relayedToVendorAt: n(S.String),
  relayedByUserId: n(Id),
  relayReference: n(Text),
  financiallyVerifiedAt: n(S.String),
  financiallyVerifiedByUserId: n(Id),
  qualification: n(Qualification),
  decidedAt: n(S.String),
  decisionReason: n(Text),
  keepAsBackup: S.Boolean,
  exchangedAt: n(SaleDate),
  completedAt: n(SaleDate),
  ...Solicitors.fields,
}
export const OfferTerms = S.Struct(offerTerms)
const base = {
  id: Id,
  listingId: Id,
  branchId: Id,
  organisationId: Id,
  propertyId: Id,
  buyerPartyId: Id,
  currencyCode: Currency,
  createdAt: S.String,
  version: S.Int,
}
export const SalesOffer = S.Struct({
  ...base,
  status: OfferStatus,
  amountPence: OfferAmount,
  viewingId: n(Id),
  parentOfferId: n(Id),
  threadRootOfferId: Id,
  revisionNumber: S.Int,
  terms: OfferTerms,
})
export type SalesOffer = typeof SalesOffer.Type
export const SaleFee = S.Struct({
  feeType: FeeType,
  vatType: VatType,
  feeRatePpm: S.Int.check(S.isBetween({ minimum: 0, maximum: SALES.rateScale })),
  fixedFeePence: Pence,
  vatRateBps: S.Int.check(S.isBetween({ minimum: 0, maximum: SALES.basisPoints })),
})
export type SaleFee = typeof SaleFee.Type
export const FeeTotal = S.Struct({ netPence: S.Int, vatPence: S.Int, grossPence: S.Int })
export type FeeTotal = typeof FeeTotal.Type
export const Milestones = {
  draftContractIssuedAt: opt(n(SaleDate)),
  surveyCompletedAt: opt(n(SaleDate)),
  surveyWaivedAt: opt(n(SaleDate)),
  mortgageOfferReceivedAt: opt(n(SaleDate)),
  localSearchesCompletedAt: opt(n(SaleDate)),
}
export const MilestonePatch = S.Struct({
  ...Milestones,
  mortgageOfferExpiresAt: opt(n(SaleDate)),
  lpe1RequestedAt: opt(n(SaleDate)),
  lpe1ReceivedAt: opt(n(SaleDate)),
  managementPackFeePaidBy: opt(n(Name)),
  groundRentEnquiriesClearedAt: opt(n(SaleDate)),
  ews1Required: opt(S.Boolean),
  ews1ReceivedAt: opt(n(SaleDate)),
  leaseholdEnquiriesClearedAt: opt(n(SaleDate)),
  targetExchangeDate: opt(n(SaleDate)),
  targetCompletionDate: opt(n(SaleDate)),
  saleConditions: opt(n(Text)),
  inclusions: opt(n(Text)),
  managingAgent: opt(n(Text)),
  vacantPossessionRequired: opt(S.Boolean),
  cp12Status: opt(n(Name)),
  eicrStatus: opt(n(Name)),
  epcStatus: opt(n(Name)),
})
export type MilestonePatch = typeof MilestonePatch.Type
export const EndReason = S.Literals([
  "ftb",
  "cash_buyer",
  "probate",
  "vacant_possession",
  "new_build",
  "renting_out",
  "moving_abroad",
])
export const ChainDetails = S.Struct({
  propertyAddress: Text,
  agreedPricePence: Amount,
  currencyCode: Currency,
  memberStatus: SaleStatus,
  sellingAgencyName: Name,
  sellingAgencyContact: opt(n(Name)),
  sellingAgencyPhone: opt(n(Name)),
  sellingAgencyEmail: opt(n(Email)),
  solicitor: opt(n(Text)),
  endOfChainReason: opt(n(EndReason)),
  externalChainId: opt(n(Id)),
  ...Milestones,
  contractsExchangedAt: opt(n(SaleDate)),
  completedAt: opt(n(SaleDate)),
  cashConfirmed: opt(S.Boolean),
})
export type ChainDetails = typeof ChainDetails.Type
export const ChainMember = S.Struct({
  ...ChainDetails.fields,
  id: Id,
  position: S.Int,
  isSubjectAnchor: S.Boolean,
  completedCount: S.Int,
})
export type ChainMember = typeof ChainMember.Type
export const ChainSummary = S.Struct({
  totalLinks: S.Int,
  lowerCount: S.Int,
  upperCount: S.Int,
  isChainCompleteAtBothEnds: S.Boolean,
  weakestMilestoneLinkId: n(Id),
  chainReadyForExchange: S.Boolean,
  immediateLinkBroken: S.Boolean,
})
export type ChainSummary = typeof ChainSummary.Type
export const Ownership = S.Array(S.Struct({ partyId: Id, role: Name, sharePercent: n(S.Number) }))
export const Occupancies = S.Array(
  S.Struct({
    tenancyId: Id,
    rentPence: Pence,
    frequency: Name,
    depositReference: n(Name),
    noticeServedDate: n(SaleDate),
    endsAt: n(SaleDate),
  }),
)
export const Progression = S.Struct({
  tenancies: opt(Occupancies),
  ...MilestonePatch.fields,
  ...Solicitors.fields,
  acceptedDate: SaleDate,
  tenure: Tenure,
  fee: SaleFee,
  memorandumVersion: S.Int,
  memorandumSentAt: n(S.String),
  memorandumRevisionRequired: S.Boolean,
  mortgageMilestoneStatus: S.Literals(["required", "not_applicable_cash"]),
  chargeId: n(Id),
  reservationChargeId: n(Id),
  credited: FeeTotal,
  priorOwners: Ownership,
  acceptFurtherOffers: opt(S.Boolean),
  signedInstructionRef: opt(Text),
  keyReleaseAuthorisedAt: opt(n(S.String)),
  keysReleasedAt: n(S.String),
  fundsReference: n(Text),
  exchangeRecorded: S.Boolean,
})
export type Progression = typeof Progression.Type
export const PropertySale = S.Struct({
  ...base,
  offerId: Id,
  status: SaleStatus,
  agreedPricePence: Amount,
  progression: Progression,
  contractsExchangedAt: n(SaleDate),
  completedAt: n(SaleDate),
  fallenThroughDate: n(SaleDate),
  fallenThroughReason: n(Text),
})
export type PropertySale = typeof PropertySale.Type
export const Party = S.Struct({
  id: Id,
  displayName: Name,
  kind: S.Literals(["person", "company"]),
})
export const ListingOption = S.Struct({
  id: Id,
  propertyId: Id,
  branchId: Id,
  branchName: Name,
  address: Text,
  pricePence: n(Pence),
  status: ListingStatus,
  auction: S.Boolean,
})
export type ListingOption = typeof ListingOption.Type
const summary = { address: Text, branchName: Name, buyerName: Name, listingStatus: ListingStatus }
export const OfferSummary = S.Struct({
  ...summary,
  id: Id,
  listingId: Id,
  createdAt: S.String,
  buyerPartyId: Id,
  amountPence: OfferAmount,
  currencyCode: Currency,
  status: OfferStatus,
  revisionNumber: S.Int,
  version: S.Int,
  saleId: n(Id),
})
export type OfferSummary = typeof OfferSummary.Type
export const SaleSummary = S.Struct({
  ...summary,
  id: Id,
  offerId: Id,
  branchId: Id,
  status: SaleStatus,
  agreedPricePence: Amount,
  currencyCode: Currency,
  completedCount: S.Int,
  progressRatio: S.Number,
  fee: FeeTotal,
  targetCompletionDate: n(SaleDate),
  completedAt: n(SaleDate),
  fallenThroughDate: n(SaleDate),
  version: S.Int,
})
export type SaleSummary = typeof SaleSummary.Type
export const Report = S.Struct({
  branchName: Name,
  branchId: Id,
  currencyCode: Currency,
  period: S.String,
  stage: S.Int,
  status: SaleStatus,
  count: S.Int,
  pricePence: S.Int,
  feePence: S.Int,
  weightedPence: S.Int,
})
export type Report = typeof Report.Type
export const SalesDocument = S.Struct({
  id: Id,
  name: Name,
  kind: Name,
  version: S.Int,
  recipient: Name,
  sha256: S.String,
  createdAt: S.String,
  deliveries: S.Array(S.Struct({ id: Id, status: Name, email: n(S.String), reference: n(Text) })),
})
export type SalesDocument = typeof SalesDocument.Type
export const SalesFile = S.Struct({ name: Name, pdf: S.String, sha256: S.String })
const common = {
  role: StaffRole,
  today: SaleDate,
  offer: SalesOffer,
  summary: OfferSummary,
  buyers: S.Array(Party),
  vendors: S.Array(Party),
  solicitors: S.Array(Solicitor),
  checks: S.Array(
    S.Struct({
      id: Id,
      partyId: Id,
      name: Name,
      status: VerificationStatus,
      expiresOn: n(SaleDate),
    }),
  ),
  documents: S.Array(SalesDocument),
  activity: S.Array(
    S.Struct({
      id: Id,
      action: S.String,
      createdAt: S.String,
      actor: n(S.String),
      note: n(S.String),
    }),
  ),
  tasks: S.Array(
    S.Struct({ id: TaskId, title: S.String, status: S.String, dueAt: S.String, urgent: S.Boolean }),
  ),
}
export const OfferDetail = S.Struct({
  ...common,
  thread: S.Array(OfferSummary),
  activeSaleId: n(Id),
  siblingLetting: S.Boolean,
})
export type OfferDetail = typeof OfferDetail.Type
export const SaleInvoice = S.Struct({
  id: Id,
  invoiceNumber: Name,
  kind: Name,
  dueDate: SaleDate,
  totalPence: Pence,
  balancePence: Pence,
  status: Name,
  receipts: S.Array(
    S.Struct({
      id: Id,
      amountPence: Pence,
      paymentDate: SaleDate,
      reference: Name,
      reconciled: S.Boolean,
      reversed: S.Boolean,
    }),
  ),
})
export const SaleDetail = S.Struct({
  invoices: S.Array(SaleInvoice),
  ...common,
  sale: PropertySale,
  saleSummary: SaleSummary,
  chain: S.Array(ChainMember),
  chainSummary: ChainSummary,
  adjustments: S.Array(
    S.Struct({
      id: Id,
      previousPricePence: Amount,
      newPricePence: Amount,
      reason: Text,
      effectiveDate: SaleDate,
    }),
  ),
})
export type SaleDetail = typeof SaleDetail.Type
