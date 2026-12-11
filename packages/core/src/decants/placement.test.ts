import { describe, expect, it } from "vitest"
import type { Action, DecantTenancy, Intake } from "@proply/contracts/decants"
import { openCase, changeCase } from "./case"
import { choices } from "./rules"

const tenancy: DecantTenancy = {
  organisationId: "agency",
  branchId: "branch",
  tenancyId: "tenancy",
  propertyId: "property",
  reference: "TEN1",
  address: "Street",
  startDate: "2026-01-01",
  rentPence: 100001n,
  rentFrequency: "weekly",
  rentFrequencyCount: 4,
  serviceLevel: "fully_managed",
  adultPartyIds: ["tenant"],
  adultEmails: ["tenant@example.test"],
  affectedOccupierPartyIds: ["tenant"],
  landlordPartyId: "owner",
  landlordEmail: "owner@example.test",
}
const start = "2026-06-12"
const end = "2026-06-17"
const at = new Date(start + "T10:00:00Z")
const intake: Intake = {
  tenancyId: tenancy.tenancyId,
  decantType: "PlannedTemporaryDecant",
  trigger: "major_works",
  findings: "Repair",
  hazard: "none",
  needs: [],
  childCount: 0,
  schoolPostcode: null,
  maxCommuteMinutes: null,
  minBedroomsRequired: 1,
  systems: [],
  maintenanceIssueIds: [],
  parentIncidentId: null,
  complianceEventId: null,
  householdNotes: null,
}
const offer = {
  _tag: "recordSuitabilityOffer",
  unit: "Hotel A",
  nightlyRatePence: 10000n,
  checkInDate: start,
  checkoutDate: end,
  bedrooms: 1,
  capacity: 1,
  provisions: ["cooking"],
  schoolMinutes: null,
  schoolTransportFunded: false,
  boardingFunded: false,
  subsistenceFunded: false,
  evidence: "confirmation",
  response: "accepted",
  refusalReason: null,
} as const
const approve = {
  _tag: "recordAuthorisation",
  approvedBudgetCapPence: 130000n,
  approvalRef: "approval",
  insurerApproval: "claim",
} as const
const placement = {
  _tag: "confirmPlacement",
  electric: 200,
  gas: null,
  water: null,
  isolation: "drained",
  keySetId: "keys",
  holderPartyId: "person",
  meterEvidence: "photos",
  bookingRef: "A",
  agreementRef: "first",
  interimConsent: null,
  selfCheckoutDate: null,
} as const
function scenario() {
  let item = openCase(tenancy, intake, "dct", "DCT-1", at)
  const run = (action: Action) => {
    if (!choices(item, "manager").includes(action._tag))
      throw new Error("Unavailable " + action._tag)
    const result = changeCase(item, action, at)
    item = result.item
    return result
  }
  run({
    _tag: "upsertInsurerClaim",
    insurerName: "Provider",
    insurerClaimRef: "Claim",
    policyNumber: "policy",
    lossAdjusterEmail: "insurer@example.test",
    policyExcessPence: 16000n,
    policyAlternativeAccommLimitPence: 130000n,
    policyLossOfRentLimitPence: 0n,
  })
  run({
    _tag: "requestAuthorisation",
    rentTreatmentModel: "model_b_rent_continues_funded",
    rentAbatementBps: 0,
    funding: "buildings_insurer",
    estimatedCostPence: 110000n,
    displacementStartDate: start,
  })
  run(approve)
  run({ _tag: "startSourcing" })
  run(offer)
  const placed = run(placement)
  return { placed, run }
}
describe("accommodation changes", () => {
  it("charges one policy excess, refuses gaps and requires a fresh agreement on transfer", () => {
    const { run, placed } = scenario()
    expect(placed.item.insurerDuePence).toBe(34000n)
    expect(placed.item.abatement).toBeNull()
    expect(placed.postings[0]?.lines.map((l) => [l.account, l.debitPence, l.creditPence])).toEqual([
      ["insurer_receivable", 34000n, 0n],
      ["landlord_payable", 16000n, 0n],
      ["contractor_payable", 0n, 50000n],
    ])
    const pending = run({
      _tag: "requestExtension",
      requestedNewCheckoutDate: "2026-06-23",
      incrementalCostPence: 60000n,
      reason: "Delayed",
    })
    expect(pending.item.tasks.some((t) => t.kind === "policy")).toBe(true)
    const transfer = run({
      _tag: "transferAccommodation",
      extensionId: pending.item.extension?.id ?? "",
      approvalRef: "OK",
      approvedBudgetCapPence: 110000n,
    })
    expect(transfer.item.agreementRef).toBeNull()
    run({ ...offer, unit: "Hotel B", checkInDate: "2026-06-18", checkoutDate: "2026-06-23" })
    const confirm = { _tag: "confirmTransfer", bookingRef: "B", agreementRef: "second" } as const
    expect(() => run(confirm)).toThrow(/gap/i)
    run({ ...offer, unit: "Hotel B", checkInDate: end, checkoutDate: "2026-06-23" })
    expect(() => run({ ...confirm, agreementRef: "first" })).toThrow(/agreement/i)
    const moved = run(confirm)
    expect(moved.item.insurerDuePence).toBe(94000n)
    expect(moved.item.placements.map((p) => p.status)).toEqual(["ended", "active"])
    expect(moved.item.committedSpendPence).toBe(110000n)
  })
  it("prevents day allowances being claimed twice across overlapping date ranges", () => {
    const { run } = scenario()
    const cost = {
      _tag: "logExpense",
      category: "subsistence_allowance",
      amountPence: 7000n,
      days: 2,
      receipt: "meals",
      incurredOn: start,
      payee: "resident",
      tenantReimbursement: true,
    } as const
    run(cost)
    expect(() =>
      run({ ...cost, receipt: "second", incurredOn: "2026-06-11", days: 1, amountPence: 3500n }),
    ).toThrow(/allowance/)
  })
})
