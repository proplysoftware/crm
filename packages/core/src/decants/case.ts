import { Schema } from "effect"
import {
  Assessment,
  Expense,
  Extension,
  FundingRequest,
  Offer,
  Policy,
  SignOff,
  Vacate,
  type Action,
  type DecantCase,
  type DecantTenancy,
  type Intake,
  type Placement,
} from "@proply/contracts/decants"
import { addLondonDays, londonDate, londonDayStart } from "../appraisal/domain/dates"
import { DAY_MS } from "../units"
import { expenseGuard, journal, policyWarning } from "./money"
import {
  assessmentGaps,
  checkPlan,
  currentPlacement,
  days,
  emergency,
  fail,
  finish,
  inSitu,
  insured,
  later,
  limits,
  nextWeekday,
  requiresWatch,
  schedule,
  selfArranged,
  signOffGaps,
  signed,
  summarise,
  terminal,
  timing,
  type Draft,
} from "./rules"

function assess(intake: Intake, tenancy: DecantTenancy) {
  if (intake.childCount + tenancy.adultPartyIds.length !== tenancy.affectedOccupierPartyIds.length)
    throw fail("INVALID_INPUT", "The child count must match the current tenancy roster.")
  if (intake.trigger === "maintenance" && !intake.maintenanceIssueIds.length)
    throw fail("EVIDENCE_REQUIRED", "Link the maintenance issue.")
  if (intake.trigger === "compliance" && !intake.complianceEventId)
    throw fail("EVIDENCE_REQUIRED", "Link the failed compliance check.")
  if (intake.trigger === "flood" && !intake.systems.includes("dry_out"))
    throw fail("EVIDENCE_REQUIRED", "Include dry-out verification after flooding.")
}
export function openCase(
  tenancy: DecantTenancy,
  intake: Intake,
  id: string,
  reference: string,
  at: Date,
): DecantCase {
  assess(intake, tenancy)
  const stamp = at.toISOString()
  const item: Draft = {
    id,
    reference,
    tenancy,
    intake,
    branchId: tenancy.branchId,
    propertyId: tenancy.propertyId,
    tenancyId: tenancy.tenancyId,
    tenancyReference: tenancy.reference,
    address: tenancy.address,
    createdAt: stamp,
    updatedAt: stamp,
    version: 1,
    decantType: intake.decantType,
    status: "Assessed",
    nextDue: null,
    checkoutDate: null,
    approvedBudgetCapPence: 0n,
    committedSpendPence: 0n,
    mandate: null,
    request: null,
    overrideUntil: null,
    approvedAt: null,
    offers: [],
    placements: [],
    vacate: null,
    extension: null,
    envelopeId: null,
    agreementRef: null,
    interimConsent: null,
    works: null,
    returnDate: null,
    signOff: null,
    returnedAt: null,
    liability: "cleared",
    replacementTenancyId: null,
    complaintOpen: false,
    marketingHold: true,
    abatement: null,
    arrearsHeld: false,
    creditPence: 0n,
    expenses: [],
    policy: null,
    insurerDuePence: 0n,
    floatPence: 0n,
    settled: false,
    postings: [],
    tasks: [],
  }
  if (tenancy.serviceLevel === "let_only")
    schedule(item, "mandate", "Notify landlord and obtain management authority", stamp)
  if (
    emergency(item) ||
    intake.needs.some((n) => ["medical_power", "medication_fridge", "oxygen_storage"].includes(n))
  )
    schedule(
      item,
      "placement",
      "Confirm safe accommodation",
      later(at, timing.emergencyPlacementTargetMs),
    )
  return summarise(item)
}
function activate(item: Draft, from: string, percentBps: number) {
  if (!percentBps || item.abatement) return
  item.abatement = {
    organisationId: item.tenancy.organisationId,
    branchId: item.branchId,
    tenancyId: item.tenancyId,
    decantId: item.id,
    startDate: from,
    endDate: null,
    percentBps,
    resumeAfter: null,
    permanent: false,
  }
  item.arrearsHeld = true
}
function endStay(item: Draft, at: Date, permanent: boolean) {
  const today = londonDate(at)
  const until = permanent ? null : later(at, timing.postReturnArrearsGraceMs)
  if (item.abatement && !item.abatement.endDate) {
    const { startDate } = item.abatement
    if (today < startDate) throw fail("INVALID_INPUT", "Displacement has not started.")
    item.abatement = { ...item.abatement, endDate: today, resumeAfter: until, permanent }
  }
  item.placements = item.placements.map((p) =>
    p.status === "ended" ? p : { ...p, status: "ended" },
  )
  item.extension = null
  item.arrearsHeld = true
  finish(item, "inspection", "extension", "escalation", "remedial", "placement", "transfer")
  if (until) schedule(item, "grace", "Review arrears before resuming contact", until)
}
function planWatch(item: Draft, at: Date) {
  const placement = currentPlacement(item)
  if (!placement) return
  const checkout = londonDayStart(placement.checkoutDate)
  const lead = emergency(item)
    ? timing.extensionAlertEmergencyLeadMs
    : timing.extensionAlertPlannedLeadMs
  schedule(item, "extension", "Review checkout against works", later(checkout, -lead))
  if (requiresWatch(item) && !item.tasks.some((t) => t.kind === "inspection"))
    schedule(
      item,
      "inspection",
      "Inspect vacant home and photograph perimeter",
      later(at, timing.unoccupiedInsuranceWatchIntervalMs),
    )
}
function requireCover(item: Draft) {
  const request = item.request
  if (!request) throw fail("INVALID_TRANSITION", "Request funding first.")
  if (insured(request.funding) && !item.policy)
    throw fail("EVIDENCE_REQUIRED", "Record insurer details before requesting cover.")
  return request
}
function approve(item: Draft, cap: bigint, at: Date, insurerApproval: string | null) {
  const request = requireCover(item)
  if (insured(request.funding) && !insurerApproval)
    throw fail("EVIDENCE_REQUIRED", "Record the insurer approval.")
  if (cap < item.committedSpendPence || (!cap && !selfArranged(item) && !inSitu(item)))
    throw fail("CAP_EXCEEDED", "Approve enough to cover existing commitments.")
  item.approvedBudgetCapPence = cap
  item.approvedAt = at.toISOString()
  if (item.status === "AwaitingAuthorisation") item.status = "Authorised"
  if (inSitu(item)) {
    activate(item, request.displacementStartDate, request.rentAbatementBps)
    finish(item, "placement")
  }
  finish(item, "authorisation", "ratification")
}
function retireAgreement(item: Draft) {
  const former = [item.envelopeId, item.agreementRef].filter((value): value is string => !!value)
  if (former.length)
    item.retiredEnvelopes = [...new Set([...(item.retiredEnvelopes ?? []), ...former])]
  item.envelopeId = null
  item.agreementRef = null
  item.interimConsent = null
}
function verifyAgreement(item: Draft, id: string) {
  if (item.retiredEnvelopes?.includes(id) || (item.envelopeId && item.envelopeId !== id))
    throw fail("EVIDENCE_REQUIRED", "Use the current agreement for this stay.")
}
function recordResponse(
  item: Draft,
  action: Extract<Action, { _tag: "respondToOffer" }>,
  stamp: string,
) {
  const offered = item.offers.find((o) => o.id === action.offerId && o.status === "pending")
  if (!offered) throw fail("INVALID_TRANSITION", "Select a pending offer.")
  if (action.accepted && offered.criteriaFailed.length)
    throw fail("EVIDENCE_REQUIRED", "This unit fails the assessment. Find a suitable alternative.")
  if (!action.accepted && !action.reason)
    throw fail("EVIDENCE_REQUIRED", "Give a reason for the refusal.")
  if (action.accepted && item.offers.some((o) => o.status === "accepted" && o.id !== offered.id))
    retireAgreement(item)
  item.offers = item.offers.map((o) =>
    o.id === offered.id
      ? {
          ...o,
          refusalReason: action.reason,
          response: action.accepted ? "accepted" : "declined",
          status: action.accepted
            ? "accepted"
            : o.criteriaFailed.length
              ? "reasonably_declined"
              : "declined",
        }
      : action.accepted && o.status === "accepted"
        ? { ...o, status: "superseded" }
        : o,
  )
  if (!action.accepted && item.intake.hazard === "immediate_danger")
    schedule(item, "refusal", "Escalate refusal and arrange a safety referral", stamp)
}
function place(
  item: Draft,
  action: Extract<Action, { _tag: "confirmPlacement" | "confirmTransfer" }>,
  at: Date,
  book: ReturnType<typeof journal>,
) {
  const request = requireCover(item)
  const transfer = action._tag === "confirmTransfer"
  const old = currentPlacement(item)
  const accepted = item.offers.find((o) => o.status === "accepted")
  const first = selfArranged(item) ? request.displacementStartDate : accepted?.checkInDate
  const last = selfArranged(item) && !transfer ? action.selfCheckoutDate : accepted?.checkoutDate
  if (
    !first ||
    !last ||
    last <= first ||
    (!selfArranged(item) &&
      (!accepted || accepted.criteriaFailed.length || !accepted.nightlyRatePence))
  )
    throw fail("EVIDENCE_REQUIRED", "Confirm dates and an accepted suitable stay.")
  const today = londonDate(at)
  if (item.placements.some((p) => p.bookingRef === action.bookingRef))
    throw fail("IDEMPOTENCY_CONFLICT", "This booking is already recorded.")
  if (first > today && !transfer)
    throw fail("INVALID_INPUT", "Confirm move-out on or after check-in.")
  if (!transfer && first !== request.displacementStartDate)
    throw fail("GAP_NIGHTS", "Check-in must match the displacement date.")
  if (transfer && (!old || first > old.checkoutDate || last <= old.checkoutDate || first < today))
    throw fail("GAP_NIGHTS", "The new stay must start by checkout and extend cover without a gap.")
  if (
    item.overrideUntil &&
    (at.toISOString() >= item.overrideUntil ||
      londonDayStart(last) > new Date(item.overrideUntil) ||
      days(first, last) * DAY_MS > timing.emergencyInitialWindowMs)
  )
    throw fail("CAP_EXCEEDED", "Ratify the emergency budget before exceeding 72 hours.")
  if (action.agreementRef) {
    verifyAgreement(item, action.agreementRef)
    item.agreementRef = action.agreementRef
  }
  if (!signed(item)) {
    if (transfer || !emergency(item) || (!action.interimConsent && !item.interimConsent))
      throw fail("EVIDENCE_REQUIRED", "A signed agreement or emergency consent is required.")
    item.interimConsent = action.interimConsent ?? item.interimConsent
    schedule(
      item,
      "agreement",
      "Obtain the signed relocation agreement",
      later(at, timing.emergencyInterimAgreementFollowUpMs),
    )
  }
  if (!transfer) item.vacate = Schema.decodeUnknownSync(Schema.toType(Vacate))(action)
  const rate = selfArranged(item) ? 0n : (accepted?.nightlyRatePence ?? 0n)
  book.accommodation(rate * BigInt(days(first, last)), action.bookingRef)
  const stay: Placement = {
    id: `stay_${item.version}`,
    unit: selfArranged(item) ? "Self-arranged" : (accepted?.unit ?? ""),
    nightlyRatePence: rate,
    checkInDate: first,
    checkoutDate: last,
    bookingRef: action.bookingRef,
    offerId: accepted?.id ?? null,
    status: "active",
  }
  item.placements = [...item.placements.map((p) => ({ ...p, status: "ended" as const })), stay]
  item.extension = null
  item.status = "PlacedInTemporary"
  activate(item, first, request.rentAbatementBps)
  finish(item, "placement", "transfer", "refusal", "escalation")
  planWatch(item, at)
}
export function requestExtension(item: Draft, extension: typeof Extension.Type) {
  const stay = currentPlacement(item)
  if (!stay || extension.requestedNewCheckoutDate <= stay.checkoutDate || item.extension)
    throw fail("INVALID_TRANSITION", "Choose a later checkout for the active placement.")
  if (selfArranged(item) && extension.incrementalCostPence !== 0n)
    throw fail("DOUBLE_CHARGE", "A self-arranged stay has no accommodation commitment.")
  item.extension = { ...extension, id: `extension_${item.version}` }
  if (item.status !== "PermanentRehousing") item.status = "ExtensionRequested"
  finish(item, "extension")
  schedule(
    item,
    "escalation",
    "Escalate expiring accommodation",
    later(londonDayStart(stay.checkoutDate), -timing.extensionUrgentEscalationLeadMs),
  )
}
function extend(
  item: Draft,
  action: Extract<Action, { _tag: "decideExtension" | "transferAccommodation" }>,
  at: Date,
  book: ReturnType<typeof journal>,
) {
  const extension = item.extension
  const stay = currentPlacement(item)
  if (!extension || !stay || extension.id !== action.extensionId)
    throw fail("INVALID_TRANSITION", "This extension is no longer open.")
  if (action._tag === "decideExtension" && action.decision === "declined") {
    item.extension = null
    if (item.status !== "PermanentRehousing") item.status = "PlacedInTemporary"
    schedule(item, "escalation", "Arrange urgent alternative accommodation", at.toISOString())
    return
  }
  if (item.overrideUntil)
    throw fail("EVIDENCE_REQUIRED", "Ratify the office float before extending.")
  if (action.approvedBudgetCapPence < item.committedSpendPence + extension.incrementalCostPence)
    throw fail("CAP_EXCEEDED", "The extension exceeds the revised cap.")
  item.approvedBudgetCapPence = action.approvedBudgetCapPence
  finish(item, "escalation")
  if (action._tag === "transferAccommodation") {
    if (selfArranged(item))
      throw fail("INVALID_TRANSITION", "Extend the self-arranged stay directly.")
    retireAgreement(item)
    item.status = "SourcingAccommodation"
    item.offers = item.offers.map((o) =>
      o.status === "accepted" || o.status === "pending" ? { ...o, status: "superseded" } : o,
    )
    item.placements = item.placements.map((p) =>
      p.id === stay.id ? { ...p, status: "ending_transfer" } : p,
    )
    schedule(item, "transfer", "Book a continuous stay and arrange removals", at.toISOString())
  } else {
    if (!action.bookingRef)
      throw fail("EVIDENCE_REQUIRED", "Supply the extended booking reference.")
    const offered = item.offers.find((o) => o.id === stay.offerId)
    if (
      offered &&
      assessmentGaps(item, { ...offered, checkoutDate: extension.requestedNewCheckoutDate }).length
    )
      throw fail("EVIDENCE_REQUIRED", "Confirm cooking or funded subsistence for a longer stay.")
    book.accommodation(extension.incrementalCostPence, action.bookingRef)
    item.placements = item.placements.map((p) =>
      p.id === stay.id
        ? {
            ...p,
            checkoutDate: extension.requestedNewCheckoutDate,
            bookingRef: action.bookingRef ?? p.bookingRef,
          }
        : p,
    )
    if (item.status !== "PermanentRehousing") item.status = "PlacedInTemporary"
    planWatch(item, at)
  }
  item.extension = null
}
export function changeCase(before: DecantCase, action: Action, at: Date) {
  const stamp = at.toISOString()
  const today = londonDate(at)
  const item: Draft = { ...before, version: before.version + 1, updatedAt: stamp }
  const book = journal(item, today)
  const topics: string[] = []
  if (terminal(item)) throw fail("INVALID_TRANSITION", "The archived case is read-only.")
  switch (action._tag) {
    case "returnKeys":
      break
    case "recordMandate":
      item.mandate = action.mandate
      finish(item, "mandate")
      break
    case "update": {
      const updated = { ...item.intake, ...Schema.decodeUnknownSync(Assessment)(action) }
      assess(updated, item.tenancy)
      if (item.intake.hazard !== "none" && updated.hazard === "none")
        throw fail("EVIDENCE_REQUIRED", "A recorded hazard requires a certified resolution.")
      item.intake = updated
      break
    }
    case "requestAuthorisation":
    case "authoriseEmergencyOverride": {
      const request = Schema.decodeUnknownSync(Schema.toType(FundingRequest))(action)
      checkPlan(request, item.decantType, item.intake.hazard)
      if (request.displacementStartDate < item.tenancy.startDate)
        throw fail("INVALID_INPUT", "Displacement cannot predate the tenancy.")
      item.request = request
      if (action._tag === "authoriseEmergencyOverride") {
        if (
          !emergency(item) ||
          inSitu(item) ||
          request.funding !== "agency" ||
          request.estimatedCostPence > limits.emergencyOutOfHoursFloatCapPence ||
          request.displacementStartDate !== today
        )
          throw fail(
            "CAP_EXCEEDED",
            "Emergency cover must start today and use the capped office float.",
          )
        item.approvedBudgetCapPence = request.estimatedCostPence
        item.approvedAt = stamp
        item.overrideUntil = later(at, timing.emergencyInitialWindowMs)
        item.status = "Authorised"
        schedule(item, "ratification", "Ratify funding with landlord and insurer", nextWeekday(at))
        topics.push("decant.authorisation.decided")
      } else {
        requireCover(item)
        item.status = "AwaitingAuthorisation"
        schedule(
          item,
          "authorisation",
          "Follow up funding approval",
          later(
            at,
            emergency(item)
              ? timing.emergencyPlacementTargetMs
              : timing.emergencyInsurerNotificationDeadlineMs,
          ),
        )
        topics.push("decant.authorisation.requested")
      }
      break
    }
    case "recordAuthorisation":
    case "ratify": {
      if (action._tag === "ratify" && item.request) {
        item.request = { ...item.request, funding: action.funding }
        item.overrideUntil = null
      }
      approve(item, action.approvedBudgetCapPence, at, action.insurerApproval)
      topics.push("decant.authorisation.decided")
      break
    }
    case "cancelCase": {
      if (
        item.placements.length ||
        item.committedSpendPence ||
        item.complaintOpen ||
        item.abatement ||
        item.expenses.some((e) => e.status !== "rejected")
      )
        throw fail(
          "INVALID_TRANSITION",
          "Resolve open commitments through the return and reconciliation route.",
        )
      if (item.intake.hazard !== "none" && !action.madeSafe && !action.disengagement)
        throw fail(
          "EVIDENCE_REQUIRED",
          "Certify the hazard safe or record a management disengagement.",
        )
      item.status = "Cancelled"
      item.marketingHold = item.intake.hazard !== "none" && !action.madeSafe
      item.tasks = []
      topics.push("decant.case.cancelled")
      break
    }
    case "startSourcing":
      item.status = "SourcingAccommodation"
      break
    case "recordSuitabilityOffer": {
      const offer = Schema.decodeUnknownSync(Schema.toType(Offer))(action)
      if (offer.checkoutDate <= offer.checkInDate || offer.nightlyRatePence === 0n)
        throw fail("INVALID_INPUT", "Enter a positive nightly rate and a later checkout.")
      const id = `offer_${item.version}`
      item.offers = [
        ...item.offers,
        { ...offer, id, status: "pending", criteriaFailed: assessmentGaps(item, offer) },
      ]
      if (offer.response !== "pending")
        recordResponse(
          item,
          {
            _tag: "respondToOffer",
            offerId: id,
            accepted: offer.response === "accepted",
            reason: offer.refusalReason,
          },
          stamp,
        )
      break
    }
    case "respondToOffer":
      recordResponse(item, action, stamp)
      break
    case "electSelfSource":
      item.request = {
        ...requireCover(item),
        rentTreatmentModel: "model_a_full_abatement",
        rentAbatementBps: limits.fullRentAbatementBps,
      }
      retireAgreement(item)
      break
    case "sendDecantAgreement":
      if (item.retiredEnvelopes?.includes(action.envelopeId))
        throw fail("EVIDENCE_REQUIRED", "Use a new agreement for this stay.")
      if (item.envelopeId && item.envelopeId !== action.envelopeId) retireAgreement(item)
      item.envelopeId = action.envelopeId
      topics.push("decant.agreement.sent")
      break
    case "recordAgreement":
      verifyAgreement(item, action.agreementRef)
      item.agreementRef = action.agreementRef
      finish(item, "agreement")
      topics.push("decant.agreement.signed")
      break
    case "confirmTransfer":
    case "confirmPlacement":
      place(item, action, at, book)
      topics.push("decant.placement.confirmed")
      break
    case "requestExtension":
      requestExtension(item, Schema.decodeUnknownSync(Schema.toType(Extension))(action))
      topics.push("decant.extension.requested")
      break
    case "decideExtension":
    case "transferAccommodation":
      extend(item, action, at, book)
      topics.push("decant.extension.decided")
      break
    case "markReadyForReturn":
    case "completeInsituWorks": {
      if (item.intake.maintenanceIssueIds.some((id) => !action.completedIssueIds.includes(id)))
        throw fail("EVIDENCE_REQUIRED", "Confirm all linked repairs first.")
      item.works = {
        worksEvidence: action.worksEvidence,
        completionPhotos: action.completionPhotos,
      }
      finish(item, "remedial")
      if (action._tag === "markReadyForReturn") {
        const min = emergency(item)
          ? timing.returnNoticeEmergencyMinMs
          : timing.returnNoticePlannedMinMs
        if (londonDayStart(action.returnDate).getTime() < at.getTime() + min)
          throw fail("EVIDENCE_REQUIRED", "Allow the full notice period before the return date.")
        if (!item.checkoutDate || action.returnDate > item.checkoutDate)
          throw fail("GAP_NIGHTS", "Extend the placement through the return date.")
        item.returnDate = action.returnDate
        item.status = "ReadyForReturn"
        finish(item, "extension")
      } else item.status = "PostWorksHabitabilitySignOff"
      break
    }
    case "startHabitabilitySignOff":
      item.status = "PostWorksHabitabilitySignOff"
      break
    case "failHabitabilitySignOff": {
      item.status = inSitu(item) ? "Authorised" : "PlacedInTemporary"
      item.works = null
      item.returnDate = null
      schedule(item, "remedial", "Complete urgent remedial works", stamp)
      if (!inSitu(item)) {
        const stay = currentPlacement(item)
        if (
          stay &&
          londonDayStart(stay.checkoutDate).getTime() - at.getTime() <
            timing.returnNoticeEmergencyMinMs
        ) {
          requestExtension(item, {
            requestedNewCheckoutDate: addLondonDays(stay.checkoutDate, limits.extensionDays),
            incrementalCostPence: stay.nightlyRatePence * BigInt(limits.extensionDays),
            reason: action.reason,
          })
          topics.push("decant.extension.requested")
        } else planWatch(item, at)
      }
      topics.push("decant.habitability_signoff.recorded")
      break
    }
    case "completeReturn": {
      const gaps = signOffGaps(item, action)
      if (item.returnDate && today < item.returnDate) gaps.push("agreed return date")
      if (!item.works) gaps.push("completed works")
      if (!inSitu(item) && !signed(item)) gaps.push("signed agreement")
      if (gaps.length)
        throw fail("HABITABILITY_SIGNOFF_INCOMPLETE", "Still required — " + gaps.join(", "))
      item.signOff = Schema.decodeUnknownSync(SignOff)(action)
      if (
        item.vacate &&
        (["electric", "gas", "water"] as const).some((k) => {
          return (action[k] ?? 0) > (item.vacate?.[k] ?? 0)
        })
      )
        schedule(item, "utilities", "Reimburse works-period utility usage", stamp)
      item.returnDate = today
      item.returnedAt = stamp
      endStay(item, at, false)
      item.status = "ReturnedToProperty"
      topics.push("decant.habitability_signoff.recorded")
      break
    }
    case "initiatePermanentRehousing":
    case "escalateToPermanent": {
      item.status = "PermanentRehousing"
      item.decantType = "PermanentDecant"
      if (action._tag === "escalateToPermanent") topics.push("decant.escalated_to_permanent")
      else activate(item, requireCover(item).displacementStartDate, limits.fullRentAbatementBps)
      finish(item, "placement")
      break
    }
    case "completePermanentRehousing": {
      if (
        (action.externalMove && action.replacementTenancyId) ||
        (!action.externalMove &&
          (!action.replacementTenancyId || !action.depositProtection || !action.rightToRent)) ||
        action.replacementTenancyId === item.tenancyId
      )
        throw fail(
          "EVIDENCE_REQUIRED",
          "Confirm external rehousing or the new tenancy and its checks.",
        )
      if (item.checkoutDate && today > item.checkoutDate)
        throw fail("GAP_NIGHTS", "Resolve the gap in temporary accommodation.")
      item.replacementTenancyId = action.replacementTenancyId
      endStay(item, at, true)
      item.status = "SurrenderAndNewTenancy"
      topics.push("decant.permanent_rehousing.completed")
      break
    }
    case "logExpense": {
      expenseGuard(item, action)
      if (action.incurredOn > today)
        throw fail("INVALID_INPUT", "The receipt date is in the future.")
      item.expenses = [
        ...item.expenses,
        {
          ...Schema.decodeUnknownSync(Schema.toType(Expense))(action),
          id: `expense_${item.version}`,
          payer: null,
          insurerPence: 0n,
          status: "pending",
          paymentRef: null,
        },
      ]
      topics.push("decant.expense.logged")
      break
    }
    case "approveExpense":
    case "rejectExpense":
    case "reimburse": {
      const expense = item.expenses.find((e) => e.id === action.expenseId)
      if (!expense || expense.status !== (action._tag === "reimburse" ? "approved" : "pending"))
        throw fail("INVALID_TRANSITION", "Select an outstanding expense.")
      if (action._tag === "approveExpense") {
        if (expense.category === "disturbance_payment" && item.liability !== "cleared")
          throw fail("LEDGER_BLOCKED", "Resolve liability first.")
        book.approve(expense, action)
        if (expense.category === "utility_reimbursement") finish(item, "utilities")
      }
      if (action._tag === "reimburse" && !expense.tenantReimbursement)
        throw fail("INVALID_INPUT", "Select a tenant reimbursement.")
      if (action._tag === "reimburse") {
        if (item.expenses.some((e) => e.paymentRef === action.paymentRef))
          throw fail("IDEMPOTENCY_CONFLICT", "This payment reference is already in use.")
        book.reimburse(expense)
      }
      item.expenses = item.expenses.map((e) =>
        e.id !== expense.id
          ? e
          : action._tag === "approveExpense"
            ? { ...e, payer: action.payer, insurerPence: action.insurerPence, status: "approved" }
            : action._tag === "rejectExpense"
              ? { ...e, status: "rejected" }
              : { ...e, status: "paid", paymentRef: action.paymentRef },
      )

      break
    }
    case "upsertInsurerClaim":
      item.policy = Schema.decodeUnknownSync(Schema.toType(Policy))(action)
      break
    case "settleInsurerClaim":
      book.settle(action)
      topics.push("decant.insurer_claim.settled")
      break
    case "recordLiability":
      item.liability = action.finding
      break
    case "setComplaint":
      item.complaintOpen = action.open
      break
    case "recordInspection":
      schedule(
        item,
        "inspection",
        "Inspect vacant home and photograph perimeter",
        later(at, timing.unoccupiedInsuranceWatchIntervalMs),
      )
      break
    case "startCostReconciliation": {
      if (
        currentPlacement(item) ||
        (item.placements.length && !action.checkoutEvidence) ||
        item.expenses.some((e) => e.status === "pending") ||
        item.overrideUntil
      )
        throw fail(
          "EVIDENCE_REQUIRED",
          "Complete checkout, ratification and all expense decisions.",
        )
      if (item.tasks.some((t) => t.kind === "utilities") && !action.utilityResolution)
        throw fail("EVIDENCE_REQUIRED", "Resolve the utility reimbursement.")
      if (item.insurerDuePence) topics.push("decant.insurer_claim.submitted")
      item.status = "CostReconciliation"
      finish(item, "utilities", "policy")
      break
    }
    case "closeCase": {
      if (
        item.complaintOpen ||
        item.expenses.some((e) => e.status === "approved" && e.tenantReimbursement) ||
        (!item.settled && (item.insurerDuePence || item.floatPence)) ||
        item.overrideUntil
      )
        throw fail(
          "LEDGER_BLOCKED",
          "Resolve complaints, insurance, float and reimbursements before closure.",
        )
      item.marketingHold = !action.safeToMarket
      item.status = "Closed"
      item.tasks = item.tasks.filter((t) => t.kind === "grace")
      topics.push("decant.case.closed")
      break
    }
  }
  if (!item.abatement && !terminal(item)) {
    item.arrearsHeld =
      item.complaintOpen ||
      item.expenses.some(
        (e) => e.tenantReimbursement && ["pending", "approved"].includes(e.status),
      ) ||
      !!item.returnedAt ||
      item.status === "SurrenderAndNewTenancy"
  }
  if (item.request) checkPlan(item.request, item.intake.decantType, item.intake.hazard)
  if (!terminal(item) && item.status !== "CostReconciliation") policyWarning(item, stamp)
  if (before.status !== item.status) topics.push("decant.case.status_changed")
  if (!before.abatement && item.abatement) topics.push("decant.rent_abatement.activated")
  if (!before.abatement?.endDate && item.abatement?.endDate)
    topics.push("decant.rent_abatement.ended")
  if (!topics.length) topics.push("decant.case.updated")
  return { item: summarise(item), topics, postings: book.requests }
}
