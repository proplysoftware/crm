import { it, describe, assert } from "@effect/vitest"
import { Schema } from "effect"
import { CaseState, Demand, RentPosition, type Plan, type Policy } from "@proply/contracts/arrears"
import {
  activeStatus,
  blockers,
  defaultPolicy,
  initialState,
  interest,
  lateness,
  nextStage,
  overdue,
  pastGrace,
  planError,
  planProgress,
  principal,
  readiness,
  suspectedReceipt,
  tenants,
} from "./rules"

const today = "2026-07-01"
const at = new Date("2026-07-01T10:00Z")
const state = initialState("cycle")
const demand: Demand = {
  id: "inv",
  invoiceNumber: "RD-1",
  dueDate: "2026-06-01",
  totalPence: 120000n,
  balancePence: 120000n,
  allocations: [],
  excludeFromArrears: false,
  showInArrearsAfterDays: null,
}
const party = {
  id: "lead",
  role: "lead_tenant",
  birthDate: "1994-05-01",
  name: "Ann Guest",
  movedOutDate: null,
  email: null,
  phone: null,
} as const
const p: RentPosition = {
  organisationId: "org",
  branchId: "br",
  tenancyId: "ten",
  propertyId: "prop",
  bankAccountId: "bank",
  reference: "Ten1",
  paymentReference: "R1234",
  address: "7 Oak Rd",
  postcode: "W1A 1AA",
  status: "active",
  serviceLevel: "fully_managed",
  tenancyType: "assured_periodic",
  jurisdiction: "england",
  rentPence: 120000n,
  rentFrequencyUnit: "monthly",
  rentFrequencyCount: 1,
  parties: [party],
  demands: [demand],
  suspense: [],
  deceased: false,
  accountingHold: false,
  decantReview: false,
  depositSettled: false,
  feedImportedAt: null,
  feedSucceeded: false,
}
const r = "england_wales"
const pay = { id: "alloc", paymentDate: "2026-06-05", amountPence: 50000n, reversed: false }
describe("arrears policy", () => {
  it("accepts the full nonnegative SQL int32 grace range and a four-week rent with an odd penny", () => {
    for (const grace of [0, 365, 366, 2147483647]) {
      const row = { ...demand, showInArrearsAfterDays: grace }
      assert.deepEqual(Schema.decodeSync(Demand)(Schema.encodeSync(Demand)(row)), row)
      assert.equal(pastGrace(row, today, r), grace === 0)
    }
    for (const value of [-1, 2147483648])
      assert.isFalse(Schema.is(Demand)({ ...demand, showInArrearsAfterDays: value }))
    const four: RentPosition = {
      ...p,
      rentPence: 100001n,
      rentFrequencyUnit: "weekly",
      rentFrequencyCount: 4,
    }
    assert.equal(Schema.encodeSync(RentPosition)(four).rentPence, "100001")
    assert.isNull(readiness(four, state, today, at, r).thresholdPence)
    assert.equal(
      readiness({ ...four, rentFrequencyCount: 2 }, state, today, at, r).thresholdPence,
      650007n,
    )
    assert.deepEqual(Schema.decodeSync(CaseState)(Schema.encodeSync(CaseState)(state)), state)
  })
  it("accepts every lifecycle stage and pauses during a sharer change and holdover", () => {
    for (const status of RentPosition.fields.status.literals) {
      const input = { ...p, status }
      assert.equal(
        Schema.decodeSync(RentPosition)(Schema.encodeSync(RentPosition)(input)).status,
        status,
      )
      assert.equal(
        activeStatus(status),
        ["active", "expiring", "renewing", "notice_served", "ending"].includes(status),
      )
    }
    for (const status of ["sharer_swap_in_progress", "holdover_possession", "terminated"] as const)
      assert.include(blockers({ ...p, status }, state, today, at, r), status)
    assert.include(blockers({ ...p, deceased: true }, state, today, at, r), "sole_tenant_deceased")
    assert.include(blockers({ ...p, serviceLevel: "let_only" }, state, today, at, r), "let_only")
  })
  it("does not reset aging on partial payment or count excluded or future charges", () => {
    const part = { ...demand, balancePence: 70000n, allocations: [pay] }
    const next = { ...demand, id: "next", dueDate: "2026-06-29" }
    const due = overdue(
      {
        ...p,
        demands: [
          next,
          part,
          { ...demand, excludeFromArrears: true },
          { ...demand, dueDate: today },
        ],
      },
      today,
    )
    assert.equal(due[0]?.dueDate, demand.dueDate)
    assert.equal(principal(due), 190000n)
    assert.equal(
      overdue({ ...p, demands: [next, { ...part, balancePence: 0n }] }, today)[0]?.id,
      "next",
    )
    assert.equal(
      lateness(
        {
          ...p,
          demands: [
            { ...demand, balancePence: 0n, allocations: [{ ...pay, paymentDate: demand.dueDate }] },
          ],
        },
        today,
        r,
      ),
      0,
    )
  })
  it("does not skip first notice, waits three days and resumes at the higher stage on breach", () => {
    const late = { ...state, oldestDue: demand.dueDate }
    assert.equal(nextStage(late, today, false), 1)
    const reminded = { ...late, stage: 1, stageOn: "2026-06-29" } as const
    assert.equal(nextStage(reminded, today, false), 1)
    assert.equal(nextStage(reminded, "2026-07-02", false), 2)
    assert.equal(nextStage(reminded, today, true), 4)
  })
  it("deducts verified UC, applies weekly threshold and never applies England rules to a company let", () => {
    const overdueRent = {
      ...p,
      demands: [{ ...demand, balancePence: 360000n, totalPence: 360000n }],
    }
    const benefit = {
      claimReference: "DWP",
      pendingPence: 1n,
      expectedFourWeeklyPence: 0n,
      nextExpectedDate: null,
      monthlyTopUpPence: 0n,
    }
    assert.isTrue(readiness(overdueRent, state, today, at, r).ground8)
    const result = readiness(overdueRent, { ...state, benefit }, today, at, r)
    assert.isFalse(result.ground8)
    assert.isTrue(result.ground10)
    assert.equal(
      readiness({ ...p, rentFrequencyUnit: "weekly" }, state, today, at, r).thresholdPence,
      1560000n,
    )
    assert.isFalse(
      readiness({ ...overdueRent, tenancyType: "company_let" }, state, today, at, r).ground8,
    )
    assert.isFalse(
      readiness({ ...overdueRent, jurisdiction: "wales" }, state, today, at, r).ground8,
    )
  })
  it("scopes liable adults and flags suspense by amount, reference, name and property", () => {
    const t: RentPosition = {
      ...p,
      parties: [
        party,
        { ...party, id: "child", birthDate: "2016-01-01" },
        { ...party, id: "out", movedOutDate: today },
        { ...party, id: "occ", role: "permitted_occupier" },
        { ...party, id: "co", role: "company" },
      ],
    }
    assert.deepEqual(
      tenants(t, today).map((x) => x.id),
      ["lead"],
    )
    assert.deepEqual(
      tenants({ ...t, tenancyType: "company_let" }, today).map((x) => x.id),
      ["co"],
    )
    for (const narrative of ["Guest", "R-12 34", "W1A1AA", "7 Oak", "other"]) {
      const input = {
        ...t,
        suspense: [
          {
            id: "receipt",
            paymentDate: today,
            amountPence: narrative === "other" ? 120000n : 1n,
            narrative,
          },
        ],
      }
      assert.equal(suspectedReceipt(input, today, r)?.id, "receipt")
    }
  })
  it("uses historical end-of-day principal, floors daily, skips pauses and fails closed on missing rates", () => {
    const policy: Policy = {
      ...defaultPolicy,
      interestBasis: "from_due_date",
      clauseEvidence: "AST 1",
    }
    const rates = [
      { effectiveDate: demand.dueDate, baseRateBps: 475, verifiedThrough: "2026-06-09" },
      { effectiveDate: "2026-06-10", baseRateBps: 425, verifiedThrough: today },
    ]
    const part = { ...demand, balancePence: 70000n, allocations: [pay] }
    assert.equal(
      interest(
        {
          ...part,
          balancePence: 0n,
          allocations: [{ ...pay, paymentDate: "2026-06-15", amountPence: part.totalPence }],
        },
        "2026-06-18",
        policy,
        state,
        rates,
      ),
      0n,
    )
    assert.equal(interest(part, "2026-06-15", policy, state, rates), 0n)
    assert.equal(interest(part, "2026-06-16", policy, state, rates), 3n * 25n + 5n * 14n + 6n * 13n)
    assert.equal(
      interest(
        part,
        "2026-06-16",
        policy,
        { ...state, pauses: [{ from: "2026-06-02", until: "2026-06-05" }] },
        rates,
      ),
      5n * 14n + 6n * 13n,
    )
    assert.equal(interest(part, today, defaultPolicy, state, []), 0n)
    assert.isNull(interest(part, today, policy, state, []))
    assert.equal(interest({ ...part, excludeFromArrears: true }, today, policy, state, rates), 0n)
  })
  it("requires approved ongoing rent plus repayment and excludes pre-plan and reversed allocations", () => {
    const plan: Plan = {
      id: "plan",
      createdOn: "2026-06-10",
      status: "active",
      stageBeforePlan: 1,
      approval: "Written",
      approvedOn: "2026-06-09",
      instalments: [{ ongoingRentPence: 120000n, arrearsPence: 120000n, dueDate: "2026-06-25" }],
      waiveInterest: true,
      baseline: ["old"],
      paidCount: 0,
    }
    assert.isNull(planError(plan, p, plan.createdOn, false))
    assert.isString(
      planError(
        { ...plan, instalments: [{ ongoingRentPence: 1n, arrearsPence: 120000n, dueDate: today }] },
        p,
        today,
        true,
      ),
    )
    const paid = { ...pay, paymentDate: "2026-06-29", amountPence: 240000n }
    const progress = (payment: typeof pay) =>
      planProgress(plan, { ...p, demands: [{ ...demand, allocations: [payment] }] }, today, r)
    assert.isTrue(progress({ ...paid, id: "old" }).breached)
    assert.isTrue(progress({ ...paid, reversed: true }).breached)
    assert.isTrue(progress({ ...paid, amountPence: 239999n }).breached)
    assert.isTrue(progress({ ...paid, paymentDate: "2026-06-30" }).breached)
    assert.equal(progress(paid).paidCount, 1)
  })
})
