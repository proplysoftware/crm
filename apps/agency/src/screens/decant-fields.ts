import { Schema } from "effect"
import {
  Action,
  Assessment,
  DecantType,
  ExpenseCategory,
  Funding,
  Intake,
  Offer,
  RentModel,
  Requirements,
  Systems,
  Vacate,
  type ActionName,
  type DecantCase,
} from "@proply/contracts/decants"
import { decimalPence, humanise, pounds } from "@proply/client/decants"
import type { CaseField } from "@proply/ui/components/case-action-form"

export const titles: Record<ActionName, string> = {
  update: "Edit assessment",
  recordMandate: "Record management authority",
  requestAuthorisation: "Request funding",
  authoriseEmergencyOverride: "Use emergency float",
  recordAuthorisation: "Confirm funding",
  ratify: "Ratify emergency spending",
  cancelCase: "Cancel case",
  startSourcing: "Find accommodation",
  recordSuitabilityOffer: "Record an offer",
  respondToOffer: "Record a response",
  electSelfSource: "Record a self-arranged stay",
  sendDecantAgreement: "Link sent agreement",
  recordAgreement: "Verify signed agreement",
  confirmPlacement: "Confirm move-out",
  returnKeys: "Update key custody",
  requestExtension: "Request an extension",
  decideExtension: "Decide extension",
  transferAccommodation: "Arrange a transfer",
  confirmTransfer: "Confirm transfer",
  completeInsituWorks: "Record completed works",
  markReadyForReturn: "Give notice of return",
  startHabitabilitySignOff: "Start return inspection",
  failHabitabilitySignOff: "Report failed inspection",
  completeReturn: "Sign off return",
  initiatePermanentRehousing: "Start permanent move",
  escalateToPermanent: "Switch to permanent move",
  completePermanentRehousing: "Complete permanent move",
  logExpense: "Record an expense",
  approveExpense: "Approve an expense",
  rejectExpense: "Reject an expense",
  reimburse: "Record reimbursement",
  upsertInsurerClaim: "Record insurance cover",
  settleInsurerClaim: "Settle claim",
  recordLiability: "Record liability",
  recordInspection: "Record empty home inspection",
  setComplaint: "Update complaint",
  startCostReconciliation: "Reconcile costs",
  closeCase: "Close case",
}
type Options = NonNullable<CaseField["options"]>
export const options = (values: readonly string[]) =>
  values.map((value) => ({ value, label: humanise(value) }))
const field = (
  name: string,
  label: string,
  control: CaseField["control"] = "text",
  optional = false,
  value?: string,
): CaseField => ({ name, label, control, optional, ...(value !== undefined ? { value } : {}) })
const select = (name: string, label: string, choices: Options, value?: string): CaseField => ({
  ...field(name, label, "select", false, value),
  options: choices,
})
const check = (name: string, label: string) => field(name, label, "check", true)
const money = (name: string, label: string, value?: bigint) =>
  field(
    name,
    label + " (£)",
    "money",
    false,
    value === undefined ? undefined : pounds(value).replace(/[£,]/g, ""),
  )
const optional = (name: string, label: string) => field(name, label, "text", true)
const date = (name: string, label: string, value?: string) =>
  field(name, label, "date", false, value)
const count = (name: string, label: string, value?: string) =>
  field(name, label, "integer", false, value)
const decision = (name: string, label: string, yes: string, no: string) =>
  select(name, label, [
    { value: "yes", label: yes },
    { value: "no", label: no },
  ])
function assessment(a?: Intake): CaseField[] {
  return [
    select("hazard", "Hazard", options(Assessment.fields.hazard.literals), a?.hazard),
    count("minBedroomsRequired", "Minimum bedrooms", String(a?.minBedroomsRequired ?? 1)),
    field("findings", "Assessment findings", "notes", false, a?.findings),
    count("childCount", "Children on tenancy", String(a?.childCount ?? 0)),
    field("schoolPostcode", "School postcode", "text", true, a?.schoolPostcode ?? undefined),
    field(
      "maxCommuteMinutes",
      "School journey limit (minutes)",
      "integer",
      true,
      a?.maxCommuteMinutes?.toString(),
    ),
    {
      name: "needs",
      label: "Household needs",
      control: "checks",
      options: options(Requirements.literals),
      checked: a?.needs ?? [],
    },
    {
      name: "systems",
      label: "Checks required after works",
      control: "checks",
      options: options(Systems.literals),
      checked: a?.systems ?? [],
    },
    field("householdNotes", "Household notes", "notes", true, a?.householdNotes ?? undefined),
  ]
}
export const intakeFields = (tenancies: Options) => [
  { ...select("tenancyId", "Active tenancy", tenancies), full: true },
  select("decantType", "Move type", options(DecantType.literals)),
  select("trigger", "Reason for move", options(Intake.fields.trigger.literals)),
  field("maintenanceIssueIds", "Repair IDs", "list", true),
  optional("complianceEventId", "Compliance event ID"),
  optional("parentIncidentId", "Shared incident ID"),
  ...assessment(),
]
const reason = field("reason", "Reason", "notes")
const funding = select("funding", "Funding source", options(Funding.literals))
const approval = field("approvalRef", "Approval reference")
const booking = field("bookingRef", "Booking reference")
const readings = (returning = false) => [
  field("electric", "Electricity reading", "integer", returning),
  field("gas", "Gas reading", "integer", true),
  field("water", "Water reading", "integer", true),
  field("meterEvidence", "Meter photographs", "text", returning),
]
const ready = (item: DecantCase) => [
  field("worksEvidence", "Completion evidence"),
  field("completionPhotos", "Completion photographs"),
  field(
    "completedIssueIds",
    "Completed repair IDs",
    "list",
    true,
    item.intake.maintenanceIssueIds.join(", "),
  ),
]
export const expenseOptions = options(ExpenseCategory.literals.filter((v) => v !== "accommodation"))
export function actionFields(tag: ActionName, item: DecantCase): CaseField[] {
  const plan = item.request
  const cap = money("approvedBudgetCapPence", "Approved total budget", plan?.estimatedCostPence)
  const insurer = optional("insurerApproval", "Insurer approval")
  const extend = [
    field("extensionId", "Extension ID", "text", false, item.extension?.id),
    money(
      "approvedBudgetCapPence",
      "Approved total budget",
      item.committedSpendPence + (item.extension?.incrementalCostPence ?? 0n),
    ),
    approval,
  ]
  const expense = select(
    "expenseId",
    "Expense",
    item.expenses
      .filter((e) =>
        tag === "reimburse"
          ? e.status === "approved" && e.tenantReimbursement
          : e.status === "pending",
      )
      .map((e) => ({
        value: e.id,
        label: [humanise(e.category), pounds(e.amountPence), e.receipt].join(" / "),
      })),
  )
  const agreement = field(
    "agreementRef",
    "Signed envelope ID",
    "text",
    false,
    item.envelopeId ?? undefined,
  )
  switch (tag) {
    case "update":
      return assessment(item.intake)
    case "recordMandate":
      return [field("mandate", "Written mandate")]
    case "requestAuthorisation":
    case "authoriseEmergencyOverride":
      return [
        select("rentTreatmentModel", "Rent treatment", [
          { value: RentModel.literals[0], label: "Self-arranged or permanent, full reduction" },
          { value: RentModel.literals[1], label: "Funded stay, rent continues" },
          { value: RentModel.literals[2], label: "Works in place, partial reduction" },
        ]),
        field("rentAbatementBps", "Rent reduction (%)", "money"),
        date("displacementStartDate", "Start date"),
        money("estimatedCostPence", "Estimated cost"),
        ...(tag === "requestAuthorisation"
          ? [funding]
          : [
              select("funding", "Funding source", options(["agency"]), "agency"),
              field("emergencyOverrideReason", "Reason for override", "notes"),
            ]),
      ]
    case "recordAuthorisation":
      return [cap, approval, insurer]
    case "ratify":
      return [funding, cap, approval, insurer]
    case "cancelCase":
      return [
        reason,
        optional("madeSafe", "Safety certificate"),
        optional("disengagement", "Management disengagement"),
      ]
    case "startSourcing":
      return []
    case "recordSuitabilityOffer":
      return [
        field("unit", "Address or unit"),
        money("nightlyRatePence", "Nightly rate"),
        date("checkInDate", "Check-in", plan?.displacementStartDate),
        date("checkoutDate", "Check-out"),
        count("bedrooms", "Bedrooms"),
        count("capacity", "Occupancy limit"),
        {
          name: "provisions",
          label: "Available facilities",
          control: "checks",
          options: options(Requirements.literals),
        },
        field("schoolMinutes", "School journey (minutes)", "integer", true),
        check("schoolTransportFunded", "School travel funded"),
        check("boardingFunded", "Pet boarding funded"),
        check("subsistenceFunded", "Meals funded"),
        field("evidence", "Offer evidence"),
        select("response", "Resident response", options(Offer.fields.response.literals), "pending"),
        field("refusalReason", "Reason for declining", "notes", true),
      ]
    case "respondToOffer":
      return [
        select(
          "offerId",
          "Offer",
          item.offers
            .filter((o) => o.status === "pending")
            .map((o) => ({ label: o.unit + " / " + o.checkInDate, value: o.id })),
        ),
        decision("accepted", "Response", "Accept", "Decline"),
        { ...reason, optional: true },
      ]
    case "electSelfSource":
      return [field("election", "Resident election reference")]
    case "sendDecantAgreement":
      return [field("envelopeId", "Sent envelope ID")]
    case "recordAgreement":
      return [agreement]
    case "confirmPlacement":
      return [
        booking,
        field("selfCheckoutDate", "Self-arranged checkout", "date", true),
        field("keySetId", "Key set ID"),
        field("holderPartyId", "Key holder party ID"),
        ...readings(),
        select("isolation", "Utility isolation", options(Vacate.fields.isolation.literals)),
        { ...agreement, optional: true, value: item.agreementRef ?? item.envelopeId ?? "" },
        optional("interimConsent", "Emergency consent evidence"),
      ]
    case "returnKeys":
      return [decision("lost", "Key status", "Lost", "Returned"), reason]
    case "requestExtension":
      return [
        date("requestedNewCheckoutDate", "New checkout"),
        money("incrementalCostPence", "Extra cost"),
        reason,
      ]
    case "decideExtension":
      return [
        select("decision", "Decision", options(["approved", "declined"])),
        ...extend,
        { ...booking, optional: true },
      ]
    case "transferAccommodation":
      return extend
    case "confirmTransfer":
      return [booking, agreement]
    case "completeInsituWorks":
      return ready(item)
    case "markReadyForReturn":
      return [date("returnDate", "Return date"), ...ready(item)]
    case "startHabitabilitySignOff":
      return [field("inspectionSlot", "Inspection appointment")]
    case "failHabitabilitySignOff":
      return [reason, field("failureEvidence", "Failure evidence")]
    case "completeReturn":
      return [
        field("inspectionRef", "Inspection reference"),
        field("deepCleanEvidence", "Deep clean evidence"),
        optional("gasCertificate", "Gas certificate ID"),
        optional("electricalCertificate", "Electrical report ID"),
        optional("alarmTest", "Smoke alarm test ID"),
        optional("asbestosClearance", "Asbestos clearance ID"),
        optional("dryOutCertificate", "Dry-out certificate"),
        ...readings(true),
        optional("keysReturned", "Key handover evidence"),
      ]
    case "initiatePermanentRehousing":
    case "escalateToPermanent":
      return [
        field("instruction", "Landlord instruction"),
        field("determination", "Permanent move determination"),
      ]
    case "completePermanentRehousing":
      return [
        field("completedDeed", "Surrender envelope ID"),
        field("depositSettlement", "Deposit settlement"),
        field("zeroBalanceEvidence", "Final statement"),
        field("keysReturned", "Key handover evidence"),
        optional("replacementTenancyId", "New tenancy ID"),
        optional("rightToRent", "Right to rent evidence"),
        optional("depositProtection", "Deposit protection evidence"),
        optional("externalMove", "External move confirmation"),
      ]
    case "logExpense":
      return [
        select("category", "Cost type", expenseOptions),
        field("payee", "Payee"),
        money("amountPence", "Amount"),
        date("incurredOn", "Last day covered"),
        count("days", "Days", "1"),
        field("receipt", "Receipt reference"),
        check("tenantReimbursement", "Reimburse tenant"),
      ]
    case "approveExpense":
      return [
        expense,
        select("payer", "Payer", options(Funding.literals)),
        money("insurerPence", "Insurer share", 0n),
        approval,
      ]
    case "rejectExpense":
      return [expense, reason]
    case "reimburse":
      return [expense, field("paymentRef", "Bank payment reference")]
    case "upsertInsurerClaim":
      return [
        field("insurerName", "Insurer"),
        field("policyNumber", "Policy number"),
        field("insurerClaimRef", "Claim reference"),
        field("lossAdjusterEmail", "Loss adjuster email", "email"),
        money("policyAlternativeAccommLimitPence", "Accommodation limit"),
        money("policyLossOfRentLimitPence", "Loss of rent limit"),
        money("policyExcessPence", "Policy excess"),
      ]
    case "settleInsurerClaim":
      return [
        money("amountPence", "Settlement"),
        field("settlementRef", "Settlement reference"),
        select(
          "shortfall",
          "Any shortfall charged to",
          options(["landlord", "agency", "receivable"]),
        ),
      ]
    case "recordLiability":
      return [
        select(
          "finding",
          "Finding",
          options(["tenant_fault_suspected", "tenant_fault_confirmed", "cleared"]),
        ),
        field("evidence", "Evidence"),
      ]
    case "recordInspection":
      return [
        field("photoEvidence", "Photographs"),
        field("perimeterChecked", "Perimeter checked", "check"),
      ]
    case "setComplaint":
      return [
        decision("open", "Complaint", "Open", "Resolved"),
        field("reference", "Complaint reference"),
      ]
    case "startCostReconciliation":
      return [
        optional("checkoutEvidence", "Checkout confirmation"),
        optional("utilityResolution", "Utility settlement"),
      ]
    case "closeCase":
      return [
        field("ledgerConfirmation", "Reconciled statement"),
        field("archiveRef", "Archive reference"),
        decision("safeToMarket", "Marketing", "Release hold", "Retain hold"),
      ]
  }
}
const read = (f: CaseField, data: FormData) => {
  const v = String(data.get(f.name) ?? "").trim()
  if (f.control === "check") return data.has(f.name)
  if (f.control === "checks") return data.getAll(f.name).map(String)
  if (f.control === "list")
    return v
      .split(",")
      .map((x) => x.trim())
      .filter(Boolean)
  if (!v && f.optional) return null
  if (f.name === "rentAbatementBps") return Number(decimalPence(v))
  if (f.control === "integer") return Number(v)
  if (f.control === "money") return decimalPence(v)
  if (f.control === "select" && (v === "yes" || v === "no")) return v === "yes"
  return v
}
const readForm = (fields: CaseField[], form: FormData) =>
  Object.fromEntries(fields.map((f) => [f.name, read(f, form)]))
export const decodeIntake = (fields: CaseField[], form: FormData) =>
  Schema.decodeUnknownSync(Intake)(readForm(fields, form))
export const decodeAction = (tag: ActionName, fields: CaseField[], form: FormData) =>
  Schema.decodeUnknownSync(Action)({ _tag: tag, ...readForm(fields, form) })
