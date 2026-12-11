import {
  EndReason,
  SaleStatus,
  type ChainMember,
  type Progression,
  type OfferDetail,
  type SaleDetail,
} from "@proply/contracts/sales"
import { check, choice, field, required, type Fields } from "./actions"

export const verificationFields = [
  required("evidenceNote", "Evidence and source", "textarea"),
  choice("identity", "Identity", ["passed", "refer", "failed"]),
  choice("sanctions", "Sanctions", ["clear", "possible_match", "confirmed_match"]),
  check("pepFlag", "Politically exposed person"),
]
export const financeFields = [
  required("evidenceRef", "Evidence reference"),
  field("proofOfFundsVerifiedPence", "Verified funds", "amount"),
  field("aipExpiryDate", "Agreement in principle expires", "date"),
  field("relatedSaleRef", "Related sale reference"),
  check("cashFromProceeds", "Cash from sale proceeds"),
]
export const contactFields = [
  required("firmName", "Firm"),
  required("contactName", "Contact"),
  required("address", "Office address", "textarea"),
  field("email", "Email", "email"),
  field("phone", "Telephone"),
]
export const solicitorFields = (data: OfferDetail | SaleDetail): Fields => {
  const options = data.solicitors.map((s) => ({
    value: s.id,
    label: s.firmName + " / " + s.contactName,
  }))
  const terms = "sale" in data ? data.sale.progression : data.offer.terms
  return [
    {
      id: "vendorSolicitorContactId",
      label: "Vendor solicitor",
      initial: terms.vendorSolicitorContactId,
      options,
    },
    {
      id: "buyerSolicitorContactId",
      label: "Buyer solicitor",
      initial: terms.buyerSolicitorContactId,
      options,
    },
    field(
      "conflictWaiverReason",
      "Conflict waiver evidence if using the same firm",
      "textarea",
      terms.conflictWaiverReason,
    ),
  ]
}
export const acceptanceFields = (d: OfferDetail): Fields => {
  const t = d.offer.terms
  return [
    check("declineCompetingOffers", "Decline competing offers", true),
    check("vacantPossessionRequired", "Vacant possession required", true),
    ...(d.siblingLetting
      ? [choice("siblingLettingAction", "Letting listing", ["suspend", "withdraw", "keep"])]
      : []),
    ...(t.saleMethod === "private_treaty"
      ? [check("overrideFinancialCheck", "Override outstanding financial checks")]
      : [
          required("auctionLegalPackRef", "Auction legal pack"),
          required("depositReference", "Deposit reference"),
        ]),
    ...(t.saleMethod === "modern_method_auction"
      ? [required("reservationFeePence", "Reservation fee", "amount")]
      : []),
  ]
}
export const milestoneFields = (p: Progression): Fields => [
  field("draftContractIssuedAt", "Draft contract issued", "date", p.draftContractIssuedAt),
  field("surveyCompletedAt", "Survey completed", "date", p.surveyCompletedAt),
  ...(p.mortgageMilestoneStatus === "not_applicable_cash"
    ? [field("surveyWaivedAt", "Written survey waiver", "date", p.surveyWaivedAt)]
    : [
        field(
          "mortgageOfferReceivedAt",
          "Mortgage offer received",
          "date",
          p.mortgageOfferReceivedAt,
        ),
        field("mortgageOfferExpiresAt", "Mortgage offer expires", "date", p.mortgageOfferExpiresAt),
      ]),
  field("localSearchesCompletedAt", "Local searches completed", "date", p.localSearchesCompletedAt),
  ...(p.tenure.includes("leasehold") || p.tenure === "share_of_freehold"
    ? [
        field("lpe1RequestedAt", "LPE1 requested", "date", p.lpe1RequestedAt),
        field("lpe1ReceivedAt", "LPE1 received", "date", p.lpe1ReceivedAt),
        field(
          "managementPackFeePaidBy",
          "Management pack fee paid by",
          "text",
          p.managementPackFeePaidBy,
        ),
        field("managingAgent", "Managing agent", "textarea", p.managingAgent),
        field(
          "groundRentEnquiriesClearedAt",
          "Ground rent enquiries cleared",
          "date",
          p.groundRentEnquiriesClearedAt,
        ),
        check("ews1Required", "EWS1 required", p.ews1Required),
        field("ews1ReceivedAt", "EWS1 received", "date", p.ews1ReceivedAt),
        field(
          "leaseholdEnquiriesClearedAt",
          "Leasehold enquiries cleared",
          "date",
          p.leaseholdEnquiriesClearedAt,
        ),
      ]
    : []),
  field("targetExchangeDate", "Target exchange", "date", p.targetExchangeDate),
  field("targetCompletionDate", "Target completion", "date", p.targetCompletionDate),
  field("saleConditions", "Conditions", "textarea", p.saleConditions),
  field("inclusions", "Inclusions", "textarea", p.inclusions),
  check("vacantPossessionRequired", "Vacant possession required", p.vacantPossessionRequired),
  field("cp12Status", "CP12 status for tenant in situ", "text", p.cp12Status),
  field("eicrStatus", "EICR status for tenant in situ", "text", p.eicrStatus),
  field("epcStatus", "EPC status for tenant in situ", "text", p.epcStatus),
]
export const fallFields = (today: string, exchanged: boolean): Fields => [
  required("fallenThroughDate", "Date", "date", today),
  required("fallenThroughReason", "Reason", "textarea"),
  choice("postFallThroughListingAction", "Listing action", [
    "remarket_available",
    "withdraw",
    "hold_suspended",
  ]),
  ...(exchanged
    ? [
        required(
          "postExchangeBreachConfirmation",
          "I confirm this is a post-exchange breach or rescission",
          "checkbox",
        ),
        choice("breachParty", "Breach", ["buyer_default", "vendor_default", "mutual_rescission"]),
        required("solicitorNoticeRef", "Solicitor notice reference"),
        choice("invoiceDisposition", "Invoice decision", [
          "retain_invoice_payable",
          "issue_full_credit_note",
          "issue_partial_credit_note",
        ]),
        field("partialCreditPence", "Partial credit including VAT", "amount"),
      ]
    : []),
]
export const chainFields = (currency: string, m?: ChainMember): Fields => [
  required("propertyAddress", "Property", "textarea", m?.propertyAddress),
  required(
    "agreedPricePence",
    "Agreed price",
    "amount",
    m ? String(m.agreedPricePence / 100) : null,
  ),
  required("currencyCode", "Currency code", "text", m?.currencyCode ?? currency),
  choice("memberStatus", "Status", SaleStatus.literals, m?.memberStatus ?? "in_progress"),
  choice("endOfChainReason", "End of chain reason", EndReason.literals, m?.endOfChainReason, false),
  required("sellingAgencyName", "Agency", "text", m?.sellingAgencyName),
  field("sellingAgencyContact", "Contact", "text", m?.sellingAgencyContact),
  field("sellingAgencyPhone", "Telephone", "text", m?.sellingAgencyPhone),
  field("sellingAgencyEmail", "Email", "email", m?.sellingAgencyEmail),
  field("solicitor", "Solicitor", "textarea", m?.solicitor),
  field("externalChainId", "External chain reference", "text", m?.externalChainId),
  field("draftContractIssuedAt", "Draft contract issued", "date", m?.draftContractIssuedAt),
  field("surveyCompletedAt", "Survey completed", "date", m?.surveyCompletedAt),
  field("surveyWaivedAt", "Survey waiver", "date", m?.surveyWaivedAt),
  field("mortgageOfferReceivedAt", "Mortgage offer", "date", m?.mortgageOfferReceivedAt),
  check("cashConfirmed", "Cash confirmed", m?.cashConfirmed),
  field("localSearchesCompletedAt", "Searches completed", "date", m?.localSearchesCompletedAt),
  field("contractsExchangedAt", "Exchange", "date", m?.contractsExchangedAt),
  field("completedAt", "Completion", "date", m?.completedAt),
]
