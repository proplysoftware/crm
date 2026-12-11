import { Effect } from "effect"

import type {
  Method,
  Outcome,
  PortalAction,
  Proposal,
  RentReviewSource,
  ReviewAction,
  ReviewEvent,
  ReviewState,
  ReviewStatus,
} from "@proply/contracts/rent-increases"

import { addLondonDays, addLondonMonths, londonDate } from "../appraisal/domain/dates"
import { REVIEW } from "./config"
import { anniversary, dateError, later, nextPeriod, previewDates } from "./dates"
import { invalid, problem } from "./errors"

export const initial: ReviewState = {
  status: "ReviewDue",
  proposal: null,
  approvedBy: [],
  approvedAt: null,
  revisionCount: 0,
  reason: null,
  signedBy: null,
  signedAt: null,
  formHash: null,
  service: null,
  acceptances: [],
  referral: null,
  determination: null,
  outcome: null,
  defect: null,
  deferredUntil: null,
}
export const closed = (status: ReviewStatus) =>
  status === "LandlordDeclined" ||
  status === "EffectiveAndApplied" ||
  status === "WithdrawnByLandlord" ||
  status === "Invalidated"

export const canContinue = (source: RentReviewSource, date: string) =>
  (source.status === "active" && (!source.vacateDate || source.vacateDate >= date)) ||
  ((source.status === "ending" || source.status === "notice_served") &&
    source.vacateDate !== null &&
    source.vacateDate >= date)

const inactiveTenancy = () =>
  problem("TENANCY_ENDING_OR_INACTIVE", "The tenancy is ending or inactive.")
export const eligibility = (source: RentReviewSource, today: string, manual: boolean) => {
  if (
    source.jurisdiction !== "england" ||
    source.statutoryRegime !== "england_rra_2025" ||
    !["assured_periodic", "assured_shorthold", "hmo"].includes(source.tenancyType) ||
    source.rentPence * REVIEW.periods[source.frequency] > REVIEW.highRentThreshold ||
    today < REVIEW.commencement
  )
    return problem(
      "UNSUPPORTED_TENANCY",
      "This tenancy is outside the English private assured periodic process.",
    )
  if (source.status !== "active" || source.vacateDate) return inactiveTenancy()
  if (!source.ownersVerified)
    return problem("MISSING_AUTHORITY", "Verify the owners and their instruction first.")
  if (anniversary(source) > addLondonDays(today, manual ? REVIEW.manualDays : REVIEW.triggerDays))
    return problem(
      "REVIEW_TOO_EARLY",
      "The tenancy is outside the review window.",
      412,
      nextPeriod(source, anniversary(source)),
    )
  return null
}

export const methodError = (source: RentReviewSource, method: Method) => {
  if (
    method === "email_consented" &&
    (!source.allowedServiceMethods.includes(method) ||
      source.tenants.some((t) => !t.email || !t.serviceByEmailConsent || t.doNotEmail))
  )
    return problem(
      "EMAIL_SERVICE_NOT_CONSENTED",
      "Email requires an express clause and every tenant's current consent.",
    )
  if (!source.allowedServiceMethods.includes(method))
    return problem("MISSING_AUTHORITY", "The tenancy does not authorise this delivery method.")
  return null
}

const proofError = () =>
  problem(
    "SERVICE_PROOF_REQUIRED",
    "Supply proof of the signed notice and delivery to every tenant.",
  )
const invalidTransition = () =>
  problem("INVALID_TRANSITION", "This action is unavailable at the current stage.", 409)
export const proposalError = (source: RentReviewSource, p: Proposal, at: Date) => {
  if (p.tenantFeePence)
    return problem(
      "TFA_PROHIBITED_RENT_REVIEW_FEE",
      "A rent review cannot charge the tenant a fee.",
    )
  if (p.depositTopUpPence)
    return problem(
      "DEPOSIT_TOP_UP_PROHIBITED_ON_RENT_INCREASE",
      "The tenancy deposit must stay unchanged.",
    )
  if (source.serviceLevel === "rent_collection" && !p.instructionReference)
    return problem("MISSING_AUTHORITY", "Record the landlord’s written instruction.")
  if (p.mechanism !== "section_13_form_4a")
    return problem(
      "CONTRACTUAL_RENT_REVIEW_VOID_ENGLAND_RRA",
      "Use the prescribed Form 4A process.",
    )
  if (source.serviceLevel === "let_only" && !p.instructionReference)
    return problem(
      "LET_ONLY_NO_SERVICE_AUTHORITY",
      "Record the signed one-off instruction and fee acceptance.",
      403,
    )
  if (source.serviceLevel === "fully_managed" && p.comparables.length === 0)
    return invalid("Add at least one comparable rent.")
  if (p.comparables.some((c) => c.observedOn > londonDate(at)))
    return invalid("Comparable rents cannot be future observations.")
  if (!canContinue(source, p.effectiveDate)) return inactiveTenancy()
  if (p.proposedRentPence <= source.rentPence)
    return invalid("Enter an increase above the current rent.")
  if (Object.values(p.charges).reduce((a, b) => a + b, 0n) > p.proposedRentPence)
    return invalid("Included charges exceed the proposed rent.")
  const planned = new Date(p.plannedDispatchAt)
  return (
    methodError(source, p.method) ??
    dateError(source, p.method, planned > at ? planned : at, p.effectiveDate)
  )
}

interface Step {
  state: ReviewState
  events: ReviewEvent[]
}
const step = (state: ReviewState, ...events: ReviewEvent[]): Step => ({ state, events })
const schedule = (state: ReviewState, outcome: Outcome, ...events: ReviewEvent[]) =>
  step({ ...state, outcome, status: "ScheduledForEffectiveDate" }, ...events, "scheduled")
export type InternalAction =
  | ReviewAction
  | PortalAction
  | { type: "expire" }
  | { type: "cancel-tenancy" }
export interface Transition {
  source: RentReviewSource
  state: ReviewState
  at: Date
  action: InternalAction
  unchangedInstruction?: boolean
  partyId?: string
  evidenceId?: string
}

export const transition = Effect.fn("RentIncrease.transition")(function* (input: Transition) {
  const { source, state, at, action, partyId, evidenceId } = input
  const p = state.proposal
  const today = londonDate(at)
  const status = state.status
  const applied = status === "EffectiveAndApplied"
  const ftt = status === "ChallengedAtTribunal"
  const scheduled = status === "ScheduledForEffectiveDate"
  const pending =
    status === "NoticeServed" || (scheduled && state.outcome?.basis === "explicit_tenant_consent")
  const due = state.outcome?.effectiveDate ?? p?.effectiveDate
  const time = at.toISOString()
  if ("evidence" in action && !evidenceId) return yield* proofError()
  switch (action.type) {
    case "proposal": {
      if (status !== "ReviewDue" && status !== "DraftProposed") return yield* invalidTransition()
      const error = proposalError(source, action.proposal, at)
      if (error) return yield* error
      return step(
        { ...state, proposal: action.proposal, reason: null, status: "DraftProposed" },
        "proposed",
      )
    }
    case "request-approval": {
      if (status !== "DraftProposed" || !p || !source.ownersVerified)
        return yield* invalidTransition()
      const error = proposalError(source, p, at)
      if (error) return yield* error
      return step(
        { ...state, approvedBy: [], status: "AwaitingLandlordApproval" },
        "approval_requested",
      )
    }
    case "landlord-decision": {
      if (status !== "AwaitingLandlordApproval" || !p || (!partyId && !evidenceId))
        return yield* invalidTransition()
      if (
        partyId &&
        (!source.owners.some((o) => o.id === partyId) || state.approvedBy.includes(partyId))
      )
        return yield* invalidTransition()
      const d = action.decision
      if (d.decision === "decline") {
        if (d.deferUntil && d.deferUntil <= today)
          return yield* invalid("Choose a future review date.")
        return step(
          { ...state, status: "LandlordDeclined", reason: d.reason, deferredUntil: d.deferUntil },
          "landlord_declined",
        )
      }
      if (d.decision === "revise") {
        const proposal = { ...p, proposedRentPence: d.rentPence, effectiveDate: d.effectiveDate }
        const error = proposalError(source, proposal, at)
        if (error) return yield* error
        return step(
          {
            ...state,
            proposal,
            status: "DraftProposed",
            reason: d.reason,
            revisionCount: state.revisionCount + 1,
            approvedBy: [],
          },
          "revision_requested",
        )
      }
      const error = proposalError(source, p, at)
      if (error) return yield* error
      const approvedBy = partyId ? [...state.approvedBy, partyId] : source.owners.map((o) => o.id)
      if (approvedBy.length < source.owners.length)
        return step({ ...state, approvedBy }, "owner_approved")
      return step({ ...state, approvedBy, approvedAt: time, status: "NoticeReady" }, "notice_ready")
    }
    case "reopen":
      if ((status !== "NoticeReady" && status !== "AwaitingLandlordApproval") || state.service)
        return yield* invalidTransition()
      return step(
        {
          ...initial,
          proposal: p,
          status: "DraftProposed",
          revisionCount: state.revisionCount + 1,
        },
        "reopened",
      )
    case "sign": {
      if (status !== "NoticeReady" || !p || state.signedAt) return yield* invalidTransition()
      const error = proposalError(source, p, at)
      if (error) return yield* error
      return step({ ...state, signedBy: action.signature, signedAt: time }, "signed")
    }
    case "serve": {
      if (status !== "NoticeReady" || !p || !state.signedAt || !state.formHash || state.service)
        return yield* invalidTransition()
      const dispatch = new Date(action.dispatchedAt)
      if (
        dispatch > at ||
        dispatch < new Date(state.signedAt) ||
        !evidenceId ||
        action.formHash !== state.formHash ||
        action.proof.length !== source.tenants.length ||
        source.tenants.some((t) => !action.proof.some((row) => row.partyId === t.id)) ||
        (p.method === "recorded_plus_first_class" && action.proof.some((row) => !row.tracking)) ||
        (p.method === "email_consented" &&
          new Set(action.proof.map((row) => row.receipt)).size !== action.proof.length)
      )
        return yield* proofError()
      if (!canContinue(source, p.effectiveDate) || today >= p.effectiveDate)
        return yield* inactiveTenancy()
      const error =
        methodError(source, p.method) ?? dateError(source, p.method, dispatch, p.effectiveDate)
      if (error) return yield* error
      const { deemedServiceDate } = previewDates(source, p.method, dispatch)
      return step(
        {
          ...state,
          status: "NoticeServed",
          service: {
            dispatchedAt: action.dispatchedAt,
            deemedServiceDate,
            proof: action.proof,
            witness: action.witness,
            formHash: state.formHash,
            evidenceId,
            challengeDeadline: addLondonDays(p.effectiveDate, -1),
          },
        },
        "notice_served",
      )
    }
    case "tenant-accept":
    case "expire": {
      const explicit = action.type === "tenant-accept"
      if (status !== "NoticeServed" || !p || !state.service || explicit !== today < p.effectiveDate)
        return yield* invalidTransition()
      if (explicit && !partyId && !evidenceId) return yield* proofError()
      if (
        partyId &&
        (!source.tenants.some((t) => t.id === partyId) || state.acceptances.includes(partyId))
      )
        return yield* invalidTransition()
      if (!canContinue(source, p.effectiveDate)) return yield* inactiveTenancy()
      const acceptances = partyId
        ? [...state.acceptances, partyId]
        : explicit
          ? source.tenants.map((t) => t.id)
          : state.acceptances
      if (explicit && acceptances.length < source.tenants.length)
        return step({ ...state, acceptances }, "tenant_accepted")
      return schedule(
        { ...state, acceptances },
        {
          basis: explicit ? "explicit_tenant_consent" : "statutory_uncontested_deemed",
          rentPence: p.proposedRentPence,
          effectiveDate: p.effectiveDate,
        },
        "tenant_agreed",
      )
    }
    case "negotiate-lower": {
      if (
        !p ||
        (!pending && !ftt) ||
        today >= p.effectiveDate ||
        (ftt && !action.withdrawalReference)
      )
        return yield* invalidTransition()
      if (action.rentPence >= p.proposedRentPence)
        return yield* problem(
          "AGREED_RENT_EXCEEDS_NOTICE_PROPOSAL",
          "The agreed rent must be lower than the notice.",
        )
      if (
        action.effectiveDate < p.effectiveDate ||
        nextPeriod(source, action.effectiveDate) !== action.effectiveDate
      )
        return yield* problem(
          "EFFECTIVE_DATE_NOT_PERIOD_START",
          "Choose the proposed date or a later rent period.",
        )
      if (!canContinue(source, action.effectiveDate)) return yield* inactiveTenancy()
      return schedule(
        { ...state, reason: action.withdrawalReference },
        {
          basis: "negotiated_lower",
          rentPence: action.rentPence,
          effectiveDate: action.effectiveDate,
        },
        "negotiated_lower",
      )
    }
    case "tribunal-referral": {
      const r = action.referral
      if (
        !p ||
        !state.service ||
        (!pending && !scheduled && !applied) ||
        state.referral ||
        state.outcome?.basis === "negotiated_lower"
      )
        return yield* invalidTransition()
      if (
        !source.tenants.some((t) => t.id === r.partyId) ||
        r.submittedDate > today ||
        r.submittedDate < londonDate(new Date(state.service.dispatchedAt))
      )
        return yield* invalid("Check the referring tenant and submission date.")
      if (r.submittedDate >= p.effectiveDate && !r.lateAcceptanceReference)
        return yield* problem(
          "TRIBUNAL_REFERRAL_OUT_OF_TIME",
          "Attach the tribunal's late acceptance.",
        )
      return step(
        { ...state, status: "ChallengedAtTribunal", referral: r, outcome: null },
        ...(applied ? ["tribunal_hold_rollback" as const] : []),
        "tribunal_referred",
      )
    }
    case "tribunal-determination": {
      if (!ftt || !p || !state.referral) return yield* invalidTransition()
      const d = action.determination
      if (d.determinationDate > today || d.determinationDate < state.referral.submittedDate)
        return yield* invalid("Check the determination date.")
      const cap = d.marketRentPence < p.proposedRentPence ? d.marketRentPence : p.proposedRentPence
      if (d.orderedRentPence !== cap)
        return yield* problem(
          "TRIBUNAL_RENT_EXCEEDS_PROPOSED_CAP",
          "Check the ordered rent against the lower of market and proposed rent.",
          422,
        )
      const earliest = nextPeriod(source, later(p.effectiveDate, d.determinationDate))
      if (d.effectiveDate < earliest)
        return yield* problem(
          "TRIBUNAL_BACKDATING_PROHIBITED_RRA",
          "The order cannot take effect before the next eligible period.",
          412,
          earliest,
        )
      if (!d.hardship && d.effectiveDate !== earliest)
        return yield* problem(
          "EFFECTIVE_DATE_NOT_PERIOD_START",
          "Use the first eligible period unless the order specifies hardship.",
          412,
          earliest,
        )
      if (
        d.hardship &&
        (d.effectiveDate <= earliest ||
          d.effectiveDate >= addLondonMonths(d.determinationDate, REVIEW.hardshipMonths))
      )
        return yield* problem(
          "HARDSHIP_DEFERRAL_EXCEEDS_STATUTORY_MAX",
          "Check the hardship date against the written order.",
          422,
        )
      if (!canContinue(source, d.effectiveDate)) return yield* inactiveTenancy()
      return schedule(
        { ...state, determination: d },
        { basis: "tribunal", rentPence: d.orderedRentPence, effectiveDate: d.effectiveDate },
        "tribunal_determined",
        ...(d.hardship ? ["hardship_deferred" as const] : []),
      )
    }
    case "tribunal-withdraw": {
      if (!ftt || !p || !state.referral) return yield* invalidTransition()
      if (action.withdrawalDate < state.referral.submittedDate || action.withdrawalDate > today)
        return yield* invalid("Check the withdrawal date.")
      const date = nextPeriod(source, later(action.withdrawalDate, p.effectiveDate))
      if (!canContinue(source, date)) return yield* inactiveTenancy()
      return schedule(
        state,
        { basis: "tribunal_withdrawn", rentPence: p.proposedRentPence, effectiveDate: date },
        "tribunal_withdrawn",
      )
    }
    case "apply":
      if (!scheduled || !state.outcome || today < state.outcome.effectiveDate)
        return yield* invalidTransition()
      if (!canContinue(source, state.outcome.effectiveDate)) return yield* inactiveTenancy()
      return step({ ...state, status: "EffectiveAndApplied" }, "applied")
    case "withdraw":
    case "cancel-tenancy":
      if (applied)
        return yield* problem(
          "CANNOT_WITHDRAW_APPLIED_INCREASE",
          "An applied rent requires a corrective revision.",
        )
      if (
        closed(status) ||
        (action.type === "withdraw" && state.service && due && today >= due && !ftt)
      )
        return yield* invalidTransition()
      return step(
        {
          ...state,
          status: "WithdrawnByLandlord",
          reason:
            action.type === "withdraw" ? action.reason : "TENANT_VACATING_BEFORE_EFFECTIVE_DATE",
        },
        "withdrawn",
      )
    case "invalidate":
    case "remediate-invalid-applied":
      if (
        !state.service ||
        applied !== (action.type === "remediate-invalid-applied") ||
        (!applied && closed(status))
      )
        return yield* invalidTransition()
      return step(
        { ...state, defect: action.defect, status: "Invalidated", reason: action.reason },
        applied ? "remediated" : "invalidated",
      )
    case "clone-reserve": {
      if (status !== "Invalidated" || !p || new Date(action.plannedDispatchAt) < at)
        return yield* invalidTransition()
      const { earliestValidEffectiveDate } = previewDates(
        source,
        action.method,
        new Date(action.plannedDispatchAt),
      )
      const proposal = {
        ...p,
        effectiveDate: earliestValidEffectiveDate,
        method: action.method,
        plannedDispatchAt: action.plannedDispatchAt,
      }
      const error = proposalError(source, proposal, at)
      if (error) return yield* error
      if (
        input.unchangedInstruction &&
        source.ownersVerified &&
        source.serviceLevel === "fully_managed" &&
        source.reviewFeePence === 0n &&
        state.approvedAt &&
        source.owners.length === state.approvedBy.length &&
        source.owners.every((owner) => state.approvedBy.includes(owner.id)) &&
        state.defect !== "DEFECTIVE_PARTY_OR_ADDRESS" &&
        !state.referral &&
        state.outcome?.basis !== "negotiated_lower" &&
        p.effectiveDate > today
      )
        return step(
          {
            ...initial,
            proposal,
            approvedAt: state.approvedAt,
            approvedBy: state.approvedBy,
            status: "NoticeReady",
          },
          "proposed",
          "notice_ready",
        )
      return step({ ...initial, proposal, status: "DraftProposed" }, "review_due", "proposed")
    }
  }
})
