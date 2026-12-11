import { Effect, Schema } from "effect"
import { expect, it } from "vitest"

import { parseReviewWrite, ReviewCommand, type ReviewState } from "@proply/contracts/rent-increases"
import { proposal, review, terms } from "./fixtures"
import { paymentDates } from "./reminders"
import { eligibility, initial, proposalError, transition, type InternalAction } from "./transition"

const dispatch = review.updatedAt.toISOString()
const ready: ReviewState = {
  ...review.state,
  signedAt: dispatch,
  signedBy: "Authorised agent",
  formHash: "digest",
}
const proof = terms.tenants.map((t) => ({
  partyId: t.id,
  receipt: "proof-" + t.id,
  tracking: null,
}))
const serve = {
  type: "serve",
  proof,
  witness: "W",
  formHash: "digest",
  dispatchedAt: dispatch,
  evidence: "document",
} as const
const run = (state: ReviewState, action: InternalAction, partyId?: string, at = review.updatedAt) =>
  transition({
    source: terms,
    state,
    action,
    evidenceId: "ev",
    at,
    ...(partyId ? { partyId } : {}),
  })
const ok = (...args: Parameters<typeof run>) => Effect.runSync(run(...args)).state
const failure = (...args: Parameters<typeof run>) => Effect.runSync(Effect.flip(run(...args))).code
const reference = {
  type: "tribunal-referral",
  referral: {
    partyId: "joint",
    reference: "1",
    submittedDate: "2026-08-20",
    lateAcceptanceReference: null,
  },
  evidence: "document",
} as const

it("requires England, current authority, and a recorded instruction for a one-off review", () => {
  expect(eligibility({ ...terms, jurisdiction: "wales" }, "2026-06-01", true)?.code).toBe(
    "UNSUPPORTED_TENANCY",
  )
  expect(eligibility({ ...terms, ownersVerified: false }, "2026-06-01", true)?.code).toBe(
    "MISSING_AUTHORITY",
  )
  expect(
    proposalError({ ...terms, serviceLevel: "let_only" }, proposal, review.updatedAt)?.code,
  ).toBe("LET_ONLY_NO_SERVICE_AUTHORITY")
  expect(
    proposalError({ ...terms, serviceLevel: "rent_collection" }, proposal, review.updatedAt)?.code,
  ).toBe("MISSING_AUTHORITY")
  expect(
    proposalError(terms, { ...proposal, mechanism: "contractual" }, review.updatedAt)?.code,
  ).toBe("CONTRACTUAL_RENT_REVIEW_VOID_ENGLAND_RRA")
  expect(
    proposalError(terms, { ...proposal, effectiveDate: "2026-10-01" }, review.updatedAt)?.code,
  ).toBe("TWO_MONTH_NOTICE_PERIOD_SHORT")
  expect(
    proposalError(terms, { ...proposal, effectiveDate: "2026-11-02" }, review.updatedAt)?.code,
  ).toBe("EFFECTIVE_DATE_NOT_PERIOD_START")
  expect(
    proposalError({ ...terms, lastIncrease: "2026-02-06" }, proposal, review.updatedAt)?.code,
  ).toBe("TWELVE_MONTH_INTERVAL_NOT_MET")
})

it("blocks tenant administration charges and deposit top-ups", () => {
  expect(proposalError(terms, { ...proposal, tenantFeePence: 1n }, review.updatedAt)?.code).toBe(
    "TFA_PROHIBITED_RENT_REVIEW_FEE",
  )
  expect(proposalError(terms, { ...proposal, depositTopUpPence: 1n }, review.updatedAt)?.code).toBe(
    "DEPOSIT_TOP_UP_PROHIBITED_ON_RENT_INCREASE",
  )
})

it("refuses incomplete proof, a missing email consent and late service", () => {
  expect(failure(ready, { ...serve, proof: proof.slice(0, 1) })).toBe("SERVICE_PROOF_REQUIRED")
  expect(
    failure(
      ready,
      { ...serve, dispatchedAt: "2026-10-10T09:00:00.000Z" },
      undefined,
      new Date("2026-10-10T12:00Z"),
    ),
  ).toBe("TWO_MONTH_NOTICE_PERIOD_SHORT")
  expect(
    failure({ ...ready, proposal: { ...proposal, method: "recorded_plus_first_class" } }, serve),
  ).toBe("SERVICE_PROOF_REQUIRED")
  expect(
    proposalError(
      {
        ...terms,
        tenants: terms.tenants.map((t) => ({ ...t, serviceByEmailConsent: t.id !== "joint" })),
      },
      { ...proposal, method: "email_consented" },
      review.updatedAt,
    )?.code,
  ).toBe("EMAIL_SERVICE_NOT_CONSENTED")
})

it("requires all acceptances and permits one joint tenant to place the change on hold", () => {
  const served = ok(ready, serve)
  const first = ok(served, { type: "tenant-accept" }, "tenant")
  expect(first.status).toBe("NoticeServed")
  expect(failure(first, { type: "tenant-accept" }, "tenant")).toBe("INVALID_TRANSITION")
  const agreed = ok(first, { type: "tenant-accept" }, "joint")
  expect(agreed.outcome?.basis).toBe("explicit_tenant_consent")
  const challenged = ok(agreed, reference)
  expect(challenged.outcome).toBeNull()
  expect(failure(challenged, { type: "apply" }, undefined, new Date("2026-11-02"))).toBe(
    "INVALID_TRANSITION",
  )
  expect(
    failure(
      served,
      { ...reference, referral: { ...reference.referral, submittedDate: "2026-11-01" } },
      undefined,
      new Date("2026-11-02"),
    ),
  ).toBe("TRIBUNAL_REFERRAL_OUT_OF_TIME")
})

it("keeps the tribunal cap and hardship window separate from a written lower agreement", () => {
  const served = ok(ready, serve)
  const agree = {
    type: "negotiate-lower",
    effectiveDate: proposal.effectiveDate,
    rentPence: proposal.proposedRentPence,
    evidence: "doc",
    withdrawalReference: null,
  } as const
  expect(failure(served, agree)).toBe("AGREED_RENT_EXCEEDS_NOTICE_PROPOSAL")
  expect(ok(served, { ...agree, rentPence: 100001n }).outcome?.basis).toBe("negotiated_lower")
  const challenge = ok(served, reference)
  const at = new Date("2026-11-18T12:00Z")
  const order = {
    determinationDate: "2026-11-18",
    marketRentPence: 123456n,
    orderedRentPence: proposal.proposedRentPence,
    effectiveDate: "2027-01-18",
    hardship: true,
  }
  const decision = {
    type: "tribunal-determination",
    determination: order,
    evidence: "doc",
  } as const
  expect(failure(challenge, decision, undefined, at)).toBe(
    "HARDSHIP_DEFERRAL_EXCEEDS_STATUTORY_MAX",
  )
  expect(
    ok(
      challenge,
      { ...decision, determination: { ...order, effectiveDate: "2027-01-17" } },
      undefined,
      at,
    ).outcome?.basis,
  ).toBe("tribunal")
  expect(
    ok(
      challenge,
      { type: "tribunal-withdraw", withdrawalDate: "2026-11-18", evidence: "doc" },
      undefined,
      at,
    ).outcome?.effectiveDate,
  ).toBe("2026-12-01")
})

it("requires fresh approval when the instruction, fee or parties change", () => {
  const served = ok({ ...ready, approvedAt: dispatch, approvedBy: ["landlord"] }, serve)
  const state = ok(served, {
    type: "invalidate",
    reason: "Delivery failed",
    defect: "EMAIL_BOUNCE_DEFECT_RISK",
  })
  const replace = (source: typeof terms, unchangedInstruction: boolean) =>
    Effect.runSync(
      transition({
        source,
        state,
        at: review.updatedAt,
        action: { type: "clone-reserve", plannedDispatchAt: dispatch, method: "first_class_post" },
        unchangedInstruction,
      }),
    ).state
  for (const draft of [
    replace(terms, false),
    replace({ ...terms, reviewFeePence: 1n }, true),
    replace(
      { ...terms, owners: terms.owners.map((owner) => ({ ...owner, id: "replacement-owner" })) },
      true,
    ),
  ]) {
    expect(draft.status).toBe("DraftProposed")
    expect(draft.approvedAt).toBeNull()
    expect(draft.approvedBy).toEqual([])
  }
})

it("retires the signature and approval after an address defect", () => {
  const invalid = ok(ok(ready, serve), {
    type: "invalidate",
    reason: "Wrong address",
    defect: "DEFECTIVE_PARTY_OR_ADDRESS",
  })
  const replacement = ok(invalid, {
    type: "clone-reserve",
    plannedDispatchAt: "2026-10-21T10:00:00.000Z",
    method: "first_class_post",
  })
  expect(replacement).toMatchObject({
    ...initial,
    status: "DraftProposed",
    proposal: {
      ...proposal,
      method: "first_class_post",
      effectiveDate: "2027-01-01",
      plannedDispatchAt: "2026-10-21T10:00:00.000Z",
    },
  })
  expect(failure(replacement, serve)).toBe("INVALID_TRANSITION")
})

it("requires all landlords, discards previous approvals after revision and enforces the new date", () => {
  const source = {
    ...terms,
    owners: [...terms.owners, ...terms.owners.map((o) => ({ ...o, id: "second" }))],
  }
  const awaiting = ok({ ...ready, status: "DraftProposed" }, { type: "request-approval" })
  const act = (state: ReviewState, action: InternalAction, partyId: string) =>
    Effect.runSync(transition({ source, state, action, at: review.updatedAt, partyId })).state
  const first = act(
    awaiting,
    { type: "landlord-decision", decision: { decision: "approve" } },
    "landlord",
  )
  expect(first.status).toBe("AwaitingLandlordApproval")
  const second = act(
    first,
    {
      type: "landlord-decision",
      decision: {
        decision: "revise",
        reason: "Comparable",
        rentPence: 112345n,
        effectiveDate: "2026-12-01",
      },
    },
    "second",
  )
  expect(second.approvedBy).toEqual([])
  expect(second.proposal?.proposedRentPence).toBe(112345n)
})
it("defers direct debit when notice is short and collapses duplicate standing order prompts", () => {
  expect(paymentDates("direct_debit", "2026-12-25", "2026-12-24")).toEqual([
    { on: "2026-12-24", collection: "2027-01-12" },
  ])
  expect(paymentDates("standing_order", "2026-11-01", "2026-10-30")).toEqual([
    { on: "2026-10-30", collection: "2026-11-01" },
  ])
})
it("decodes HTTP and RPC exact interval totals identically and refuses arbitrary command fields", () => {
  const command = {
    caseId: "ri_test",
    version: 1,
    idempotencyKey: "command",
    action: { type: "proposal", proposal },
  } as const
  const encoded = Schema.encodeSync(ReviewCommand)(command)
  const parse = (payload: unknown) =>
    parseReviewWrite(command.caseId, "proposal", command.idempotencyKey, payload)
  const payload = {
    version: 1,
    proposal: encoded.action.type === "proposal" ? encoded.action.proposal : null,
  }
  expect(Effect.runSync(parse(payload))).toEqual(command)
  expect(Effect.runSync(Effect.isFailure(parse({ ...payload, unrelated: 100 })))).toBe(true)
  expect(Effect.runSync(Effect.isFailure(parse({ ...payload, proposal })))).toBe(true)
})
